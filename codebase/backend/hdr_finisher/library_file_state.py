"""Retarget the disposable index and app-owned pictures after a recorded move."""
from copy import deepcopy
import json
import os
from pathlib import Path
from hashlib import sha256
from zipfile import BadZipFile

TABLES = {'photos':'path','photo_tags':'path','album_photos':'path','files':'path',
          'settings_writes':'path','photo_grades':'path','library_copies':'source'}


def mapped(value, old, new):
    if value == old or value.startswith(old + '|copy|'):
        return new + value[len(old):]
    if value.startswith(old + os.sep):
        return new + value[len(old):]
    return value


def document_paths(value, old, new):
    if isinstance(value, list):
        return [document_paths(v, old, new) for v in value]
    if not isinstance(value, dict):
        return value
    value = {k:document_paths(v, old, new) for k,v in value.items()}
    source = value.get('source')
    if isinstance(source, dict):
        if source.get('filename') == Path(old).name:
            source['filename'] = Path(new).name
        for key in ('durable_path','path'):
            if isinstance(source.get(key),str): source[key] = mapped(source[key],old,new)
    return value


def snapshot(marks, old, folder=False):
    db = marks._connect(); result = {}
    try:
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        for table, column in TABLES.items():
            if table not in tables: continue
            names = [r[1] for r in db.execute(f'PRAGMA table_info({table})')]
            rows = []
            prefix=old+'|copy|'
            clause=f'{column}=? OR ({column}>=? AND {column}<?)'
            args=[old,prefix,prefix[:-1]+'}']
            if folder:
                prefix=old+os.sep
                clause+=f' OR ({column}>=? AND {column}<?)'
                args.extend([prefix,prefix[:-1]+chr(ord(prefix[-1])+1)])
            for row in db.execute(f'SELECT * FROM {table} WHERE '+clause,args):
                item = dict(zip(names,row)); p = item[column]
                if p == old or p.startswith(old+'|copy|') or folder and p.startswith(old+os.sep): rows.append(item)
            result[table] = rows
    finally: db.close()
    return result


def retarget(marks, item, delete=False):
    old, new = item['old'], item.get('new','')
    db=marks._connect()
    try:
        with db:
            for table, rows in item['rows'].items():
                column=TABLES[table]
                for original in rows:
                    row=deepcopy(original); previous=row[column]
                    db.execute(f'DELETE FROM {table} WHERE {column}=?', (previous,))
                    if delete: continue
                    row[column]=mapped(previous,old,new)
                    if table == 'album_photos':
                        db.execute('INSERT OR IGNORE INTO albums (name) VALUES (?)', (row['album'],))
                    if table in {'photo_grades','library_copies'}:
                        row['state']=json.dumps(document_paths(json.loads(row['state']),old,new))
                    db.execute(f"INSERT OR REPLACE INTO {table} ({','.join(row)}) VALUES ({','.join('?' for _ in row)})",tuple(row.values()))
    finally: db.close()


def pictures(root, item, delete=False):
    """Only app cache files are replaced. Originals are never opened for writing."""
    import numpy as np
    from .library_pictures import picture_version
    from .library_overlays import VERSION as MAP_VERSION
    from .library_cache import LibraryCache
    managed=LibraryCache(root)
    old,new=item['old'],item.get('new','')
    for file in managed.source_files(old,folder=item.get('folder',False),retarget=True):
        try:
            if file.suffix != '.npz':
                file.unlink(missing_ok=True);managed.record(file);continue
            with np.load(file,allow_pickle=False) as data:
                meta=json.loads(str(data['metadata']))
                if not isinstance(meta,dict) or not isinstance(meta.get('path'),str):
                    raise ValueError('Invalid cached source metadata.')
                p=meta['path']
                if mapped(p,old,new)==p:
                    managed.forget_source(file);continue
                if not delete: arrays={k:data[k] for k in data.files}
            if delete:
                file.unlink(missing_ok=True);managed.record(file);continue
            target=mapped(p,old,new); s=Path(target).stat();meta['path']=target
            if file.name.endswith('.map.npz'):
                key=sha256(f"{MAP_VERSION}:{Path(target).resolve()}:{s.st_size}:{s.st_mtime_ns}:{meta['kind']}:{meta['quality']}".encode()).hexdigest();suffix='.map.npz'
            else:
                key=sha256(f"{picture_version(target)}:{Path(target).resolve()}:{s.st_mtime_ns}:{s.st_size}:{meta['edge']}:{meta['quality']}".encode()).hexdigest();suffix='.npz'
            arrays['metadata']=np.asarray(json.dumps(meta));temporary=file.parent/(key+'.file-command.tmp')
            try:
                with temporary.open('wb') as f: np.savez_compressed(f,**arrays)
                destination=file.parent/(key+suffix)
                managed.publish(temporary,destination,target,None,retarget=True)
            finally:
                temporary.unlink(missing_ok=True)
            file.unlink(missing_ok=True);managed.record(file)
        except (OSError,ValueError,KeyError,EOFError,BadZipFile):
            managed.forget_source(file)
