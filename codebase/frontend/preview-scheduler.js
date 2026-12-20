(function () {
  const DEFAULTS = {
    // Give a due live scope one slot between pictures without queuing
    // another scope or making the picture wait for the CPU readback.
    interactiveScopeMs: 100,
    settleMs: 110,
    refinementMs: 520,
    // P6, owner decision Q3: drag frames are capped at 60 fps whatever the
    // display's refresh rate, so a 144-165 Hz monitor does not drive the GPU
    // two or three times as hard for no visible gain.
    maxInteractiveFps: 60,
  };
  // Vsync timestamps jitter; a frame due a little early still counts as due,
  // or a 60 Hz display would drop to 30 fps.
  const FRAME_PACING_TOLERANCE_MS = 2.5;

  // Phase 5 item 5: how long to wait before retrying deferred inactive work
  // once the editor reports it is no longer busy.
  const INACTIVE_RETRY_MS = 400;

  class HDRPreviewScheduler {
    constructor(callbacks, timings = {}) {
      this.callbacks = callbacks;
      this.timings = { ...DEFAULTS, ...timings };
      this.generations = { image: 0, scope: 0, refinement: 0, inactive: 0 };
      this.current = null;
      this.frame = null;
      this.frameInFlight = false;
      this.frameDuringInteraction = false;
      this.framePending = false;
      this.scopeTimer = null;
      this.scopeInFlight = false;
      this.scopePending = null;
      this.settleTimer = null;
      this.settleStarted = null;
      this.settleTask = null;
      this.settleWaiter = null;
      this.refinementTimer = null;
      this.idleHandle = null;
      this.idleKind = null;
      this.interacting = false;
      this.interactionScope = null;
      this.lastScopeStartedAt = -Infinity;
      this.lastFrameStartedAt = -Infinity;
      this.scopeAfterFrame = false;
      this.settleAfterFrame = null;
      this.metrics = {
        inputCount: 0,
        frameCount: 0,
        staleResults: 0,
        coalescedFrames: 0,
        coalescedScopes: 0,
        inactiveDeferred: 0,
        queueDelayMs: [],
        renderMs: [],
        scopeMs: [],
        settleMs: [],
      };
    }

    beginInteraction(control) {
      if (!this.interacting) {
        this.interactionScope = new AbortController();
        this.callbacks.onInteractionStart?.(control);
      }
      this.interacting = true;
      this.cancelIdleWork();
    }

    recordStaleResult() {
      this.metrics.staleResults += 1;
    }

    /**
     * Release ends the input, so there is nothing left to debounce.
     *
     * P5 (Preview Responsiveness Tuning Sprint): release -> settled is the
     * metric the user judges an edit by. The settle debounce exists for input
     * that is still arriving; after a release it only delayed the settled
     * pass. That pass is unchanged: when the last drag frame is already exact
     * at the current generation, settlePreview accepts it as the settled
     * frame and only the settled scopes run. An in-flight exact frame can
     * finish first. The app can cancel coarse work that cannot be shown.
     */
    endInteraction({ localCommit = false } = {}) {
      const wasInteracting = this.interacting;
      if (wasInteracting) this.callbacks.onInteractionEnd?.("released");
      this.interactionScope?.abort();
      this.interactionScope = null;
      this.interacting = false;
      this.framePending = false;
      this.scopeAfterFrame = false;
      window.clearTimeout(this.scopeTimer);
      this.scopeTimer = null;
      if (!this.current) return;
      if (wasInteracting && this.frameInFlight) this.callbacks.onRelease?.(this.current);
      if (localCommit) {
        if (this.settleStarted === this.current) {
          this.finishSettleWait(this.current);
          this.current = {
            ...this.current,
            imageGeneration: ++this.generations.image,
            scopeGeneration: ++this.generations.scope,
            refinementGeneration: ++this.generations.refinement,
          };
        }
        this.current.localCommit = true;
      } else if (this.settleStarted === this.current) return;
      if (this.frameInFlight || this.frame !== null) {
        this.settleAfterFrame = this.current;
        this.armSettle(this.current);
        return;
      }
      this.armSettle(this.current, 0);
    }

    schedule(lane, applicationGeneration) {
      const inputAt = performance.now();
      const task = {
        lane,
        applicationGeneration,
        imageGeneration: ++this.generations.image,
        scopeGeneration: ++this.generations.scope,
        refinementGeneration: ++this.generations.refinement,
        inputAt,
      };
      this.finishSettleWait(this.current);
      this.current = task;
      this.settleAfterFrame = null;
      this.settleStarted = null;
      this.metrics.inputCount += 1;
      this.cancelIdleWork();
      this.requestFrame(task);
      this.armInteractiveScope(task);
      this.armSettle(task);
      return task;
    }

    /**
     * Prepare the inactive lane, but only when it cannot compete with work
     * the user is looking at.
     *
     * `requestIdleCallback` only reports a gap in the browser's event loop; it
     * has no idea a settled render, a queued follow-up or a caught-up pan is
     * still holding the GPU. Phase 5 item 5 keeps that lane's whole-frame
     * upload off the foreground by asking `canRun` again at the moment the
     * idle callback fires and retrying later if the editor is still busy. An
     * explicit comparison gesture bypasses this and calls the preload
     * directly.
     */
    scheduleInactive(lane, applicationGeneration, canRun = null) {
      const generation = ++this.generations.inactive;
      const task = { lane, applicationGeneration, generation };
      const arm = () => {
        this.idleHandle = null;
        if (generation !== this.generations.inactive || this.interacting) return;
        if (window.requestIdleCallback) {
          this.idleKind = "idle";
          this.idleHandle = window.requestIdleCallback(run, { timeout: 1200 });
        } else {
          this.idleKind = "timer";
          this.idleHandle = window.setTimeout(run, 300);
        }
      };
      const run = () => {
        this.idleHandle = null;
        if (generation !== this.generations.inactive || this.interacting) return;
        if (canRun && !canRun()) {
          this.metrics.inactiveDeferred += 1;
          this.idleKind = "timer";
          this.idleHandle = window.setTimeout(arm, INACTIVE_RETRY_MS);
          return;
        }
        this.callbacks.onInactive?.(task);
      };
      arm();
    }

    cancel({ keepInteraction = false } = {}) {
      if (this.interacting && !keepInteraction) this.callbacks.onInteractionEnd?.("cancelled");
      this.interactionScope?.abort();
      this.interacting = keepInteraction && this.interacting;
      this.interactionScope = this.interacting ? new AbortController() : null;
      this.finishSettleWait(this.current);
      this.current = null;
      this.settleStarted = null;
      this.generations.image += 1;
      this.generations.scope += 1;
      this.generations.refinement += 1;
      if (this.frame !== null) cancelAnimationFrame(this.frame);
      this.frame = null;
      this.framePending = false;
      this.scopeAfterFrame = false;
      this.settleAfterFrame = null;
      if (this.scopePending) this.scopePending.resolve(false);
      this.scopePending = null;
      window.clearTimeout(this.scopeTimer);
      window.clearTimeout(this.settleTimer);
      this.scopeTimer = null;
      this.settleTimer = null;
      this.cancelIdleWork();
    }

    snapshot() {
      return JSON.parse(JSON.stringify(this.metrics));
    }

    isCurrent(task, generationKey) {
      return this.current === task && task[generationKey] === this.generations[generationKey.replace("Generation", "")];
    }

    requestFrame(task) {
      if (this.frameInFlight) {
        this.framePending = true;
        this.metrics.coalescedFrames += 1;
        return;
      }
      if (this.frame !== null) return;
      this.frame = requestAnimationFrame((vsync) => {
        this.frame = null;
        return this.runFrame(vsync);
      });
    }

    async runFrame(vsync, previous = null) {
      const current = this.current;
      if (!current || this.settleStarted === current) return;
      const now = Number.isFinite(vsync) ? vsync : performance.now();
      const minimumInterval = 1000 / Math.max(1, this.timings.maxInteractiveFps) - FRAME_PACING_TOLERANCE_MS;
      if (now - this.lastFrameStartedAt < minimumInterval) {
        // Too soon for the cap: wait for a later vsync with the latest task.
        this.requestFrame(this.current);
        return;
      }
      this.lastFrameStartedAt = now;
      const started = performance.now();
      this.recordMetric("queueDelayMs", started - current.inputAt);
      this.frameInFlight = true;
      this.frameDuringInteraction = this.interacting;
      let completed;
      try {
        completed = await this.measure("renderMs", () => this.callbacks.onFrame?.(current, previous));
        this.metrics.frameCount += 1;
      } finally {
        this.frameInFlight = false;
        this.frameDuringInteraction = false;
        const pending = this.framePending;
        this.framePending = false;
        // Submit a due scope from the picture that just finished, before
        // the next picture's rAF. Continuous input cannot replace this slot.
        if (this.interacting || this.scopeAfterFrame) {
          this.scopeAfterFrame = false;
          if (this.current) this.startInteractiveScope(this.current);
        }
        if (pending && this.current) {
          // Work on the next offscreen picture can overlap the previous
          // display callback. Only a fenced tiled draw offers this handoff.
          const next = performance.now();
          if (completed?.canvasReady && completed.signal && completed.signal === this.interactionScope?.signal
              && !completed.signal.aborted && this.current.lane === current.lane
              && next - started >= 1000 / Math.max(1, this.timings.maxInteractiveFps)) {
            void this.runFrame(next, completed);
          } else this.requestFrame(this.current);
        }
        // Release or a pause in input can owe a settle. Give the latest
        // queued frame a chance to finish before spending work on it.
        const deferredSettle = this.settleAfterFrame;
        if (deferredSettle && this.frame === null && !this.frameInFlight) {
          this.settleAfterFrame = null;
          if (deferredSettle === this.current) this.armSettle(deferredSettle, 0);
        }
      }
    }

    startInteractiveScope(task) {
      if (this.settleStarted === task || this.settleAfterFrame === task
        || this.scopeInFlight || performance.now() - this.lastScopeStartedAt < this.interactiveScopeInterval()) return;
      if (this.frameInFlight) {
        this.scopeAfterFrame = true;
        return;
      }
      this.lastScopeStartedAt = performance.now();
      void this.runScope({ task, tier: "interactive" });
    }

    armInteractiveScope(task) {
      window.clearTimeout(this.scopeTimer);
      const elapsed = performance.now() - this.lastScopeStartedAt;
      const delay = Math.max(0, this.interactiveScopeInterval() - elapsed);
      this.scopeTimer = window.setTimeout(() => {
        if (this.current !== task) return;
        // Keep the first picture ahead of its scope. After it completes the
        // frame fence can service this request even with another rAF queued.
        if (this.frame !== null) this.scopeAfterFrame = true;
        else this.startInteractiveScope(task);
      }, Math.ceil(delay));
    }

    interactiveScopeInterval() {
      const base = this.timings.interactiveScopeMs;
      return this.callbacks.interactiveScopeInterval?.(base) ?? base;
    }

    get settleInFlight() {
      return this.settleTask !== null && this.settleTask === this.current;
    }

    // A consumer of the settled picture must not submit a competing draw
    // while the release is queued. Replacement and cancellation also unblock
    // the consumer, which checks its own source and edit before publishing.
    waitForSettle() {
      const task = this.current;
      if (!task || !(this.settleTimer !== null || this.settleAfterFrame === task || this.settleTask === task)) return;
      if (!this.settleWaiter) {
        let finish;
        const done = new Promise(resolve => { finish = resolve; });
        this.settleWaiter = { task, done, finish };
      }
      return this.settleWaiter.done;
    }

    finishSettleWait(task) {
      if (this.settleWaiter?.task !== task) return;
      this.settleWaiter.finish();
      this.settleWaiter = null;
    }

    armSettle(task, delay = this.timings.settleMs) {
      window.clearTimeout(this.settleTimer);
      this.settleTimer = window.setTimeout(async () => {
        this.settleTimer = null;
        if (this.current !== task || this.settleStarted === task) return;
        if (this.frameInFlight && (this.frameDuringInteraction || this.settleAfterFrame === task)) {
          this.settleAfterFrame = task;
          return;
        }
        this.settleAfterFrame = null;
        this.settleStarted = task;
        this.settleTask = task;
        const started = performance.now();
        try {
          await this.callbacks.onSettle?.({ ...task, tier: "settled", isCurrent: () => this.current === task });
          if (this.current !== task) return;
          await this.runScope({ task, tier: "settled" });
          if (this.current !== task) return;
          this.recordMetric("settleMs", performance.now() - started);
          this.armRefinement(task);
        } finally {
          this.finishSettleWait(task);
          if (this.settleTask === task) this.settleTask = null;
        }
      }, delay);
    }

    armRefinement(task) {
      if (!this.callbacks.highQuality?.()) return;
      window.clearTimeout(this.refinementTimer);
      this.refinementTimer = window.setTimeout(async () => {
        if (this.current !== task || this.interacting) return;
        await this.callbacks.onRefine?.({ ...task, tier: "refinement" });
        if (this.current !== task || this.interacting) return;
        await this.runScope({ task, tier: "refinement" });
      }, this.timings.refinementMs);
    }

    cancelIdleWork() {
      window.clearTimeout(this.refinementTimer);
      this.refinementTimer = null;
      if (this.idleHandle !== null) {
        if (this.idleKind === "idle" && window.cancelIdleCallback) window.cancelIdleCallback(this.idleHandle);
        else window.clearTimeout(this.idleHandle);
      }
      this.idleHandle = null;
      this.idleKind = null;
      this.generations.inactive += 1;
    }

    async measure(bucket, callback) {
      const started = performance.now();
      try {
        return await callback?.();
      } finally {
        this.recordMetric(bucket, performance.now() - started);
      }
    }

    runScope(scopeRequest) {
      return new Promise((resolve, reject) => {
        const request = { ...scopeRequest, resolve, reject };
        if (this.scopeInFlight) {
          if (this.scopePending) this.scopePending.resolve(false);
          this.scopePending = request;
          this.metrics.coalescedScopes += 1;
          return;
        }
        this.executeScope(request);
      });
    }

    async executeScope(request) {
      this.scopeInFlight = true;
      try {
        const result = await this.measure("scopeMs", () => this.callbacks.onScope?.({
          ...request.task,
          tier: request.tier,
        }));
        request.resolve(result);
      } catch (error) {
        request.reject(error);
      } finally {
        this.scopeInFlight = false;
        const pending = this.scopePending;
        this.scopePending = null;
        if (pending) {
          if (this.current === pending.task) this.executeScope(pending);
          else pending.resolve(false);
        }
      }
    }

    recordMetric(bucket, value) {
      const values = this.metrics[bucket];
      values.push(value);
      if (values.length > 240) values.shift();
    }
  }

  window.HDRPreviewScheduler = HDRPreviewScheduler;
})();
