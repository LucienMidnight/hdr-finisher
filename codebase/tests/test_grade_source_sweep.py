import os
import subprocess
import sys
import time

from hdr_finisher import delivery_frames


def _dead_pid():
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    return child.pid


def test_sweep_removes_spills_of_exited_backends_and_keeps_live_ones(tmp_path):
    dead = tmp_path / f"grade-source-{_dead_pid()}-abc"
    live = tmp_path / f"grade-source-{os.getppid()}-def"
    mine = tmp_path / f"grade-source-{os.getpid()}-ghi"
    for folder in (dead, live, mine):
        folder.mkdir()
        (folder / "source.rgb").write_bytes(b"x" * 16)

    delivery_frames._sweep_stale_grade_sources(str(tmp_path))

    if sys.platform != "win32":
        assert not dead.exists()
    assert live.exists()
    assert mine.exists()


def test_sweep_removes_only_old_legacy_spills(tmp_path):
    old = tmp_path / "grade-source-a1b2c3"
    fresh = tmp_path / "grade-source-d4e5f6"
    old.mkdir()
    fresh.mkdir()
    stale = time.time() - delivery_frames._STALE_GRADE_SOURCE_SECONDS - 60
    os.utime(old, (stale, stale))

    delivery_frames._sweep_stale_grade_sources(str(tmp_path))

    assert not old.exists()
    assert fresh.exists()
