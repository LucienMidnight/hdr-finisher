"""Ordered, full-durability recovery for live Grade edits."""
import json
from threading import Condition, Thread

from .library_diagnostics import log


class GradeRecoveryWriter:
    def __init__(self, marks):
        self.marks = marks
        self.changed = Condition()
        self.pending = {}
        self.written = {}
        self.errors = {}
        self.sequence = 0
        self.thread = None
        self.stopping = False

    def submit(self, path, document, start, run):
        # Called under the session lock. Publishing intent is memory-only and
        # atomic with the edit, so a transition cannot miss its ticket.
        with self.changed:
            self.sequence += 1
            self.pending.pop(path, None)
            self.pending[path] = (self.sequence, document, start, run)
            if self.thread is None:
                self.thread = Thread(target=self._run, name="grade-recovery", daemon=True)
                self.thread.start()
            self.changed.notify_all()
            return self.sequence

    def info(self, path, ticket):
        with self.changed:
            return {"recovery_ticket": ticket, "recovery_durable": ticket <= self.written.get(path, 0)}

    def has_pending(self, matches):
        with self.changed:
            return any(map(matches, self.pending))

    def wait(self, matches):
        with self.changed:
            while any(map(matches, self.pending)):
                for path, message in self.errors.items():
                    if matches(path):
                        raise OSError(message)
                self.changed.wait()

    def close(self):
        with self.changed:
            self.wait(lambda _: True)
            self.stopping = True
            thread = self.thread
            self.changed.notify_all()
        if thread is not None:
            thread.join()
        with self.changed:
            self.thread = None
            self.stopping = False

    def _write(self, db, path, document, start, run):
        with db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT state FROM photo_grades WHERE path=?", (path,)).fetchone()
            state = json.loads(row[0]) if row else {}
            if state.get("session_run") != run:
                state["session_start"] = start
                state["session_run"] = run
            elif state.get("recovery") == document:
                return
            state["recovery"] = document
            db.execute("INSERT OR REPLACE INTO photo_grades VALUES (?, ?)", (path, json.dumps(state)))

    def _run(self):
        db = None
        try:
            while True:
                with self.changed:
                    self.changed.wait_for(lambda: self.pending or self.stopping)
                    if self.stopping:
                        return
                # Coordinate with transactions that replace the whole grade
                # record. Never take the marks lock or the session lock here.
                with self.marks._lock.database_lane:
                    with self.changed:
                        path, (ticket, document, start, run) = next(iter(self.pending.items()))
                    try:
                        if db is None:
                            db = self.marks._connect()
                            db.execute("PRAGMA synchronous=FULL")
                        self._write(db, path, document, start, run)
                    except Exception as error:
                        # Any failure keeps the draft queued. A dead writer
                        # would leave every later save waiting forever.
                        if db is not None:
                            db.close()
                            db = None
                        with self.changed:
                            self.errors[path] = str(error)
                            self.changed.notify_all()
                        log("grade_recovery_failed", photo=path, ticket=ticket, reason=str(error))
                    else:
                        with self.changed:
                            self.written[path] = ticket
                            self.errors.pop(path, None)
                            if self.pending[path][0] == ticket:
                                del self.pending[path]
                            self.changed.notify_all()
                        continue
                with self.changed:
                    # Back off on disk-full/locked DB, without dropping a
                    # newer submission or making subsequent edits wait.
                    self.changed.wait_for(lambda: self.stopping, timeout=.5)
        finally:
            if db is not None:
                db.close()
