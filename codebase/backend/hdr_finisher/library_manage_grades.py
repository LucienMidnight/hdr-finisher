"""Reviewed grade choices run one photo at a time in the settings writer."""
from collections import deque
import json
from pathlib import Path
from time import time
from uuid import uuid4

from .library_copies import SEPARATOR, source
from .library_diagnostics import log
from .library_grades import date_grade, grade_saved_at


def newer(local, imported):
    here, there = grade_saved_at(local), grade_saved_at(imported)
    if here is None or there is None or here == there:
        return None
    return "file" if there > here else "mine"


def saved_at(grade):
    date = grade_saved_at(grade)
    return date.isoformat() if date else None


class ManageGrades:
    def __init__(self, grades):
        self.grades = grades
        self.marks = grades.marks
        self.writer = self.marks.writer
        self.recent = deque(maxlen=12)
        self.completed = self.total = self.skipped = self.copies_version = 0
        self.undo_batches = {}
        with self.marks._lock, self.marks._connect() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS manage_grade_writes (
                path TEXT PRIMARY KEY, batch TEXT NOT NULL, plan TEXT NOT NULL,
                prepared TEXT, retry_at REAL NOT NULL DEFAULT 0)""")
        db.close()

    def signature(self, grade):
        # Review guards use the exact grade, including its date. Picture
        # identity deliberately ignores the date and other non-pixel data.
        return self.writer.fingerprint(grade)

    def review(self, paths):
        # Paths already come from indexed selection rows. No path resolution
        # or photo-drive I/O is needed to build or redisplay the review.
        paths = list(dict.fromkeys(paths))
        rows = []
        for start in range(0, len(paths), 800):
            chunk = paths[start:start + 800]
            states = self.grades.states_for(chunk, imports_only=True)
            for path in chunk:
                if path not in states:
                    continue
                state = states[path]
                local, imported = state.get("baseline"), state.get("indexed_grade")
                rows.append({"path": path, "local": self.signature(local), "imported": self.signature(imported),
                             "local_date": saved_at(local), "imported_date": saved_at(imported),
                             "newer": newer(local, imported)})
        return {"selected": len(paths), "rows": rows}

    def enqueue(self, rows, choice, retain):
        batch = uuid4().hex
        # Selecting again is allowed while another batch runs, but a photo
        # already queued keeps its original reviewed choice.
        def commands():
            for row in rows:
                plan = {key: row[key] for key in ("local", "imported")}
                plan.update(choice=choice, retain=retain, copy=uuid4().hex if choice == "both" else None)
                yield row["path"], batch, json.dumps(plan)
        with self.marks._lock:
            db = self.marks._connect()
            try:
                with db:
                    db.executemany("""INSERT OR IGNORE INTO manage_grade_writes (path, batch, plan)
                        SELECT path, ?, ? FROM photo_grades WHERE path=?""",
                        ((batch, plan, path) for path, batch, plan in commands()))
                    count = db.total_changes
            finally:
                db.close()
            if count:
                if self.status()["waiting"] == count:
                    self.completed = self.total = self.skipped = 0
                    self.recent.clear()
                self.total += count
        self.writer.wake()
        return {"queued": count}

    def status(self):
        waiting = self.marks._query("SELECT COUNT(*) FROM manage_grade_writes")[0][0]
        return {"waiting": waiting, "done": self.completed, "total": max(self.total, waiting + self.completed),
                "skipped": self.skipped, "recent": list(self.recent), "copies_version": self.copies_version}

    @staticmethod
    def item(document, path):
        if SEPARATOR not in path:
            return document
        identifier = path.split(SEPARATOR, 1)[1]
        return next((item for item in document.get("virtual_copies", []) if item["photo_id"] == identifier), None)

    def _save_prepared(self, path, batch, prepared):
        db = self.marks._connect()
        try:
            with db:
                db.execute("UPDATE manage_grade_writes SET prepared=? WHERE path=? AND batch=?",
                           (json.dumps(prepared), path, batch))
        finally:
            db.close()

    def _exact_grade(self, document, path):
        item = self.item(document or {}, path)
        return None if item is None else item.get("grade")

    def _queue_done(self, db, path, batch):
        if batch:
            db.execute("DELETE FROM manage_grade_writes WHERE path=? AND batch=?", (path, batch))

    def _finish(self, path, batch, prepared, live_id=None):
        state = self.grades._get(path)
        chosen, other = prepared["chosen"], prepared["other"]
        if prepared["retain"]:
            state["previous_grade"] = other
        state.update(baseline=chosen, indexed_grade=chosen, conflict=False, pending=False)
        for field in ("external", "import_waiting", "desired"):
            state.pop(field, None)
        with self.grades.store._lock:
            session = self.grades.history.current(path)
            unchanged = live_id and session and str(session.session_id) == live_id and session.edit_revision == prepared["revision"]
            if unchanged:
                state.pop("recovery", None)
        db = self.marks._connect()
        try:
            with db:
                db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))
                copy = prepared.get("copy")
                if copy:
                    copy_key = source(path) + SEPARATOR + copy["photo_id"]
                    copy_state = {"baseline": copy["grade"], "indexed_grade": copy["grade"], "default": copy["grade_default"]}
                    db.execute("INSERT OR IGNORE INTO photo_grades VALUES (?, ?)", (copy_key, json.dumps(copy_state)))
                self._queue_done(db, path, batch)
        finally:
            db.close()
        with self.grades.store._lock:
            session = self.grades.history.current(path)
            if unchanged and session and str(session.session_id) == live_id and session.edit_revision == prepared["revision"]:
                session.dirty = False
                session._recovery_draft = session._recovery_ticket = None
            elif not live_id and session and prepared["choice"] == "file":
                self.grades.reload_after_manage = str(session.session_id)
        if copy:
            self.copies_version += 1
        if batch:
            self.completed += 1
            self._remember_undo(batch, path, prepared)
        log("grade_conflict_resolved", photo=path, choice=prepared["choice"], retained=prepared["retain"])

    def _skip(self, path, batch, reason, document=None):
        with self.marks._lock:
            if document is not None:
                state = self.grades._get(path)
                if state:
                    self.grades._observe_grade(state, self._exact_grade(document, path))
                    self.grades._put(path, state)
            db = self.marks._connect()
            try:
                with db:
                    self._queue_done(db, path, batch)
            finally:
                db.close()
            self.completed += 1
            self.skipped += 1
            self.recent.append({"path": path, "reason": reason})
        log("manage_grades_skipped", photo=path, reason=reason)

    def _attempt(self, path, plan, batch=None, prepared=None, live_id=None):
        """Called in the one writer lane, both for the queue and Grade."""
        physical = Path(source(path))
        if not physical.is_file():
            return "The photo is missing or its folder is offline.", None
        if getattr(self.marks, "file_commands", None) and self.marks.file_commands.blocked(physical):
            return "A photo file command is in progress.", None
        document = self.marks._document(physical)
        fingerprint = self.writer.fingerprint(document)
        item = self.item(document or {}, path)
        if item is None:
            return "The virtual copy is no longer available.", document
        imported = item.get("grade")
        if prepared:
            copy = prepared.get("copy")
            copy_key = str(physical) + SEPARATOR + copy["photo_id"] if copy else None
            # After a stop during acknowledgement, even a later marks-only
            # save must not create another copy or reverse our replacement.
            retained = not prepared["retain"] or "previous_grade" in item.get("grade_history", {}) and item["grade_history"]["previous_grade"] == prepared["other"]
            if fingerprint == prepared["fingerprint"] or (
                    imported == prepared["chosen"] and retained and
                    (not copy_key or self._exact_grade(document, copy_key) == copy["grade"])):
                with self.marks._lock:
                    if self.grades._get(path).get("pending") or self.writer._snapshot(str(physical)):
                        return "retry", None
                    if getattr(self.marks, "copies", None):
                        self.marks.copies.acknowledge(str(physical), document)
                    self._finish(path, batch, prepared)
                return "done", None
        if self.signature(imported) != plan["imported"]:
            return "The imported grade changed again after review.", document or {}
        if not live_id and self.writer._snapshot(str(physical)):
            return "retry", None
        state = self.grades._get(path)
        local = state.get("baseline")
        if self.signature(local) != plan["local"] or state.get("pending"):
            return "This computer's grade changed after review.", None
        if not live_id and not state.get("import_waiting"):
            return "There is no longer an imported grade waiting.", None
        session = self.grades.history.current(path)
        revision = None
        if live_id:
            with self.grades.store._lock:
                session = self.grades.store.get(live_id)
                revision = session.edit_revision
                local = date_grade(session.edit_document().model_dump(mode="json"), local)
        elif session and session.dirty:
            return "The photo has unsaved edits in Grade.", None
        choice = newer(local, imported) if plan["choice"] == "newer" else plan["choice"]
        if choice is None:
            return "The save dates do not pick a newer grade.", None
        if live_id and choice != "file" and self.writer._snapshot(str(physical)):
            self.writer.wake()
            raise ValueError("This photo has settings waiting to be written. Try the grade choice again when they are saved.")
        if choice == "file":
            chosen, other = imported, local
        else:
            chosen, other = local, imported
        copy = None
        if choice != "file":
            default = item.get("grade_default") or state.get("default")
            if not document:
                row = self.marks._rows([path]).get(path)
                document = self.marks._new_document(row or {"path": path, "photo_id": uuid4().hex})
                item = document
            if chosen is None:
                item.pop("grade", None)
            else:
                item["grade"] = chosen
            if default and not item.get("grade_default"):
                item["grade_default"] = default
            if plan["retain"]:
                item.setdefault("grade_history", {})["previous_grade"] = other
            if choice == "both":
                items = document.setdefault("virtual_copies", [])
                copy = self.marks.copies.new_item(items, item.get("marks", {}), imported if imported is not None else default, default,
                                                  identifier=plan["copy"])
                items.append(copy)
        outcome = {"chosen": chosen, "other": other, "retain": plan["retain"], "choice": choice, "copy": copy,
                   "revision": revision,
                   "fingerprint": self.writer.fingerprint(document) if choice != "file" else fingerprint}

        def current():
            if self.writer._stop.is_set() or (
                    getattr(self.marks, "file_commands", None) and self.marks.file_commands.blocked(physical)):
                return False
            fresh = self.grades._get(path)
            if self.signature(fresh.get("baseline")) != plan["local"] or fresh.get("pending"):
                return False
            if live_id:
                if choice != "file" and self.writer._snapshot(str(physical)):
                    return False
                with self.grades.store._lock:
                    active = self.grades.history.current(path)
                    return active is not None and str(active.session_id) == live_id and active.edit_revision == revision
            active = self.grades.history.current(path)
            return not (active and active.dirty or self.writer._busy() or self.writer._paused
                        or self.writer._snapshot(str(physical)))

        # Retained previous grades and new copies are in the same atomic
        # settings replacement as the chosen grade. Choosing the on-disk
        # grade needs no rewrite and uses Grade's existing durable history.
        if choice == "file":
            with self.marks._lock:
                if not current():
                    return "retry", None
                with self.marks._lock.photo_io():
                    actual = self.marks._document(physical)
                if self.signature(self._exact_grade(actual, path)) != plan["imported"]:
                    return "The imported grade changed again after review.", actual or {}
                self._finish(path, batch, outcome, live_id)
            return "done", outcome
        if batch:
            self._save_prepared(path, batch, outcome)
        if self.marks._write_sidecar(physical, document, fingerprint=fingerprint, current=current,
                                    committed=lambda: self._finish(path, batch, outcome, live_id)):
            return "done", outcome
        actual = self.marks._document(physical)
        if self.signature(self._exact_grade(actual, path)) != plan["imported"]:
            return "The imported grade changed again before writing.", actual or {}
        # A non-grade change during preparation is merged when retried.
        return "retry", None

    def drain(self):
        rows = self.marks._query("SELECT path, batch, plan, prepared FROM manage_grade_writes WHERE retry_at <= ? ORDER BY rowid LIMIT 128", (time(),))
        for path, batch, plan, prepared in rows:
            with self.writer._lane:
                if self.writer._stop.is_set() or self.writer._busy() or self.writer._paused:
                    break
                try:
                    result, document = self._attempt(path, json.loads(plan), batch, json.loads(prepared) if prepared else None)
                except (ValueError, OSError) as error:
                    self._skip(path, batch, str(error))
                    continue
                if result == "retry":
                    db = self.marks._connect()
                    try:
                        with db:
                            db.execute("UPDATE manage_grade_writes SET retry_at=? WHERE path=? AND batch=?",
                                       (time() + 1, path, batch))
                    finally:
                        db.close()
                elif result != "done":
                    self._skip(path, batch, result, document)
        if len(rows) == 128 and not (self.writer._busy() or self.writer._paused):
            self.writer.wake()
        live = {row[0] for row in self.marks._query("SELECT DISTINCT batch FROM manage_grade_writes")}
        self.undo_batches = {batch: entry for batch, entry in self.undo_batches.items() if batch in live}

    def resolve_session(self, session_id, choice, imported):
        path = self.grades.path(session_id)
        if choice == "cancel":
            return self.grades.status(session_id)
        self.grades.wait_path(path)
        state = self.grades._get(path)
        plan = {"local": self.signature(state.get("baseline")), "imported": self.signature(imported),
                "choice": choice, "retain": True, "copy": uuid4().hex if choice == "both" else None}
        with self.writer._lane:
            result, outcome = self._attempt(path, plan, live_id=session_id)
        if result != "done":
            self.grades.check(session_id, unsaved=True)
            status = self.grades.status(session_id)
            return {**status, "changed_again": True} if status["conflict"] else status
        status = self.grades.status(session_id)
        return {**status, "reload": True, "grade": outcome["chosen"]} if choice == "file" and not status["dirty"] else status

    def _remember_undo(self, batch, path, result):
        if batch not in self.undo_batches:
            outcomes = {}
            entry = {"file_command": True, "command": lambda: self._undo(batch, outcomes)}
            self.marks._undo.append(entry)
            self.undo_batches[batch] = outcomes
        copy = result["copy"]
        outcome = {
            "chosen": self.signature(result["chosen"]),
            "previous": self.signature(result["other"]),
            "copy_key": source(path) + SEPARATOR + copy["photo_id"] if copy else None,
            "copy_signature": self.signature(copy) if copy else None,
        }
        # The normal retained case already owns a durable previous grade.
        # Do not keep a second copy of every full document in memory.
        if not result["retain"]:
            outcome["undo_grade"] = result["other"]
        self.undo_batches[batch][path] = outcome

    def _undo(self, batch, outcomes):
        # Use the Library's guarded grade rewrite and virtual-copy removal.
        # Finish the current apply before allowing its one undo entry to run.
        with self.writer._lane:
            if self.marks._query("SELECT 1 FROM manage_grade_writes WHERE batch=? LIMIT 1", (batch,)):
                raise ValueError("Wait for Manage Grades to finish before undoing it.")
            copies = [result["copy_key"] for result in outcomes.values() if result["copy_key"]]
            with self.grades.store.recovery_guard([*outcomes, *copies], library=True):
                expected, targets = {}, {}
                for path, result in outcomes.items():
                    document = self.marks._document(Path(source(path)))
                    expected[path] = self._exact_grade(document, path)
                    if self.signature(expected[path]) != result["chosen"]:
                        raise ValueError("A grade changed after Manage Grades. Undo left it untouched.")
                    if result["copy_key"]:
                        key = result["copy_key"]
                        if self.signature(self.item(document or {}, key)) != result["copy_signature"] or self.grades.history.current(key):
                            raise ValueError("A new virtual copy changed or is open in Grade. Undo left it untouched.")
                    if "undo_grade" in result:
                        targets[path] = result["undo_grade"]
                    else:
                        state = self.grades._get(path)
                        if "previous_grade" not in state or self.signature(state["previous_grade"]) != result["previous"]:
                            raise ValueError("A previous grade changed after Manage Grades. Undo left it untouched.")
                        targets[path] = state["previous_grade"]
                changed = self.grades.history.rewrite(list(outcomes), targets=targets, expected=expected,
                    undo=False, save_open=True, preserve_dates=True)
                if copies:
                    self.marks.copies.remove_many(copies, undo=False, skip_open=False)
                    changed["copies_changed"] = True
                return changed
