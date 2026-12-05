"""Instrument only the unpackaged Electron test backend, never the shipped app."""
import os

if os.environ.get("HDR_FINISHER_TEST_CAPTURE_DIR"):
    from capture import install

    install()

if os.environ.get("HDR_FINISHER_TEST_MODE") == "1" and os.environ.get("HDR_FINISHER_TEST_DELIVERY_BOUNDARIES"):
    from boundaries import install

    install(os.environ["HDR_FINISHER_TEST_DELIVERY_BOUNDARIES"])
