"""Reproduce the separately marked post-inspection rope-mask check."""
from argparse import Namespace
import json

from masks import create
from run import run
from source import HERE, OUTPUT, MODELS


def follow_up():
    cases = HERE/"cases.json"
    scratch = OUTPUT/"_scratch"
    rows = [r for r in json.loads(cases.read_text(encoding="utf-8"))["cases"] if r.get("post_inspection")]
    ids = {r["id"] for r in rows}
    name = "timings-wire-aligned.json"
    create(rows, scratch, OUTPUT, MODELS, extend=True)
    run(Namespace(cases=cases, scratch=scratch, output=OUTPUT, models=MODELS, case=list(ids),
                  method=None, threads=2, no_images=False, results_name=name))
    original = OUTPUT/"timings.json"
    combined = json.loads(original.read_text(encoding="utf-8"))
    new = json.loads((OUTPUT/name).read_text(encoding="utf-8"))
    combined["post_inspection"] = {k: new[k] for k in
                                  ("case_file_sha256","locked_masks_sha256","lama_load_and_verify")}
    combined["records"] = [r for r in combined["records"] if r["case"] not in ids] + new["records"]
    original.write_text(json.dumps(combined,indent=2),encoding="utf-8")


if __name__ == "__main__":
    follow_up()
