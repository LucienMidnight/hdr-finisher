"""One session-start and previous grade per item; one bulk undo command."""
from copy import deepcopy
from pathlib import Path
from uuid import uuid4
from .models import EditDocument
from .projects import validate_saved
from .library_recovery_writer import record_recovery
from .library_grades import queue_local_grade, date_grade, grade_key, matches_loaded_grade
from .library_diagnostics import log

TARGETS = ("original", "saved", "session", "previous")


def same_grade(current, target, state, document, session=None):
    # No saved grade displays the normal starting grade, including on closed items.
    default = state.get("default") or document.get("grade_default")
    current = current if current is not None else default
    target = target if target is not None else default
    if session is not None:
        return matches_loaded_grade(current, target)
    return grade_key(current) == grade_key(target)

class LibraryHistory:
    def __init__(self, grades):
        self.grades = grades
        self.run = uuid4().hex

    def current(self, path):
        session = self.grades.store._current
        if session and self.grades.sessions.get(str(session.session_id)) == path: return session

    def target(self, state, document, kind, session=None):
        default = state.get("default") or document.get("grade_default")
        if kind == "original": return deepcopy(default) if session else None
        if kind == "saved": return deepcopy(document.get("grade") or default)
        field = "session_start" if kind == "session" else "previous_grade"
        if field not in state: raise ValueError("That photo has no grade to restore for this choice.")
        return deepcopy(state[field] if state[field] is not None or not session else default)

    def indexed_availability(self, values):
        """Paint the Library's menu without preflighting the whole selection.
        The actual revert still reads and validates every affected sidecar.
        """
        paths = list(dict.fromkeys(values))
        result = {kind: 0 for kind in TARGETS}
        for start in range(0, len(paths), 800):
            chunk = paths[start:start + 800]
            states = self.grades.states_for(chunk)
            for path in chunk:
                state = states.get(path, {})
                session = self.current(path)
                if state or session:
                    document = {"grade": state.get("indexed_grade", state.get("baseline"))}
                    self.count_available(state, document, session, result)
        return {"counts": result}

    def count_available(self, state, document, session, result):
        current = session.edit_document().model_dump(mode="json") if session else state.get("desired") if state.get("pending") else document.get("grade")
        for kind in TARGETS:
            if kind == "saved" and not session: continue
            try: target = self.target(state, document, kind, session)
            except ValueError: continue
            if not same_grade(current, target, state, document, session): result[kind] += 1

    def available(self, values):
        grades = self.grades; marks = grades.marks
        paths = list(dict.fromkeys(str(marks._path(p)) for p in values))
        with grades.store.recovery_guard(paths, library=True):
            documents = marks._documents(paths)
            marks.read(paths, documents=documents, canonical=True)
            result = {kind: 0 for kind in TARGETS}
            for path, document in zip(paths, documents):
                document = document or {}; state = grades._get(path)
                session = self.current(path)
                self.count_available(state, document, session, result)
            return {"counts": result}

    def revert(self, values, kind):
        if kind not in TARGETS: raise ValueError("Choose a grade to restore.")
        return self.rewrite(values, kind=kind)

    def rewrite(self, values, *, kind=None, targets=None, expected=None, undo=True, save_open=False, allow_protected=False, preserve_dates=False):
        grades = self.grades; marks = grades.marks
        paths = list(dict.fromkeys(str(marks._path(p)) for p in values))
        with grades.store.recovery_guard(paths, library=True):
            documents = marks._documents(paths)  # Validate every file before changing any item.
            records = marks.read(paths, documents=documents, canonical=True)["photos"]
            plans = []
            for path, document, row in zip(paths, documents, records):
                document = document or {}; state = grades._get(path); session = self.current(path)
                from .saved_grades import notice
                raw_grade = document.get("grade")
                if not allow_protected and kind != "original" and raw_grade is not None and notice(validate_saved(EditDocument, raw_grade)):
                    raise ValueError("This grade needs a choice before replacing it. Review its warning first.")
                if state.get("conflict") or state.get("import_waiting"):
                    if expected is not None:
                        raise ValueError("A grade changed since the Library command. Resolve it before undoing. Nothing was overwritten.")
                    raise ValueError(f"Resolve the grade that changed elsewhere for {marks.source_path(path).name} before replacing it. No grades were changed.")
                online = marks.source_path(path).parent.is_dir()
                if not online and not document.get("grade"):
                    document["grade"] = deepcopy(state.get("desired") if state.get("pending") else state.get("indexed_grade", state.get("baseline")))
                if online and (state.get("pending") or session):
                    if grades._check(path, state, document.get("grade"), caller="history"):
                        raise ValueError("The grade changed elsewhere; nothing was reverted.")
                elif not state.get("pending"): state["baseline"] = deepcopy(document.get("grade"))
                accepted = state.get("desired") if state.get("pending") else document.get("grade")
                current = session.edit_document().model_dump(mode="json") if session else accepted
                if session and accepted is not None and matches_loaded_grade(current, accepted):
                    # The edit payload has no save metadata. An exact grade
                    # kept for Undo must retain the accepted version's date.
                    current["saved_at"] = accepted.get("saved_at")
                if raw_grade is not None and notice(validate_saved(EditDocument, raw_grade)):
                    current = deepcopy(raw_grade)
                    backups = state.setdefault("grade_backups", deepcopy(document.get("grade_history", {}).get("grade_backups", [])))
                    if raw_grade not in backups: backups.append(deepcopy(raw_grade))
                    if allow_protected or kind == "original":
                        from .library_documents import identity
                        state["grade_read_consent"] = identity(raw_grade)
                expected_grade = expected[path] if expected is not None else None
                if expected is not None and session and expected_grade is None:
                    expected_grade = state.get("default")
                if expected is not None:
                    unchanged = (matches_loaded_grade(current, expected_grade) if session
                                 else grade_key(current) == grade_key(expected_grade))
                    if not unchanged:
                        raise ValueError("A grade changed since the revert; Undo was left available and nothing was overwritten.")
                if kind == "saved" and not session: continue
                try: target = deepcopy(targets[path]) if targets is not None else self.target(state, document, kind, session)
                except ValueError: continue
                if session and target is None: target = deepcopy(state.get("default"))
                if same_grade(current, target, state, document, session) and not (allow_protected or kind == "original" and raw_grade is not None and notice(validate_saved(EditDocument, raw_grade))): continue
                if target is not None: validate_saved(EditDocument, target)
                plans.append((path, document or None, row, state, session, current, target))
            # Copy grades share their source's write, not its copy-list or
            # marks transaction. Read physical sidecars before changing any item.
            physical_documents = {}
            original_documents = dict(zip(paths, documents))
            for path, _, _, _, session, _, _ in plans:
                if not session or save_open:
                    physical = marks.source_path(path)
                    key = str(physical)
                    if key not in physical_documents:
                        physical_documents[key] = original_documents[key] if key in original_documents else marks._document(physical)
            before = {p: deepcopy(old) for p, _, _, _, _, old, _ in plans}
            after = {p: deepcopy(target) for p, _, _, _, _, _, target in plans}
            # Keep the losing grade durably before replacing even an open session.
            for path, _, _, state, session, current, target in plans:
                if state.get("session_run") != self.run:
                    state["session_start"] = deepcopy(current)
                    state["session_run"] = self.run
                state["previous_grade"] = deepcopy(current)
                if session: record_recovery(state, deepcopy(current))
                grades._put(path, state)
            rows = []; opened = None; pending = {}
            for path, document, row, state, session, current, target in plans:
                if session:
                    model = validate_saved(EditDocument, target)
                    if model.source == session.source_reference() and model.interpretation_override == session.interpretation_override:
                        grades.store.replace_edit_document(str(session.session_id), model, session.edit_revision, capture_recovery=False)
                    else:
                        from .projects import open_document
                        session = open_document(grades.store, model, marks.source_path(path))
                        grades.sessions[str(session.session_id)] = path
                        grades.starts[str(session.session_id)] = deepcopy(target)
                    applied = session.edit_document().model_dump(mode="json")
                    # A live paste/undo queues the document that actually opened,
                    # including any adjustments made during source preparation.
                    session.dirty = save_open or kind != "saved" or not matches_loaded_grade(applied, model)
                    session._grade_store = grades.store
                    session._recovery_draft = session._recovery_ticket = None
                    state = grades._get(path)
                    if session.dirty: record_recovery(state, applied)
                    else: state.pop("recovery", None)
                    grades._put(path, state)
                    opened = session
                    if save_open:
                        target = {**applied, "saved_at": target.get("saved_at")}
                        after[path] = target
                if not session or save_open:
                    queue_local_grade(state, target if preserve_dates else date_grade(target, document.get("grade") if document else None))
                    pending[path] = deepcopy(state)
                    row["photo_id"] = row["photo_id"] or uuid4().hex; row["storage"] = "database"
                    rows.append(row)
            if rows:
                def finalize(db):
                    import json
                    for path, state in pending.items():
                        db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))
                marks.queue_grades(physical_documents, finalize)
                if opened and save_open:
                    # The recovery guard still holds the live session lock.
                    opened.dirty = False
            if undo and plans:
                marks._undo.append({"recovery_paths": before,
                                    "command": lambda: self.rewrite(list(before), targets=before, expected=after, undo=False, save_open=save_open, preserve_dates=True)})
            descriptions = grades.describe([row["path"] for row in rows])
            for row in rows:
                row.update(descriptions.get(row["path"], {}))
            log("grade_revert", target=kind or "undo", count=len(plans), action="previous grade retained")
            payload = opened.to_payload().model_dump(mode="json") if opened else None
            return {"photos": rows, "count": len(plans), "session": payload, "warnings": [], "undo_available": bool(marks._undo), "grade_changed": True}
