(function statusManagerModule(global) {
  "use strict";

  const SUCCESS_TIMEOUT_MS = 4000;
  const PROGRESS_DELAY_MS = 1000;
  const SEVERITIES = new Set(["info", "progress", "success", "error", "attention"]);
  const SEVERITY_RANK = { error: 0, attention: 1, progress: 2, success: 3, info: 4 };
  const actionsFor = (entry) => entry.actions || (entry.action ? [entry.action] : []);
  const sameActions = (a, b) => a.length === b.length && a.every((action, index) =>
    ["id", "label", "icon"].every((key) => action[key] === b[index][key]));

  function create(container, { successTimeoutMs = SUCCESS_TIMEOUT_MS, focusFallback = null, emptyMessage = null } = {}) {
    if (!container) throw new Error("A status entry container is required.");
    const entries = new Map();
    let emptyNode = null;
    let overflowNode = null;
    let sequence = 0;

    const syncVisibleEntry = () => {
      const [winner, ...folded] = [...entries.values()].sort((a, b) =>
        SEVERITY_RANK[a.entry.severity] - SEVERITY_RANK[b.entry.severity]
        || (a.entry.severity === "progress" && ((b.entry.id === "batch-export") - (a.entry.id === "batch-export")))
        || b.sequence - a.sequence);
      folded.forEach(({ node }) => { if (!node.hidden) node.hidden = true; });
      if (winner?.node.hidden) winner.node.hidden = false;
      if (!folded.length) {
        overflowNode?.remove();
        overflowNode = null;
        return;
      }
      if (!overflowNode) {
        overflowNode = document.createElement("span");
        overflowNode.className = "status-entry-overflow";
        overflowNode.dataset.statusId = "overflow";
        overflowNode.tabIndex = 0;
        container.append(overflowNode);
      }
      const count = `+${folded.length}`;
      if (overflowNode.textContent !== count) overflowNode.textContent = count;
      const summary = folded.map((record) => record.entry.message).join(" · ");
      if (overflowNode.dataset.tip !== summary) {
        overflowNode.dataset.tip = summary;
        overflowNode.setAttribute("aria-label", `${folded.length} more activities: ${summary}`);
      }
    };

    const syncEmptyState = () => {
      if (!emptyMessage || entries.size) {
        emptyNode?.remove();
        emptyNode = null;
        return;
      }
      if (emptyNode) return;
      emptyNode = document.createElement("section");
      emptyNode.className = "status-entry status-info";
      emptyNode.dataset.statusId = "application";
      emptyNode.setAttribute("role", "status");
      const copy = document.createElement("span");
      copy.className = "status-entry-copy";
      copy.textContent = emptyMessage;
      emptyNode.append(copy);
      container.append(emptyNode);
    };

    const clearTimer = (record) => {
      if (!record?.timer) return;
      global.clearTimeout(record.timer);
      record.timer = 0;
    };

    const remainingTime = (record) => Math.max(0, record.deadline - performance.now());

    const scheduleDismiss = (record, delay = successTimeoutMs) => {
      clearTimer(record);
      record.remaining = delay;
      record.deadline = performance.now() + delay;
      record.timer = global.setTimeout(() => clear(record.entry.id), delay);
    };

    const pauseDismiss = (record) => {
      if (record.entry.severity !== "success" || !record.timer) return;
      record.remaining = remainingTime(record);
      clearTimer(record);
    };

    const resumeDismiss = (record) => {
      if (record.entry.severity !== "success" || record.timer) return;
      scheduleDismiss(record, Math.max(1, record.remaining || successTimeoutMs));
    };

    function syncProgress(record) {
      global.clearTimeout(record.progressTimer);
      const { entry, node } = record;
      const remaining = entry.severity === "progress" && !entry.showProgressImmediately
        ? PROGRESS_DELAY_MS - (performance.now() - record.startedAt) : 0;
      if (entry.progress == null || remaining > 0) {
        record.progressNode?.remove();
        record.progressNode = null;
        if (entry.progress != null && remaining > 0) {
          record.progressTimer = global.setTimeout(() => syncProgress(record), remaining);
        }
        return;
      }
      if (!record.progressNode) {
        const progress = record.progressNode = document.createElement("progress");
        if (entry.progressId) progress.id = entry.progressId;
        progress.className = "status-entry-progress";
        progress.max = 100;
        node.insertBefore(progress, record.controls);
      }
      const progress = record.progressNode;
      const label = entry.progressLabel || entry.message || "Progress";
      if (progress.getAttribute("aria-label") !== label) progress.setAttribute("aria-label", label);
      if (Number.isFinite(Number(entry.progress))) {
        const value = Math.max(0, Math.min(100, Number(entry.progress)));
        if (!progress.hasAttribute("value") || progress.value !== value) progress.value = value;
      } else progress.removeAttribute("value");
    }

    function clear(id, { restoreFocus = false, syncEmpty = true } = {}) {
      const record = entries.get(id);
      if (!record) return false;
      const ownedFocus = record.node.contains(document.activeElement);
      clearTimer(record);
      global.clearTimeout(record.progressTimer);
      record.node.remove();
      entries.delete(id);
      if (restoreFocus && ownedFocus) {
        const target = typeof focusFallback === "function" ? focusFallback() : focusFallback;
        (target || document.querySelector("#project-open, #file-open, button, [tabindex='0']"))?.focus?.();
      }
      if (syncEmpty) {
        syncEmptyState();
        syncVisibleEntry();
      }
      return true;
    }

    function post(entry) {
      if (!entry?.id) throw new Error("Status entries need an id/channel.");
      const severity = SEVERITIES.has(entry.severity) ? entry.severity : "info";
      const normalized = { ...entry, id: String(entry.id), severity, message: String(entry.message || "") };
      const previous = entries.get(normalized.id);
      const continuing = severity === "progress" && previous?.entry.severity === "progress";
      const startedAt = Number.isFinite(normalized.progressStartedAt) ? normalized.progressStartedAt
        : continuing ? previous.startedAt : performance.now();
      const displayCopy = global.HDRShortcuts?.text(normalized.message) ?? normalized.message;
      if (continuing && ["nodeId", "copyId", "progressId", "dismissible"].every((key) => previous.entry[key] === normalized[key])
        && sameActions(actionsFor(previous.entry), actionsFor(normalized))) {
        previous.entry = normalized;
        previous.sequence = ++sequence;
        previous.startedAt = startedAt;
        if (previous.copy.textContent !== displayCopy) previous.copy.textContent = displayCopy;
        if (previous.copy.dataset.nativeTooltip !== normalized.message) previous.copy.dataset.nativeTooltip = normalized.message;
        syncProgress(previous);
        syncVisibleEntry();
        return previous.node;
      }
      const focusedAction = previous?.node.contains(document.activeElement) ? document.activeElement.dataset.statusAction : null;
      clear(normalized.id, { syncEmpty: false });
      emptyNode?.remove();
      emptyNode = null;

      const node = document.createElement("section");
      if (normalized.nodeId) node.id = normalized.nodeId;
      node.className = `status-entry status-${severity}`;
      node.hidden = true;
      node.dataset.statusId = normalized.id;
      node.setAttribute("role", severity === "error" ? "alert" : "status");
      if (severity === "success") node.tabIndex = 0;

      const copy = document.createElement("span");
      if (normalized.copyId) copy.id = normalized.copyId;
      copy.className = "status-entry-copy";
      copy.textContent = displayCopy;
      copy.dataset.nativeTooltip = normalized.message;
      node.append(copy);

      const actions = actionsFor(normalized);
      let controls = null;
      if (actions.length || severity === "error" || normalized.dismissible) {
        controls = document.createElement("span");
        controls.className = "status-entry-actions";
        actions.forEach((action, index) => {
          const button = document.createElement("button");
          if (action.id) button.id = action.id;
          button.type = "button";
          button.dataset.statusAction = String(index);
          button.className = "button-secondary";
          button.setAttribute("aria-label", action.label);
          if (action.icon) {
            button.className = "button-secondary tooltip-trigger status-entry-icon";
            button.dataset.tooltip = action.label;
            button.dataset.icon = action.icon;
          } else button.textContent = action.label;
          button.addEventListener("click", () => actionsFor(record.entry)[index]?.run?.());
          controls.append(button);
        });
        if (severity === "error" || normalized.dismissible) {
          const dismiss = document.createElement("button");
          dismiss.type = "button";
          dismiss.className = "text-button status-entry-dismiss";
          dismiss.setAttribute("aria-label", `Dismiss ${normalized.message}`);
          dismiss.textContent = "Dismiss";
          dismiss.addEventListener("click", () => clear(normalized.id, { restoreFocus: true }));
          controls.append(dismiss);
        }
        node.append(controls);
      }

      const record = { entry: normalized, node, copy, controls, startedAt, timer: 0, remaining: successTimeoutMs, deadline: 0, sequence: ++sequence };
      entries.set(normalized.id, record);
      syncProgress(record);
      container.append(node);
      syncVisibleEntry();
      if (focusedAction != null) node.querySelector(`[data-status-action="${focusedAction}"]`)?.focus({ preventScroll: true });
      node.addEventListener("mouseenter", () => pauseDismiss(record));
      node.addEventListener("mouseleave", () => resumeDismiss(record));
      node.addEventListener("focusin", () => pauseDismiss(record));
      node.addEventListener("focusout", (event) => {
        if (!node.contains(event.relatedTarget)) resumeDismiss(record);
      });
      if (severity === "success" && normalized.persistent !== true) scheduleDismiss(record);
      return node;
    }

    function update(id, patch) {
      const current = entries.get(String(id));
      return post({ ...(current?.entry || { id }), ...patch, id });
    }

    function get(id) {
      return entries.get(String(id))?.entry || null;
    }

    syncEmptyState();
    return { post, update, clear, get };
  }

  global.HDRStatusManager = Object.freeze({ create, SUCCESS_TIMEOUT_MS });
  const container = document.getElementById("application-status-entries");
  if (container) {
    global.HDRStatus = create(container, {
      focusFallback: () => document.getElementById("project-open") || document.getElementById("file-open"),
      emptyMessage: "Ready",
    });
  }
})(window);
