const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../frontend/status-manager.js"), "utf8");

function fixture() {
  class Element {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
      this.attributes = new Map();
      this.title = this.textContent = "";
      this.hidden = false;
    }
    insertBefore(node, before) {
      this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, node);
      node.parent = this;
    }
    append(node) { this.insertBefore(node, null); }
    remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key); }
    hasAttribute(key) { return this.attributes.has(key); }
    removeAttribute(key) { this.attributes.delete(key); }
    contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
    set value(value) { this.setAttribute("value", value); }
    get value() { return this.getAttribute("value"); }
    addEventListener(type, run) { this[type] = run; }
  }
  let now = 0, next = 0;
  const timers = new Map();
  const window = {
    setTimeout(run, delay) { timers.set(++next, { at: now + delay, run }); return next; },
    clearTimeout(id) { timers.delete(id); },
  };
  const document = { getElementById: () => null, createElement: (tag) => new Element(tag) };
  vm.runInNewContext(script, { window, document, performance: { now: () => now } });
  const host = new Element("div");
  const bar = window.HDRStatusManager.create(host, { emptyMessage: "Ready" });
  const visible = () => host.children.filter((node) => node.tagName === "section" && !node.hidden);
  const current = () => visible()[0]?.dataset.statusId;
  const marker = () => host.children.find(({ dataset }) => dataset.statusId === "overflow");
  const tick = (ms) => {
    now += ms;
    for (const [id, timer] of timers) if (timer.at <= now) {
      timers.delete(id);
      timer.run();
    }
  };
  return { bar, visible, current, marker, tick };
}

test("one activity wins at any width and the marker counts and names the others", () => {
  const { bar, visible, current, marker, tick } = fixture();
  assert.equal(current(), "application");
  bar.post({ id: "save", severity: "progress", message: "Saving", progress: 50 });
  bar.post({ id: "batch-export", severity: "progress", message: "Exporting" });
  bar.update("save", { progress: 70 });
  assert.equal(current(), "batch-export");
  bar.post({ id: "attention", severity: "attention", message: "Review" });
  assert.equal(current(), "attention");
  const error = bar.post({ id: "error", severity: "error", message: "Failure" });
  tick(10000);
  assert.equal(visible().length, 1);
  assert.equal(current(), "error");
  assert.equal(error.getAttribute("role"), "alert");
  assert.equal(marker().textContent, "+3");
  assert.match(marker().dataset.tip, /Review.*Exporting.*Saving/);
  error.children.at(-1).children.at(-1).click();
  assert.equal(current(), "attention");
  for (const id of ["attention", "batch-export", "save"]) bar.clear(id);
  assert.equal(marker(), undefined);
  assert.equal(current(), "application");
});

test("a quick job never shows a bar and updates don't restart a long job's delay", () => {
  const { bar, tick } = fixture();
  const progress = (node) => node.children.find((child) => child.tagName === "progress");
  const quick = bar.post({ id: "quick", severity: "progress", message: "Saving", progress: "indeterminate" });
  tick(500);
  assert.equal(progress(quick), undefined);
  bar.clear("quick");
  const long = bar.post({ id: "long", severity: "progress", message: "Exporting", progress: "indeterminate" });
  tick(999);
  assert.equal(progress(long), undefined);
  assert.equal(bar.update("long", { progress: 60, progressLabel: "Export progress" }), long);
  tick(1);
  assert.equal(progress(quick), undefined);
  assert.equal(progress(long).value, 60);
  assert.equal(progress(long).getAttribute("aria-label"), "Export progress");
  const known = bar.post({ id: "known", severity: "progress", message: "Batch export", progress: 0, showProgressImmediately: true });
  assert.equal(progress(known).value, 0);
  const mask = bar.post({ id: "mask", severity: "progress", progress: "indeterminate", progressStartedAt: 1100 });
  tick(599);
  assert.equal(progress(mask), undefined);
  tick(1);
  assert.equal(progress(mask).tagName, "progress", "late notices still count the time already spent working");
});
