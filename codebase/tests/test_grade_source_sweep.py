import os
import subprocess
import sys
import time

import pytest

from hdr_finisher import delivery_frames


def _dead_pid():
    child = subprocess.Popen([sys.executable, "-c", "pass"])
    child.wait()
    return child.pid


def _spill(root, name):
    folder = root / name
    folder.mkdir()
    (folder / "source.rgb").write_bytes(b"x" * 16)
    return folder


@pytest.mark.skipif(sys.platform == "win32", reason="Windows never removes by PID")
def test_sweep_removes_spills_of_exited_backends_and_keeps_live_ones(tmp_path):
    dead = _spill(tmp_path, f"grade-source-{_dead_pid()}-abc")
    live = _spill(tmp_path, f"grade-source-{os.getppid()}-def")
    mine = _spill(tmp_path, f"grade-source-{os.getpid()}-ghi")

    delivery_frames._sweep_stale_grade_sources(str(tmp_path))

    assert not dead.exists()
    assert live.exists()
    assert mine.exists()


def test_sweep_keeps_spills_whose_owner_cannot_be_verified(tmp_path):
    legacy = _spill(tmp_path, "grade-source-a1b2c3")
    stale = time.time() - 30 * 24 * 3600
    os.utime(legacy, (stale, stale))
    huge = _spill(tmp_path, "grade-source-99999999999999999999999-x")
    zero = _spill(tmp_path, "grade-source-0-y")
    digits = _spill(tmp_path, f"grade-source-{_dead_pid()}")  # legacy random suffix that is all digits

    delivery_frames._sweep_stale_grade_sources(str(tmp_path))

    assert legacy.exists()  # an old, still-mapped legacy spill may be reopened by path
    assert huge.exists()
    assert zero.exists()
    assert digits.exists()
