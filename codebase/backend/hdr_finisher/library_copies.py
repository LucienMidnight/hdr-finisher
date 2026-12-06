"""Virtual item identities; one durable queue and one physical settings file."""
from copy import deepcopy
import json
from pathlib import Path
from uuid import uuid4
from .library_marks import Marks, clean_names
from .models import EditDocument
from .projects import validate_saved, validate_saved_document
from .library_diagnostics import log, problem

SEPARATOR = "|copy|"
GRADE_FIELDS = ("grade", "grade_default", "grade_history")

def source(value):
    return str(value).split(SEPARATOR, 1)[0]

def is_copy(value):
    return SEPARATOR in str(value)


class MissingVirtualCopy(ValueError):
    def __init__(self):
        super().__init__("That virtual copy is no longer available. Nothing was changed.")


class LibraryCopies:
    def __init__(self, marks):
        self.marks = marks
        marks.copies = self
        db = marks._connect()
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS library_copies (source TEXT PRIMARY KEY, state TEXT NOT NULL)")
        db.close()

    @staticmethod
    def validate(document):
        items = (document or {}).get("virtual_copies", [])
        if not isinstance(items, list): raise ValueError("Virtual copies cannot be read; settings were left untouched.")
        ids = set()
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("photo_id"), str) or not item["photo_id"] or item["photo_id"] in ids:
                raise ValueError("Virtual copy IDs cannot be read; settings were left untouched.")
            if SEPARATOR in item["photo_id"] or any(c in item["photo_id"] for c in '/\\'):
                raise ValueError("Virtual copy IDs cannot be read; settings were left untouched.")
            ids.add(item["photo_id"])
            clean_names([item.get("name", "")], "Copy names")
            Marks.model_validate(item.get("marks", {}))
            if not isinstance(item.get("albums",[]),list): raise ValueError("Virtual copy albums cannot be read; settings were left untouched.")
            clean_names(item.get("albums", []), "Album names")
            if item.get("grade") is not None: validate_saved_document(item["grade"])
        return deepcopy(items)

    def state(self, path):
        rows = self.marks._query("SELECT state FROM library_copies WHERE source=?", (source(path),))
        return json.loads(rows[0][0]) if rows else {}

    def put(self, db, path, state):
        db.execute("INSERT OR REPLACE INTO library_copies VALUES (?, ?)", (source(path), json.dumps(state)))

    def items(self, path, document=None, state=None, known=False):
        state = self.state(path) if state is None else state
        if state.get("pending"): return deepcopy(state["desired"])
        # An already observed document may predate a writer acknowledgement.
        # Its current indexed baseline wins; external changes were observed
        # by marks.read before expand() reuses the document.
        if known and "baseline" in state: return deepcopy(state["baseline"])
        if not Path(source(path)).parent.exists(): return deepcopy(state.get("baseline",[]))
        if document is None and not known: document = self.marks._document(Path(source(path)))
        return self.validate(document)

    def document(self, value):
        return self.item_document(value, self.marks._document(Path(source(value))))

    @staticmethod
    def with_disk_grade(item, disk_item):
        if disk_item is None:
            return item
        return {**{k: v for k, v in item.items() if k not in GRADE_FIELDS},
                **{k: disk_item[k] for k in GRADE_FIELDS if k in disk_item}}

    def item_document(self, value, physical):
        physical = physical or {}
        identifier = str(value).split(SEPARATOR, 1)[1]
        item = next((p for p in self.items(value, physical) if p["photo_id"] == identifier), None)
        if item is None: raise MissingVirtualCopy()
        disk_item = next((p for p in physical.get("virtual_copies", []) if p["photo_id"] == identifier), None)
        item = self.with_disk_grade(item, disk_item)
        return {"format":"HDR Finisher Photo", "schema_version":1, **deepcopy(item),
                "grade_default": item.get("grade_default") or physical.get("grade_default")}

    def observe(self, path, document, state=None):
        if is_copy(path): return
        if document is None and not Path(path).parent.is_dir(): return
        candidates = None
        if state is None:
            # Reuse the copy index lookup on every folder visit. A local
            # draft can arrive after the copy baseline was already updated.
            state, candidates = self.observation_state(path)
        items = self.validate(document)
        self.observe_grade_presence(path, document, state=state, candidates=candidates)
        if state.get("pending"): return
        # Every folder open reads every photo; write only what changed. One
        # write per photo per visit cost about 1.5 s on a 372-photo folder.
        if state == {"baseline": items} or (not state and not items): return
        db = self.marks._connect()
        try:
            with db:
                self.put(db, path, {"baseline":items})
                prefix = str(path)+SEPARATOR
                current = {prefix+i["photo_id"] for i in items}
                old = [r[0] for r in db.execute("SELECT path FROM photos WHERE path>=? AND path<?", (prefix,prefix[:-1]+"}"))]
                for key in set(old)-current:
                    for table in ("photos", "photo_tags", "album_photos"):
                        db.execute(f"DELETE FROM {table} WHERE path=?", (key,))
                for item in items:
                    self.marks._index(db, self.row(path,item,"sidecar"))
        finally: db.close()
        if getattr(self.marks,"grades",None):
            self.marks.grades.observe_documents([str(path)+SEPARATOR+i["photo_id"] for i in items], items)

    @staticmethod
    def row(path, item, storage="database"):
        return {"path":source(path)+SEPARATOR+item["photo_id"],"photo_id":item["photo_id"],
                "marks":Marks.model_validate(item.get("marks",{})).model_dump(),"albums":item.get("albums",[]),"storage":storage}

    def preflight(self, path, document):
        state = self.state(path); actual = self.validate(document)
        if not Path(source(path)).parent.exists(): actual=deepcopy(state.get("baseline",[]))
        if state.get("pending") and actual != state.get("baseline",[]):
            def metadata(items):
                return [{k: v for k, v in item.items() if k not in GRADE_FIELDS} for item in items]
            baseline = state.get("baseline", [])
            desired_ids = {item["photo_id"] for item in state["desired"]}
            if metadata(actual) != metadata(baseline) or any(
                    disk != old and disk["photo_id"] not in desired_ids for disk, old in zip(actual, baseline)):
                raise ValueError("Virtual copies changed elsewhere. Both versions are kept; settings were left untouched.")
        return state, actual

    def queue(self, db, path, items, document, rename_only=()):
        state, actual = self.preflight(path,document)
        state.update(baseline=state.get("baseline",actual) if state.get("pending") else actual,desired=deepcopy(items),pending=True,rename_only=list(rename_only))
        self.put(db,path,state)

    def merge(self, path, document, *, resolution_copies=None):
        self.observe_grade_presence(path, document)
        state, actual = self.preflight(path, document)
        items = deepcopy(state["desired"]) if state.get("pending") else actual
        disk_items = {p["photo_id"]: p for p in actual}
        for i, item in enumerate(items):
            # Metadata can have its own queued change. Grade comparisons
            # must always see the current disk grade for an existing copy.
            if state.get("pending"):
                item = items[i] = self.with_disk_grade(item, disk_items.get(item["photo_id"]))
            self.marks.grades.merge_item(source(path)+SEPARATOR+item["photo_id"], item,
                include_history=item["photo_id"] not in state.get("rename_only", []), resolution_copies=resolution_copies)
        if items or "virtual_copies" in document: document["virtual_copies"] = items
        return document

    def observation_state(self, path):
        if getattr(self.marks, "grades", None) is None:
            return self.state(path), []
        from .library_grades import COPY_HAS_INTENT
        physical = source(path)
        prefix = physical + SEPARATOR
        rows = self.marks._query(f"""
            SELECT NULL, state FROM library_copies WHERE source=?
            UNION ALL
            SELECT path, NULL FROM photo_grades WHERE path>=? AND path<? AND {COPY_HAS_INTENT}
            """, (physical, prefix, prefix[:-1] + "}"))
        return (next((json.loads(value) for key, value in rows if key is None), {}),
                [key for key, _ in rows if key is not None])

    def observe_grade_presence(self, path, document, *, state=None, candidates=None):
        """Classify local copy intents from a successfully read physical sidecar.

        A missing file in a connected folder counts as an empty copy list.
        Never infer removal from unreadable settings or an offline folder.
        """
        grades = getattr(self.marks, "grades", None)
        if grades is None or document is None and not Path(source(path)).parent.is_dir():
            return False
        single = is_copy(path)
        with self.marks._lock:
            if single:
                candidates = [str(path)]
            elif candidates is None:
                observed, candidates = self.observation_state(path)
                state = observed if state is None else state
            if not candidates:
                return False
            state = self.state(path) if state is None else state
            disk = {item["photo_id"]: item for item in (document or {}).get("virtual_copies", [])}
            unpublished = set()
            if state.get("pending"):
                # New local copies can be edited before their first write.
                unpublished = ({item["photo_id"] for item in state["desired"]} -
                               {item["photo_id"] for item in state.get("baseline", [])})
            for key in candidates:
                identifier = key.split(SEPARATOR, 1)[1]
                if identifier in disk:
                    grades.observe_copy_return(key, disk[identifier].get("grade"))
                elif identifier not in unpublished and grades.hold_removed_copy(key) and single:
                    return True
        return False

    def acknowledge(self, path, document):
        items = self.validate(document)
        db = self.marks._connect()
        try:
            with db:
                self.put(db,path,{"baseline":items,"pending":False})
                for item in items:
                    self.marks._index(db,self.row(path,item,"sidecar"))
                    self.seed_grade(db, path, item)
        finally: db.close()
        for item in items: self.marks.grades.acknowledge_item(source(path)+SEPARATOR+item["photo_id"],item)

    @staticmethod
    def seed_grade(db, path, item):
        initial = dict(baseline=item.get("grade"), indexed_grade=item.get("grade"), default=item.get("grade_default"))
        db.execute("INSERT OR IGNORE INTO photo_grades VALUES (?, ?)",
                   (source(path)+SEPARATOR+item["photo_id"], json.dumps(initial)))

    def commit(self, path, items, document, finalize=None):
        return self.commit_many({path: (items, document)}, finalize)

    def commit_many(self, changes, finalize=None, rename_only=()):
        rows, documents, before = [], [], {}
        for path, (items, document) in changes.items():
            self.preflight(path, document)
            before[path] = self.items(path, document)
            row = self.marks.read([path], documents=[document], canonical=True)["photos"][0]
            row["photo_id"] = row["photo_id"] or uuid4().hex
            row["storage"] = "database"
            rows.append(row); documents.append(document)
        def update(db):
            for path, (items, document) in changes.items():
                self.queue(db, path, items, document, rename_only)
                keys = {i["photo_id"] for i in items}
                for item in before[path]:
                    if item["photo_id"] not in keys:
                        for table in ("photos", "photo_tags", "album_photos"):
                            db.execute(f"DELETE FROM {table} WHERE path=?", (path+SEPARATOR+item["photo_id"],))
                old_ids = {item["photo_id"] for item in before[path]}
                for item in items:
                    self.marks._index(db, self.row(path, item))
                    if item["photo_id"] not in old_ids:
                        # Publish the new grade with its copy row, before the
                        # asynchronous sidecar writer or first folder read.
                        self.seed_grade(db, path, item)
            if finalize: finalize(db)
        if rows: self.marks._save(rows, documents, update, write_marks=False)

    def selection(self, values):
        keys = list(dict.fromkeys(str(self.marks._path(value)) for value in values))
        changes = {}
        for key in keys:
            path = source(key)
            if path not in changes:
                doc = self.marks._document(Path(path))
                self.preflight(path, doc)
                changes[path] = (self.items(path, doc), doc)
        return keys, changes

    def save_rows(self, rows, documents, finalize):
        """Translate virtual marks into the physical writer transaction."""
        physical = {}; updates = {}; virtual = []; originals = set()
        for row, document in zip(rows, documents):
            path=source(row["path"])
            if not is_copy(row["path"]):
                physical[path]=(row,document)
                originals.add(path)
                continue
            virtual.append(row)
            if path not in updates:
                doc=self.marks._document(Path(path)); self.preflight(path,doc)
                updates[path]=(self.items(path,doc),doc)
            items,doc=updates[path]
            item=next(i for i in items if i["photo_id"]==row["photo_id"])
            item.update(marks=deepcopy(row["marks"]),albums=deepcopy(row["albums"]))
            if path not in physical:
                original=self.marks.read([path],documents=[doc],canonical=True)["photos"][0]
                original["photo_id"]=original["photo_id"] or uuid4().hex; original["storage"]="database"
                physical[path]=(original,doc)
        def update(db):
            for path,(items,doc) in updates.items(): self.queue(db,path,items,doc)
            for row in virtual:
                row["storage"]="database";self.marks._index(db,row)
            if finalize: finalize(db)
        return self.marks._save([v[0] for v in physical.values()],[v[1] for v in physical.values()],update,
                                keep_marks=physical.keys() - originals)

    @staticmethod
    def new_item(items, marks, grade, default, name="", identifier=None):
        names = {item["name"] for item in items}
        number = 1
        while f"Copy {number}" in names:
            number += 1
        return {"photo_id": identifier or uuid4().hex, "name": name or f"Copy {number}",
                "marks": deepcopy(marks), "albums": [], "grade": deepcopy(grade), "grade_default": deepcopy(default)}

    def create(self, value, start="current", name="", grade=None):
        return self.create_many([value], start, name, grade)

    def create_many(self, values, start="current", name="", grade=None):
        grades = self.marks.grades
        paths = [str(self.marks._path(value)) for value in values]
        with grades.store.recovery_guard(paths, library=True):
            if start not in ("current", "clean"): raise ValueError("Choose Current grade or Clean start.")
            if name: name = clean_names([name], "Copy names")[0]
            keys, changes = self.selection(paths)
            made = []
            for key in keys:
                path = source(key); items, physical = changes[path]
                row = self.marks.read([path], documents=[physical], canonical=True)["photos"][0]
                document = self.marks._document(Path(key)) or {}
                state = grades._get(key)
                default = document.get("grade_default") or state.get("default")
                session = grades.history.current(key)
                current = session.edit_document().model_dump(mode="json") if session else state.get("desired") if state.get("pending") else document.get("grade")
                if session and start == "current" and grade is None:
                    from .library_grades import date_grade
                    accepted = state.get("desired") if state.get("pending") else state.get("baseline", document.get("grade"))
                    current = date_grade(current, accepted if accepted is not None else default)
                chosen = deepcopy(grade if grade is not None else current if start == "current" else default)
                if chosen is not None: validate_saved(EditDocument, chosen)
                item = self.new_item(items, row["marks"], chosen, default, name)
                items.append(item); made.append(self.row(path, item))
            self.commit_many(changes)
            if made:
                created = [row["path"] for row in made]
                self.marks._undo.append({"recovery_paths":created,
                                         "command":lambda:self.remove_many(created, undo=False, skip_open=False)})
            for row in made:
                log("virtual_copy_created", photo=source(row["path"]), copy=row["photo_id"], start=start)
            return {"photos":made, "path":made[-1]["path"] if made else None, "count":len(made),
                    "warnings":[], "undo_available":bool(self.marks._undo), "copies_changed":bool(made)}

    def rename(self, value, name, undo=True, expected=None):
        # Renaming touches the copy's metadata, not its recovery record.
        with self.marks._lock:
            name = clean_names([name], "Copy names")[0]
            keys, changes = self.selection([value]); key = keys[0]; path = source(key)
            if not is_copy(key): raise ValueError("Select a virtual copy to rename.")
            items, doc = changes[path]
            item = next(i for i in items if i["photo_id"] == key.split(SEPARATOR,1)[1])
            old = item["name"]
            if expected is not None and old != expected: raise ValueError("The copy name changed since the rename; nothing was overwritten.")
            if old != name:
                item["name"] = name; self.commit_many(changes, rename_only=[item["photo_id"]])
                if undo: self.marks._undo.append({"command":lambda:self.rename(key, old, undo=False, expected=name)})
                log("virtual_copy_renamed", photo=path, copy=item["photo_id"])
            return {"photos":[self.row(path,item)], "warnings":[], "undo_available":bool(self.marks._undo), "copies_changed":old != name}

    def remove(self, value, undo=True):
        return self.remove_many([value], undo=undo, skip_open=False)

    def remove_many(self, values, undo=True, skip_open=True):
        grades = self.marks.grades
        paths = [str(self.marks._path(value)) for value in values]
        with grades.store.recovery_guard(paths, library=True):
            keys, changes = self.selection(paths)
            removed, warnings = [], []
            for key in keys:
                if not is_copy(key): continue
                path = source(key); items, doc = changes[path]
                identifier = key.split(SEPARATOR,1)[1]
                position = next(i for i,p in enumerate(items) if p["photo_id"] == identifier)
                if grades.history.current(key):
                    if not skip_open: raise ValueError("Open another photo or copy before removing this virtual copy. Nothing was changed.")
                    warnings.append(f'Left "{items[position]["name"]}" of {Path(path).name}: it is open in Grade.')
                    continue
                actual = next((copy for copy in (doc or {}).get("virtual_copies", []) if copy["photo_id"] == identifier), None)
                if actual is not None:
                    grades.observe_documents([key], [actual])
                grade_state = grades._get(key)
                if any(grade_state.get(field) for field in ("conflict", "import_waiting", "resolving_grade")):
                    message = f'Left "{items[position]["name"]}" of {Path(path).name}: resolve or finish writing its grade before removing it.'
                    if not skip_open: raise ValueError(message)
                    warnings.append(message)
                    continue
                removed.append((path, position, deepcopy(items[position])))
                items.pop(position)
            changed = {p:changes[p] for p,_,_ in removed}
            self.commit_many(changed)
            def restore():
                with self.marks._lock:
                    _, plans = self.selection(list(changed))
                    for path, position, item in reversed(removed):
                        items, doc = plans[path]
                        if any(i["photo_id"] == item["photo_id"] for i in items): raise ValueError("That copy already exists; nothing was overwritten.")
                        items.insert(min(position,len(items)), deepcopy(item))
                    self.commit_many(plans)
                    return {"photos":[self.row(p,i) for p,_,i in removed], "copies_changed":True}
            if undo and removed: self.marks._undo.append({"command":restore})
            for path, _, item in removed: log("virtual_copy_removed", photo=path, copy=item["photo_id"], action="photo untouched; removal undoable")
            return {"photos":[], "count":len(removed), "removed_copies":[p+SEPARATOR+i["photo_id"] for p,_,i in removed], "warnings":warnings, "undo_available":bool(self.marks._undo), "copies_changed":bool(removed)}

    def states(self, paths):
        states = {}
        for start in range(0, len(paths), 800):
            chunk = [source(p) for p in paths[start:start+800]]
            for path, value in self.marks._query("SELECT source, state FROM library_copies WHERE source IN (" + ",".join("?" for _ in chunk) + ")", chunk):
                states[path] = json.loads(value)
        return states

    def expand(self, photos, documents=None):
        """``documents``: settings already read in this request, by path."""
        output=[]
        documents = documents or {}
        states = self.states([photo["path"] for photo in photos if not is_copy(photo["path"])])
        for photo in photos:
            if is_copy(photo["path"]): output.append(photo); continue
            try: items=self.items(photo["path"], documents.get(photo["path"]), states.get(source(photo["path"]), {}), photo["path"] in documents)
            except ValueError as error:
                # One unreadable settings file must not blank the whole folder.
                problem("copies_read_failed",photo["path"],error,"copies hidden; settings left untouched"); items=[]
            photo["copy_count"]=len(items); output.append(photo)
            if not items: continue
            rows=self.marks._rows([photo["path"]+SEPARATOR+i["photo_id"] for i in items])
            for order,item in enumerate(items):
                key=photo["path"]+SEPARATOR+item["photo_id"]
                copy={**photo,**rows.get(key,self.row(photo["path"],item)),"source_path":photo["path"],"copy_id":item["photo_id"],"copy_order":order,
                      "name":photo["name"]+" · "+item["name"],"copy_name":item["name"],"copy_count":0}
                output.append(copy)
        return output
