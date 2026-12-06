"""Folder streaming reads the index first and bounds discovery/reconciliation."""
import asyncio
from concurrent.futures import Future
from contextlib import aclosing
import json
from pathlib import Path
from types import SimpleNamespace
import pytest
from hdr_finisher.library_folder_stream import indexed_page, cached_rows, stream_folder
from hdr_finisher.library_folders import scan_page, _paged_walks
from hdr_finisher.library_index import LibraryIndex
from hdr_finisher.library_marks import LibraryMarks

class Helper:
    def submit_library(self, command, **values):
        future=Future()
        try:
            future.set_result(scan_page(values["token"],values["path"],close=values.get("close",False),restart=values.get("restart",False)))
        except Exception as error: future.set_exception(error)
        return "job",future
    def cancel(self, job): pass
    def status(self): return dict(paused=False,pending=0)

@pytest.fixture
def setup(tmp_path):
    folder=tmp_path/"photos";folder.mkdir()
    data=tmp_path/"data";data.mkdir()
    browser=SimpleNamespace(root=data,pinned=lambda **kwargs:[])
    marks=LibraryMarks(data)
    db=marks._connect();db.close()
    index=LibraryIndex(marks,browser,Helper())
    return folder,index

def test_index_pages_do_not_read_source_or_settings(setup,monkeypatch):
    folder,index=setup
    rows=[dict(path=str(folder/f"{i:04}.jpg"),bytes=12,mtime_ns=1) for i in range(600)]
    index.remember_scan(str(folder),rows,reconcile=False,removed=[])
    def forbidden(*args,**kwargs): raise AssertionError("An index page opened settings")
    monkeypatch.setattr(index.marks,"_document",forbidden)
    first=indexed_page(index,str(folder),limit=64)
    second=indexed_page(index,str(folder),first[-1]["path"])
    assert len(first)==64 and len(second)==256
    assert first[-1]["path"]<second[0]["path"]
    assert len(cached_rows(index,None,first))==64
    assert not (folder/"0000.jpg").exists()

def test_helper_yields_first_page_and_cancels_without_collecting_tree(tmp_path):
    for i in range(600): (tmp_path/f"{i}.jpg").write_bytes(b"photo")
    first=scan_page("test-bounded",str(tmp_path))
    assert len(first["photos"])==256 and not first["done"]
    assert "test-bounded" in _paged_walks
    scan_page("test-bounded",str(tmp_path),close=True)
    assert "test-bounded" not in _paged_walks
    with pytest.raises(Exception):
        scan_page("test-cancel",str(tmp_path),lambda:True)
    assert "test-cancel" not in _paged_walks

def test_stream_serves_index_before_walk_and_emits_only_differences(setup):
    folder,index=setup
    unchanged=folder/"same.jpg";unchanged.write_bytes(b"same")
    removed=folder/"removed.jpg";removed.write_bytes(b"gone")
    records=[]
    for p in (unchanged,removed):
        stat=p.stat();records.append(dict(path=str(p),bytes=stat.st_size,mtime_ns=stat.st_mtime_ns))
    index.remember_scan(str(folder),records,reconcile=False,removed=[])
    removed.unlink();added=folder/"new.jpg";added.write_bytes(b"new")
    class Request:
        async def is_disconnected(self): return False
    def enrich(result): return result
    async def read():
        stream=stream_folder(index,None,Request(),str(folder),enrich)
        result=[]
        try:
            async for text in stream:
                value=json.loads(text);result.append(value)
                if value["kind"]=="checked":break
        finally: await stream.aclose()
        return result
    result=asyncio.run(read())
    assert result[0]["kind"]=="rows"
    assert str(removed) in [dict(zip(result[0]["columns"], values))["path"] for values in result[0]["values"]]
    changes=[r for r in result if r["kind"]=="changes"]
    assert [p["path"] for r in changes for p in r["photos"]]==[str(added)]
    assert [p for r in changes for p in r["removed"]]==[str(removed)]
    assert result[-1]["added"]==1 and result[-1]["removed"]==1
    assert not index.checks.streaming
    assert [p["path"] for p in indexed_page(index,str(folder))]==sorted([str(unchanged),str(added)])


def test_visible_details_accepts_a_full_page_without_reading_other_photos(tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.media_browser import MediaBrowserStore
    app=FastAPI()
    app.include_router(create_library_router(None,MediaBrowserStore(tmp_path/"app")))
    photos=[]
    for i in range(33):
        photo=tmp_path/f"{i}.jpg";photo.write_bytes(b"source");photos.append(str(photo))
    client=TestClient(app)
    result=client.post("/api/library/folder-details",json={"paths":photos[:32]})
    assert result.status_code==200
    assert [row["path"] for row in result.json()["photos"]]==photos[:32]
    assert client.post("/api/library/folder-details",json={"paths":photos}).status_code==400


def test_foreground_metadata_does_not_wait_for_pending_helper_jobs(setup,monkeypatch):
    folder,index=setup
    def forbidden(): raise AssertionError("Visible metadata waited for background work")
    monkeypatch.setattr(index,"wait_for_upkeep",forbidden)
    index.remember_facts([dict(path=str(folder/"photo.jpg"),bytes=4,mtime_ns=1)],foreground=True)


def test_walk_yields_and_can_cancel_through_unsupported_files(tmp_path):
    for i in range(800): (tmp_path/f"{i}.txt").write_text("ignored")
    result=scan_page("unsupported",str(tmp_path))
    assert not result["done"] and not result["photos"]
    with pytest.raises(Exception): scan_page("unsupported",str(tmp_path),lambda:True)
    assert "unsupported" not in _paged_walks


def test_scroll_and_details_logging_keeps_counts_and_ranges():
    from hdr_finisher.library_api import StopwatchEvent
    event=StopwatchEvent(stage="grid_scroll_settled",time=1,range_start=155800,range_end=155873,
        total=155873,picture_requests=0,scroll_top=2000000,active=True)
    saved=event.model_dump(exclude_none=True)
    assert (saved["range_start"],saved["range_end"],saved["picture_requests"])==(155800,155873,0)
    details=StopwatchEvent(stage="camera_details_shown",time=1,demand="selected",count=1,duration_ms=42)
    assert details.model_dump()["demand"]=="selected"


def test_first_grid_extent_contains_all_indexed_rows(setup):
    folder,index=setup
    records=[dict(path=str(folder/f"{i:04}.jpg"),bytes=4,mtime_ns=1) for i in range(600)]
    index.remember_scan(str(folder),records,reconcile=False,removed=[])
    async def read():
        stream=stream_folder(index,None,None,str(folder),lambda result:result)
        try: return json.loads(await anext(stream))
        finally: await stream.aclose()
    first=asyncio.run(read())
    assert first["kind"]=="rows"
    assert [dict(zip(first["columns"], values))["path"] for values in first["values"]]==[p["path"] for p in records]


def test_disk_page_reads_existing_settings_without_missing_path_probes(tmp_path,monkeypatch):
    photo=tmp_path/"one.jpg";photo.write_bytes(b"photo")
    settings=tmp_path/"one.jpg.hdrf";settings.write_bytes(b"settings")
    (tmp_path/"two.jpg").write_bytes(b"photo")
    def forbidden(*args,**kwargs): raise AssertionError("Per-photo settings probe")
    monkeypatch.setattr(Path,"lstat",forbidden)
    result=scan_page("settings-enumeration",str(tmp_path))
    rows={p["name"]:p for p in result["photos"]}
    assert rows["one.jpg"]["settings"][0]==8
    assert rows["two.jpg"]["settings"] is None


def test_visible_camera_previews_extract_independently(tmp_path,monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from hdr_finisher import library_pictures
    paths=[tmp_path/"first.arw",tmp_path/"second.arw"]
    for path in paths:path.write_bytes(b"raw")
    both=Barrier(2)
    def extract(path,edge):
        both.wait(timeout=5)
        return dict(url="data:image/jpeg;base64,a",edge=edge)
    monkeypatch.setattr(library_pictures,"_extract_camera_preview",extract)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda path:library_pictures.camera_preview(path,640),paths))
    assert all(row["kept"] for row in results)


def test_large_extent_pages_are_ordered_and_reserve_full_count(setup):
    from hdr_finisher.library_folder_stream import OrderedExtent
    folder,index=setup
    records=[dict(path=str(folder/f"photo{i}.jpg"),bytes=4,mtime_ns=1) for i in reversed(range(4200))]
    index.remember_scan(str(folder),records,reconcile=False,removed=[])
    extent=OrderedExtent(index,None,str(folder),'name',False)
    try:
        offset,first=extent.page(256)
        assert extent.total==4200 and offset==0 and len(first)==256
        assert [p['name'] for p in first[:12]]==[f'photo{i}.jpg' for i in range(12)]
        offset,second=extent.page(256)
        assert offset==256 and second[0]['name']=='photo256.jpg'
    finally: extent.close()

def test_manual_check_of_open_folder_reports_its_result(setup):
    folder,index=setup
    (folder/"first.jpg").write_bytes(b"first")
    class Request:
        async def is_disconnected(self): return False
    async def read():
        stream=stream_folder(index,None,Request(),str(folder),lambda result: result)
        checked=[]
        try:
            async for text in stream:
                value=json.loads(text)
                if value["kind"]!="checked": continue
                checked.append(value)
                if len(checked)==1:
                    (folder/"arrived.jpg").write_bytes(b"arrived")
                    index.checks.request([str(folder)])
                else: break
        finally: await stream.aclose()
        return checked
    first,manual=asyncio.run(asyncio.wait_for(read(),10))
    assert first["manual"] is False
    assert manual["manual"] is True and manual["added"]==1


def test_rescan_reaches_photos_after_empty_page(setup, monkeypatch):
    from hdr_finisher import library_folders

    folder, index = setup
    photo = folder / 'late.jpg'

    def walk(root, warnings, cancellation):
        yield None  # The page boundary arrives before any eligible photo.
        if photo.exists():
            stat = photo.stat()
            yield dict(path=str(photo), bytes=stat.st_size, mtime_ns=stat.st_mtime_ns,
                       name=photo.name, type='JPG')

    monkeypatch.setattr(library_folders, '_walk_photos', walk)
    submit = index.worker.submit_library
    pages = 0

    def bounded_submit(command, **values):
        nonlocal pages
        if not values.get('close'):
            pages += 1
            assert pages <= 4, 'The scan never advanced past the first page.'
        return submit(command, **values)

    monkeypatch.setattr(index.worker, 'submit_library', bounded_submit)

    async def read():
        stream = stream_folder(index, None, None, str(folder), lambda result: result)
        async with aclosing(stream):
            checked = []
            async for line in stream:
                event = json.loads(line)
                assert event['kind'] != 'error', event
                if event['kind'] != 'checked':
                    continue
                checked.append(event)
                if len(checked) == 2:
                    return checked
                photo.write_bytes(b'photo')
                index.checks.request([str(folder)])

    first, second = asyncio.run(asyncio.wait_for(read(), 2))
    assert first['added'] == 0 and second['added'] == 1 and second['removed'] == 0
    assert second['manual'] and pages == 4
    assert [row['path'] for row in indexed_page(index, str(folder))] == [str(photo)]
