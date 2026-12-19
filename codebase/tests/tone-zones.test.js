const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { parameters } = require("../frontend/tone-engine.js");
const { pythonExecutable } = require("../tools/lib/platform.cjs");

test("CPU and GPU parameter-only interval bounds agree across lanes, endpoints and extreme ranges", () => {
  const cases = [
    {}, { whites: 100 }, { whites: -100 }, { blacks: 100 },
    { shadows: 100 }, { shadows: 60, midtones: -40, highlights: 50 },
    { shadows: 100, midtones: -100, highlights: 100, blacks: 100, whites: -100 },
    { shadows: 100, midtones: -100, shadows_center: -12, midtones_center: 12, shadows_width: .5, midtones_width: 24 },
  ];
  const script = `import json,sys
from hdr_finisher.models import HDRAdjustments,SDRAdjustments
from hdr_finisher.tone import parameters
cases=json.loads(sys.argv[1]);result=[]
for hdr,cls in [(True,HDRAdjustments),(False,SDRAdjustments)]:
  for case in cases:
   branch=cls(**case);result.append(dict(branch=branch.model_dump(),hdr=hdr,expected=parameters(branch,hdr)))
print(json.dumps(result))`;
  const root = path.join(__dirname, "..");
  const results = JSON.parse(execFileSync(pythonExecutable(), ["-c", script, JSON.stringify(cases)], {
    cwd: root, env: { ...process.env, PYTHONPATH: path.join(root, "backend") }, encoding: "utf8",
  }));
  for (const { branch, hdr, expected } of results) {
    parameters(branch, hdr).forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 1e-12, JSON.stringify({ hdr, index, value, expected })));
  }
});

test("Whites alone retains the specified endpoint gains without limiting", () => {
  for (const hdr of [true, false]) {
    assert.equal(parameters({ whites: -100 }, hdr)[3], 1);
    assert.equal(parameters({ whites: 100 }, hdr)[3], 1);
  }
});

test("Preview influence matches the rendered change in stops across each default range", () => {
  const tone = require("../frontend/tone-engine.js");
  const preview = require("../frontend/tone-preview-model.js");
  const script = `import json, numpy as np
from hdr_finisher.models import HDRAdjustments, SDRAdjustments
from hdr_finisher.tone import apply_tone, reference_grey
samples = []
for hdr, cls in [(True, HDRAdjustments), (False, SDRAdjustments)]:
    # Above the additive black toe the guide describes a pure exposure gain.
    values = reference_grey(hdr) * np.exp2(np.linspace(-3, 9, 97, dtype=np.float32))
    pixels = np.repeat(values[None, :, None], 3, axis=-1)
    for zone in ("blacks", "shadows", "midtones", "highlights", "whites"):
        branch = cls(**{zone: 50})
        rendered = apply_tone(pixels, branch, hdr)
        samples.append([hdr, zone, values.tolist(), np.log2(rendered[0,:,0] / values).tolist()])
print(json.dumps(samples))`;
  const root = path.join(__dirname, "..");
  const samples = JSON.parse(execFileSync(pythonExecutable(), ["-c", script], {
    cwd: root, env: { ...process.env, PYTHONPATH: path.join(root, "backend") }, encoding: "utf8",
  }));
  for (const [hdr, zone, values, shifts] of samples) {
    const branch = { [zone]: 50 };
    const strength = { blacks: .6, shadows: .65, midtones: .6, highlights: hdr ? .6 : .525, whites: .5 }[zone];
    values.forEach((value, index) => {
      const { weight } = preview.influence(branch, hdr, zone, value, tone);
      assert.ok(Math.abs(weight * strength - shifts[index]) < 1e-6, JSON.stringify({ hdr, zone, value, weight, ev: shifts[index] }));
    });
  }
});
