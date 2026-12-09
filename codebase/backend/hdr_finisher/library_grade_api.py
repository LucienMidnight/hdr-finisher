"""Grade commands share the Library's sole writer and project's opening path."""
from pathlib import Path
from contextlib import nullcontext
import sqlite3
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, Field
from .library_grades import LibraryGrades, grade_key
from .models import EditDocument, EditCommand
from .projects import open_document, validate_saved_document


class GradeRequest(BaseModel):
    action: Literal["attach", "capture", "save", "check", "resolve", "load", "discard", "discard-for-paste", "durability"]
    choice: Literal["mine", "file", "both", "cancel", "restore_copy"] = "cancel"
    document: dict | None = None
    external_fingerprint: str | None = None
    expected_revision: int | None = None
    recovery: bool = False
    reuse_source: bool = False
    preserve_recovery: bool = False
    unsaved: bool = False
    initialize: bool = False
    default_white: Literal[100, 203] = 203
    item_key: str | None = None


def add_grade_routes(router, marks, store):
    grades = getattr(marks, "grades", None) or LibraryGrades(marks, store)
    from .library_copies import LibraryCopies
    copies = LibraryCopies(marks)
    from .library_paste import add_paste_routes
    add_paste_routes(router, grades)

    class OpenSettingsRequest(BaseModel):
        path: str
        item_key: str | None = None

    @router.post("/open-settings")
    def open_settings(request: OpenSettingsRequest):
        try:
            return grades.open_recovery_status(request.path, request.item_key)
        except (ValueError, OSError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

    class CopyRequest(BaseModel):
        paths: list[str]
        action: Literal["create", "remove", "rename"] = "create"
        start: Literal["current", "clean"] = "current"
        name: str = ""

    @router.post("/virtual-copies")
    def virtual_copies(request: CopyRequest):
        try:
            if request.action == "create": return copies.create_many(request.paths, request.start, request.name)
            if request.action == "remove": return copies.remove_many(request.paths)
            if len(request.paths) != 1: raise ValueError("Select one virtual copy to rename.")
            return copies.rename(request.paths[0], request.name)
        except (ValueError,OSError) as error:
            raise HTTPException(status_code=400,detail=str(error)) from error

    class RevertRequest(BaseModel):
        paths: list[str]
        indexed: bool = False
        target: Literal["original", "saved", "session", "previous"] | None = None

    class GradeReviewRequest(BaseModel):
        paths: list[str]

    class ReviewedGrade(BaseModel):
        path: str
        local: str = Field(pattern=r"^[a-f0-9]{64}$")
        imported: str = Field(pattern=r"^[a-f0-9]{64}$")

    class ManageGradesRequest(BaseModel):
        rows: list[ReviewedGrade]
        choice: Literal["mine", "file", "newer", "both"]
        retain: bool = True

    @router.post("/manage-grades/review")
    def review_grades(request: GradeReviewRequest):
        return grades.manage.review(request.paths)

    @router.post("/manage-grades")
    def manage_grades(request: ManageGradesRequest):
        try:
            return grades.manage.enqueue([row.model_dump() for row in request.rows], request.choice, request.retain)
        except (KeyError, ValueError, OSError) as error:
            raise HTTPException(400, str(error)) from error

    @router.post("/manage-grades/dismiss-skips")
    def dismiss_manage_grade_skips():
        grades.manage.dismiss_skips()
        return grades.manage.status()

    @router.post("/restore-removed-copy")
    def restore_removed_copy(request: GradeReviewRequest):
        try:
            path, = request.paths
            return grades.manage.restore_copy(path)
        except (ValueError, OSError) as error:
            raise HTTPException(400, str(error)) from error

    @router.post("/grade-reverts")
    def grade_reverts(request: RevertRequest):
        try:
            if request.target:
                return grades.history.revert(request.paths, request.target)
            return (grades.history.indexed_availability(request.paths) if request.indexed
                    else grades.history.available(request.paths))
        except (ValueError, OSError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

    @router.post("/grade-read-choices")
    def grade_read_choices(request: dict):
        try:
            return grades.recover_grades(request.get("photos", []), request.get("action"))
        except (ValueError, OSError) as error:
            raise HTTPException(409, str(error)) from error

    @router.get("/grade-recovery")
    def recovery():
        return {"photos": grades.recovery_photos()}

    @router.post("/grade/{session_id}")
    def grade_command(session_id: str, request: GradeRequest):
        from .main import library_worker
        with library_worker.busy(f"grade choice {request.action}", grade=True) if request.action in {"load", "discard-for-paste"} else nullcontext():
            return apply_grade_command(session_id, request)

    def apply_grade_command(session_id: str, request: GradeRequest):
        try:
            if request.action == "attach":
                if request.initialize:
                    session = store.get(session_id)
                    source_path = session.source_reference().durable_path
                    settings = marks._document(Path(request.item_key or source_path)) if source_path is not None else None
                    if not (settings or {}).get("grade") and session.hdr_reference_white_nits != request.default_white:
                        store.apply_edit_commands(session_id, [EditCommand(expected_revision=session.edit_revision,
                            command_type="set_hdr_reference_white", payload={"hdr_reference_white_nits": request.default_white})])
                        session.dirty = False
                        session.undo_history.clear()
                        session.redo_history.clear()

                attached = grades.attach(session_id, request.item_key)
                if not attached["grade"]:
                    attached["session"] = store.get(session_id).to_payload()
                return attached
            if request.action == "durability":
                return grades.wait_session(session_id)
            if request.action == "capture":
                return grades.capture(session_id, unsaved=request.unsaved)
            if request.action == "save":
                return grades.save(session_id)
            if request.action == "check":
                return grades.check(session_id, request.unsaved)
            if request.action == "resolve":
                return grades.resolve(session_id, request.choice, request.external_fingerprint, request.expected_revision)
            if request.action == "discard-for-paste":
                path = grades.path(session_id)
                with store.recovery_guard([path], library=True):
                    store.get(session_id)
                    document, _ = grades.paste.document(path)
                    session = open_document(store, validate_saved_document(document), marks.source_path(path), reuse_session_id=session_id)
                    errors = getattr(marks, "picture_errors", None)
                    warning = errors.get(path) if errors else None
                    if session.grade_notice and warning and warning.get("ignored"):
                        session.grade_notice = {**session.grade_notice, "dismissed": True}
                    new_id = str(session.session_id)
                    grades.sessions[new_id] = path
                    session._grade_store = store
                    grades.starts[new_id] = document
                    session.undo_history.clear()
                    session.redo_history.clear()
                    grades._remove_stored_recovery(path)
                    session._recovery_draft = session._recovery_ticket = None
                    return {"session": session.to_payload()}
            if request.action == "discard":
                grades.discard_recovery(session_id)
                return {"discarded": True}
            if request.action == "load":
                path = grades.path(session_id)
                with store.recovery_guard([path], library=True):
                    previous = store.get(session_id)
                    if request.expected_revision is not None and previous.edit_revision != request.expected_revision:
                        raise HTTPException(409, "The grade was edited again. The newer edits are still open.")
                    state = grades._get(path)
                    settled = not (request.recovery or request.preserve_recovery or state.get("pending") or state.get("conflict"))
                    saved = request.document
                    already_indexed = settled and grade_key(saved) == grade_key(state.get("baseline"))
                    if already_indexed:
                        # The writer already knows the exact file grade. A
                        # browser round trip can change its JSON number types.
                        saved = state.get("baseline")
                    document = saved or state["default"]
                    session = open_document(store, validate_saved_document(document), marks.source_path(path), reuse_session_id=session_id if request.reuse_source else None)
                    errors = getattr(marks, "picture_errors", None)
                    warning = errors.get(path) if errors else None
                    if session.grade_notice and warning and warning.get("ignored"):
                        session.grade_notice = {**session.grade_notice, "dismissed": True}
                    new_id = str(session.session_id)
                    grades.sessions[new_id] = path
                    session._grade_store = store
                    grades.starts[new_id] = document
                    if settled and not already_indexed:
                        state.update(baseline=saved, indexed_grade=saved)
                        state.pop("import_waiting", None)
                        grades._put(path, state)
                    session._recovery_draft = session._recovery_ticket = None
                    if request.recovery:
                        session.dirty = True
                        grades.capture_edit(session)
                    elif not request.preserve_recovery:
                        grades._remove_stored_recovery(path)
                # Acknowledge the user's explicit recovery choice only after it
                # is ordered durably against any queued or held Library grade.
                if request.recovery:
                    grades.wait_session(new_id)
                return {"session": session.to_payload()}
        except KeyError as error:
            raise HTTPException(status_code=404, detail="That photo is no longer open.") from error
        except (ValueError, OSError, sqlite3.Error) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error
