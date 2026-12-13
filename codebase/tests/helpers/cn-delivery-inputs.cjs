const assert = require("node:assert/strict");

function verifyCnDeliveryInputs(renderer, on, off) {
  assert.ok(off, "Color Splotches needs a zero-strength control");
  for (const [key, rendition] of [["hdr_f16", "HDR"], ["sdr_jpeg", "SDR"]]) {
    assert.ok(on[key] && off[key], `Missing ${rendition} encoder input for ${renderer}`);
    assert.notEqual(on[key], off[key], `Color Splotches ignored in ${renderer} ${rendition} delivery`);
  }
}

module.exports = {verifyCnDeliveryInputs};
