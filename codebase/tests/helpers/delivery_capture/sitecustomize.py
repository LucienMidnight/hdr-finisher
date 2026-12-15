"""Instrument only the unpackaged Electron test backend, never the shipped app."""
import os
import sys


def install_delivery_instrumentation():
    if os.environ.get("HDR_FINISHER_TEST_MODE") != "1":
        return
    if root := os.environ.get("HDR_FINISHER_TEST_GRAIN_BATCH"):
        from grain_batch import install
        install(root)
    if os.environ.get("HDR_FINISHER_TEST_SPLIT_REFERENCE") == "1":
        from hdr_finisher import denoise_quality

        denoise_quality.PREPARED_GRAIN = False
    if os.environ.get("HDR_FINISHER_TEST_CAPTURE_DIR"):
        from capture import install

        install()

    if receipt := os.environ.get("HDR_FINISHER_TEST_DELIVERY_BOUNDARIES"):
        from boundaries import install

        install(receipt)


# The sidecar calls the hook after its monitored app imports. Only the isolated
# batch worker also needs it. Other inherited children (including the fidelity
# verifier) must not preload the backend or patch exporters on interpreter boot.
if any(first == "-m" and second == "hdr_finisher.batch_export_worker"
       for first, second in zip(sys.orig_argv, sys.orig_argv[1:])):
    install_delivery_instrumentation()
