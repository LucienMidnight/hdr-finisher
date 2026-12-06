"""Ordered, full-durability recovery for live Grade edits."""
import json
from threading import Condition, Thread
from time import monotonic

from .library_diagnostics import log


def record_recovery(state, document):
    # Local order is not a grade save date. Reverts may deliberately reuse an
    # old save date, while live drafts don't carry one at all.
    state["recovery_version"] = state.get("recovery_version", 0) + 1
    state["recovery"] = document


class GradeRecoveryWriter:
    RETRY_DELAY = .5
    IDLE_CLOSE = 1

    def __init__(self, marks):
        self.marks = marks
        self.changed = Condition()
        self.pending = {}
        self.written = {}
        self.errors = {}
        self.sequence = 0
        self.thread = None
        self.stop_at = None
        self.closing = 0

    def _start(self):
        if self.thread is None:
            self.thread = Thread(target=self._run, name="grade-recovery", daemon=True)
            self.thread.start()

    def submit(self, path, document, start, run):
        # Publish intent under the session lock, with no disk or Library locks.
        with self.changed:
            self.sequence += 1
            self.pending.pop(path, None)
            self.pending[path] = (self.sequence, document, start, run)
            if not self.closing:
                self.stop_at = None
            self._start()
            self.changed.notify_all()
            return self.sequence

    def cancel_path(self, path):
        # The caller removes any stored draft under the same lane. A worker
        # selected before cancellation must recheck its ticket under the lane.
        assert self.marks._lock.database_lane._is_owned()
        with self.changed:
            self.pending.pop(path, None)
            self.errors.pop(path, None)
            self.changed.notify_all()

    def info(self, path, ticket):
        with self.changed:
            return {"recovery_ticket": ticket, "recovery_durable": ticket <= self.written.get(path, 0)}

    def has_pending(self, matches):
        with self.changed:
            return any(map(matches, self.pending))

    def wait(self, matches):
        with self.changed:
            while any(map(matches, self.pending)):
                self.marks._lock.assert_recovery_can_wait()
                for path, (ticket, message, _) in self.errors.items():
                    if self.pending[path][0] == ticket and matches(path):
                        raise OSError(message)
                if self.thread is None:
                    raise OSError("Grade recovery stopped before the draft could be written.")
                self.changed.wait()

    def close(self, timeout=1):
        # Same join budget as the settings writer. A blocked SQLite call
        # cannot be interrupted safely, or its connection closed cross-thread.
        with self.changed:
            self.closing += 1
            deadline = self.stop_at = monotonic() + timeout
            if self.pending:
                self._start()
            thread = self.thread
            self.changed.notify_all()
        while thread is not None:
            thread.join(max(0, deadline - monotonic()))
            with self.changed:
                if thread is self.thread or monotonic() >= deadline:
                    break
                thread = self.thread
        with self.changed:
            self.closing -= 1
            unwritten = {p: entry[0] for p, entry in self.pending.items()}
        if unwritten:
            log("grade_recovery_shutdown_incomplete", drafts=unwritten,
                reason="Shutdown ended before these drafts were confirmed durable.")

    def _write(self, db, path, document, start, run):
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT state FROM photo_grades WHERE path=?", (path,)).fetchone()
            state = json.loads(row[0]) if row else {}
            if state.get("session_run") != run:
                state["session_start"] = start
                state["session_run"] = run
            elif state.get("recovery") == document:
                queued_version = state.get("desired_recovery_version" if state.get("pending") else "held_recovery_version")
                if queued_version is None or state.get("recovery_version", 0) > queued_version:
                    return
                # Re-applying an older draft after a Library command is new
                # local intent, even though the draft's pixels haven't changed.
            record_recovery(state, document)
            db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))

    @staticmethod
    def _close_db(db):
        if db is not None:
            try:
                db.close()
            except Exception:
                # The connection is never reused after close was attempted.
                pass

    def _run(self):
        db = None
        try:
            while True:
                with self.changed:
                    if not self.pending and not self.changed.wait_for(
                        lambda: self.pending or self.stop_at is not None, timeout=self.IDLE_CLOSE
                    ):
                        return
                    now = monotonic()
                    if self.stop_at is not None and (not self.pending or now >= self.stop_at):
                        return
                    wake_at = self.stop_at
                    for path, draft in self.pending.items():
                        failed_ticket, _, retry_at = self.errors.get(path, (None, None, 0))
                        if draft[0] != failed_ticket or retry_at <= now:
                            break
                        wake_at = retry_at if wake_at is None else min(retry_at, wake_at)
                    else:
                        self.changed.wait(wake_at - now)
                        continue

                failure = None
                # Whole-record DB writes share this lane. The recovery worker
                # never takes the marks or session lock.
                with self.marks._lock.database_lane:
                    with self.changed:
                        if self.pending.get(path) is not draft:
                            continue
                        if self.stop_at is not None and monotonic() >= self.stop_at:
                            return
                    ticket, document, start, run = draft
                    try:
                        if db is None:
                            db = self.marks._connect()
                            db.execute("PRAGMA synchronous=FULL")
                        self._write(db, path, document, start, run)
                    except Exception as error:
                        failure = str(error)
                    with self.changed:
                        if failure is None:
                            self.written[path] = ticket
                            self.errors.pop(path, None)
                            if self.pending.get(path) is draft:
                                del self.pending[path]
                            report = False
                        elif self.pending.get(path) is draft:
                            previous = self.errors.get(path)
                            report = previous is None or previous[1] != failure
                            self.errors[path] = (ticket, failure, monotonic() + self.RETRY_DELAY)
                            # Rotate behind the others, even if both retry timers expire together.
                            self.pending[path] = self.pending.pop(path)
                        else:
                            report = False
                        self.changed.notify_all()

                if failure is not None:
                    self._close_db(db)
                    db = None
                    if report:
                        log("grade_recovery_failed", photo=path, ticket=ticket, reason=failure)
        finally:
            try:
                self._close_db(db)
            finally:
                with self.changed:
                    self.thread = None
                    # A submit racing idle/shutdown teardown needs a successor
                    # unless the shutdown deadline has already expired.
                    if self.pending and (self.stop_at is None or monotonic() < self.stop_at):
                        self._start()
                    self.changed.notify_all()
