(function () {
  "use strict";

  // Four bounded chunks overlap response reads with GPU copies without
  // rebuilding an image-sized staging allocation in the browser.
  const UPLOAD_RING_SIZE = 4;
  // The backend caps each /source-tile request axis, independently of the
  // texture or frame dimensions that the client can hold.
  const SOURCE_TILE_REQUEST_EDGE = 8192;
  const capacityRefusalsByRenderer = new WeakMap();
  const SOURCE_CAPACITY_BACKOFF_MS = 4000;

  async function withCapacityBackoff(refusals, key, load) {
    const refusal = refusals.get(key);
    if (refusal?.retryAfter > performance.now()) throw refusal.error;
    refusals.delete(key);
    try {
      return await load();
    } catch (error) {
      if (error?.status === 507) {
        error.retryAfter = performance.now() + SOURCE_CAPACITY_BACKOFF_MS;
        refusals.set(key, { error, retryAfter: error.retryAfter });
        if (refusals.size > 32) refusals.delete(refusals.keys().next().value);
      }
      throw error;
    }
  }

  function clearCapacityRefusals(renderer) {
    if (renderer) capacityRefusalsByRenderer.delete(renderer);
  }

  function withRendererCapacityBackoff(renderer, key, load) {
    let refusals = capacityRefusalsByRenderer.get(renderer);
    if (!refusals) capacityRefusalsByRenderer.set(renderer, refusals = new Map());
    return withCapacityBackoff(refusals, key, load);
  }

  function nativeFrameSize(response) {
    const width = Number(response.headers.get("X-Native-Output-Width"));
    const height = Number(response.headers.get("X-Native-Output-Height"));
    return width > 0 && height > 0 ? { width, height } : undefined;
  }

  function responseSourceEpoch(response) {
    const value = response.headers.get("X-Source-Epoch");
    const epoch = Number(value);
    return value != null && value !== "" && Number.isSafeInteger(epoch) && epoch >= 0 ? epoch : undefined;
  }

  function supersededError(message) {
    const error = new Error(message || "Source preparation was superseded");
    error.recoverable = true;
    error.superseded = true;
    return error;
  }

  async function sourceResponseError(response, fallback = "WebGPU proxy could not be loaded") {
    const payload = await response.json().catch(() => null);
    const detail = typeof payload?.detail === "string" ? payload.detail : payload?.detail?.message;
    const error = response.status === 409
      ? supersededError(detail || "WebGPU geometry proxy is waiting for the committed edit")
      : new Error(detail || (response.status === 507 ? "Not enough memory to load the WebGPU source" : fallback));
    error.status = response.status;
    if (response.status !== 409) error.recoverable = false;
    return error;
  }

  /**
   * Read one response chunk while continuing to check whether its render is
   * still current. Cancelling a superseded pending reader releases the browser
   * connection instead of leaving it parked until the backend finishes.
   */
  function readChunk(reader, isCurrent, assertCurrent, intervalMs = 200) {
    const pending = reader.read();
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (callback) => {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        callback();
      };
      const timer = setInterval(() => {
        if (!isCurrent || isCurrent() !== false) return;
        finish(() => {
          const cancelled = typeof reader.cancel === "function"
            ? reader.cancel()
            : Promise.resolve();
          Promise.resolve(cancelled).catch(() => null).then(() => {
            try {
              assertCurrent("Source stream was superseded");
              resolve({ value: undefined, done: true });
            } catch (error) {
              reject(error);
            }
          });
        });
      }, intervalMs);
      pending.then(
        (result) => finish(() => resolve(result)),
        (error) => finish(() => reject(error)),
      );
    });
  }

  /**
   * Copy one row chunk through a reusable mapped staging-buffer slot. Mapping
   * waits only for that slot's previous copy, so we need one queue drain per
   * transfer, not per chunk. Direct writes would accumulate an image-sized
   * Dawn upload before the render submits.
   */
  async function copyChunkStaged(device, assertCurrent, ring, retired, slot, data, {
    bytesPerRow, rows, width, texture, origin, stagingCapacity = 0, beforeSubmit,
  }) {
    assertCurrent("Source chunk was superseded before upload");
    const capacity = Math.max(stagingCapacity, bytesPerRow * rows);
    let staging = ring[slot];
    if (!staging || staging.size < capacity) {
      const next = device.createBuffer({
        size: capacity,
        usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.MAP_WRITE,
      });
      if (staging) retired.push(staging);
      staging = next;
      ring[slot] = staging;
    }
    await staging.mapAsync(GPUMapMode.WRITE);
    try {
      assertCurrent("Source chunk was superseded while mapping");
      new Uint8Array(staging.getMappedRange()).set(new Uint8Array(data));
    } finally {
      staging.unmap();
    }
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToTexture(
      { buffer: staging, offset: 0, bytesPerRow, rowsPerImage: rows },
      { texture, origin },
      { width, height: rows },
    );
    if (beforeSubmit) {
      await beforeSubmit();
      assertCurrent("Source chunk was superseded while waiting for a GPU permit");
    }
    device.queue.submit([encoder.finish()]);
    return staging;
  }

  /** Release a staging ring after all of its submitted copies have executed. */
  async function releaseStaging(device, ring, retired = []) {
    const buffers = [...ring, ...retired].filter(Boolean);
    ring.length = 0;
    retired.length = 0;
    if (!buffers.length) return;
    try {
      await device.queue.onSubmittedWorkDone();
    } catch {
      // A lost device can reject its own fence.
    } finally {
      for (const buffer of buffers) buffer.destroy();
    }
  }

  function transferIsCurrent(renderer, device, signal, requested) {
    return () => renderer.device === device && !renderer.deviceLost && !signal?.aborted
      && (typeof requested !== "function" || requested() !== false);
  }

  function setMode(renderer, mode) {
    const normalized = String(mode || "");
    if (!["strips", "single", "stream"].includes(normalized)) return renderer.sourceTransportMode;
    renderer.sourceTransportMode = normalized;
    return renderer.sourceTransportMode;
  }

  /** Fill one source texture from a single streamed whole-frame response. */
  async function loadStreaming(renderer, {
    sessionId,
    lane,
    longEdge,
    geometrySignature,
    editRevision,
    sourceIdentity,
    key,
    options = {},
  }) {
    const startedAt = performance.now();
    const endpoint = options.endpoint === "single" ? "proxy" : "proxy-stream";
    const device = renderer.device;
    const signal = options.signal || renderer.sourceAbortSignal();
    const isCurrent = transferIsCurrent(renderer, device, signal, options.isCurrent);
    const assertCurrent = (message) => {
      if (isCurrent && isCurrent() === false) throw supersededError(message);
    };
    const url = `/api/session/${sessionId}/${endpoint}/${lane}`
      + `?long_edge=${Math.max(256, longEdge)}&format=rgba16f&edit_revision=${editRevision}`
      + `&geometry_signature=${encodeURIComponent(geometrySignature)}`
      + (sourceIdentity === "perspective-draft" ? "&perspective_draft_base=true" : "");
    const response = await fetch(url, { signal });
    let texture = null;
    let reader = null;
    let complete = false;
    const stagingRing = [];
    const retiredStaging = [];
    try {
      if (!response.ok) {
        if (response.status === 409 || response.status === 507) {
          complete = true;
          throw await sourceResponseError(response);
        }
        await response.arrayBuffer().catch(() => null);
        complete = true;
        return null;
      }
      const width = Number(response.headers.get("X-Image-Width"));
      const height = Number(response.headers.get("X-Image-Height"));
      const bytesPerRow = Number(response.headers.get("X-Bytes-Per-Row"));
      const pixelFormat = response.headers.get("X-Pixel-Format") || "rgba16float";
      const workingSpace = response.headers.get("X-Working-Space") || "acescg";
      const acceptedGeometry = response.headers.get("X-Geometry-Signature") || "{}";
      if (!(width > 0 && height > 0 && bytesPerRow > 0)) {
        await response.arrayBuffer().catch(() => null);
        complete = true;
        return null;
      }
      if (acceptedGeometry !== geometrySignature) {
        throw supersededError("Stale WebGPU geometry proxy rejected");
      }
      assertCurrent("Source stream was superseded before upload");
      const bytesPerPixel = pixelFormat === "rgba16float" ? 8 : 16;
      try {
        texture = device.createTexture({
          size: { width, height },
          format: pixelFormat,
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
        });
      } catch (error) {
        renderer.recordAllocationFailure("source-proxy", error, { width, height });
        throw error;
      }
      const rowsPerChunk = Math.max(1, Math.min(height, Math.floor(renderer.maxSourceChunkBytes / bytesPerRow)));
      const chunkBytes = rowsPerChunk * bytesPerRow;
      const chunkTotal = Math.ceil(height / rowsPerChunk);
      const ringSize = Math.max(1, Math.min(UPLOAD_RING_SIZE, chunkTotal));
      const pending = new Uint8Array(chunkBytes);
      let pendingBytes = 0;
      let transferredBytes = 0;
      let chunkCount = 0;
      let firstByteMs = null;
      let firstTileMs = null;
      const flush = async () => {
        if (!pendingBytes) return;
        if (pendingBytes % bytesPerRow !== 0) {
          const error = new Error("A streamed source chunk was not row-aligned");
          error.recoverable = true;
          throw error;
        }
        const rows = pendingBytes / bytesPerRow;
        await copyChunkStaged(device, assertCurrent, stagingRing, retiredStaging, chunkCount % ringSize,
          pending.subarray(0, pendingBytes), {
            bytesPerRow, rows, width, texture, origin: { x: 0, y: chunkCount * rowsPerChunk },
          });
        if (firstTileMs === null) firstTileMs = performance.now() - startedAt;
        chunkCount += 1;
        pendingBytes = 0;
      };
      const consume = async (value) => {
        if (firstByteMs === null) firstByteMs = performance.now() - startedAt;
        transferredBytes += value.byteLength;
        let offset = 0;
        while (offset < value.byteLength) {
          const take = Math.min(chunkBytes - pendingBytes, value.byteLength - offset);
          pending.set(value.subarray(offset, offset + take), pendingBytes);
          pendingBytes += take;
          offset += take;
          if (pendingBytes === chunkBytes) await flush();
        }
      };
      reader = response.body?.getReader ? response.body.getReader() : null;
      if (reader) {
        for (;;) {
          assertCurrent("Source stream was superseded");
          const { value, done } = await readChunk(reader, isCurrent, assertCurrent);
          if (done) break;
          await consume(value);
        }
      } else {
        await consume(new Uint8Array(await response.arrayBuffer()));
      }
      assertCurrent("Source stream was superseded");
      await flush();
      if (transferredBytes !== bytesPerRow * height) {
        const error = new Error("A streamed source proxy ended before the whole frame arrived");
        error.recoverable = true;
        throw error;
      }
      complete = true;
      await releaseStaging(device, stagingRing, retiredStaging);
      options.beforePublish?.();
      assertCurrent("Source stream was superseded before publication");
      const byteSize = width * height * bytesPerPixel;
      const proxy = {
        texture,
        width,
        height,
        sessionId,
        lane,
        longEdge,
        workingSpace,
        pixelFormat,
        geometrySignature,
        sourceIdentity,
        sourceEpoch: responseSourceEpoch(response),
        nativeFrameSize: nativeFrameSize(response),
        identity: key,
        byteSize,
        streamed: true,
        streamedSingle: true,
        bindGroups: new Map(),
      };
      texture = null;
      renderer.proxies.set(key, proxy);
      renderer.sourceTransportMetrics = {
        route: "streamed",
        endpoint,
        width,
        height,
        chunkCount,
        rowsPerChunk,
        transferredBytes,
        largestResponseBytes: chunkBytes,
        timeToFirstByteMs: firstByteMs,
        timeToFirstTileMs: firstTileMs,
        totalMs: performance.now() - startedAt,
      };
      renderer.recordAllocation("source-proxy", byteSize, {
        width, height, lane, longEdge, pixelFormat, streamed: true, endpoint,
      });
      renderer.recordStage("proxy-request", {
        lane,
        longEdge,
        cacheHit: false,
        route: "streamed",
        endpoint,
        chunkCount,
        durationMs: renderer.sourceTransportMetrics.totalMs,
        timeToFirstByteMs: firstByteMs,
        timeToFirstTileMs: firstTileMs,
        bytes: transferredBytes,
      });
      renderer.trimProxyLevels(sessionId, lane);
      return proxy;
    } catch (error) {
      renderer.destroyAfterActiveRenders(() => texture?.destroy?.());
      throw error;
    } finally {
      try {
        if (!complete) {
          if (reader && typeof reader.cancel === "function") await reader.cancel();
          else if (typeof response.body?.cancel === "function") await response.body.cancel();
        }
      } catch {
        // Keep the transfer error if cancellation of the old response fails.
      } finally {
        await releaseStaging(device, stagingRing, retiredStaging);
      }
    }
  }

  /** Fill a whole source texture from bounded per-strip requests. */
  async function loadStrips(renderer, {
    sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity, key, options = {},
  }) {
    const startedAt = performance.now();
    const device = renderer.device;
    const signal = options.signal || renderer.sourceAbortSignal();
    const isCurrent = transferIsCurrent(renderer, device, signal, options.isCurrent);
    const assertCurrent = (message) => {
      if (isCurrent && isCurrent() === false) throw supersededError(message);
    };
    const query = (rect) => `/api/session/${sessionId}/source-tile/${lane}`
      + `?long_edge=${Math.max(256, longEdge)}&format=rgba16f&edit_revision=${editRevision}`
      + `&geometry_signature=${encodeURIComponent(geometrySignature)}`
      + `&x=${rect.x}&y=${rect.y}&width=${rect.width}&height=${rect.height}`
      + (rect.epoch === undefined ? "" : `&source_epoch=${rect.epoch}`);

    const probe = await fetch(query({ x: 0, y: 0, width: 1, height: 1 }), { signal });
    if (!probe.ok) {
      if (probe.status === 507) throw await sourceResponseError(probe, "A source tile could not be loaded");
      await probe.arrayBuffer().catch(() => null);
      return null;
    }
    const width = Number(probe.headers.get("X-Output-Width"));
    const height = Number(probe.headers.get("X-Output-Height"));
    const pixelFormat = probe.headers.get("X-Pixel-Format") || "rgba16float";
    const workingSpace = probe.headers.get("X-Working-Space") || "acescg";
    const acceptedGeometry = probe.headers.get("X-Geometry-Signature") || "{}";
    const sourceEpoch = Number(probe.headers.get("X-Source-Epoch"));
    await probe.arrayBuffer().catch(() => null);
    assertCurrent("Source tile probe was superseded");
    if (!(width > 0 && height > 0)) return null;
    if (acceptedGeometry !== geometrySignature) {
      throw supersededError("Stale WebGPU geometry tile rejected");
    }

    const bytesPerPixel = pixelFormat === "rgba16float" ? 8 : 16;
    let texture;
    try {
      texture = device.createTexture({
        size: { width, height },
        format: pixelFormat,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
      });
    } catch (error) {
      renderer.recordAllocationFailure("source-proxy", error, { width, height });
      throw error;
    }

    const rowBytes = Math.max(1, width * bytesPerPixel);
    const rowsPerChunk = Math.max(1, Math.min(height, Math.floor(renderer.maxSourceChunkBytes / rowBytes)));
    const chunkTotal = Math.ceil(height / rowsPerChunk);
    const ringSize = Math.max(1, Math.min(UPLOAD_RING_SIZE, chunkTotal));
    const stagingRing = [];
    const retiredStaging = [];
    let transferredBytes = 0;
    let firstTileMs = null;
    let chunkCount = 0;
    try {
      for (let top = 0; top < height; top += rowsPerChunk) {
        const rows = Math.min(rowsPerChunk, height - top);
        assertCurrent("Source tile stream was superseded");
        const response = await fetch(query({ x: 0, y: top, width, height: rows, epoch: sourceEpoch }), { signal });
        if (!response.ok) throw await sourceResponseError(response, "A source tile could not be loaded");
        const bytesPerRow = Number(response.headers.get("X-Bytes-Per-Row"));
        const data = await response.arrayBuffer();
        if (firstTileMs === null) firstTileMs = performance.now() - startedAt;
        transferredBytes += data.byteLength;
        chunkCount += 1;
        await copyChunkStaged(device, assertCurrent, stagingRing, retiredStaging,
          chunkCount % ringSize, data, {
            bytesPerRow, rows, width, texture, origin: { x: 0, y: top },
          });
        assertCurrent("Source tile stream was superseded");
      }
      await releaseStaging(device, stagingRing, retiredStaging);
      assertCurrent("Source tile stream was superseded before publication");
    } catch (error) {
      renderer.destroyAfterActiveRenders(() => texture.destroy());
      throw error;
    } finally {
      await releaseStaging(device, stagingRing, retiredStaging);
    }

    const byteSize = width * height * bytesPerPixel;
    const proxy = {
      texture,
      width,
      height,
      sessionId,
      lane,
      longEdge,
      workingSpace,
      pixelFormat,
      geometrySignature,
      sourceIdentity,
      sourceEpoch,
      nativeFrameSize: nativeFrameSize(probe),
      identity: key,
      byteSize,
      streamed: true,
      bindGroups: new Map(),
    };
    renderer.proxies.set(key, proxy);
    renderer.sourceTransportMetrics = {
      route: "tiled",
      width,
      height,
      chunkCount,
      rowsPerChunk,
      transferredBytes,
      largestResponseBytes: Math.min(renderer.maxSourceChunkBytes, rowBytes * rowsPerChunk),
      timeToFirstTileMs: firstTileMs,
      totalMs: performance.now() - startedAt,
    };
    renderer.recordAllocation("source-proxy", byteSize, {
      width, height, lane, longEdge, pixelFormat, streamed: true,
    });
    renderer.recordStage("proxy-request", {
      lane,
      longEdge,
      cacheHit: false,
      route: "tiled",
      chunkCount,
      durationMs: renderer.sourceTransportMetrics.totalMs,
      timeToFirstTileMs: firstTileMs,
      bytes: transferredBytes,
    });
    renderer.trimProxyLevels(sessionId, lane);
    return proxy;
  }

  /** Where the whole frame held for panning lives in the renderer's source cache. */
  function panStoreKey(sessionId, lane, longEdge, geometrySignature, sourceIdentity) {
    return `${sessionId}:${lane}:${longEdge}:${geometrySignature}:${sourceIdentity}:pan-store`;
  }

  /**
   * Stream the whole frame into the source cache as a store that region
   * passes copy from. It is never bound by a pass, so a frame with a
   * hard-edged mask stays on the region route and only its fetch goes away.
   */
  async function loadPanStore(renderer, {
    sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity = "source", options = {},
  }) {
    const key = panStoreKey(sessionId, lane, longEdge, geometrySignature, sourceIdentity);
    if (renderer.proxies.has(key)) return renderer.proxies.get(key);
    const signal = options.signal || renderer.sourceAbortSignal();
    const active = renderer.proxyInflight.get(key);
    if (active && !active.signal.aborted) return active.pending;
    const generation = renderer.resourceGeneration;
    const isCurrent = () => !signal.aborted && generation === renderer.resourceGeneration
      && options.isCurrent?.() !== false;
    const flight = { signal, pending: loadStreaming(renderer, {
      sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity, key,
      options: { ...options, signal, isCurrent, beforePublish: () => {
        if (!isCurrent()) throw supersededError("Pan store upload was superseded");
      } },
    }) };
    renderer.proxyInflight.set(key, flight);
    try {
      const proxy = await flight.pending;
      if (proxy) proxy.panStore = true;
      return proxy;
    } finally {
      if (renderer.proxyInflight.get(key) === flight) renderer.proxyInflight.delete(key);
    }
  }

  /** Fill a viewport-sized source texture from bounded per-strip requests. */
  async function loadRegion(renderer, {
    sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity, key, region, options = {},
  }) {
    const startedAt = performance.now();
    const strip = options.stripUpload;
    const device = strip?.device || renderer.device;
    const signal = options.signal || renderer.sourceAbortSignal();
    const isCurrent = transferIsCurrent(renderer, device, signal, options.isCurrent);
    const assertCurrent = (message) => {
      if (isCurrent && isCurrent() === false) throw supersededError(message);
    };
    const query = (rect, epoch) => `/api/session/${sessionId}/source-tile/${lane}`
      + `?long_edge=${Math.max(256, longEdge)}&format=rgba16f&edit_revision=${editRevision}`
      + `&geometry_signature=${encodeURIComponent(geometrySignature)}`
      + `&x=${rect.x}&y=${rect.y}&width=${rect.width}&height=${rect.height}&halo=0`
      + (options.displayWindow ? "&display_window=true" : "")
      + (epoch === undefined ? "" : `&source_epoch=${epoch}`);

    // A caller loading several regions of one source can probe once and
    // share the frame metadata; every chunk still carries the source epoch.
    let metadata = strip?.metadata || options.regionMetadata?.value;
    if (!metadata) {
      const probe = await fetch(query({ x: region.x, y: region.y, width: 1, height: 1 }), { signal, headers: options.headers });
      if (!probe.ok) {
        if (probe.status === 507) throw await sourceResponseError(probe, "A source region could not be loaded");
        await probe.arrayBuffer().catch(() => null);
        if (strip && probe.status === 409) throw new DOMException("Grain strip source was replaced.", "AbortError");
        return null;
      }
      metadata = {
        outputWidth: Number(probe.headers.get("X-Output-Width")),
        outputHeight: Number(probe.headers.get("X-Output-Height")),
        nativeSize: nativeFrameSize(probe),
        pixelFormat: probe.headers.get("X-Pixel-Format") || "rgba16float",
        workingSpace: probe.headers.get("X-Working-Space") || "acescg",
        acceptedGeometry: probe.headers.get("X-Geometry-Signature") || "{}",
        sourceEpoch: Number(probe.headers.get("X-Source-Epoch")),
      };
      await probe.arrayBuffer().catch(() => null);
      if (strip) strip.metadata = metadata;
      if (options.regionMetadata) options.regionMetadata.value = metadata;
    }
    const { outputWidth, outputHeight, pixelFormat, workingSpace, acceptedGeometry, sourceEpoch } = metadata;
    assertCurrent("ROI source region probe was superseded");
    if (!(outputWidth > 0 && outputHeight > 0)) return null;
    if (strip && pixelFormat !== "rgba16float") throw new Error("Grain strips require 16-bit source textures");
    if (acceptedGeometry !== geometrySignature) {
      throw supersededError("Stale WebGPU geometry region rejected");
    }
    if (options.probeOnly) return { width: outputWidth, height: outputHeight, workingSpace, sourceEpoch, pixelFormat };
    const delivered = {
      x: Math.max(0, Math.min(region.x, outputWidth)),
      y: Math.max(0, Math.min(region.y, outputHeight)),
      width: 0,
      height: 0,
    };
    delivered.width = Math.max(0, Math.min(region.x + region.width, outputWidth) - delivered.x);
    delivered.height = Math.max(0, Math.min(region.y + region.height, outputHeight) - delivered.y);
    if (!(delivered.width > 0 && delivered.height > 0)) return null;
    if (!options.transient && !options.requireRegion
      && delivered.width * delivered.height >= outputWidth * outputHeight * 0.9) return null;

    // The whole frame held for panning (`holdSourceForPanning`) is these same
    // pixels: the region is then copied on the device and nothing is fetched.
    const held = renderer.proxies.get(panStoreKey(sessionId, lane, longEdge, geometrySignature, sourceIdentity));
    const store = held && held.pixelFormat === pixelFormat
      && held.width === outputWidth && held.height === outputHeight ? held : null;
    let overlap = null;
    let missing = delivered;
    if (!store && options.reuseRegionOverlap && !options.transient && Number.isFinite(sourceEpoch)) {
      const end = delivered.x + delivered.width;
      for (const previous of renderer.proxies.values()) {
        const old = previous.region;
        if (!old || !previous.regionTransport || previous.sessionId !== sessionId || previous.lane !== lane
          || previous.longEdge !== longEdge || previous.geometrySignature !== geometrySignature
          || previous.sourceIdentity !== sourceIdentity || previous.sourceEpoch !== sourceEpoch
          || previous.pixelFormat !== pixelFormat || previous.workingSpace !== workingSpace
          || previous.width !== outputWidth || previous.height !== outputHeight
          || old.y > delivered.y || old.y + old.height < delivered.y + delivered.height) continue;
        const left = Math.max(old.x, delivered.x);
        const right = Math.min(old.x + old.width, end);
        if (left >= right || (left > delivered.x && right < end) || right - left <= (overlap?.width ?? 0)) continue;
        overlap = { previous, x: left, width: right - left };
        missing = { ...delivered, x: left > delivered.x ? delivered.x : right, width: delivered.width - overlap.width };
      }
    }

    const bytesPerPixel = pixelFormat === "rgba16float" ? 8 : 16;
    const limits = device.limits;
    const textureWidth = strip ? Math.min(strip.maxWidth, outputWidth) : delivered.width;
    const textureHeight = strip ? Math.min(strip.maxRows, outputHeight) : delivered.height;
    const refuseRegion = (message, details) => {
      const reason = "source_too_large";
      if (!strip) {
        globalThis.HDRDiagnostics?.event?.("gpu", "source_region_refused", {
          route: "refused", reason, action: options.headers?.get?.("X-HDR-Finisher-Action"), ...details,
        });
      }
      return Object.assign(new Error(message), { grainReason: reason, grainDetails: details });
    };
    const maxTextureDimension = limits?.maxTextureDimension2D ?? Infinity;
    if (textureWidth > maxTextureDimension || textureHeight > maxTextureDimension
        || delivered.width > textureWidth || delivered.height > textureHeight) {
      throw refuseRegion("The source region exceeds its WebGPU texture size.", {
        width_px: delivered.width, height_px: delivered.height, max_texture_dimension_px: maxTextureDimension,
      });
    }

    const chunkBytes = Math.min(strip?.chunkBytes ?? renderer.maxSourceChunkBytes, limits?.maxBufferSize ?? Infinity);
    const maxChunkWidth = Math.min(SOURCE_TILE_REQUEST_EDGE, Math.floor(chunkBytes / 256) * 256 / bytesPerPixel);
    if (missing.width && maxChunkWidth < 1 && !store) {
      throw refuseRegion("A source region row cannot fit in the staging buffer.", {
        requested_bytes: 256, max_buffer_bytes: limits?.maxBufferSize,
      });
    }
    const chunkWidth = Math.min(missing.width || 1, maxChunkWidth || 1);
    const rowBytes = chunkWidth * bytesPerPixel;
    const rowsPerChunk = Math.max(1, Math.min(delivered.height, SOURCE_TILE_REQUEST_EDGE,
      Math.floor(chunkBytes / (Math.ceil(rowBytes / 256) * 256))));
    const rowChunks = Math.ceil(delivered.height / rowsPerChunk);
    const chunkTotal = rowChunks * Math.ceil(missing.width / chunkWidth);
    let texture = strip?.texture;
    try {
      texture ||= device.createTexture({
        label: strip ? "grain-source-strip" : undefined,
        size: { width: textureWidth, height: textureHeight },
        format: pixelFormat,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
      });
      if (strip) strip.texture = texture;
    } catch (error) {
      renderer.recordAllocationFailure("source-proxy", error, {
        width: delivered.width, height: delivered.height,
      });
      throw error;
    }

    const ringSize = Math.max(1, Math.min(strip?.slots ?? UPLOAD_RING_SIZE, chunkTotal));
    const stagingRing = strip?.ring ?? [];
    const retiredStaging = strip?.retired ?? [];
    let transferredBytes = 0;
    let chunkCount = 0;
    let firstTileMs = null;
    try {
      // The chunks are independent row ranges of one texture, and the backend
      // spends most of each request converting to half float. One lane per
      // staging slot fetches them side by side: a slot's next write still
      // waits only for its own earlier copy, and at most `ringSize` chunk
      // responses exist at once, never the whole region.
      let nextChunk = 0;
      let failure = null;
      const lane = async (slot) => {
        while (!failure && nextChunk < chunkTotal) {
          const index = nextChunk++;
          const top = (index % rowChunks) * rowsPerChunk;
          const left = Math.floor(index / rowChunks) * chunkWidth;
          const rect = {
            x: missing.x + left, y: missing.y + top,
            width: Math.min(chunkWidth, missing.width - left),
            height: Math.min(rowsPerChunk, delivered.height - top),
          };
          assertCurrent("ROI source region stream was superseded");
          const response = await fetch(query(rect, sourceEpoch), { signal, headers: options.headers });
          if (!response.ok) throw await sourceResponseError(response, "A source region could not be loaded");
          const chunk = {
            x: Number(response.headers.get("X-Tile-X")),
            y: Number(response.headers.get("X-Tile-Y")),
            width: Number(response.headers.get("X-Tile-Width")),
            height: Number(response.headers.get("X-Tile-Height")),
          };
          const bytesPerRow = Number(response.headers.get("X-Bytes-Per-Row"));
          if ((strip && response.headers.get("X-Pixel-Format") !== pixelFormat)
              || bytesPerRow !== Math.ceil(rect.width * bytesPerPixel / 256) * 256) {
            throw new Error("A source region chunk changed its upload format.");
          }
          if (bytesPerRow * rect.height > chunkBytes) {
            throw refuseRegion("A source region chunk exceeded the staging buffer size.", {
              requested_bytes: bytesPerRow * rect.height, max_buffer_bytes: chunkBytes,
            });
          }
          const data = await response.arrayBuffer();
          if (failure) return;
          if (chunk.x !== rect.x || chunk.y !== rect.y || chunk.width !== rect.width
              || chunk.height !== rect.height || data.byteLength !== bytesPerRow * rect.height) {
            throw new Error("A source region chunk did not cover its requested rectangle.");
          }
          if (firstTileMs === null) firstTileMs = performance.now() - startedAt;
          transferredBytes += data.byteLength;
          chunkCount += 1;
          const origin = { x: chunk.x - delivered.x, y: chunk.y - delivered.y };
          if (options.peakPatchUpload && chunkTotal === 1 && data.byteLength <= 256 * 1024) {
            // A small standalone patch already fits in one upload. Queue the
            // same bytes directly so its render need not wait for a staging
            // map and queue drain. Larger patches keep the bounded ring.
            if (options.beforeSubmit) await options.beforeSubmit();
            assertCurrent("Peak source patch was superseded");
            device.queue.writeTexture({ texture, origin }, data,
              { bytesPerRow, rowsPerImage: chunk.height }, { width: chunk.width, height: chunk.height });
          } else {
            await copyChunkStaged(device, assertCurrent, stagingRing, retiredStaging, slot, data, {
              bytesPerRow, rows: chunk.height, width: chunk.width, texture, stagingCapacity: strip?.chunkBytes, origin,
              beforeSubmit: options.beforeSubmit,
            });
          }
          assertCurrent("ROI source region stream was superseded");
        }
      };
      if (store) {
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToTexture(
          { texture: store.texture, origin: { x: delivered.x, y: delivered.y } },
          { texture },
          { width: delivered.width, height: delivered.height },
        );
        if (options.beforeSubmit) await options.beforeSubmit();
        assertCurrent("Held source region was superseded before upload");
        device.queue.submit([encoder.finish()]);
      } else if (overlap) {
        const { previous, x, width } = overlap;
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToTexture(
          { texture: previous.texture, origin: { x: x - previous.region.x, y: delivered.y - previous.region.y } },
          { texture, origin: { x: x - delivered.x, y: 0 } },
          { width, height: delivered.height },
        );
        if (options.beforeSubmit) await options.beforeSubmit();
        assertCurrent("Overlapping source region was superseded before upload");
        device.queue.submit([encoder.finish()]);
      }
      // Every lane stops before the partial texture is released: a copy into
      // a destroyed texture must not be left in flight.
      await Promise.all(Array.from({ length: store || !missing.width ? 0 : ringSize }, (_, slot) => lane(slot).catch((error) => {
        failure ||= error;
      })));
      if (failure) throw failure;
      if (!strip) await releaseStaging(device, stagingRing, retiredStaging);
      assertCurrent("ROI source region was superseded before publication");
    } catch (error) {
      if (!strip) renderer.destroyAfterActiveRenders(() => texture.destroy());
      throw error;
    } finally {
      if (!strip) await releaseStaging(device, stagingRing, retiredStaging);
    }

    const byteSize = delivered.width * delivered.height * bytesPerPixel;
    const proxy = {
      texture, width: outputWidth, height: outputHeight, region: { ...delivered },
      textureWidth: delivered.width, textureHeight: delivered.height,
      sessionId, lane, longEdge, workingSpace, pixelFormat, geometrySignature,
      sourceIdentity, sourceEpoch, nativeFrameSize: metadata.nativeSize, identity: key, byteSize, streamed: true, regionTransport: true,
      bindGroups: new Map(),
    };
    if (options.transient) return proxy;
    renderer.proxies.set(key, proxy);
    renderer.sourceTransportMetrics = {
      route: "region", width: outputWidth, height: outputHeight, region: { ...delivered },
      chunkCount, rowsPerChunk, transferredBytes,
      largestResponseBytes: Math.min(renderer.maxSourceChunkBytes, rowBytes * rowsPerChunk),
      timeToFirstTileMs: firstTileMs, totalMs: performance.now() - startedAt,
    };
    renderer.recordAllocation("source-proxy", byteSize, {
      width: delivered.width, height: delivered.height, lane, longEdge, pixelFormat, region: true,
    });
    renderer.recordStage("proxy-request", {
      lane, longEdge, cacheHit: false, route: "region", chunkCount, region: { ...delivered },
      fromPanStore: Boolean(store), reusedSourcePixels: (overlap?.width || 0) * delivered.height,
      durationMs: renderer.sourceTransportMetrics.totalMs,
      timeToFirstTileMs: firstTileMs, bytes: transferredBytes,
    });
    renderer.trimProxyLevels(sessionId, lane);
    return proxy;
  }

  /** Fetch, validate, upload, and publish a proxy that already fits one response. */
  async function loadWholeFrame(renderer, {
    sessionId,
    lane,
    longEdge,
    geometrySignature,
    editRevision,
    sourceIdentity,
    key,
    signal,
    isCurrent,
    startedAt,
    hslFrameSource,
    bloomFrameSource,
    beforeSubmit,
  }) {
    const device = renderer.device;
    const bloom = bloomFrameSource ? "&" + new URLSearchParams({ bloom_frame_source: "true",
      ...(bloomFrameSource.controls ? { bloom_denoise_controls: JSON.stringify(bloomFrameSource.controls) } : {}) }) : "";
    const response = await fetch(
      `/api/session/${sessionId}/proxy/${lane}?long_edge=${Math.max(256, longEdge)}&format=rgba16f&edit_revision=${editRevision}`
        + `&geometry_signature=${encodeURIComponent(geometrySignature)}`
        + (sourceIdentity === "perspective-draft" ? "&perspective_draft_base=true" : "")
        + (hslFrameSource ? "&hsl_frame_source=true" : "") + bloom,
      { signal },
    );
    if (!response.ok) throw await sourceResponseError(response, response.status === 409
      ? "WebGPU geometry proxy is waiting for the committed edit" : "WebGPU proxy could not be loaded");
    const width = Number(response.headers.get("X-Image-Width"));
    const height = Number(response.headers.get("X-Image-Height"));
    const bytesPerRow = Number(response.headers.get("X-Bytes-Per-Row"));
    const workingSpace = response.headers.get("X-Working-Space") || "acescg";
    const pixelFormat = response.headers.get("X-Pixel-Format") || "rgba32float";
    const acceptedGeometry = response.headers.get("X-Geometry-Signature") || "{}";
    const data = await response.arrayBuffer();
    if (acceptedGeometry !== geometrySignature) {
      throw supersededError("Stale WebGPU geometry proxy rejected");
    }
    const current = transferIsCurrent(renderer, device, signal, isCurrent);
    if (!current()) throw supersededError("Source proxy was superseded");
    if (beforeSubmit) {
      await beforeSubmit();
      if (!current()) throw supersededError("Source proxy was superseded");
    }
    const texture = device.createTexture({
      size: { width, height },
      format: pixelFormat,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
    device.queue.writeTexture(
      { texture },
      data,
      { offset: 0, bytesPerRow, rowsPerImage: height },
      { width, height },
    );
    const byteSize = width * height * (pixelFormat === "rgba16float" ? 8 : 16);
    const proxy = {
      texture,
      width,
      height,
      sessionId,
      lane,
      longEdge,
      workingSpace,
      pixelFormat,
      geometrySignature,
      sourceIdentity,
      sourceEpoch: responseSourceEpoch(response),
      nativeFrameSize: nativeFrameSize(response),
      identity: key,
      byteSize,
      bindGroups: new Map(),
    };
    renderer.proxies.set(key, proxy);
    renderer.recordAllocation("source-proxy", byteSize, { width, height, lane, longEdge, pixelFormat });
    renderer.sourceTransportMetrics = {
      route: "whole-frame",
      width,
      height,
      chunkCount: 1,
      transferredBytes: data.byteLength,
      largestResponseBytes: data.byteLength,
      timeToFirstTileMs: performance.now() - startedAt,
      totalMs: performance.now() - startedAt,
    };
    renderer.recordStage("proxy-request", {
      lane,
      longEdge,
      cacheHit: false,
      route: "whole-frame",
      durationMs: performance.now() - startedAt,
      bytes: data.byteLength,
    });
    renderer.trimProxyLevels(sessionId, lane);
    return proxy;
  }

  /**
   * Coordinate proxy cache reuse, one in-flight request per identity, bounded
   * route selection, and advisory source-mip progress reporting.
   */
  async function loadProxy(renderer, {
    sessionId,
    lane,
    longEdge,
    geometrySignature = "{}",
    editRevision = 0,
    sourceIdentity = "source",
    options = {},
  }) {
    const region = options.region || null;
    const compact = options.hslFrameSource || options.bloomFrameSource;
    const beforeSubmit = options.beforeSubmit;
    const regionKey = region
      ? `:region:${region.x},${region.y},${region.width},${region.height}`
      : "";
    const frameKey = `${sessionId}:${lane}:${longEdge}:${geometrySignature}:${sourceIdentity}`;
    const suffix = options.hslFrameSource ? ":hsl-frame-source"
      : options.bloomFrameSource ? `:bloom-frame-source:${JSON.stringify(options.bloomFrameSource)}` : "";
    const key = `${frameKey}${regionKey}${suffix}`;
    if (renderer.proxies.has(key)) {
      renderer.recordStage("proxy-request", { lane, longEdge, cacheHit: true });
      return renderer.proxies.get(key);
    }
    // Clarity can change the required halo without changing the source pixels.
    // A resident region that contains the request is already complete evidence;
    // keep its original coordinates so the tile encoder samples it correctly.
    if (region) {
      const resident = [...renderer.proxies.values()].filter((proxy) => {
        const loaded = proxy.region;
        return loaded && proxy.regionTransport && !proxy.identity?.includes(":analysis:")
          && proxy.sessionId === sessionId && proxy.lane === lane
          && proxy.longEdge === longEdge && proxy.geometrySignature === geometrySignature
          && proxy.sourceIdentity === sourceIdentity
          // A luma feather downsamples from the region's origin, so a stand-in
          // must start on the requested cells.
          && loaded.x % (region.alignment || 1) === 0 && loaded.y % (region.alignment || 1) === 0
          && loaded.x <= region.x && loaded.y <= region.y
          && loaded.x + loaded.width >= region.x + region.width
          && loaded.y + loaded.height >= region.y + region.height;
      }).sort((a, b) => a.byteSize - b.byteSize)[0];
      if (resident) {
        renderer.recordStage("proxy-request", { lane, longEdge, cacheHit: true, route: "region", contained: true });
        return renderer.proxies.get(resident.identity);
      }
    }
    // A delivery upload must not join a flight that lacks its permit or can
    // outlive its job. A fully resident texture can still be reused above.
    const requestKey = options.backgroundUnderlayer || options.scopeRequest || beforeSubmit ? Symbol(key)
      : `${key}:${editRevision}:${Boolean(options.regionOnly)}:${Boolean(options.requireRegion)}`;
    const signal = options.signal || renderer.sourceAbortSignal();
    const isCurrent = typeof options.isCurrent === "function" ? options.isCurrent : null;
    if (signal?.aborted || isCurrent?.() === false) throw supersededError("Source request was superseded before transfer");
    const current = renderer.proxyInflight.get(requestKey);
    // The key describes the pixels, not the render that owns the transfer.
    // A new render can request identical pixels before the aborted owner has
    // unwound its reader and staging fence. It must not inherit that abort.
    if (current && !current.signal?.aborted && current.isCurrent?.() !== false) return current.pending;
    let refusals = options.backgroundUnderlayer ? new Map() : capacityRefusalsByRenderer.get(renderer);
    if (!refusals) capacityRefusalsByRenderer.set(renderer, refusals = new Map());
    const pending = (async () => {
      const startedAt = performance.now();
      if (region) {
        try {
          const regional = await withCapacityBackoff(refusals, `${key}:${editRevision}`, () => renderer.loadProxyRegion(
            sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity, key, region,
            { signal, isCurrent, requireRegion: options.requireRegion, reuseRegionOverlap: options.reuseRegionOverlap,
              displayWindow: options.displayWindow },
          ));
          if (regional) return regional;
        } catch (error) {
          if (!options.regionOnly || error?.status !== 507) throw error;
        }
      }
      if (options.regionOnly || options.requireRegion) return null;
      return withCapacityBackoff(refusals, `${compact ? key : frameKey}:${editRevision}`, async () => {
        if (!compact && longEdge * longEdge * 8 > renderer.maxSourceChunkBytes) {
          if (sourceIdentity === "perspective-draft" || renderer.sourceTransportMode !== "strips") {
            const streaming = await renderer.loadProxyStreaming(
              sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity, key,
              {
                signal,
                isCurrent,
                endpoint: renderer.sourceTransportMode === "single" ? "single" : "stream",
              },
            );
            if (streaming) return streaming;
          }
          if (sourceIdentity === "perspective-draft") throw new Error("Perspective draft source transfer unavailable");
          const streamed = await renderer.loadProxyStreamed(
            sessionId, lane, longEdge, geometrySignature, editRevision, sourceIdentity, key,
            { signal, isCurrent },
          );
          if (streamed) return streamed;
        }
        return loadWholeFrame(renderer, {
          sessionId,
          lane,
          longEdge,
          geometrySignature,
          editRevision,
          sourceIdentity,
          key,
          signal,
          isCurrent,
          startedAt,
          hslFrameSource: options.hslFrameSource,
          bloomFrameSource: options.bloomFrameSource,
          beforeSubmit,
        });
      });
    })();
    const flight = { pending, signal, isCurrent };
    renderer.proxyInflight.set(requestKey, flight);
    let progressTimer = null;
    let finished = false;
    if (typeof options.onProgress === "function") {
      const poll = async () => {
        if (finished || signal.aborted) return;
        try {
          const response = await fetch(`/api/session/${sessionId}/source-mip-progress`, { signal });
          if (response.ok) {
            const payload = await response.json();
            const build = payload.active_builds?.find((item) => item.long_edge === longEdge);
            if (build && !finished && (!isCurrent || isCurrent())) {
              options.onProgress({ state: "building", ...build });
            }
          }
        } catch (_) {
          // Progress is advisory; the source request owns error reporting.
        }
        if (!finished) progressTimer = setTimeout(poll, 120);
      };
      progressTimer = setTimeout(poll, 120);
    }
    try {
      return await pending;
    } finally {
      finished = true;
      if (progressTimer !== null) clearTimeout(progressTimer);
      options.onProgress?.({ state: "done", long_edge: longEdge });
      if (renderer.proxyInflight.get(requestKey) === flight) renderer.proxyInflight.delete(requestKey);
    }
  }

  /** Retain native source textures and the currently displayed Fit level.
   * The backend supplies the same filtered pixels as a whole-source reload.
   * Derived render caches are reset, and a refusal uses the ordinary loader.
   */
  async function refreshRepairs(renderer, {sessionId, editRevision, sourceEpoch, sourceSize, geometry, records, fitSource, isCurrent}) {
    const [width, height] = sourceSize;
    const crop = geometry.crop;
    const untransformed = !geometry.rotation && !geometry.flip_horizontal && !geometry.flip_vertical
      && !geometry.straighten_angle && !geometry.perspective_horizontal && !geometry.perspective_vertical
      && !geometry.perspective_rotate && crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;
    const retained = new Map();
    if (untransformed) for (const [key, proxy] of renderer.proxies) {
      const native = proxy.width === width && proxy.height === height
        && proxy.longEdge >= Math.max(width, height);
      const visibleFit = fitSource && !proxy.region && proxy.longEdge < Math.max(width, height)
        && proxy.longEdge === fitSource.processedLongEdge && proxy.lane === fitSource.lane
        && proxy.geometrySignature === fitSource.geometrySignature;
      if (proxy.sessionId === sessionId && (!proxy.region || proxy.regionTransport)
          && ["source", "generated-sdr", "authored-sdr"].includes(proxy.sourceIdentity)
          && (native || visibleFit) && ["rgba16float", "rgba32float"].includes(proxy.pixelFormat)) {
        retained.set(key, proxy);
        renderer.proxies.delete(key);
      }
    }
    renderer.resetSession(sessionId);
    if (!retained.size) {
      renderer.recordStage("repair-source-refresh", {textures:0, reason:"native-source-not-resident"});
      return false;
    }
    // Detaching from the tracked cache unregisters its bytes. Keep those
    // live textures charged while awaiting replacement pixels.
    const held = new Map([...retained.values()].map(proxy => [proxy.texture, proxy.byteSize || 0]));
    let reservation = renderer.gpuAllocator?.reserve({kind:"repair-source-refresh",
      bytes:[...held.values()].reduce((sum, bytes) => sum+bytes, 0)});
    const generation = renderer.resourceGeneration;
    const current = () => isCurrent() && renderer.resourceGeneration === generation;
    const signal = renderer.sourceAbortSignal();
    const rectangles = [...new Map(records.filter(r => r.enabled).map(r =>
      [r.recipe.search_rect.join(","), r.recipe.search_rect])).values()];
    const refreshed = new Set();
    let transferredBytes = 0, fitTextures = 0;
    try {
      if (!Number.isInteger(sourceEpoch)) throw new Error("Repair source epoch is unavailable");
      for (const proxy of retained.values()) {
        if (refreshed.has(proxy.texture)) continue;
        const region = proxy.region || {x:0, y:0, width:proxy.width, height:proxy.height};
        const reduced = proxy.width !== width || proxy.height !== height;
        const sx = width / proxy.width, sy = height / proxy.height;
        const block = Math.ceil(Math.max(sx, sy));
        for (const rectangle of rectangles) {
          const [l, t, r, b] = rectangle;
          // Cover the Lanczos taps and neighbouring range-clamp blocks used
          // by the backend's Fit resize, including pixels outside the brush.
          const mx = reduced ? Math.max(3 * sx, 2 * block) : 0;
          const my = reduced ? Math.max(3 * sy, 2 * block) : 0;
          const left = Math.max(Math.floor((l-mx)/sx), region.x);
          const top = Math.max(Math.floor((t-my)/sy), region.y);
          const right = Math.min(Math.ceil((r+mx)/sx), region.x+region.width);
          const bottom = Math.min(Math.ceil((b+my)/sy), region.y+region.height);
          if (left >= right || top >= bottom) continue;
          const query = new URLSearchParams({long_edge: proxy.longEdge, format: proxy.pixelFormat === "rgba16float" ? "rgba16f" : "rgba32f",
            edit_revision: editRevision, geometry_signature: proxy.geometrySignature,
            x: left, y: top, width: right-left, height: bottom-top, halo: 0});
          query.set("source_epoch", sourceEpoch);
          const response = await fetch(`/api/session/${sessionId}/source-tile/${proxy.lane}?${query}`, {signal});
          if (!response.ok) throw new Error("Repair texture refresh refused");
          const data = await response.arrayBuffer();
          const headers = response.headers;
          if (!current() || responseSourceEpoch(response) !== sourceEpoch
              || headers.get("X-Geometry-Signature") !== proxy.geometrySignature
              || Number(headers.get("X-Edit-Revision")) !== editRevision
              || headers.get("X-Pixel-Format") !== proxy.pixelFormat
              || (proxy.workingSpace && headers.get("X-Working-Space") !== proxy.workingSpace)
              || Number(headers.get("X-Tile-X")) !== left || Number(headers.get("X-Tile-Y")) !== top
              || Number(headers.get("X-Tile-Width")) !== right-left || Number(headers.get("X-Tile-Height")) !== bottom-top
              || Number(headers.get("X-Output-Width")) !== proxy.width || Number(headers.get("X-Output-Height")) !== proxy.height) {
            throw supersededError("Repair texture refresh superseded");
          }
          const bytesPerRow = Number(headers.get("X-Bytes-Per-Row"));
          if (data.byteLength !== bytesPerRow * (bottom-top)) throw new Error("Incomplete repair texture data");
          renderer.device.queue.writeTexture({texture: proxy.texture, origin: {x:left-region.x, y:top-region.y}}, data,
            {bytesPerRow, rowsPerImage: bottom-top}, {width:right-left, height:bottom-top});
          transferredBytes += data.byteLength;
        }
        refreshed.add(proxy.texture);
        if (reduced) fitTextures += 1;
      }
      if (!current()) throw supersededError("Repair texture refresh superseded");
      // Re-register synchronously, without double charging the reservation.
      if (reservation) renderer.gpuAllocator.releaseReservation(reservation);
      reservation = null;
      for (const [key, proxy] of retained) {
        // A foreground request may already have loaded the new source.
        if (renderer.proxies.has(key)) continue;
        proxy.sourceEpoch = sourceEpoch;
        renderer.proxies.set(key, proxy);
      }
      renderer.recordStage("repair-source-refresh", {bytes: transferredBytes, textures: refreshed.size, fitTextures});
      return true;
    } catch (error) {
      renderer.recordStage("repair-source-refresh", {textures:0, reason:error.message});
      return false;
    } finally {
      if (reservation) renderer.gpuAllocator.releaseReservation(reservation);
      const live = new Set([...renderer.proxies.values()].map(p => p.texture));
      for (const texture of new Set([...retained.values()].map(p => p.texture))) {
        if (!live.has(texture)) renderer.destroyAfterActiveRenders(() => texture.destroy());
      }
    }
  }


  const HDRSourceTransport = Object.freeze({
    refreshRepairs,
    UPLOAD_RING_SIZE,
    supersededError,
    sourceResponseError,
    withCapacityBackoff,
    withRendererCapacityBackoff,
    clearCapacityRefusals,
    readChunk,
    SOURCE_TILE_REQUEST_EDGE,
    releaseStaging,
    setMode,
    loadStreaming,
    loadStrips,
    loadRegion,
    panStoreKey,
    loadPanStore,
    loadWholeFrame,
    loadProxy,
  });

  if (typeof window !== "undefined") window.HDRSourceTransport = HDRSourceTransport;
  if (typeof module !== "undefined" && module.exports) module.exports = { HDRSourceTransport };
})();
