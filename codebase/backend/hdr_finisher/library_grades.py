"""Sidecar grade commands and durable recovery; rendering stays in projects/sessions."""
from copy import deepcopy
from datetime import datetime, timezone
import json
from pathlib import Path
from time import perf_counter

from .models import EditDocument
from .projects import validate_saved_document
from .library_diagnostics import log
from .library_recovery_writer import GradeRecoveryWriter
from .library_copies import MissingVirtualCopy, SEPARATOR, is_copy


def grade_key(value):
    if value is None:
        return None
    grade = deepcopy(value)
    if not isinstance(grade, dict): return grade
    grade.pop("app_version", None)
    grade.pop("section_versions", None)
    grade.pop("saved_at", None)
    # Malformed saved structures still need a stable identity for warnings.
    if not isinstance(grade.get("source", {}), dict) or not isinstance(grade.get("global_adjustments", {}), dict):
        return grade
    source = grade.get("source", {})
    for field in ("durable_path", "filename", "fingerprint_sha256", "byte_size"):
        source.pop(field, None)
    # Viewer choices stay in the saved document, but do not change its grade.
    adjustments = grade.get("global_adjustments", {})
    if any(not isinstance(adjustments.get(key, {}), dict) for key in ("hdr", "sdr", "shared")):
        return grade
    shared = adjustments.get("shared", {})
    for field in ("overlay_mode", "overlay_opacity", "overlay_threshold",
                  "false_color_band_anchor", "false_color_ceiling_nits"):
        shared.pop(field, None)
    # Recomputed source measurements are not authored adjustments. Keep manual
    # peaks and measurement modes: changing either remains a real edit.
    adjustments = grade.get("global_adjustments", {})
    adjustments.get("hdr", {}).pop("highlight_compression_source_peak_nits", None)
    adjustments.get("sdr", {}).pop("highlight_compression_source_peak_percent", None)
    return grade


def grade_saved_at(grade):
    value = (grade or {}).get("saved_at") if isinstance(grade, dict) else None
    if not isinstance(value, str):
        return None
    try:
        date = datetime.fromisoformat(value)
        return date.astimezone(timezone.utc) if date.tzinfo is not None else None
    except (ValueError, OverflowError):
        return None


def date_grade(grade, previous):
    """Date newly authored changes, not settings writes or grade transfers."""
    if grade is None:
        return None
    if grade_key(grade) == grade_key(previous):
        saved_at = (previous or {}).get("saved_at")
    else:
        saved_at = datetime.now(timezone.utc).isoformat(timespec="microseconds")
    return {**grade, "saved_at": saved_at}


def same_saved_snapshot(draft, saved):
    if not isinstance(draft, dict) or not isinstance(saved, dict):
        return draft == saved
    return {**draft, "saved_at": None} == {**saved, "saved_at": None}


def matches_loaded_grade(loaded, saved):
    """Compare authored settings with the document the saved-grade reader would open."""
    if loaded is None or saved is None:
        return loaded is saved
    from .saved_grades import notice
    document = saved if isinstance(saved, EditDocument) else validate_saved_document(saved)
    if notice(document):
        return False  # A fallback must not hide a protected saved grade.
    source = loaded.get("source") if isinstance(loaded, dict) else None
    if not isinstance(source, dict):
        return False
    fingerprint = source.get("fingerprint_sha256")
    if fingerprint and document.source.fingerprint_sha256 not in (None, fingerprint):
        return False
    adjustments = document.global_adjustments.with_source_grain(fingerprint)
    document = document.model_copy(update={"global_adjustments": adjustments})
    return grade_key(loaded) == grade_key(document.model_dump(mode="json"))


def unsaved_recovery(state):
    if state.get("copy_removed"):
        return None  # Restore the copy from Activity before opening its draft.
    recovery = state.get("recovery")
    if (state.get("pending") or "held_grade" in state) and same_saved_snapshot(recovery, local_grade(state)):
        return None
    return recovery


def queue_local_grade(state, desired):
    state.update(desired=desired, pending=True, desired_recovery_version=state.get("recovery_version", 0))


def copy_local_intent(state):
    """Order durable intents by edit/queue order, not document save dates."""
    recovery = state.get("recovery")
    queued = "desired" if state.get("pending") else "held_grade"
    if queued not in state:
        return recovery
    grade = state[queued]
    if recovery is None or same_saved_snapshot(recovery, grade):
        return grade  # Same intent: keep the queued/held save date.
    version = state.get("desired_recovery_version" if queued == "desired" else "held_recovery_version")
    # A distinct draft already present when the grade was queued is older
    # and stays separate. A draft written after that queue entry wins.
    if version is None or state.get("recovery_version", 0) > version:
        return recovery
    return grade


COPY_HAS_INTENT = """(json_extract(state, '$.pending') = 1 OR
                      json_type(state, '$.recovery') = 'object' OR
                      json_type(state, '$.held_grade') IS NOT NULL)"""


def local_grade(state):
    if state.get("copy_removed"):
        return copy_local_intent(state)
    if state.get("pending"):
        return state.get("desired")
    return state.get("held_grade", state.get("baseline"))


class LibraryGrades:
    def __init__(self, marks, store):
        self.marks, self.store = marks, store
        self.sessions = {}
        self.starts = {}
        self.recovery = GradeRecoveryWriter(marks)
        from .library_history import LibraryHistory
        self.history = LibraryHistory(self)
        store.grade_recovery_observer = self.capture_edit
        store.library_grades = self
        marks.grades = self
        with marks._lock:
            db = marks._connect()
            with db:
                db.execute("CREATE TABLE IF NOT EXISTS photo_grades (path TEXT PRIMARY KEY, state TEXT NOT NULL)")
            db.close()
        from .library_manage_grades import ManageGrades
        self.manage = ManageGrades(self)

    def open_settings(self, source_path, item_key=None, recovery=False):
        """Read the same saved/pending grade attach will use, before decoding."""
        from .library_documents import LibraryDocuments
        self.wait_path(item_key or source_path)
        result = LibraryDocuments(self.marks).request(item_key or str(source_path), recovery=recovery, observe_copy=True)
        if self.marks.source_path(result["path"]).resolve() != Path(source_path).resolve():
            raise ValueError("The copy belongs to another photo.")
        state = self._get(result["path"])
        grade = local_grade(state) if (state.get("import_waiting") or "held_grade" in state) and not recovery else result["grade"]
        return validate_saved_document(grade) if grade else None

    def open_recovery_status(self, source_path, item_key=None):
        physical = self.marks._path(source_path)
        if self.marks.source_path(item_key or physical).resolve() != physical:
            raise ValueError("The copy belongs to another photo.")
        key = str(physical) + SEPARATOR + str(item_key).split(SEPARATOR, 1)[1] if is_copy(item_key) else str(physical)
        self.wait_path(key)
        if is_copy(key):
            document = self.marks._document(physical)
            if not self.marks.copies.observe_grade_presence(key, document):
                self.marks.copies.item_document(key, document)
        state = self._get(key)
        return {"copy_removed": True, "recovery": False} if state.get("copy_removed") else {"recovery": bool(unsaved_recovery(state))}

    def recovery_photos(self):
        # Only draft-bearing copy families need fresh disk reads at startup.
        # Group by original so one sidecar can classify all its copies.
        from .library_copies import source
        rows = self.marks._query(f"SELECT path FROM photo_grades WHERE {COPY_HAS_INTENT} ORDER BY path")
        sources = {source(path) for path, in rows if is_copy(path)}
        for physical in sources:
            try:
                document = self.marks._document(Path(physical))
                self.marks.copies.observe_grade_presence(physical, document)
            except (ValueError, OSError):
                continue
        photos = []
        for path, value in self.marks._query(f"SELECT path, state FROM photo_grades WHERE {COPY_HAS_INTENT} ORDER BY path"):
            state = json.loads(value)
            if state.get("copy_removed"):
                photos.append({"path": path, "copy_removed": True})
            elif unsaved_recovery(state):
                photos.append({"path": path})
        return photos

    def capture_edit(self, session, document=None, *, force=False, reuse=False):
        path = self.sessions.get(str(session.session_id))
        if path is not None:
            session._grade_store = self.store
        if path is not None and (session.dirty or force):
            document = document if document is not None else session.edit_document().model_dump(mode="json")
            if not reuse or getattr(session, "_recovery_draft", None) != (path, document):
                session._recovery_draft = (path, document)
                session._recovery_ticket = self.recovery.submit(
                    path, document, self.starts[str(session.session_id)], self.history.run)

    def recovery_info(self, session):
        path = self.sessions.get(str(session.session_id))
        ticket = getattr(session, "_recovery_ticket", None)
        if path is not None and ticket is not None:
            return self.recovery.info(path, ticket)
        return {"recovery_ticket": None, "recovery_durable": True}

    def wait_session(self, session_id):
        while True:
            with self.store._lock:
                session = self.store.get(session_id)
                path = self.path(session_id)
                if not self.recovery.has_pending(lambda key: key == path):
                    return self.recovery_info(session)
            self.wait_path(path)

    def wait_path(self, path, *, descendants=False):
        from .library_file_state import mapped
        self.recovery.wait(lambda key: key == str(path) or descendants and mapped(key, str(path), "") != key)

    def _get(self, path):
        rows = self.marks._query("SELECT state FROM photo_grades WHERE path=?", (str(path),))
        return json.loads(rows[0][0]) if rows else {}

    def indexed_grade(self, path):
        state = self._get(path)
        return state.get("desired") if state.get("pending") else state.get("indexed_grade", state.get("baseline"))

    def _put(self, path, state):
        db = self.marks._connect()
        try:
            with db:
                db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (str(path), json.dumps(state)))
        finally:
            db.close()

    def attach(self, session_id, item_key=None):
        with self.store._lock:
            session = self.store.get(session_id)
            source = session.source_reference().durable_path
            previous_path = self.sessions.get(session_id)
        if source is None:
            raise ValueError("This photo has no original path for a settings file.")
        path = str(self.marks._path(item_key)) if item_key else str(Path(source))
        if self.marks.source_path(path) != Path(source):
            raise ValueError("The copy belongs to another photo.")
        if previous_path is not None and previous_path != path:
            self.wait_path(previous_path)
        self.wait_path(path)
        # Keep the document and index in order with the sidecar writer, but
        # don't make Grade's recovery writer wait on the photo drive.
        with self.marks._lock:
            with self.marks._lock.photo_io():
                document = self.marks._document(Path(path))
            grade = (document or {}).get("grade")
            if grade is not None:
                from .saved_grades import notice
                from .library_picture_errors import PictureErrors
                errors = getattr(self.marks, "picture_errors", None) or PictureErrors(self.marks)
                errors.observe_grade(path, notice(validate_saved_document(grade)))
            state = self._get(path)
            recovery = unsaved_recovery(state)
            with self.store._lock:
                if self.store.get(session_id) is not session:
                    raise ValueError("The photo changed while reading its settings.")
                default = session.edit_document().model_dump(mode="json")
            # An observed import belongs to the conflict dialog, not the new
            # session. Opening starts with this computer's grade.
            was_conflict = bool(state.get("conflict"))
            if state.get("import_waiting") or "held_grade" in state:
                self._observe_grade(state, grade)
                if state.get("import_waiting"):
                    state["conflict"] = True
                    state["external"] = deepcopy(grade)
                    grade = local_grade(state)
            # A pending grade belongs to the durable queue, not a new session.
            if not state.get("pending") and not state.get("conflict") and not recovery:
                state.update(baseline=grade, indexed_grade=grade)
            if "held_grade" in state:
                grade = local_grade(state)
            if grade is None and not state.get("pending") and not recovery:
                state["default"] = default
            else:
                state.setdefault("default", default)
            for field in ("session_start", "previous_grade"):
                if field in (document or {}).get("grade_history", {}) and field not in state:
                    state[field] = deepcopy(document["grade_history"][field])
            self._put(path, state)
            if state.get("conflict") and not was_conflict:
                self._log_conflict(path, "opened", "attach")
            with self.store._lock:
                if self.store.get(session_id) is not session:
                    raise ValueError("The photo changed while reading its settings.")
                if self.sessions.get(session_id) != previous_path:
                    raise ValueError("The photo changed while reading its settings.")
                if previous_path != path:
                    if previous_path is not None and self.recovery.has_pending(lambda key: key == previous_path):
                        raise ValueError("The grade changed while attaching. Try again when it is ready.")
                    session._recovery_ticket = None
                    session._recovery_draft = None
                self.sessions[session_id] = path
                self.starts[session_id] = deepcopy(state.get("desired") if state.get("pending") else grade or state["default"])
                self.capture_edit(session, reuse=True)
        self.wait_path(path)
        return {"grade": state.get("desired") if state.get("pending") else grade,
                "recovery": unsaved_recovery(self._get(path)), "conflict": bool(state.get("conflict")),
                "path": path, "name": (document or {}).get("name")}

    @staticmethod
    def _observe_grade(state, grade):
        if "held_grade" in state and not state.get("pending"):
            if not same_saved_snapshot(grade, local_grade(state)):
                state.update(indexed_grade=grade, external=grade, conflict=True, import_waiting=True)
                return
            # The held grade really is on disk, not just the old baseline.
            if same_saved_snapshot(state.get("recovery"), state["held_grade"]):
                state.pop("recovery", None)
            state.update(baseline=grade, indexed_grade=grade, conflict=False)
            for field in ("held_grade", "held_recovery_version", "external", "import_waiting"):
                state.pop(field, None)
            return
        known = state.get("baseline", state.get("indexed_grade", grade))
        state["indexed_grade"] = grade
        if grade is not None and grade_key(grade) != grade_key(known):
            if not state.get("pending") or grade_key(grade) != grade_key(state.get("desired")):
                state.setdefault("baseline", known)
                state["import_waiting"] = True
                if state.get("conflict"):
                    state["external"] = grade
                return
        state.pop("import_waiting", None)
        if not state.get("pending") and not state.get("conflict"):
            state["baseline"] = grade

    def observe_documents(self, paths, documents):
        if len(paths)>1:
            for path,document in zip(paths,documents):self.observe_documents([path],[document])
            return
        connected = {str(path): self.marks.source_path(path).parent.is_dir()
                     for path, doc in zip(paths, documents) if doc is None}
        with self.marks._lock:
            db = self.marks._connect()
            try:
                with db:
                    for path, document in zip(paths, documents):
                        if document is None and not connected[str(path)]: continue
                        # Read through this connection: once its write grows past the
                        # page cache it holds the file exclusively, and a second
                        # connection would wait on it until "database is locked".
                        row = db.execute("SELECT state FROM photo_grades WHERE path=?", (str(path),)).fetchone()
                        state = json.loads(row[0]) if row else {}; document = document or {}
                        if "grade" not in document and not state: continue
                        before = deepcopy(state)
                        if document.get("photo_id") and is_copy(path):
                            self.clear_copy_removal(state)
                        self._observe_grade(state, document.get("grade"))
                        for field in ("session_start", "previous_grade"):
                            if field in document.get("grade_history", {}) and field not in state:
                                state[field] = deepcopy(document["grade_history"][field])
                        if document.get("grade_default"): state["default"] = document["grade_default"]
                        had_conflict, has_conflict = bool(before.get("conflict")), bool(state.get("conflict"))
                        external_changed = had_conflict and has_conflict and (
                            json.dumps(before.get("external"), sort_keys=True) !=
                            json.dumps(state.get("external"), sort_keys=True))
                        if state != before or external_changed:
                            db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (str(path), json.dumps(state)))
                            if had_conflict != has_conflict or external_changed:
                                self._log_conflict(path, "external_changed" if external_changed else
                                                   "opened" if has_conflict else "cleared", "folder_check")
            finally: db.close()

    def states_for(self, paths, *, imports_only=False):
        states = {}
        waiting = " AND json_extract(state, '$.import_waiting') = 1" if imports_only else ""
        for start in range(0, len(paths), 800):
            chunk = [str(p) for p in paths[start:start+800]]
            for path, value in self.marks._query("SELECT path, state FROM photo_grades WHERE path IN (" + ",".join("?" for _ in chunk) + ")" + waiting, chunk):
                states[path] = json.loads(value)
        return states

    def import_paths(self):
        return [path for path, in self.marks._query(
            "SELECT path FROM photo_grades WHERE json_extract(state, '$.import_waiting') = 1")]

    def describe(self, paths):
        states = self.states_for(paths)
        from .library_documents import identity
        result = {}
        exports = getattr(self.store, "batch_export", None)
        export_records = exports.read_records() if exports else None
        empty = {"edited":False,"grade_identity":identity(None),"import_waiting":False}
        if exports: empty.update(exported=False,edited_since_export=False,last_export=None)
        for path in paths:
            if str(path) not in states and (not exports or str(path) not in export_records):
                result[str(path)] = empty.copy()
                continue
            state = states.get(str(path), {})
            grade = state.get("desired") if state.get("pending") else state.get("indexed_grade", state.get("baseline"))
            result[str(path)] = {"edited": grade is not None and grade_key(grade) != grade_key(state.get("default")),
                                 "grade_identity": identity(grade), "import_waiting": bool(state.get("import_waiting"))}
            if exports: result[str(path)].update(exports.export_state(str(path), grade, export_records))
        return result

    def path(self, session_id):
        if session_id not in self.sessions:
            raise ValueError("The photo is not attached to Library saving.")
        return self.sessions[session_id]

    def capture(self, session_id, *, unsaved=False):
        with self.store._lock:
            session = self.store.get(session_id)
            if unsaved:
                session.dirty = True
            self.capture_edit(session, reuse=True)
        self.wait_session(session_id)
        return self.status(session_id)

    @staticmethod
    def _log_conflict(path, transition, caller):
        log("grade_conflict", photo=path, transition=transition, caller=caller)

    def _hold_conflict(self, path, state, grade, *, caller, db=None, copy_removed=False):
        was_conflict, had_pending = bool(state.get("conflict")), bool(state.get("pending"))
        resolving = state.get("resolving_grade")
        before = json.dumps(state, sort_keys=True)
        if copy_removed:
            state["copy_removed"] = True
        if had_pending:
            state["held_grade"] = state.pop("desired")
            state["held_recovery_version"] = state.pop("desired_recovery_version", None)
        for field in ("resolving_grade", "resolution_copy"):
            state.pop(field, None)
        state.update(conflict=True, external=grade, indexed_grade=grade, pending=False)
        if grade is not None or "held_grade" in state or state.get("copy_removed"):
            state["import_waiting"] = True
        else:
            state.pop("import_waiting", None)
        if json.dumps(state, sort_keys=True) == before:
            return
        if db is None:
            self._put(path, state)
        else:
            db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))
        self._log_conflict(path, "reheld" if had_pending and (was_conflict or resolving) else
                           "external_changed" if was_conflict else "opened", caller)

    def hold_removed_copy(self, path):
        # Recovery can commit outside the marks lock. Classify the current
        # state in the same transaction that pauses its sidecar write.
        with self.marks._lock:
            if self._get(path).get("copy_removed"):
                return True
            db = self.marks._connect()
            try:
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    row = db.execute(f"SELECT state FROM photo_grades WHERE path=? AND {COPY_HAS_INTENT}", (path,)).fetchone()
                    if not row:
                        return False
                    state = json.loads(row[0])
                    self._hold_conflict(path, state, None, caller="copy_removed", db=db, copy_removed=True)
                    return True
            finally:
                db.close()

    @staticmethod
    def clear_copy_removal(state):
        if not state.pop("copy_removed", None):
            return False
        if "held_grade" not in state and not state.get("pending"):
            # The removal was the conflict. The reappearing grade will now
            # be compared against the real baseline, not an invented hold.
            for field in ("external", "import_waiting", "conflict"):
                state.pop(field, None)
        return True

    def observe_copy_return(self, path, grade):
        if not self._get(path).get("copy_removed"):
            return
        db = self.marks._connect()
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                row = db.execute("SELECT state FROM photo_grades WHERE path=?", (path,)).fetchone()
                state = json.loads(row[0]) if row else {}
                if self.clear_copy_removal(state):
                    self._observe_grade(state, grade)
                    db.execute("UPDATE photo_grades SET state=? WHERE path=?", (json.dumps(state), path))
        finally:
            db.close()

    def _check(self, path, state, grade, *, caller):
        if "held_grade" in state and not state.get("pending"):
            before = json.dumps(state, sort_keys=True)
            self._observe_grade(state, grade)
            if json.dumps(state, sort_keys=True) != before:
                self._put(path, state)
                self._log_conflict(path, "external_changed" if state["conflict"] else "cleared", caller)
            return state["conflict"]
        baseline = state.get("baseline")
        exact = state.get("resolving_grade", False)
        comparable = self.marks.writer.fingerprint if exact else grade_key
        if comparable(grade) != comparable(baseline):
            # An interrupted acknowledgement may find our own whole-file save.
            if state.get("pending") and comparable(grade) == comparable(state.get("desired")):
                return False
            self._hold_conflict(path, state, grade, caller=caller)
            return True
        if state.get("conflict"):
            # The file holds our last saved grade again, so nothing conflicts any
            # more. Keep the grade that was briefly there as the previous grade.
            state["previous_grade"] = state.pop("external", None) or state.get("previous_grade")
            state["conflict"] = False
            state["indexed_grade"] = grade
            state.pop("import_waiting", None)
            self._put(path, state)
            self._log_conflict(path, "cleared", caller)
        return False

    def save(self, session_id):
        started = perf_counter()
        with self.store._lock:
            locked = perf_counter()
            path = self.path(session_id)
            session = self.store.get(session_id)
            desired = session.edit_document().model_dump(mode="json")
            revision = session.edit_revision
            self.capture_edit(session, desired, force=True, reuse=True)
            ticket = session._recovery_ticket
        self.wait_path(path)
        prepared = perf_counter()
        # Folder/network reads never hold the lock that Grade's edits need.
        physical = self.marks.source_path(path)
        missing_copy = False
        try:
            document = self.marks._document(physical)
            item = self.marks.copies.item_document(path, document) if str(physical) != path else document
        except MissingVirtualCopy:
            item = None
            missing_copy = True
            unreadable = False
        except (ValueError, OSError):
            document = item = None
            unreadable = True
        else:
            unreadable = False
        folder_available = physical.parent.is_dir()
        if not folder_available:
            unreadable = True  # An unplugged drive has no external grade to compare.
        preflight = perf_counter()
        def current():
            return (self.store.get(session_id) is session and session.edit_revision == revision
                    and session._recovery_ticket == ticket and self.path(session_id) == path)
        with self.marks._lock:
            relocked = perf_counter()
            with self.store._lock:
                fresh = current()
                grade_notice = session.grade_notice
            if not fresh:
                return self.status(session_id)
            if not unreadable and is_copy(path) and self.marks.copies.observe_grade_presence(path, document):
                return self.status(session_id)
            state = self._get(path)
            if missing_copy or unreadable and state.get("copy_removed"):
                return self.status(session_id)  # Don't queue a grade for an unavailable copy.
            from .saved_grades import notice
            raw_grade = (item or {}).get("grade")
            report = notice(validate_saved_document(raw_grade)) if raw_grade is not None else None
            from .library_documents import identity
            consented = state.get("grade_read_consent") == identity(raw_grade)
            if (report or grade_notice) and not consented:
                with self.store._lock:
                    if current():
                        session.grade_notice = report or grade_notice
                return self.status(session_id)
            if not unreadable and self._check(path, state, raw_grade, caller="save"):
                return self.status(session_id)
            previous = local_grade(state) if state.get("pending") or "held_grade" in state or unreadable else raw_grade
            desired = date_grade(desired, previous if previous is not None else state.get("default"))
            queue_local_grade(state, desired)
            self.marks.queue_grade(str(physical), document, finalize=lambda db: db.execute(
                "INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state))),
                folder_available=folder_available)
            with self.store._lock:
                fresh = current() and same_saved_snapshot(session.edit_document().model_dump(mode="json"), desired)
                if fresh:
                    session.dirty = False
            registered = perf_counter()
            from time import time
            available_at = time()*1000
            log("grade_save_queued", photo=path, action="grade retained; settings writer notified")
            scheduled = perf_counter()
            result = self.status(session_id)
            # Pixels may only follow the grade already selected by the Library.
            # Recovery (autosave off) never receives a publication ticket.
            if fresh and result["recovery_ticket"] == ticket:
                result["picture"] = dict(path=path, revision=revision,
                    grade_identity=identity(desired), edited=grade_key(desired) != grade_key(state.get("default")),
                    available_at=available_at)
            ended = perf_counter()
            log("grade_save_timing", photo=path, duration_ms=(ended-started)*1000,
                lock_wait_ms=((locked-started)+(relocked-preflight))*1000,
                recovery_ms=(prepared-locked)*1000, preflight_ms=(preflight-prepared)*1000,
                register_ms=(registered-relocked)*1000, schedule_ms=(scheduled-registered)*1000,
                status_ms=(ended-scheduled)*1000)
            return result

    def merge(self, path, document):
        # A queued Keep both adds the sibling only if its chosen grade still
        # passes the same writer guard. They publish in one atomic replacement.
        copies = getattr(self.marks, "copies", None)
        additions = []
        if copies: copies.merge(path, document, resolution_copies=additions)
        self.merge_item(path, document, resolution_copies=additions)
        if additions:
            items = document.get("virtual_copies", [])
            for identifier, marks, imported, default in additions:
                if not any(copy["photo_id"] == identifier for copy in items):
                    items.append(copies.new_item(items, marks, imported if imported is not None else default,
                                                 default, identifier=identifier))
            document["virtual_copies"] = items
        return document

    def merge_item(self, path, document, include_history=True, resolution_copies=None):
        with self.marks._lock:
            state = self._get(path)
            if state.get("pending"):
                from .saved_grades import notice
                from .library_documents import identity
                raw_grade = document.get("grade")
                if (not state.get("resolving_grade") and raw_grade is not None and notice(validate_saved_document(raw_grade))
                        and state.get("grade_read_consent") != identity(raw_grade)):
                    self._hold_conflict(path, state, raw_grade, caller="writer")
                    return document
                if self._check(path, state, raw_grade, caller="writer"):
                    return document  # Other fields still save, with the external grade intact.
            elif "held_grade" in state:
                return document
            history = deepcopy(document.get("grade_history", {}))
            for field in ("session_start", "previous_grade"):
                if field in state and (include_history or state.get("pending")): history[field] = deepcopy(state[field])
            if state.get("grade_backups"):
                history["grade_backups"] = deepcopy(state["grade_backups"])
            if history: document["grade_history"] = history
            if not state.get("pending"):
                return document
            document["grade"] = state["desired"]
            document["grade_default"] = state.get("default")
            if resolution_copies is not None and state.get("resolution_copy"):
                resolution_copies.append((state["resolution_copy"], document.get("marks", {}), state.get("baseline"), state.get("default")))
            return document

    def acknowledge(self, path, document):
        if getattr(self.marks,"copies",None): self.marks.copies.acknowledge(path,document)
        self.acknowledge_item(path,document)

    def acknowledge_item(self, path, document):
        state = self._get(path)
        if state.get("pending") and grade_key(document.get("grade")) == grade_key(state.get("desired")):
            state.update(baseline=state["desired"], indexed_grade=state["desired"], pending=False)
            state.pop("import_waiting", None)
            if same_saved_snapshot(state.get("recovery"), state["desired"]):
                state.pop("recovery", None)
            if state.pop("resolution_copy", None):
                self.manage.copies_version += 1
            for field in ("desired", "desired_recovery_version", "held_grade", "held_recovery_version", "resolving_grade"):
                state.pop(field, None)
            self._put(path, state)
            log("grade_saved", photo=path, action="whole settings file replaced")

    def status(self, session_id, *, name=None):
        with self.marks._lock:
            path = self.path(session_id)
            state = self._get(path)
            source = str(self.marks.source_path(path))
            reason = self.marks._rows([source]).get(source, {}).get("write_reason", "")
            conflict = bool(state.get("conflict"))
            review = {"external_fingerprint": self.manage.signature(state.get("external"))} if conflict else {}
            with self.store._lock:
                session = self.store.get(session_id)
                return {"conflict": conflict, "pending": bool(state.get("pending")), **review,
                        "copy_removed": bool(state.get("copy_removed")),
                        "dirty": bool(session.dirty), "reason": reason, "revision": session.edit_revision,
                        "grade_notice": session.grade_notice, **(name or {}), **self.recovery_info(session)}

    def check(self, session_id, unsaved=False):
        path = self.path(session_id)
        self.wait_path(path)
        current = self.store.current()
        if current and str(current.session_id) != session_id and self.sessions.get(str(current.session_id)) == path:
            return {"session": current.to_payload().model_dump(mode="json"), "dirty": current.dirty}
        if not self.marks.source_path(path).parent.is_dir():
            return self.status(session_id)
        with self.marks._lock:
            before_read = deepcopy(self._get(path).get("baseline"))
        physical = self.marks.source_path(path)
        try:
            document = self.marks._document(physical)
            if is_copy(path):
                with self.marks._lock:
                    if self.marks.copies.observe_grade_presence(path, document):
                        return self.status(session_id)
                    document = self.marks.copies.item_document(path, document)
        except (ValueError, OSError):
            return self.status(session_id)
        document = document or {}
        grade = document.get("grade")
        name = {"name": document.get("name")} if is_copy(path) else {}
        with self.marks._lock:
            state = self._get(path)
            if grade_key(state.get("baseline")) != grade_key(before_read):
                return self.status(session_id, name=name)
            with self.store._lock:
                dirty = self.store.get(session_id).dirty
            if "held_grade" in state and not state.get("pending"):
                self._check(path, state, grade, caller="check")
            elif grade_key(grade) != grade_key(state.get("baseline")):
                if unsaved or dirty or state.get("pending") or state.get("conflict") or state.get("import_waiting"):
                    self._check(path, state, grade, caller="check")
                else:
                    result = self.status(session_id, name=name)
                    if not result["dirty"] and result["recovery_durable"]:
                        result.update(reload=True, grade=grade)
                    return result
            elif state.get("conflict"):
                self._check(path, state, grade, caller="check")
            return self.status(session_id, name=name)

    def resolve(self, session_id, choice, external_fingerprint, expected_revision):
        return self.manage.resolve_session(session_id, choice, external_fingerprint, expected_revision)

    def attention(self):
        groups = {}
        for path, value in self.marks._query("SELECT path, state FROM photo_grades"):
            state = json.loads(value)
            if state.get("conflict"):
                folder = str(self.marks.source_path(path).parent)
                removed = state.get("copy_removed", False)
                reason = "grade_copy_removed" if removed else "grade_conflict"
                group = groups.setdefault((folder, reason), {"folder": folder, "reason": reason, "count": 0,
                    "photos": [], "explanation": "virtual copy removed elsewhere; grade kept in Library" if removed else
                    "grade changed elsewhere; saving paused; resolve in Grade"})
                group["count"] += 1
                group["photos"].append(path)
        return list(groups.values())

    def recover_grades(self, choices, action):
        from .library_documents import LibraryDocuments
        from .saved_grades import notice
        from .library_picture_errors import PictureErrors
        if action not in ("continue", "original", "leave", "dismiss"):
            raise ValueError("Choose Continue without them, Revert to original or Leave as is.")
        errors = getattr(self.marks, "picture_errors", None) or PictureErrors(self.marks)
        paths = [str(self.marks._path(choice["path"])) for choice in choices]
        with self.store.recovery_guard(paths, library=True):
            targets, originals = {}, {}
            for path, choice in zip(paths, choices):
                if choice["revision"] != errors.revision(path):
                    raise ValueError("The photo or settings changed. Review it again before choosing.")
                raw = LibraryDocuments(self.marks).request(path)["grade"]
                if raw is None: continue
                saved = validate_saved_document(raw)
                report = notice(saved) or (errors.get(path) or {}).get("notice")
                if not report: continue
                skipped = {i["repair_id"] for i in report["issues"] if "repair_id" in i}
                if skipped: saved.repairs = [r for r in saved.repairs if r.id not in skipped]
                if action in ("leave", "dismiss"):
                    if action == "dismiss":
                        if any(item["kind"] != "look" for item in report["issues"]):
                            raise ValueError("Unreadable or newer grades need a choice before their warning can be dismissed.")
                        record = errors.observe_grade(path, report)
                        errors.save({**record, "ignored": True})
                    continue
                originals[path] = deepcopy(raw)
                targets[path] = (saved.model_dump(mode="json") if action == "continue" else
                                 self.store.prepare_session(self.marks.source_path(path), owns_source_path=False).edit_document().model_dump(mode="json") if self.history.current(path) else None)
            # Durable backup precedes both live-session replacement and writer work.
            for path, raw in originals.items():
                state = self._get(path)
                doc = self.marks._document(Path(path)) or {}
                backups = state.setdefault("grade_backups", deepcopy(doc.get("grade_history", {}).get("grade_backups", [])))
                if raw not in backups: backups.append(raw)
                state["previous_grade"] = deepcopy(raw)
                from .library_documents import identity
                state["grade_read_consent"] = identity(raw)
                self._put(path, state)
            for path in targets:
                session = self.history.current(path)
                if session: session.grade_notice = None; session.grade_original = None
            result = self.history.rewrite(list(targets), targets=targets, save_open=True, allow_protected=True)
            for path in targets:
                session = self.history.current(path)
                if session: session.grade_notice = None; session.grade_original = None
                errors.clear(path)
            return result

    def _remove_stored_recovery(self, path):
        state = self._get(path)
        if "recovery" in state:
            del state["recovery"]
            if not state.get("pending") and "held_grade" not in state:
                self.clear_copy_removal(state)
            self._put(path, state)

    def discard_recovery(self, session_id):
        # The DB lane excludes an in-flight write or a worker that has merely
        # selected a ticket. Don't drain/retry the draft the user is discarding.
        with self.marks._lock:
            with self.store._lock:
                session = self.store.get(session_id)
                path = self.path(session_id)
                revision = session.edit_revision
                ticket = getattr(session, "_recovery_ticket", None)
            # Disk-full can still serve reads. If no draft was committed there
            # is nothing to write, so discard can succeed on that volume.
            self._remove_stored_recovery(path)
            with self.store._lock:
                if (self.store._current is not session or self.path(session_id) != path
                        or session.edit_revision != revision or getattr(session, "_recovery_ticket", None) != ticket):
                    raise ValueError("The grade changed while discarding. Review the latest edits before leaving.")
                self.recovery.cancel_path(path)
                session._recovery_draft = session._recovery_ticket = None
