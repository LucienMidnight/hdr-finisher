from __future__ import annotations

import errno
import inspect
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from hdr_finisher import exporters
from hdr_finisher.models import ExportSettings


def _settings(path: Path) -> ExportSettings:
    return ExportSettings(format="sdr_png", output_path=str(path))


def test_all_six_backends_delegate_to_the_shared_export_executor() -> None:
    backend_types = (
        exporters.SDRPNGExportBackend,
        exporters.SDRJPEGExportBackend,
        exporters.SDRJPEGXLExportBackend,
        exporters.AVIFGainMapExportBackend,
        exporters.JPEGUltraHDRExportBackend,
        exporters.JPEGXLHDRExportBackend,
    )

    for backend_type in backend_types:
        source = inspect.getsource(backend_type.export)
        assert source.count("_execute_export(") == 1, backend_type.__name__
        assert "os.replace(" not in source
        assert "_remove_incomplete_output(" not in source


def test_shared_export_executor_normalizes_expected_preparation_failures(tmp_path: Path) -> None:
    backend = SimpleNamespace(name="fixture")

    def fail_preparation():
        raise ValueError("invalid export recipe")

    result = exporters._execute_export(
        backend,
        SimpleNamespace(session_id="session"),
        _settings(tmp_path / "output.png"),
        suffix=".png",
        prepare=fail_preparation,
        success_message=lambda *_args: "unused",
        failure_prefix="Fixture export failed",
    )

    assert result.accepted is False
    assert result.message == "Fixture export failed: invalid export recipe"
    assert not (tmp_path / "output.png").exists()


def test_shared_export_executor_keeps_programming_errors_visible(tmp_path: Path) -> None:
    with pytest.raises(RuntimeError, match="programming defect"):
        exporters._execute_export(
            SimpleNamespace(name="fixture"),
            SimpleNamespace(session_id="session"),
            _settings(tmp_path / "output.png"),
            suffix=".png",
            prepare=lambda: (_ for _ in ()).throw(RuntimeError("programming defect")),
            success_message=lambda *_args: "unused",
            failure_prefix="Fixture export failed",
        )


def test_shared_export_executor_removes_failed_staging_file(tmp_path: Path) -> None:
    staged_paths: list[Path] = []

    def prepare() -> exporters._PreparedExport:
        def fail_write(path: Path) -> None:
            staged_paths.append(path)
            path.write_bytes(b"partial")
            raise OSError("disk stopped")

        return exporters._PreparedExport(".tmp.png", fail_write, lambda _path: None)

    result = exporters._execute_export(
        SimpleNamespace(name="fixture"),
        SimpleNamespace(session_id="session"),
        _settings(tmp_path / "output.png"),
        suffix=".png",
        prepare=prepare,
        success_message=lambda *_args: "unused",
        failure_prefix="Fixture export failed",
    )

    assert result.accepted is False
    assert len(staged_paths) == 1
    assert not staged_paths[0].exists()
    assert not (tmp_path / "output.png").exists()


@pytest.mark.windows_only
@pytest.mark.skipif(exporters.os.name != "nt", reason="Windows exclusive rename")
def test_windows_publication_preserves_file_created_after_final_check(tmp_path, monkeypatch):
    output = tmp_path / "race.png"
    native_rename = exporters.os.rename

    def concurrent_rename(source, destination):
        output.write_bytes(b"concurrent writer")
        return native_rename(source, destination)

    monkeypatch.setattr(exporters.os, "rename", concurrent_rename)
    with pytest.raises(exporters.ExportOverwriteRequired):
        exporters._execute_export(
            SimpleNamespace(name="fixture"), SimpleNamespace(session_id="session"),
            _settings(output), suffix=".png",
            prepare=lambda: exporters._PreparedExport(".png", lambda p: p.write_bytes(b"export"), lambda _: None),
            success_message=lambda *_: "saved", failure_prefix=None,
        )
    assert output.read_bytes() == b"concurrent writer"
    assert [p.name for p in tmp_path.iterdir()] == ["race.png"]


@pytest.mark.skipif(exporters.os.name != "posix", reason="POSIX exclusive rename")
def test_posix_publication_preserves_file_created_after_final_check(tmp_path, monkeypatch):
    output = tmp_path / "race.png"
    check_permission = exporters._require_overwrite_permission
    validated = False

    def add_rival_after_final_check(path, settings):
        check_permission(path, settings)
        if validated:
            output.write_bytes(b"concurrent writer")

    def validate(_path):
        nonlocal validated
        validated = True

    monkeypatch.setattr(exporters, "_require_overwrite_permission", add_rival_after_final_check)
    with pytest.raises(exporters.ExportOverwriteRequired):
        exporters._execute_export(
            SimpleNamespace(name="fixture"), SimpleNamespace(session_id="session"),
            _settings(output), suffix=".png",
            prepare=lambda: exporters._PreparedExport(".png", lambda p: p.write_bytes(b"export"), validate),
            success_message=lambda *_: "saved", failure_prefix=None,
        )
    assert output.read_bytes() == b"concurrent writer"
    assert [p for p in tmp_path.iterdir() if not p.name.startswith("._")] == [output]


@pytest.mark.skipif(exporters.os.name != "posix", reason="POSIX exclusive copy fallback")
def test_exclusive_copy_fallback_preserves_existing_file_and_discards_a_failed_copy(tmp_path, monkeypatch):
    staged = tmp_path / ".staged.png"
    staged.write_bytes(b"validated file")
    output = tmp_path / "result.png"
    output.write_bytes(b"original file")
    with pytest.raises(FileExistsError):
        exporters._copy_export_exclusive(staged, output)
    assert output.read_bytes() == b"original file"
    assert staged.read_bytes() == b"validated file"
    output.unlink()

    def fail_copy(_staged, destination, *, length):
        destination.write(b"partial")
        raise OSError(errno.ENOSPC, "disk full")

    with monkeypatch.context() as failure:
        failure.setattr(exporters, "copyfileobj", fail_copy)
        with pytest.raises(OSError, match="disk full"):
            exporters._copy_export_exclusive(staged, output)
    assert not output.exists()
    assert staged.read_bytes() == b"validated file"
    exporters._copy_export_exclusive(staged, output)
    assert output.read_bytes() == b"validated file"
    assert not staged.exists()


@pytest.mark.parametrize("overwrite", [False, True])
def test_file_created_during_encoding_requires_overwrite_permission(tmp_path, overwrite):
    output = tmp_path / "output.png"
    staged_paths = []

    def write(path):
        staged_paths.append(path)
        path.write_bytes(b"encoded export")
        output.write_bytes(b"another export")

    def run():
        return exporters._execute_export(
            SimpleNamespace(name="fixture"), SimpleNamespace(session_id="session"),
            _settings(output).model_copy(update={"overwrite": overwrite}),
            suffix=".png",
            prepare=lambda: exporters._PreparedExport(".png", write, lambda _: None),
            success_message=lambda *_: "saved", failure_prefix=None,
        )

    with pytest.raises(exporters.ExportOverwriteRequired) as error:
        run()
    assert error.value.overwrite_target == exporters._export_target_identity(output)
    assert output.read_bytes() == b"another export"
    assert not staged_paths[0].exists()


@pytest.mark.parametrize("change", ["unchanged", "replace", "edit", "disappear", "absent_at_start"])
def test_overwrite_approval_applies_only_to_the_confirmed_file(tmp_path, change):
    output = tmp_path / "output.png"
    output.write_bytes(b"confirmed")
    settings = _settings(output).model_copy(update={
        "overwrite": True, "overwrite_target": exporters._export_target_identity(output),
    })
    if change == "absent_at_start":
        output.unlink()

    def write(path):
        path.write_bytes(b"encoded export")
        if change in {"replace", "absent_at_start"}:
            replacement = tmp_path / "replacement"
            replacement.write_bytes(b"a different file")
            replacement.replace(output)
        elif change == "edit":
            output.write_bytes(b"edited since confirmation")
        elif change == "disappear":
            output.unlink()

    def run():
        return exporters._execute_export(
            SimpleNamespace(name="fixture"), SimpleNamespace(session_id="session"), settings, suffix=".png",
            prepare=lambda: exporters._PreparedExport(".png", write, lambda _: None),
            success_message=lambda *_: "saved", failure_prefix=None,
        )

    if change in {"unchanged", "disappear"}:
        assert run().accepted
        assert output.read_bytes() == b"encoded export"
    else:
        with pytest.raises(exporters.ExportOverwriteRequired) as error:
            run()
        assert error.value.overwrite_target == exporters._export_target_identity(output)
        assert output.read_bytes() == (b"edited since confirmation" if change == "edit" else b"a different file")


@pytest.mark.parametrize("when", ["before", "during"])
def test_equal_length_edit_with_unchanged_timestamp_needs_fresh_approval(tmp_path, when):
    output = tmp_path / "photo.png"
    original = b"a" * (1024 * 1024 + 1)
    edited = original[:-1] + b"b"
    output.write_bytes(original)
    stamp = output.stat()
    approved = exporters._export_target_identity(output)
    settings = _settings(output).model_copy(update={"overwrite": True, "overwrite_target": approved})
    writes = []

    def edit():
        output.write_bytes(edited)
        os.utime(output, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        current = output.stat()
        assert current.st_ino == stamp.st_ino and current.st_mtime_ns == stamp.st_mtime_ns

    def write(path):
        writes.append(path)
        path.write_bytes(b"new export")
        if when == "during" and len(writes) == 1:
            edit()

    def run():
        return exporters._execute_export(
            SimpleNamespace(name="fixture"), SimpleNamespace(session_id="session"), settings, suffix=".png",
            prepare=lambda: exporters._PreparedExport(".png", write, lambda _: None),
            success_message=lambda *_: "saved", failure_prefix=None,
        )

    if when == "before":
        edit()
    with pytest.raises(exporters.ExportOverwriteRequired) as conflict:
        run()
    assert len(writes) == int(when == "during")
    assert list(tmp_path.iterdir()) == [output] and output.read_bytes() == edited
    assert conflict.value.overwrite_target != approved
    settings.overwrite_target = conflict.value.overwrite_target
    assert run().accepted and output.read_bytes() == b"new export"


def test_unreadable_overwrite_target_during_publication_keeps_original(tmp_path, monkeypatch):
    output = tmp_path / "photo.png"
    output.write_bytes(b"original")
    settings = _settings(output).model_copy(update={
        "overwrite": True, "overwrite_target": exporters._export_target_identity(output),
    })

    def fail(*args):
        raise PermissionError("Cannot verify destination")

    def write(path):
        path.write_bytes(b"encoded export")
        monkeypatch.setattr(exporters.hashlib, "file_digest", fail)

    result = exporters._execute_export(
        SimpleNamespace(name="fixture"), SimpleNamespace(session_id="session"), settings, suffix=".png",
        prepare=lambda: exporters._PreparedExport(".png", write, lambda _: None),
        success_message=lambda *_: "saved", failure_prefix=None,
    )
    assert not result.accepted and "Cannot verify destination" in result.message
    assert list(tmp_path.iterdir()) == [output] and output.read_bytes() == b"original"


def test_existing_file_needs_an_identity_bound_to_the_prompt(tmp_path):
    output = tmp_path / "output.png"
    output.write_bytes(b"existing")
    settings = _settings(output).model_copy(update={"overwrite": True})
    with pytest.raises(exporters.ExportOverwriteRequired) as error:
        exporters._require_overwrite_permission(output, settings)
    assert error.value.overwrite_target == exporters._export_target_identity(output)


def test_windows_native_overwrite_identity_ignores_cross_runtime_device_id(monkeypatch, tmp_path):
    output = tmp_path / "existing.png"
    output.write_bytes(b"existing")
    identity = exporters._export_target_identity(output)
    approved = identity.model_copy(update={"device": "different-runtime-volume-id"})
    settings = _settings(output).model_copy(update={"overwrite": True, "overwrite_target": approved})

    monkeypatch.setattr(exporters, "os", SimpleNamespace(name="posix"))
    with pytest.raises(exporters.ExportOverwriteRequired) as error:
        exporters._require_overwrite_permission(output, settings)
    assert error.value.overwrite_target == identity

    monkeypatch.setattr(exporters, "os", SimpleNamespace(name="nt"))
    assert exporters._require_overwrite_permission(output, settings)
    output.write_bytes(b"different size")
    with pytest.raises(exporters.ExportOverwriteRequired):
        exporters._require_overwrite_permission(output, settings)
