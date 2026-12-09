"""Reviewed grade choices run one photo at a time in the settings writer."""
from collections import deque
from copy import deepcopy
import json
from pathlib import Path
import re
from time import time
from uuid import uuid4

from .library_copies import SEPARATOR, source
from .library_diagnostics import log
from .library_grades import (
    copy_local_intent, date_grade, grade_saved_at, local_grade, matches_loaded_grade, queue_local_grade, same_saved_snapshot,
)
from .library_settings_writer import REASONS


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
        self.undo_batches = set()
        with self.marks._lock, self.marks._connect() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS manage_grade_writes (
                path TEXT PRIMARY KEY, batch TEXT NOT NULL, plan TEXT NOT NULL,
                prepared TEXT, retry_at REAL NOT NULL DEFAULT 0)""")
            # Library Undo is session-only. Large losing grades nevertheless
            # stay on disk for as long as their Undo entry is available.
            db.execute("""CREATE TABLE IF NOT EXISTS manage_grade_undo (
                batch TEXT NOT NULL, path TEXT NOT NULL, outcome TEXT NOT NULL,
                PRIMARY KEY (batch, path))""")
            db.execute("DELETE FROM manage_grade_undo")
            db.execute("""CREATE INDEX IF NOT EXISTS grade_import_paths ON photo_grades(path)
                WHERE json_extract(state, '$.import_waiting') = 1""")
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
                local, imported = local_grade(state), state.get("indexed_grade")
                rows.append({"path": path, "local": self.signature(local), "imported": self.signature(imported),
                             "local_date": saved_at(local), "imported_date": saved_at(imported),
                             "newer": newer(local, imported), "copy_removed": bool(state.get("copy_removed"))})
        return {"selected": len(paths), "rows": rows}

    def restore_copy(self, path):
        self.grades.wait_path(path)
        rows = [row for row in self.review([path])["rows"] if row["copy_removed"]]
        if not rows:
            raise ValueError("There is no removed copy waiting to be restored.")
        return self.enqueue(rows, "restore_copy", False)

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
                    self.completed = self.total = 0
                self.total += count
        self.writer.wake()
        return {"queued": count}

    def status(self):
        with self.marks._lock:
            waiting = self.marks._query("SELECT COUNT(*) FROM manage_grade_writes")[0][0]
            return {"waiting": waiting, "done": self.completed, "total": max(self.total, waiting + self.completed),
                    "skipped": self.skipped, "recent": list(self.recent), "copies_version": self.copies_version}

    def dismiss_skips(self):
        with self.marks._lock:
            self.skipped = 0
            self.recent.clear()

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
        chosen, other = prepared["chosen"], prepared["other"]
        # The imported grade is a disk document, while recovery and a
        # live local choice are already loaded snapshots.
        use_file = prepared["choice"] == "file"
        matches_chosen = matches_loaded_grade if use_file else same_saved_snapshot
        matches_other = matches_loaded_grade if not use_file or not live_id else same_saved_snapshot
        db = self.marks._connect()
        try:
            with self.grades.store._lock, db:
                # The recovery writer bypasses the marks lock. Read and retire
                # matching drafts in one transaction, so a new draft can't be lost.
                db.execute("BEGIN IMMEDIATE")
                row = db.execute("SELECT state FROM photo_grades WHERE path=?", (path,)).fetchone()
                state = json.loads(row[0]) if row else {}
                if prepared["retain"]:
                    state["previous_grade"] = other
                state.update(baseline=chosen, indexed_grade=chosen, conflict=False, pending=False)
                for field in ("external", "import_waiting", "desired", "held_grade", "resolving_grade",
                              "resolution_copy", "copy_removed", "desired_recovery_version", "held_recovery_version"):
                    state.pop(field, None)
                session = self.grades.history.current(path)
                unchanged = live_id and session and str(session.session_id) == live_id and session.edit_revision == prepared["revision"]
                recovery = state.get("recovery")
                if recovery is not None and (unchanged if live_id else session is None):
                    if matches_chosen(recovery, chosen) or prepared["retain"] and matches_other(recovery, other):
                        state.pop("recovery", None)
                db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))
                copy = prepared.get("copy")
                if copy:
                    self.marks.copies.seed_grade(db, path, copy)
                self._queue_done(db, path, batch)
                if batch and not prepared.get("restored"):
                    self._remember_undo(batch, path, prepared, db=db)
        finally:
            db.close()
        with self.grades.store._lock:
            session = self.grades.history.current(path)
            if unchanged and session and str(session.session_id) == live_id and session.edit_revision == prepared["revision"]:
                session.dirty = not matches_chosen(session.edit_document().model_dump(mode="json"), chosen)
                if not session.dirty:
                    session._recovery_draft = session._recovery_ticket = None
        if copy or prepared.get("restored"):
            self.copies_version += 1
        if batch:
            self.completed += 1
        log("grade_conflict_resolved", photo=path, choice=prepared["choice"], retained=prepared["retain"])

    def _skip(self, path, batch, reason, document=None):
        with self.marks._lock:
            if document is not None and not (
                    SEPARATOR in path and self.marks.copies.observe_grade_presence(path, document)):
                state = self.grades._get(path)
                if state:
                    item = self.item(document, path)
                    self.grades._observe_grade(state, item.get("grade") if item is not None else None)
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
            return "offline", None
        if getattr(self.marks, "file_commands", None) and self.marks.file_commands.blocked(physical):
            return "A photo file command is in progress.", None
        document = self.marks._document(physical)
        fingerprint = self.writer.fingerprint(document)
        item = self.item(document or {}, path)
        removed = item is None
        imported = None if removed else item.get("grade")
        if prepared and not removed:
            copy = prepared.get("copy")
            copy_key = str(physical) + SEPARATOR + copy["photo_id"] if copy else None
            # After a stop during acknowledgement, even a later marks-only
            # save must not create another copy or reverse our replacement.
            retained = not prepared["retain"] or "previous_grade" in item.get("grade_history", {}) and item["grade_history"]["previous_grade"] == prepared["other"]
            if fingerprint == prepared["fingerprint"] or (
                    imported == prepared["chosen"] and retained and
                    (not copy_key or self._exact_grade(document, copy_key) == copy["grade"])):
                with self.marks._lock:
                    state = self.grades._get(path)
                    if not prepared.get("restored") and self.signature(local_grade(state)) != plan["local"]:
                        return "This computer's grade changed after review.", document
                    if state.get("pending") or self.writer._snapshot(str(physical)):
                        return "retry", None
                    if getattr(self.marks, "copies", None):
                        self.marks.copies.acknowledge(str(physical), document)
                    self._finish(path, batch, prepared)
                return "done", None
        restoring = plan["choice"] == "restore_copy"
        if removed != restoring:
            reason = "The virtual copy was removed. Restore it from Library Activity." if removed else "The virtual copy is available again. Review its grade before choosing."
            return reason, document or {}
        if self.signature(imported) != plan["imported"]:
            return "The imported grade changed again after review.", document or {}
        if not live_id:
            remaining = self._settings_blocker(str(physical))
            if remaining:
                return remaining, None
        state = self.grades._get(path)
        if restoring and not state.get("copy_removed"):
            return "There is no removed copy waiting to be restored.", None
        local = local_grade(state)
        # Activity's Restore is not a choice between two reviewed grades.
        # Take the latest intent at execution and guard it until replacement.
        local_signature = self.signature(local)
        if (not restoring or live_id) and local_signature != plan["local"]:
            return "This computer's grade changed after review.", None
        if not live_id and not state.get("import_waiting"):
            return "There is no longer an imported grade waiting.", None
        session = self.grades.history.current(path)
        revision = None
        if live_id:
            with self.grades.store._lock:
                session = self.grades.store.get(live_id)
                revision = session.edit_revision
                if revision != plan["revision"]:
                    return "The grade was edited again. Review your choice again.", None
                previous = local
                if restoring and not (previous or {}).get("saved_at"):
                    previous = state.get("held_grade", state.get("baseline"))
                local = date_grade(session.edit_document().model_dump(mode="json"),
                                   previous if previous is not None else state.get("default"))
        elif session:
            return "The photo is open in Grade. Open another photo, or resolve the change in Grade.", None
        choice = newer(local, imported) if plan["choice"] == "newer" else plan["choice"]
        if choice is None:
            return "The save dates do not pick a newer grade.", None
        if live_id and choice != "file" and (self.writer._paused or self.writer._snapshot(str(physical))):
            return "retry", None
        if choice == "file":
            chosen, other = imported, local
        elif restoring:
            chosen = local
            if chosen is not None and "saved_at" not in chosen:
                previous = state.get("held_grade", state.get("baseline")) or state.get("default")
                chosen = date_grade(chosen, previous)
            other = None
        else:
            chosen, other = local, imported
        # Selecting the file must not discard a local grade that was never
        # written to the photo's settings, even with normal retention off.
        retain = not restoring and (plan["retain"] or choice == "file" and (state.get("pending") or "held_grade" in state))
        copy = None
        if restoring:
            if document is None:
                row = self.marks._rows([str(physical)]).get(str(physical))
                document = self.marks._new_document(row or {"path": str(physical), "photo_id": uuid4().hex})
            items = document.setdefault("virtual_copies", [])
            item = self.marks.copies.new_item(items, {}, chosen, state.get("default"), identifier=path.split(SEPARATOR, 1)[1])
            items.append(item)
        elif choice != "file":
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
            if retain:
                item.setdefault("grade_history", {})["previous_grade"] = other
            if choice == "both":
                items = document.setdefault("virtual_copies", [])
                copy = self.marks.copies.new_item(items, item.get("marks", {}), imported if imported is not None else default, default,
                                                  identifier=plan["copy"])
                items.append(copy)
        outcome = {"chosen": chosen, "other": other, "retain": retain, "choice": choice, "copy": copy, "restored": restoring,
                   "revision": revision,
                   "fingerprint": self.writer.fingerprint(document) if choice != "file" else fingerprint}

        def current():
            if self.writer._stop.is_set() or (
                    getattr(self.marks, "file_commands", None) and self.marks.file_commands.blocked(physical)):
                return False
            fresh = self.grades._get(path)
            if restoring and not fresh.get("copy_removed"):
                return False
            if self.signature(copy_local_intent(fresh) if restoring else local_grade(fresh)) != local_signature:
                return False
            if live_id:
                if choice != "file" and self.writer._snapshot(str(physical)):
                    return False
                with self.grades.store._lock:
                    active = self.grades.history.current(path)
                    return active is not None and str(active.session_id) == live_id and active.edit_revision == revision
            active = self.grades.history.current(path)
            return not (active or self.writer._busy() or self.writer._paused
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
                # Grade can edit during the drive read. Check the revision
                # again before changing either the index or its clean flag.
                with self.grades.store._lock:
                    if not current():
                        return "retry", None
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

    def _settings_blocker(self, path):
        snapshot = self.writer._snapshot(path)
        if snapshot is None:
            return None
        _, (_, _, reason, _) = snapshot
        return f"Settings are still waiting: {REASONS[reason]}." if reason else "retry"

    def drain(self):
        rows = self.marks._query("SELECT path, batch, plan, prepared FROM manage_grade_writes WHERE retry_at <= ? ORDER BY rowid LIMIT 128", (time(),))
        for path, batch, plan, prepared in rows:
            with self.writer._lane:
                if self.writer._stop.is_set() or self.writer._busy() or self.writer._paused:
                    break
                try:
                    plan = json.loads(plan)
                    result, document = self._attempt(path, plan, batch, json.loads(prepared) if prepared else None)
                except (ValueError, OSError) as error:
                    self._skip(path, batch, str(error))
                    continue
                if result == "retry" and not (self.writer._paused or self.writer._busy() or self.writer._stop.is_set()):
                    blocker = self._settings_blocker(source(path))
                    plan["tries"] = plan.get("tries", 0) + 1
                    if blocker not in (None, "retry") or plan["tries"] >= 3:
                        self._skip(path, batch, blocker if blocker not in (None, "retry") else
                                   "Settings kept changing or are still waiting to write. Review and try again.")
                        continue
                    db = self.marks._connect()
                    try:
                        with db:
                            db.execute("UPDATE manage_grade_writes SET retry_at=?, plan=? WHERE path=? AND batch=?",
                                       (time() + 1, json.dumps(plan), path, batch))
                    finally:
                        db.close()
                elif result not in ("done", "retry"):
                    self._skip(path, batch, "The photo is missing or its folder is offline." if result == "offline" else result, document)
        if len(rows) == 128 and not (self.writer._busy() or self.writer._paused):
            self.writer.wake()
        with self.marks._lock:
            expired = self.undo_batches - {entry.get("manage_batch") for entry in self.marks._undo}
            if expired:
                expired -= {batch for batch, in self.marks._query("SELECT DISTINCT batch FROM manage_grade_writes")}
            if expired:
                db = self.marks._connect()
                try:
                    with db:
                        db.executemany("DELETE FROM manage_grade_undo WHERE batch=?", [(batch,) for batch in expired])
                finally:
                    db.close()
                self.undo_batches -= expired

    def resolve_session(self, session_id, choice, external_fingerprint, expected_revision):
        try:
            return self._resolve_session(session_id, choice, external_fingerprint, expected_revision)
        except Exception as error:
            log("grade_resolution_outcome", choice=choice, revision=expected_revision,
                outcome="retry", reason=type(error).__name__)
            raise

    def _resolve_session(self, session_id, choice, external_fingerprint, expected_revision):
        path = self.grades.path(session_id)

        def reply(outcome, reason, status=None, **extra):
            if status is None:
                status = self.grades.status(session_id)
            log("grade_resolution_outcome", photo=path, choice=choice, revision=expected_revision,
                outcome=outcome, reason=reason)
            return {**status, **extra}

        if choice == "cancel":
            return reply("rejected", "cancelled")
        if not isinstance(external_fingerprint, str) or not re.fullmatch(r"[a-f0-9]{64}", external_fingerprint):
            return reply("rejected", "invalid_fingerprint", resolution_retry=True,
                         resolution_message="The file's grade was not verified. Review the current conflict and try again.")
        self.grades.wait_path(path)
        with self.writer._lane:
            with self.marks._lock, self.grades.store._lock:
                state = self.grades._get(path)
                revision = self.grades.store.get(session_id).edit_revision
                if revision != expected_revision:
                    return reply("rejected", "revision_changed", resolution_retry=True,
                                 resolution_message="The grade was edited again. The newer edits are still open.")
                if not state.get("conflict"):
                    return reply("rejected", "conflict_cleared", resolution_retry=True,
                                 resolution_message="The conflict is no longer current. Check the grade and try again.")
                if self.signature(state.get("external")) != external_fingerprint:
                    return reply("changed_again", "review_changed", changed_again=True,
                                 resolution_message="The file's grade changed again. Review the latest grade before choosing.")
            plan = {"local": self.signature(local_grade(state)), "imported": external_fingerprint,
                    "choice": choice, "retain": True, "copy": uuid4().hex if choice == "both" else None,
                    "revision": expected_revision}
            reason = None
            try:
                result, outcome = self._attempt(path, plan, live_id=session_id)
            except (ValueError, OSError) as error:
                result, outcome = "retry", None
                reason = self.writer.classify(error)
            if result in ("offline", "retry"):
                reason = "offline" if result == "offline" else reason
                if choice not in ("file", "restore_copy") and self._queue_session(path, session_id, plan, reason):
                    message = f"Your grade choice is kept in the Library. Writing will retry: {REASONS[reason]}." if reason else "Your grade choice is kept in the Library and is waiting to write."
                    return reply("queued", reason or "writer_not_ready", resolution_message=message)
                detail = f"{REASONS[reason].capitalize()}." if reason else "The grade is not ready to apply."
                return reply("retry", reason or "writer_not_ready", resolution_retry=True,
                             resolution_message=detail + " The grades were left alone. Try the choice again.")
        if result != "done":
            self.grades.check(session_id, unsaved=True)
            status = self.grades.status(session_id)
            if outcome is not None and status["conflict"]:
                return reply("changed_again", result, status, changed_again=True,
                             resolution_message=result + " Review the latest grade before choosing.")
            if outcome is None:
                return reply("retry", result, status, resolution_retry=True, resolution_message=result)
            # The file can also go back to the saved local grade. The stale
            # choice still must not be treated as having saved the draft.
            return reply("changed_again", result, status, resolution_retry=True,
                         resolution_message="The file's grade changed while you were choosing and no longer conflicts. Try again to continue.")
        status = self.grades.status(session_id)
        if choice == "file":
            if status["revision"] != outcome["revision"]:
                return reply("retry", "revision_changed", status, resolution_retry=True,
                             resolution_message="The grade was edited again. The newer edits are still open.")
            return reply("written", "file_selected_without_rewrite", status, reload=True, grade=outcome["chosen"])
        return reply("written", "settings_replaced", status)

    def _queue_session(self, path, session_id, plan, reason):
        physical = source(path)
        try:
            document = None if reason == "offline" else self.marks._document(Path(physical))
        except (ValueError, OSError):
            document = None
        with self.marks._lock, self.grades.store._lock:
            session = self.grades.history.current(path)
            state = self.grades._get(path)
            previous = local_grade(state)
            if not (session and str(session.session_id) == session_id and session.edit_revision == plan["revision"]
                    and state.get("conflict") and self.signature(previous) == plan["local"]
                    and self.signature(state.get("external")) == plan["imported"]):
                return False
            imported = deepcopy(state["external"])
            chosen = date_grade(session.edit_document().model_dump(mode="json"), previous if previous is not None else state.get("default"))
            queue_local_grade(state, chosen)
            state.update(baseline=imported, indexed_grade=imported, previous_grade=imported,
                         conflict=False, resolving_grade=True)
            for field in ("external", "import_waiting", "held_grade", "held_recovery_version", "resolution_copy"):
                state.pop(field, None)
            if same_saved_snapshot(state.get("recovery"), chosen):
                state.pop("recovery", None)
            if plan["copy"]:
                state["resolution_copy"] = plan["copy"]
            def finalize(db):
                db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))
                if reason:
                    db.execute("UPDATE settings_writes SET reason=? WHERE path=?", (reason, physical))
            self.marks.queue_grade(physical, document, finalize, folder_available=reason != "offline")
            self.grades.recovery.cancel_path(path)
            session._recovery_draft = session._recovery_ticket = None
            session.dirty = False
            return True

    def _remember_undo(self, batch, path, result, *, db=None):
        if batch not in self.undo_batches:
            entry = {"file_command": True, "manage_batch": batch, "command": lambda: self._undo(batch)}
            self.marks._undo.append(entry)
            self.undo_batches.add(batch)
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
        statement = "INSERT OR REPLACE INTO manage_grade_undo VALUES (?, ?, ?)"
        params = (batch, path, json.dumps(outcome))
        if db is not None:
            db.execute(statement, params)
        else:
            db = self.marks._connect()
            try:
                with db:
                    db.execute(statement, params)
            finally:
                db.close()

    def _copy_changed_since_apply(self, key, document, signature):
        item = self.item(document or {}, key)
        if item is None or self.signature(item) != signature or self.grades.history.current(key):
            return True
        state = self.grades._get(key)
        if any(state.get(field) for field in ("conflict", "import_waiting", "resolving_grade", "copy_removed")):
            return True
        # The writer may not have folded a saved grade or a metadata edit into
        # the sidecar yet. A separate recovery draft can coexist with either.
        grade = item.get("grade")
        if (state.get("pending") or "held_grade" in state) and self.signature(local_grade(state)) != self.signature(grade):
            return True
        if "recovery" in state and not same_saved_snapshot(state["recovery"], grade):
            return True
        copy_state, _ = self.marks.copies.preflight(key, document)
        if copy_state.get("pending"):
            desired = self.item({"virtual_copies": copy_state["desired"]}, key)
            return self.signature(desired) != signature
        return False

    def _undo(self, batch):
        # Use the Library's guarded grade rewrite and virtual-copy removal.
        # Finish the current apply before allowing its one undo entry to run.
        with self.writer._lane:
            if self.marks._query("SELECT 1 FROM manage_grade_writes WHERE batch=? LIMIT 1", (batch,)):
                raise ValueError("Wait for Manage Grades to finish before undoing it.")
            outcomes = {path: json.loads(value) for path, value in self.marks._query(
                "SELECT path, outcome FROM manage_grade_undo WHERE batch=?", (batch,))}
            copies = [result["copy_key"] for result in outcomes.values() if result["copy_key"]]
            with self.grades.store.recovery_guard([*outcomes, *copies], library=True):
                expected, targets = {}, {}
                for path, result in outcomes.items():
                    document = self.marks._document(Path(source(path)))
                    expected[path] = self._exact_grade(document, path)
                    if self.signature(expected[path]) != result["chosen"]:
                        raise ValueError("A grade changed after Manage Grades. Undo left it untouched.")
                    if result["copy_key"] and self._copy_changed_since_apply(result["copy_key"], document, result["copy_signature"]):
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
