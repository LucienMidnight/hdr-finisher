const assert = require("node:assert/strict");

function verifyCnDeliveryInputs(renderer, on, off) {
  assert.ok(off, "CN on must be paired with a stock delivery");
  for (const [key, rendition] of [["hdr_f16", "HDR"], ["sdr_jpeg", "SDR"]]) {
    assert.ok(on[key] && off[key], `Missing ${rendition} encoder input for ${renderer}`);
    assert.notEqual(on[key], off[key], `CN ignored in ${renderer} ${rendition} delivery`);
  }
}

module.exports = {verifyCnDeliveryInputs};
