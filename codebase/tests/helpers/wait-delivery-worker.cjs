"use strict";

const assert = require("node:assert/strict");

// The hidden window's URL can be visible before it has loaded the finishing
// script or sent the first queue poll. Wait on the worker's actual heartbeat.
module.exports = async function waitDeliveryWorker(page) {
  let hidden;
  for (let i = 0; i < 200 && !hidden; i++) {
    hidden = page.context().pages().find(item => item.url().includes("/static/gpu-delivery.html"));
    if (!hidden) await page.waitForTimeout(50);
  }
  assert.ok(hidden, "Hidden delivery renderer did not start");
  await hidden.waitForResponse(response => response.url().endsWith("/api/delivery/gpu/next") && response.ok(),
    {timeout: 30_000});
  return hidden;
};
