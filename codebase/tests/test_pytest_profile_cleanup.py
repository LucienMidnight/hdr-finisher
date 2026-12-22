"""Exercise pytest shutdown itself, including Windows' open-file restriction."""
import pytest
import os
from pathlib import Path
import shutil
import subprocess
import sys


@pytest.mark.slow
def test_process_cached_cache_ledger_does_not_break_profile_cleanup(tmp_path):
    codebase = Path(__file__).resolve().parents[1]
    tests = tmp_path / "tests"
    tests.mkdir()
    (tests / "conftest.py").write_bytes((codebase / "tests/conftest.py").read_bytes())
    marker = tmp_path / "profile.txt"
    (tests / "test_ledger.py").write_text(
        "from pathlib import Path\n"
        "from hdr_finisher.config import APP_DATA_DIR\n"
        "from hdr_finisher.library_cache import LibraryCache\n"
        "def test_open_ledger():\n"
        "    import os\n"
        "    from conftest import _parallel_worker_count\n"
        "    from hdr_finisher.config import EXPORTS_DIR\n"
        "    gib = 1024**3\n"
        "    assert _parallel_worker_count(12, 64*gib, 48*gib) == 4\n"
        "    assert _parallel_worker_count(6, 8*gib, 8*gib) == 2\n"
        "    assert _parallel_worker_count(6, 8*gib, 3*gib) == 1\n"
        "    assert _parallel_worker_count(6, None, None) == 1\n"
        "    assert _parallel_worker_count(1, 64*gib, 48*gib) == 1\n"
        "    assert EXPORTS_DIR.parent == APP_DATA_DIR.parent\n"
        "    for key in ('HDR_FINISHER_PROOF_ROOT',):\n"
        "        assert Path(os.environ[key]).parent == APP_DATA_DIR.parent\n"
        "    from hdr_finisher import gpu_delivery\n"
        "    spool = Path(gpu_delivery.tempfile.mkdtemp(prefix='hdr-gpu-delivery-'))\n"
        "    assert spool.parent == APP_DATA_DIR.parent / 'gpu-spools'\n"
        "    LibraryCache(APP_DATA_DIR).usage()\n"
        f"    Path({str(marker)!r}).write_text(str(APP_DATA_DIR.parent))\n",
        encoding="utf-8",
    )
    result = subprocess.run(
        [sys.executable, "-m", "pytest", "tests", "-q"], cwd=tmp_path,
        env={**os.environ, "PYTHONPATH": str(codebase / "backend")},
        capture_output=True, text=True, timeout=45,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert marker.exists()
    assert not Path(marker.read_text()).exists()


@pytest.mark.serial
def test_portable_runner_obeys_memory_hook_and_runs_serial_checks_last(tmp_path):
    """Exercise xdist discovery as well as the arithmetic in the worker hook."""
    codebase = Path(__file__).resolve().parents[1]
    tests = tmp_path / "tests"
    tests.mkdir()
    (tmp_path / "tools").mkdir()
    runner = tmp_path / "tools/test-python.py"
    shutil.copyfile(codebase / "tools/test-python.py", runner)
    shutil.copyfile(codebase / "pytest.ini", tmp_path / "pytest.ini")
    shutil.copyfile(codebase / "tests/conftest.py", tests / "conftest.py")
    # The scheduler reads memory before fixtures run. Simulate pressure in
    # the disposable project only, keeping the production hook unchanged.
    with (tests / "conftest.py").open("a", encoding="utf-8") as f:
        f.write("""
from hdr_finisher import resource_preflight
resource_preflight.detect_memory_resources = lambda: resource_preflight.ResourceSnapshot(
    8 * 1024**3, 3 * 1024**3, "test")
""")
    (tests / "test_phases.py").write_text("""
import os
from pathlib import Path
import pytest

def test_parallel(worker_id):
    assert worker_id == "gw0"
    assert os.environ["PYTEST_XDIST_WORKER_COUNT"] == "1"
    Path("parallel").touch()

@pytest.mark.serial
def test_serial(worker_id):
    assert worker_id == "master"
    assert Path("parallel").is_file()
    Path("serial").touch()

@pytest.mark.needs_test_photos
def test_excluded_photo():
    pytest.fail("Private photo selected in portable mode")

@pytest.mark.gpu
def test_excluded_gpu():
    pytest.fail("GPU case selected in portable mode")

@pytest.mark.serial
@pytest.mark.needs_native_helper
def test_excluded_native():
    pytest.fail("Native helper selected in portable mode")
""", encoding="utf-8")
    result = subprocess.run(
        [sys.executable, runner, "--portable"], cwd=tmp_path,
        env={**os.environ, "PYTHONPATH": str(codebase / "backend")},
        capture_output=True, text=True, timeout=60,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert (tmp_path / "serial").is_file()
