import hashlib
import os
from pathlib import Path

from concurrent.futures import ThreadPoolExecutor, CancelledError
from threading import Event

import numpy as np
import pytest
from PIL import Image, ImageCms

from hdr_finisher import library_rgb
from hdr_finisher.library_live import develop_cpu, recipe, quality
from hdr_finisher.library_source_jobs import SourceJobs
from hdr_finisher.sessions import SessionStore


@pytest.mark.parametrize('suffix', ['ARW', 'jpg', 'png'])
@pytest.mark.parametrize('state', ['cold', 'edited', 'thumbnail', 'changed_source', 'edited_during_read', 'thumbnail_during_read'])
def test_camera_picture_requires_current_unedited_photo_regardless_of_other_cached_tiers(tmp_path, monkeypatch, state, suffix):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.media_browser import MediaBrowserStore
    from hdr_finisher.library_live import LivePictures
    from hdr_finisher.library_pictures import LibraryPictureCache
    from hdr_finisher import library_pictures
    class Helper:
        def status(self): return {'running': True, 'paused': False, 'pending': 0}
    path = tmp_path / ('photo.' + suffix); path.write_bytes(b'camera-source')
    stat = path.stat(); calls = []
    grade = [{} if state == 'edited' else None]
    cached = [{'key': 'thumbnail'} if state == 'thumbnail' else None]
    monkeypatch.setattr(LivePictures, 'document', lambda self, item: grade[0])
    monkeypatch.setattr(LibraryPictureCache, 'cached', lambda *args: cached[0])
    monkeypatch.setattr('hdr_finisher.library_raw.camera_raw', lambda *args: True)
    def preview(*args):
        calls.append(True)
        if state == 'edited_during_read': grade[0] = {}
        if state == 'thumbnail_during_read': cached[0] = {'key': 'thumbnail'}
        return {'url': 'data:image/jpeg;base64,camera', 'route': 'camera-preview'}
    monkeypatch.setattr(library_pictures, 'camera_preview', preview)
    monkeypatch.setattr(library_pictures, 'original_preview', preview)
    # Picture choice, not memory admission: the shared scheduler measures this
    # whole test process, which can sit above the app target on small CI runners.
    from contextlib import asynccontextmanager
    from hdr_finisher import library_grants
    @asynccontextmanager
    async def admitted(*args, **kwargs): yield
    monkeypatch.setattr(library_grants, 'backend_grant', admitted)
    app = FastAPI(); app.include_router(create_library_router(Helper(), MediaBrowserStore(tmp_path / 'profile')))
    with TestClient(app) as client:
        response = client.post('/api/library/preview', json={'path': str(path), 'quick_draw': True,
            'bytes': stat.st_size, 'mtime_ns': int(float(stat.st_mtime_ns)) + (2_000_000_000 if state == 'changed_source' else 0)})
    assert response.status_code == (200 if state in {'cold', 'thumbnail', 'thumbnail_during_read'} else 204)
    assert len(calls) == (0 if state in {'edited', 'changed_source'} else 1)
    assert path.read_bytes() == b'camera-source'
    assert not Path(str(path) + '.hdrf').exists()


def test_rgb_boundary_keeps_cpu_icc_and_orientation(tmp_path):
    path = tmp_path / 'oriented.jpg'
    exif = Image.Exif(); exif[274] = 6
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
    Image.new('RGB', (80, 40), (150, 80, 30)).save(path, exif=exif, icc_profile=profile)
    before = path.read_bytes()
    header, parts = library_rgb.decoded(path, recipe(None))
    assert (header['width'], header['height']) == (40, 80)
    assert header['orientation'] == {'original': 6, 'applied': True}
    assert header['colour']['icc_applied_cpu'] and not header['colour']['eotf_applied']
    assert header['layout']['dtype'] == 'uint8' and header['layout']['effective_bits'] == 8
    pixels = np.frombuffer(parts[0], dtype='uint8').reshape(80,40,3)
    from hdr_finisher.loader import _load_with_pillow
    np.testing.assert_array_equal(pixels, _load_with_pillow(path, encoded_samples=True)[0])
    # The temporary original draw uses the same ICC/orientation boundary.
    import base64
    from io import BytesIO
    from hdr_finisher.library_pictures import original_preview
    preview = original_preview(path, 640)
    shown = np.asarray(Image.open(BytesIO(base64.b64decode(preview['url'].split(',', 1)[1]))))
    np.testing.assert_array_equal(shown, pixels)
    assert path.read_bytes() == before
    changed = recipe(None); changed['interpretation_override']['color_space'] = 'BT.2020'
    with pytest.raises(library_rgb.NotEligible, match='overrides'):
        library_rgb.decoded(path, changed)


def test_cpu_simultaneous_different_resolutions_prepares_once_and_survives_one_cancel(tmp_path, monkeypatch):
    path = tmp_path/'photo.png'; Image.new('RGB',(800,400),(140,70,30)).save(path)
    original=SessionStore.prepare_session; entered=Event(); proceed=Event(); calls=[]
    cancelled=Event()
    def prepare(self,*args,**kwargs):
        calls.append(1);entered.set();assert proceed.wait(5)
        return original(self,*args,**kwargs)
    monkeypatch.setattr(SessionStore,'prepare_session',prepare)
    with ThreadPoolExecutor(2) as pool:
        a=pool.submit(develop_cpu,tmp_path/'cache',path,None,640,cancelled.is_set)
        assert entered.wait(5)
        b=pool.submit(develop_cpu,tmp_path/'cache',path,None,2560)
        # Wait until the second demand is registered, without assuming timing.
        from hdr_finisher import library_live
        import time
        deadline=time.monotonic()+5
        while time.monotonic()<deadline:
            with library_live._cpu_condition:
                if any(len(f['users'])==2 for f in library_live._cpu_flights.values()):break
            time.sleep(.005)
        else: pytest.fail('second demand did not register')
        cancelled.set();proceed.set()
        with pytest.raises(CancelledError):a.result()
        assert b.result()['width']==800
    assert len(calls)==1


def test_source_ownership_merges_tiers_promotes_and_rejects_stale_publication(tmp_path):
    path=tmp_path/'photo.png';path.write_bytes(b'source-A')
    jobs=SourceJobs(); q=quality(None)
    token=jobs.claim(path,q,640,80,0)
    assert jobs.claim(path,q,2560,0,0) is None
    assert jobs.check(token,0)['priority']==0
    native=jobs.claim(path,q,100000,0,0)
    assert native and native!=token
    finishing={'global_adjustments':{'hdr':{'exposure':2}}}
    assert jobs.claim(path,quality(finishing),2560,10,0) is None
    assert jobs.claim(path,quality({'hdr_reference_white_nits':100}),640,10,0)
    with pytest.raises(ValueError):jobs.check(token,1)
    original_stat = path.stat()
    # SourceJobs fingerprints metadata only; equal-length bytes isolate the mtime invalidation path.
    path.write_bytes(b'source-B')
    assert path.stat().st_size == original_stat.st_size
    os.utime(path, ns=(original_stat.st_atime_ns, original_stat.st_mtime_ns + 2_000_000_000))
    with pytest.raises(ValueError):jobs.check(token,0)
    jobs.release(token)
    with pytest.raises(ValueError):jobs.check(token,0)


def test_source_expiry_and_clear_reject_late_owner(tmp_path, monkeypatch):
    from hdr_finisher import library_source_jobs
    path=tmp_path/'photo.png'; Image.new('RGB',(8,4)).save(path)
    now=[0.0];monkeypatch.setattr(library_source_jobs,'monotonic',lambda:now[0])
    jobs=SourceJobs();token=jobs.claim(path,quality(None),640,10,0)
    now[0]=61
    with pytest.raises(ValueError):jobs.check(token,0)
    fresh=jobs.claim(path,quality(None),2560,0,0)
    assert fresh!=token
    jobs.invalidate()
    with pytest.raises(ValueError):jobs.check(fresh,0)

def test_rgb_publishes_equivalent_start_document_without_grade_session(tmp_path, monkeypatch):
    from hdr_finisher.library_pictures import LibraryPictureCache
    path=tmp_path/'photo.png';Image.new('RGB',(80,40),(150,80,30)).save(path)
    expected=SessionStore().prepare_session(path, owns_source_path=False, hdr_reference_white_nits=100)
    header,_=library_rgb.decoded(path, recipe({'hdr_reference_white_nits':100}))
    a=expected.analysis
    header.update(height=40,width=80,source_height=40,source_width=80,edge=640,
        source_quality=quality({'hdr_reference_white_nits':100}),memory_peak_bytes=1,
        peaks={'peak':a.peak_linear,'peak_luma':a.peak_luma_linear,'peak_bt2020':a.peak_bt2020_linear,
               'sdr':float(np.max(expected.sdr_reference_image))},
        robust={'channel':a.robust_peak_linear,'luma':a.robust_peak_luma_linear,'bt2020':a.robust_peak_bt2020_linear})
    body=np.concatenate([expected.image.transpose(2,0,1),expected.sdr_reference_image.transpose(2,0,1)]).astype('<f4').tobytes()
    def forbidden(*args,**kwargs):pytest.fail('RGB publication constructed a full Grade session')
    monkeypatch.setattr(SessionStore,'prepare_session',forbidden)
    cache=LibraryPictureCache(tmp_path/'cache')
    result=library_rgb.developed(cache,path,header,body)
    assert result['renderer']=='gpu' and result['has_reference']
    assert cache.default_document(path)==expected.edit_document().model_dump(mode='json')


def test_shared_source_priority_and_clear_reach_bound_helper(tmp_path):
    path=tmp_path/'photo.png';Image.new('RGB',(8,4)).save(path)
    jobs=SourceJobs();promoted=[];cancelled=[]
    token=jobs.claim(path,quality(None),640,80,0)
    jobs.bind(token,lambda:cancelled.append(True),promoted.append)
    assert jobs.claim(path,quality(None),2560,0,0) is None
    assert promoted==[80,0]
    jobs.invalidate()
    assert cancelled==[True]

@pytest.mark.parametrize("suffix",["png","jxl"])
@pytest.mark.parametrize("admission_wait",[0,120])
def test_http_source_coalesces_before_decode_and_clear_blocks_publication(tmp_path, monkeypatch, suffix, admission_wait):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.media_browser import MediaBrowserStore
    from hdr_finisher.library_gpu_raw import unframe, frame
    from contextlib import asynccontextmanager
    from hdr_finisher import library_source_jobs, library_grants, library_scheduler
    now=[0.0]
    monkeypatch.setattr(library_source_jobs,'monotonic',lambda:now[0])
    scheduler = library_scheduler.Scheduler(expiry_timer=None)
    monkeypatch.setattr(library_scheduler, 'scheduler', scheduler)
    monkeypatch.setattr(library_grants, 'scheduler', scheduler)
    real_grant = library_grants.backend_grant
    @asynccontextmanager
    async def grant(*args, **kwargs):
        async with real_grant(*args, **kwargs) as token:
            now[0]+=admission_wait
            yield token
    monkeypatch.setattr(library_grants,'backend_grant',grant)
    foreground=[]
    reading=[]
    class Helper:
        def status(self):return {'running':True,'paused':False,'pending':0,'failure':None}
        def foreground_source(self, token, active): foreground.append((token,active))
        def reading_source(self, token, active): reading.append((token,active))
    path=tmp_path/('photo.'+suffix)
    if suffix=='jxl':
        from hdr_finisher.jpegxl import encode_sdr_jpegxl
        path.write_bytes(encode_sdr_jpegxl(np.full((4,8,3),.5,np.float32),100))
    else:Image.new('RGB',(8,4)).save(path)
    app=FastAPI();app.include_router(create_library_router(Helper(),MediaBrowserStore(tmp_path/'profile')))
    client=TestClient(app);calls=[];original=library_rgb.decoded
    def counted(*args,**kwargs):calls.append(1);return original(*args,**kwargs)
    monkeypatch.setattr(library_rgb,'decoded',counted)
    try:
        a=client.post('/api/library/live-scene',json={'path':str(path),'edge':640,'gpu':True,'priority':80})
        assert a.status_code==200,a.text
        assert not scheduler.jobs, "The response finished streaming and released its reservation"
        header,_=unframe(a.content);token=header['source_job']
        assert foreground[-1] == (token,True)
        assert reading == [(token,True),(token,False)]
        b=client.post('/api/library/live-scene',json={'path':str(path),'edge':2560,'gpu':True,'priority':0})
        assert b.status_code==202 and len(calls)==1
        assert client.post('/api/library/live-source/'+token).json()['priority']==0
        assert client.post('/api/library/cache-clear',json={}).status_code==200
        assert foreground[-1] == (token,False)
        assert client.post('/api/library/live-source/'+token).status_code==409
        assert client.post('/api/library/live-developed',content=frame(header)).status_code==409
        assert not list((tmp_path/'profile').rglob('*.npz'))
        assert path.read_bytes() and not path.with_name(path.name+'.hdrf').exists()
    finally:client.close()


@pytest.mark.parametrize("dtype,planar", [("uint16",False),("float32",True)])
def test_precision_tiff_preserves_decoder_samples_and_override_order(tmp_path, dtype, planar):
    import tifffile
    from hdr_finisher import loader
    path=tmp_path/"photo.tif"
    array=np.arange(120,dtype=np.float32).reshape(5,8,3)/20-.5
    if dtype=="uint16":array=np.clip(array*10000,0,65535).astype(dtype)
    else:array=array.astype(dtype)
    tifffile.imwrite(path,array.transpose(2,0,1) if planar else array,photometric="rgb",
        planarconfig="separate" if planar else "contig",extratags=[(274,"H",1,6,False)])
    inputs=recipe(None)
    # Untagged: the Library assumes sRGB for integers, linear Rec.709 for floats.
    header,_=library_rgb.decoded(path,inputs)
    expected=("sRGB","sRGB") if dtype=="uint16" else ("linear Rec.709","LINEAR")
    assert header["colour"]["assumed"]==expected[0] and header["colour"]["transfer"]==expected[1]
    assert header["colour"]["override"]=={} and header["colour"]["descriptor"]["interpretation_mode"]=="auto"
    assert library_rgb.assumed_interpretation(path)["label"]==expected[0]
    inputs["interpretation_override"].update(color_space="BT.2020",transfer_function="LINEAR",linear_reference="diffuse_white_1_0")
    header,parts=library_rgb.decoded(path,inputs)
    actual=np.frombuffer(parts[0],dtype="<f4").reshape(header["height"],header["width"],3)
    np.testing.assert_array_equal(actual,loader._load_tiff(path)[0])
    assert header["colour"]["assumed"] is None  # a chosen interpretation wins
    assert header["orientation"]=={"original":6,"applied":True}
    assert header["colour"]["scale"]==.18 and not header["colour"]["authored_sdr"]
    assert header["layout"]["dtype"]=="float32"
    assert header["layout"]["decoder_facts"]["bits_per_sample"]==array.dtype.itemsize*8
    if dtype=="float32":assert actual.min()<0


def test_precision_exr_windows_layers_and_conflict_gate(tmp_path):
    import OpenEXR,Imath
    path=tmp_path/"layer.exr"
    header=OpenEXR.Header(8,4)
    header["channels"]={n:Imath.Channel(Imath.PixelType(Imath.PixelType.FLOAT)) for n in ["Combined.R","Combined.G","Combined.B"]}
    header["dataWindow"]=Imath.Box2i(Imath.V2i(-3,2),Imath.V2i(4,5))
    header["colorInteropID"]=b"lin_rec2020_scene"
    values=np.linspace(-.5,4,32,dtype=np.float32)
    file=OpenEXR.OutputFile(str(path),header)
    file.writePixels({n:values.tobytes() for n in header["channels"]});file.close()
    result,parts=library_rgb.decoded(path,recipe(None))
    assert result["layout"]["channels"]==["Combined.R","Combined.G","Combined.B"]
    assert result["layout"]["data_window"]==[-3,2,5,6]
    assert result["layout"]["origin"]==[-3,2]
    np.testing.assert_array_equal(np.frombuffer(parts[0],dtype="<f4").reshape(4,8,3)[...,0].ravel(),values)


def test_precision_hdr_backend_failure_has_explicit_fallback(tmp_path,monkeypatch):
    path=tmp_path/"photo.pfm";path.write_bytes(b"PF")
    def unavailable(path):raise OSError("No imageio backend for PFM")
    monkeypatch.setattr(library_rgb.loader,"_load_hdr_like",unavailable)
    with pytest.raises(library_rgb.NotEligible,match="imageio decoder unavailable.*PFM"):
        library_rgb.decoded(path,recipe(None))


@pytest.mark.parametrize("authored",[False,True])
@pytest.mark.parametrize('sample_bytes', [2, 4])
def test_precision_publication_matches_grade_document(tmp_path,authored,sample_bytes):
    import tifffile
    from hdr_finisher.library_pictures import LibraryPictureCache
    path=tmp_path/"photo.tif"
    values=np.linspace(0,65535,120,dtype=np.uint16).reshape(5,8,3)
    profile=ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    tifffile.imwrite(path,values,photometric="rgb",extratags=[(34675,"B",len(profile),profile,False)])
    inputs=recipe(None)
    if not authored:inputs["interpretation_override"].update(color_space="BT.2020",transfer_function="LINEAR")
    from hdr_finisher.models import SourceInterpretationOverride
    expected=SessionStore().prepare_session(path,owns_source_path=False,hdr_reference_white_nits=100,
        interpretation_override=SourceInterpretationOverride.model_validate(inputs["interpretation_override"]))
    inputs["hdr_reference_white_nits"]=100
    header,_=library_rgb.decoded(path,inputs)
    a=expected.analysis
    header.update(height=5,width=8,source_height=5,source_width=8,edge=640,source_quality=quality(None),memory_peak_bytes=1,
        peaks={"peak":a.peak_linear,"peak_luma":a.peak_luma_linear,"peak_bt2020":a.peak_bt2020_linear,
            "sdr":float(np.max(expected.sdr_reference_image)) if authored else 0},
        robust={"channel":a.robust_peak_linear,"luma":a.robust_peak_luma_linear,"bt2020":a.robust_peak_bt2020_linear})
    planes=[expected.image.transpose(2,0,1)]
    if authored:planes.append(expected.sdr_reference_image.transpose(2,0,1))
    body=np.concatenate(planes).astype("<f2" if sample_bytes == 2 else "<f4").tobytes()
    header["sample_bytes"] = sample_bytes
    cache=LibraryPictureCache(tmp_path/"cache")
    result=library_rgb.developed(cache,path,header,body)
    assert result["has_reference"]==authored
    assert cache.default_document(path)==expected.edit_document().model_dump(mode="json")
    with np.load(cache.file(result['key']), allow_pickle=False) as stored:
        np.testing.assert_array_equal(stored['pixels'], np.clip(expected.image, 0, 65504).astype(np.float16))
        if authored:
            np.testing.assert_array_equal(stored['reference'], np.clip(expected.sdr_reference_image, 0, 65504).astype(np.float16))

@pytest.mark.slow
@pytest.mark.parametrize("transfer,bits,dtype",[("sRGB",8,"uint8"),("PQ",12,"uint16"),("HLG",16,"uint16"),("PQ",32,"float32")])
def test_jxl_samples_precision_gate_and_encoded_override_order(tmp_path, monkeypatch, transfer, bits, dtype):
    import sys
    sys.path.insert(0,str(Path(__file__).parent/'helpers'))
    from library_codec_samples import marked_jxl
    from hdr_finisher import jpegxl,color
    path=tmp_path/'photo.jxl'
    values=np.linspace(0,1,120,dtype=np.float32).reshape(5,8,3)
    if dtype.startswith('uint'):values=np.round(values*((1<<bits)-1)).astype(dtype)
    marked_jxl(path,values,transfer,bits=bits)
    raw,metadata=jpegxl.decode_jpegxl(path,encoded_samples=True)
    expected,normal=jpegxl.decode_jpegxl(path)
    np.testing.assert_array_equal(color.normalize_to_acescg_bounded(raw.copy(),'sRGB' if transfer=='sRGB' else 'BT.2020',transfer),expected)
    assert metadata['color_space']==normal['color_space']=='ACEScg'
    header,parts=library_rgb.decoded(path,recipe(None))
    np.testing.assert_array_equal(np.frombuffer(parts[0],dtype='<f4').reshape(values.shape),raw)
    assert header['layout']['effective_bits']==bits and header['layout']['dtype']=='float32'
    assert header['colour']['transfer']==transfer and not header['colour']['authored_sdr']
    inputs=recipe(None);inputs['hdr_reference_white_nits']=100
    inputs['interpretation_override'].update(color_space='BT.2020',transfer_function='BT.709')
    overridden,parts=library_rgb.decoded(path,inputs)
    np.testing.assert_array_equal(np.frombuffer(parts[0],dtype='<f4').reshape(values.shape),raw)
    assert overridden['colour']['transfer']=='BT.709' and not overridden['colour']['eotf_applied']
    # Unknown/custom DATA still needs interpretation before decoding pixels.
    path.write_bytes(__import__('imagecodecs').jpegxl_encode(np.zeros((5,8,3),np.uint8),lossless=True))
    monkeypatch.setattr(jpegxl, 'inspect_jpegxl', lambda _: {'app_metadata': None, 'data_color_encoding': None})
    def forbidden_decode(*args, **kwargs):
        pytest.fail('Unresolved JPEG XL must be rejected from the header')
    monkeypatch.setattr(library_rgb.loader, 'decode_jpegxl', forbidden_decode)
    with pytest.raises(library_rgb.NotEligible): library_rgb.decoded(path, recipe(None))
    inputs['interpretation_override']['color_space']=None
    with pytest.raises(library_rgb.NotEligible): library_rgb.decoded(path, inputs)


def test_plain_avif_rejects_gainmap_before_primary_decode(tmp_path,monkeypatch):
    from hdr_finisher import gainmap_decoders as gain
    path=tmp_path/'photo.avif';path.write_bytes(b'not read')
    monkeypatch.setattr(gain,'resolve_binary',lambda name:path)
    monkeypatch.setattr(gain,'inspect_avif',lambda path:{'gain_map_present':True})
    def forbidden(*a,**k):pytest.fail('gain-map primary decoded as a final scene')
    monkeypatch.setattr(gain,'_decode_avif_pixels',forbidden)
    with pytest.raises(library_rgb.NotEligible,match='missing base or alternate HDR headroom'):library_rgb.decoded(path,recipe(None))


def test_plain_heif_selects_primary_and_preserves_auxiliary_policy(tmp_path,monkeypatch):
    import pillow_heif
    from hdr_finisher import loader
    path=tmp_path/'photo.heic';path.write_bytes(b'not read')
    class Primary:
        mode='RGB;16'
        info={'bit_depth':10,'nclx_profile':{'color_primaries':9,'transfer_characteristics':18}}
    primary=Primary()
    class Container:
        primary_index=1;mimetype='image/heic'
        def __getitem__(self,index):assert index==1;return primary
        def __array__(self,dtype=None,copy=None):return np.full((4,8,3),32768,dtype=np.uint16)
    monkeypatch.setattr(pillow_heif,'open_heif',lambda *a,**k:Container())
    monkeypatch.setattr(loader,'_read_apple_hdr_metadata',lambda path:{})
    header,parts=library_rgb.decoded(path,recipe(None))
    assert header['layout']['decoder_facts']['primary_index']==1
    assert header['colour']['transfer']=='HLG' and header['layout']['effective_bits']==10
    np.testing.assert_allclose(np.frombuffer(parts[0],dtype='<f4'),32768/65535)
    primary.info['aux']={'urn:com:apple:photo:2020:aux:hdrgainmap':[2]}
    header, parts = library_rgb.decoded(path,recipe(None))
    assert header["colour"]["decoder_metadata"]["heif_has_aux"]
    assert "sdr_reference" not in header  # No Apple headroom: Grade also leaves this auxiliary unused.
    # The same decoder/profile classification as Grade remains authoritative.

@pytest.mark.slow
@pytest.mark.parametrize("suffix,transfer", [
    ("jxl", 16),
    pytest.param("avif", 18, marks=pytest.mark.needs_native_helper),  # avifdec
    ("heic", 13),
])
def test_codec_publication_preserves_grade_start_document(tmp_path,suffix,transfer):
    from hdr_finisher.library_pictures import LibraryPictureCache
    from hdr_finisher import jpegxl
    import imagecodecs,pillow_heif
    path=tmp_path/('photo.'+suffix)
    values=np.linspace(0,1,120,dtype=np.float32).reshape(5,8,3)
    if suffix=='jxl':path.write_bytes(jpegxl.encode_hdr_jpegxl(values*2,100,'uint12'))
    elif suffix=='avif':path.write_bytes(imagecodecs.avif_encode(np.round(values*4095).astype(np.uint16),level=100,speed=10,
        bitspersample=12,primaries=9,transfer=transfer,matrix=9))
    else:
        h=pillow_heif.from_bytes('RGB',(8,5),np.round(values*255).astype(np.uint8).tobytes())
        h.save(path,quality=100,save_nclx_profile=True,color_primaries=9,transfer_characteristics=transfer,matrix_coefficients=9)
    expected=SessionStore().prepare_session(path,owns_source_path=False,hdr_reference_white_nits=100)
    header,_=library_rgb.decoded(path,recipe({'hdr_reference_white_nits':100}))
    a=expected.analysis;reference=expected.sdr_reference_image
    header.update(height=5,width=8,source_height=5,source_width=8,edge=640,source_quality=quality(None),memory_peak_bytes=1,
        peaks={'peak':a.peak_linear,'peak_luma':a.peak_luma_linear,'peak_bt2020':a.peak_bt2020_linear,
               'sdr':float(np.max(reference)) if reference is not None else 0},
        robust={'channel':a.robust_peak_linear,'luma':a.robust_peak_luma_linear,'bt2020':a.robust_peak_bt2020_linear})
    planes=[expected.image.transpose(2,0,1)]
    if reference is not None:planes.append(reference.transpose(2,0,1))
    cache=LibraryPictureCache(tmp_path/'cache')
    result=library_rgb.developed(cache,path,header,np.concatenate(planes).astype('<f4').tobytes())
    assert result['has_reference']==(reference is not None)
    assert cache.default_document(path)==expected.edit_document().model_dump(mode='json')


@pytest.mark.slow
@pytest.mark.needs_test_photos
def test_real_gainmap_avif_preserves_reconstructed_and_encoded_reference_samples():
    from pathlib import Path
    root=Path(__file__).resolve().parents[1]
    path=root/'samples/hdr_reference.avif'
    before=hashlib.sha256(path.read_bytes()).hexdigest()
    header,parts=library_rgb.decoded(path,recipe(None))
    assert header['colour']['decoder_metadata']['gain_map_applied']
    assert header['colour']['transfer']=='PQ'
    reference=header['sdr_reference']
    assert reference['bytes']==header['mosaic_bytes']
    assert sum(len(p) for p in parts)==header['mosaic_bytes']+reference['bytes']
    assert hashlib.sha256(path.read_bytes()).hexdigest()==before
    import sys
    sys.path.insert(0, str(root / 'tools'))
    from lib.test_photos import photo_root
    heif=photo_root()/'iphone_16_pro_IMG_3324.HEIC'
    if not heif.is_file():
        # CI runners have no private photos; developer machines must have it.
        assert os.environ.get('CI'), f'Missing curated gain-map HEIC: {heif}'
        return
    from hdr_finisher import loader
    expected, metadata = loader._load_heif(heif)
    # Grade and Library share the decoder. Comparing them alone would also
    # pass if an upgrade silently dropped the Apple map from both.
    assert expected.shape == (5712, 4284, 3)
    assert metadata["apple_hdr_gainmap_applied"]
    assert metadata["color_space"] == "Display P3"
    reference = metadata["sdr_reference_image"]
    header, parts = library_rgb.decoded(heif, recipe(None))
    assert header["sdr_reference"]["bytes"] == reference.nbytes
    np.testing.assert_array_equal(np.frombuffer(parts[0], dtype='<f4').reshape(expected.shape), expected)
    np.testing.assert_array_equal(np.frombuffer(parts[1], dtype='<f4').reshape(reference.shape), reference)


def test_backend_preparation_reports_file_until_cancelled_execution_returns():
    from hdr_finisher.library_source_jobs import SourceJobs
    jobs = SourceJobs()
    def decode():
        assert [(job["path"], job["state"]) for job in jobs.snapshot()] == [("one.dng", "running")]
        jobs.release("token")
        assert jobs.snapshot()[0]["state"] == "stopping"
        return 12
    assert jobs.preparing("token", "one.dng", decode) == 12
    assert jobs.snapshot() == []
    def fail():
        raise ValueError("Missing camera colour matrix")
    with pytest.raises(ValueError, match="camera colour"):
        jobs.preparing("token", "bad.dng", fail)
    assert jobs.snapshot() == []


def test_backend_preparation_reports_stage_and_invalidation_until_return(tmp_path):
    from hdr_finisher.library_source_jobs import SourceJobs
    jobs=SourceJobs()
    path=tmp_path/"camera.dng";path.write_bytes(b"source")
    token=jobs.claim(path,"quality",640,30,0)
    def decode():
        assert not jobs.cancelled(token)
        jobs.stage(token,"dng_gain_map","Correcting DNG brightness")
        assert jobs.snapshot()==[dict(path="camera.dng",stage="Correcting DNG brightness",state="running")]
        jobs.invalidate()
        assert jobs.cancelled(token)
        assert jobs.snapshot()[0]["state"]=="stopping"
    jobs.preparing(token,"camera.dng",decode)
    assert jobs.snapshot()==[]


@pytest.mark.parametrize("base_space", [True, False])
@pytest.mark.parametrize("orientation,white", [(1,203),(6,100)])
def test_ultrahdr_gpu_boundary_preserves_decoder_pixels(tmp_path, monkeypatch, base_space, orientation, white):
    from hdr_finisher import gainmap_decoders as gain, loader, color
    path=tmp_path/'photo.jpg'
    exif=Image.Exif();exif[274]=orientation
    Image.new('RGB',(8,4),(180,60,15)).save(path,exif=exif)
    monkeypatch.setattr(loader,'is_ultrahdr_jpeg',lambda p: True)
    monkeypatch.setattr(gain,'inspect_jpeg_gain_map',lambda p: gain.parse_jpeg_gain_map_probe("", strict=False).model_copy(update={"use_base_color_space":base_space}))
    monkeypatch.setattr(gain,'resolve_binary',lambda name: Path('mock-decoder'))
    values=np.resize(np.array([2.,-.1,.3,1.],dtype='<f2'),(4,8,4))
    def run(args,**kwargs):
        values.tofile(args[args.index('-z')+1])
    monkeypatch.setattr(gain,'_run',run)
    expected,reference,_=gain.decode_ultrahdr_jpeg(path)
    header,parts=library_rgb.decoded(path,recipe({'hdr_reference_white_nits':white}))
    h,w=header['height'],header['width']
    samples=np.frombuffer(parts[0],dtype='<f4').reshape(h,w,3)
    matrix=np.asarray(header['rgb_to_acescg'],dtype=np.float32)
    actual=np.maximum(samples @ matrix.T,0)*header['colour']['scale']
    np.testing.assert_allclose(actual,expected*(203/white),atol=1e-6,rtol=1e-6)
    sdr=np.frombuffer(parts[1],dtype='<f4').reshape(h,w,3)
    np.testing.assert_allclose(gain._srgb_eotf(sdr),reference,atol=1e-7)
    assert header['colour']['clip_working_negative']
    assert header['sdr_reference']['direct_srgb']
    assert header['orientation']=={'original':orientation,'applied':True}
    assert not header['colour']['authored_sdr']
    override=recipe(None);override['interpretation_override']['color_space']='BT.2020'
    with pytest.raises(library_rgb.NotEligible,match='overrides'):
        library_rgb.decoded(path,override)

def test_source_changed_during_encoding_cannot_publish_old_pixels(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.media_browser import MediaBrowserStore
    from hdr_finisher.library_gpu_raw import unframe, frame
    from hdr_finisher.models import AdjustmentState
    class Helper:
        def status(self): return {'running': True, 'paused': False, 'pending': 0, 'failure': None}
    path = tmp_path / 'photo.png'
    Image.new('RGB', (8, 4)).save(path)
    profile = tmp_path / 'profile'
    app = FastAPI()
    app.include_router(create_library_router(Helper(), MediaBrowserStore(profile)))
    def developed(cache, source, header, body):
        return cache.build(source, 640, quality(None), (np.zeros((4, 8, 3), np.float32), None,
            {'route': 'library-live', 'starting_look': AdjustmentState().model_dump(mode='json')}))
    monkeypatch.setattr(library_rgb, 'developed', developed)
    save = np.savez_compressed
    def changed(*args, **kwargs):
        result = save(*args, **kwargs)
        stat = path.stat()
        os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 2_000_000_000))
        return result
    monkeypatch.setattr(np, 'savez_compressed', changed)
    with TestClient(app) as client:
        response = client.post('/api/library/live-scene', json={'path': str(path), 'edge': 640, 'gpu': True})
        assert response.status_code == 200
        header, _ = unframe(response.content)
        result = client.post('/api/library/live-developed', content=frame(header))
        assert result.status_code == 409
        assert 'invalidated' in result.json()['detail']
        assert not list(profile.rglob('*.npz'))
        assert not list(profile.rglob('*.tmp'))


@pytest.mark.parametrize("changed", [None, "source", "recipe"])
@pytest.mark.parametrize("edge,alias", [(640, False), (100000, False), (640, True)])
def test_rgb_description_precedes_pixels_and_keeps_publication_guards(tmp_path, monkeypatch, changed, edge, alias):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from hdr_finisher.library_api import create_library_router
    from hdr_finisher.media_browser import MediaBrowserStore
    from hdr_finisher.library_gpu_raw import unframe, frame
    from hdr_finisher.library_live import LivePictures
    foreground = set()
    class Helper:
        def status(self): return {"running": True, "paused": False, "pending": 0}
        def foreground_source(self, token, active):
            if active: foreground.add(token)
            else: foreground.discard(token)
    photo = tmp_path / "photo.png"
    Image.new("RGB", (8, 4), (120, 80, 20)).save(photo)
    if alias:
        # Simulate different display and physical paths without symlink privileges.
        (tmp_path / "view").mkdir()
        photo = tmp_path / "view" / ".." / photo.name
    profile = tmp_path / "profile"
    grade = [None]
    monkeypatch.setattr(LivePictures, "document", lambda self, path, **kwargs: grade[0])
    # Full-size detail admission measures the parent process tree. In a long
    # test run that is the test runner itself, so measure only this tiny app.
    from hdr_finisher import app_memory
    measured = app_memory.snapshot
    monkeypatch.setattr(app_memory, "snapshot", lambda *a, **k: {**measured(*a, **k), "totalBytes": 0})
    app = FastAPI(); app.include_router(create_library_router(Helper(), MediaBrowserStore(profile)))
    with TestClient(app) as client:
        header, _ = unframe(client.post("/api/library/live-scene", json={"path":str(photo), "edge":edge, "gpu":True}).content)
        token = header["source_job"]
        assert foreground == {token}
        header.update(height=4, width=8, source_width=8, source_height=4, memory_peak_bytes=1024,
            peaks={"peak":.18,"peak_luma":.18,"peak_bt2020":.18,"sdr":.5},
            robust={"channel":.18,"luma":.18,"bt2020":.18}, draw_first=True)
        if changed == "source":
            stat = photo.stat(); os.utime(photo, ns=(stat.st_atime_ns,stat.st_mtime_ns+2_000_000_000))
        if changed == "recipe": grade[0] = {"hdr_reference_white_nits":100}
        response = client.post("/api/library/live-developed", content=frame({**header,"describe_only":True}))
        assert response.status_code == (409 if changed else 200)
        assert not list(profile.rglob("*.npz"))
        assert not list(profile.rglob("*.tmp"))
        assert not Path(str(photo)+".hdrf").exists()
        if changed:
            assert foreground == {token}, "An invalid handoff cannot retire active work"
            return
        assert not foreground, "CPU pictures must not queue behind a finished GPU scene awaiting a save"
        assert client.post("/api/library/live-source/"+token).status_code == 200, "Deferred publication still owns the source"
        described = response.json()
        assert described["direct_supported"] and described["scene_width"] == 8
        pixels = np.full((6,4,8), .125, dtype="<f4").tobytes()
        outside_source = client.post("/api/library/live-developed", content=frame({**header, "width": 9}, pixels))
        assert outside_source.status_code == 409 and "source dimensions" in outside_source.json()["detail"]
        accepted = client.post("/api/library/live-developed", content=frame(header,pixels))
        assert accepted.status_code == 200
        assert accepted.json()["key"] == described["key"]
        assert accepted.json()["adjustments"] == described["adjustments"]
        if edge == 640: assert accepted.json()["direct_supported"]
        plan = client.post("/api/library/live-plan", json={"path":str(photo),"edge":edge}).json()
        assert described["render_identity"] == plan["render_identity"]
        if alias:
            # Recheck the source behind the alias before consuming pending data.
            stamp = photo.stat()
            os.utime(photo, ns=(stamp.st_atime_ns, stamp.st_mtime_ns + 2_000_000_000))
            stale = client.post("/api/library/live-store/"+described["key"])
            assert stale.status_code == 409 and "Source changed" in stale.json()["detail"]
            assert not list(profile.rglob("*.npz"))
            os.utime(photo, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        assert client.post("/api/library/live-store/"+described["key"]).status_code == 200
        assert list(profile.rglob(described["source_key"] + ".npz"))
        old = client.post("/api/library/live-plan",json={"path":str(photo),"edge":640}).json()
        from hdr_finisher.models import EditDocument, SourceReference, AdjustmentState
        grade[0] = EditDocument(hdr_reference_white_nits=203,
            global_adjustments=AdjustmentState.model_validate(described["adjustments"]),
            source=SourceReference(filename=photo.name, durable_path=str(photo), byte_size=photo.stat().st_size,
                fingerprint_sha256=hashlib.sha256(photo.read_bytes()).hexdigest(),
                luminance={"luminance_semantics":"display_relative", "transfer_function":"SDR",
                    "source_reference_white_nits":203, "sdr_rendition":"authored"})).model_dump(mode="json")
        new = client.post("/api/library/live-plan",json={"path":str(photo),"edge":640}).json()
        assert old["source_identity"] == new["source_identity"]
        assert old["render_identity"] != new["render_identity"]


def test_unresolved_jpegxl_is_refused_before_pixel_decode(tmp_path, monkeypatch):
    from hdr_finisher import jpegxl
    from hdr_finisher.library_gpu_raw import NotEligible
    path = tmp_path / 'unknown.jxl'
    path.write_bytes(b'header fixture')
    monkeypatch.setattr('hdr_finisher.file_gate.decode_suffix', lambda path: '.jxl')
    monkeypatch.setattr(jpegxl, 'inspect_jpegxl', lambda path: {'app_metadata': None})
    def pixels(*args, **kwargs):
        pytest.fail('Unresolved JPEG XL must not decode pixels')
    monkeypatch.setattr(library_rgb.loader, 'decode_jpegxl', pixels)
    with pytest.raises(NotEligible, match='Not supported: JPEG XL source colour is unresolved'):
        library_rgb.decoded(path, recipe(None))


def test_xtrans_is_refused_before_sensor_unpack(tmp_path, monkeypatch):
    import rawpy, struct
    from hdr_finisher import library_gpu_raw
    path = tmp_path / 'xtrans.raf'
    header = bytearray(108); header[:16] = b'FUJIFILMCCD-RAW '
    struct.pack_into('>II', header, 92, 108, 44)
    path.write_bytes(header + struct.pack('>IHH', 1, 0x0131, 36) + bytes([0, 1, 2]*12))
    def decoder(*args, **kwargs):
        pytest.fail('X-Trans header refusal must not open the sensor decoder')
    monkeypatch.setattr(rawpy, 'RawPy', decoder)
    with pytest.raises(library_gpu_raw.NotEligible, match='Not supported: X-Trans'):
        library_gpu_raw.sensor(path)


def test_raf_header_without_xtrans_and_truncated_tags_are_not_guessed(tmp_path):
    import struct
    from hdr_finisher.library_gpu_raw import _xtrans_raf
    path=tmp_path/'bayer.raf'
    header=bytearray(108);header[:16]=b'FUJIFILMCCD-RAW '
    struct.pack_into('>II',header,92,108,12)
    path.write_bytes(header+struct.pack('>IHH',1,0x0130,4)+bytes(4))
    assert not _xtrans_raf(path)
    path.write_bytes(path.read_bytes()[:-1])
    assert not _xtrans_raf(path)

@pytest.mark.parametrize("resolved,override", [(False,False),(True,False),(False,True)])
def test_exr_header_assumption_reads_no_pixels(tmp_path, monkeypatch, resolved, override):
    import OpenEXR, Imath
    path=tmp_path/"source.exr"
    header=OpenEXR.Header(2,2)
    if resolved: header["colorInteropID"]=b"lin_rec2020_scene"
    out=OpenEXR.OutputFile(str(path),header)
    out.writePixels({channel:np.zeros(4,np.float32).tobytes() for channel in "RGB"})
    out.close()
    monkeypatch.setattr(library_rgb.loader,"_load_exr",lambda *a,**k:pytest.fail("header check decoded pixels"))
    inputs=recipe(None)
    if override: inputs["interpretation_override"]["color_space"]="ACEScg"
    assumed=library_rgb.assumed_interpretation(path,inputs["interpretation_override"])
    if not resolved and not override:
        assert assumed["label"]=="linear Rec.709" and assumed["transfer_function"]=="LINEAR"
    else:
        assert assumed is None


def test_tiff_uses_profile_transform_even_when_its_display_name_says_prophoto(tmp_path, monkeypatch):
    import tifffile
    from hdr_finisher import loader
    path=tmp_path/"prophoto.tif"
    profile=ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    tifffile.imwrite(path,np.full((4,6,3),30000,np.uint16),photometric="rgb",extratags=[(34675,"B",len(profile),profile,False)])
    monkeypatch.setattr(loader,"_read_icc_profile_name",lambda value:"ROMM RGB: ISO 22028-2:2013")
    # The actual profile is sRGB. Its display name cannot substitute for a transform.
    assert loader._load_tiff(path)[1]["color_space"]=="sRGB"
    assert not loader._load_tiff(path)[1]["needs_color_override"]
    header,_=library_rgb.decoded(path,recipe(None))
    assert header["colour"]["assumed"] is None
    assert header["colour"]["unsupported"] is None
    assert header["colour"]["authored_sdr"]
    assert library_rgb.assumed_interpretation(path) is None


def test_desktop_exr_workers_respect_existing_pool_and_missing_support(monkeypatch):
    import sys
    from types import SimpleNamespace
    from hdr_finisher import cpu_budget, loader

    pool = SimpleNamespace(count=0)
    calls = []
    pool.global_thread_count = lambda: pool.count

    def resize(count):
        calls.append(count)
        pool.count = count

    pool.set_global_thread_count = resize
    monkeypatch.setitem(sys.modules, "OpenEXR", pool)
    monkeypatch.setattr(cpu_budget, "native_threads", lambda: 3)
    monkeypatch.setattr(sys, "platform", "darwin")
    loader.configure_exr_threads()
    loader.configure_exr_threads()
    assert calls == [3]
    pool.count = 1
    loader.configure_exr_threads()
    assert pool.count == 1
    del pool.global_thread_count
    loader.configure_exr_threads()
    assert calls == [3]


def test_banded_exr_read_matches_one_whole_read(tmp_path):
    # Bands keep the backend answering during long EXR reads; samples are exact.
    import OpenEXR, Imath
    from hdr_finisher import loader
    path=tmp_path/"tall.exr"
    header=OpenEXR.Header(7,600)
    header["dataWindow"]=Imath.Box2i(Imath.V2i(-2,-5),Imath.V2i(4,594))
    values={c:np.random.default_rng(i).normal(size=600*7).astype(np.float32) for i,c in enumerate("RGB")}
    out=OpenEXR.OutputFile(str(path),header); out.writePixels({c:v.tobytes() for c,v in values.items()}); out.close()
    image,metadata=loader._load_exr(path,combined_channels=True)
    for index,channel in enumerate("RGB"):
        np.testing.assert_array_equal(image[...,index],values[channel].reshape(600,7))
    assert set(metadata["library_exr_timings_ms"])=={"channels","interleave"}


def test_source_admission_wait_does_not_spend_idle_lease(tmp_path, monkeypatch):
    from hdr_finisher import library_source_jobs
    path=tmp_path/'photo.png'; Image.new('RGB',(8,4)).save(path)
    other=tmp_path/'other.png'; Image.new('RGB',(8,4)).save(other)
    now=[0.0]; monkeypatch.setattr(library_source_jobs,'monotonic',lambda:now[0])
    released=[]; jobs=SourceJobs(released=released.append)
    token=jobs.claim(path,quality(None),640,10,0)
    with jobs.holding(token,0):
        now[0]=120
        jobs.claim(other,quality(None),640,10,0)
        assert token not in released
        assert jobs.claim(path,quality(None),2560,0,0) is None
        assert jobs.check(token,0)['edges']==[640,2560]
    now[0]=179
    assert jobs.check(token,0)['token']==token
    now[0]=240
    with pytest.raises(ValueError,match='expired'): jobs.check(token,0)
    jobs.claim(other,quality(None),640,10,0)
    assert token in released


def test_active_source_still_rejects_invalidation_and_changed_file(tmp_path, monkeypatch):
    from hdr_finisher import library_source_jobs
    path=tmp_path/'photo.png'; Image.new('RGB',(8,4)).save(path)
    now=[0.0]; monkeypatch.setattr(library_source_jobs,'monotonic',lambda:now[0])
    jobs=SourceJobs(); token=jobs.claim(path,quality(None),640,10,0)
    with jobs.holding(token,0):
        now[0]=120
        with pytest.raises(ValueError): jobs.check(token,1)
        jobs.invalidate()
        with pytest.raises(ValueError): jobs.check(token,0)
    with pytest.raises(ValueError): jobs.check(token,0)


def test_finished_cpu_source_released_even_when_cancellation_callback_is_retained(tmp_path, monkeypatch):
    import weakref
    from hdr_finisher import library_live
    path = tmp_path / 'photo.png'
    Image.new('RGB', (16, 16)).save(path)
    held_callbacks, sources = [], []

    class Source:
        pass

    def develop(root, path, document, edge, cancelled, cache, progress, draw_first, prepared):
        source = Source()
        sources.append(weakref.ref(source))
        prepared['source'] = source
        held_callbacks.append(cancelled)
        return {'edge': edge}

    monkeypatch.setattr(library_live, '_develop_cpu', develop)
    assert develop_cpu(tmp_path / 'cache', path, None, 640) == {'edge': 640}
    assert held_callbacks
    assert sources[0]() is None


def test_gain_map_transport_is_bit_exact_or_keeps_float32():
    def pack(hdr, sdr):
        header = {"colour": {"decoder_metadata": {"avif_gain_map": True,
            "avif_info": {"bit_depth": 10}, "sdr_base_preserved": True}}, "sdr_reference": {}}
        parts = [memoryview(x).cast("B") for x in (hdr, sdr)]
        library_rgb.compact_gain_map(header, parts, lambda: False)
        assert header["sdr_reference"]["offset"] == len(parts[0])
        return header, parts

    hdr, sdr = [np.arange(n+1, dtype=np.float32) * np.float32(1/n) for n in (65535, 1023)]
    header, parts = pack(hdr, sdr)
    for key, part, values in zip((header, header["sdr_reference"]), parts, (hdr, sdr)):
        codes = np.frombuffer(part, "<u2")
        np.testing.assert_array_equal(codes.astype(np.float32) * np.float32(1/key["wire_maximum"]), values)
    hdr[1] = np.nextafter(hdr[1], np.float32(0))
    header, parts = pack(hdr, sdr)
    assert "wire_bytes" not in header and parts[0].tobytes() == hdr.tobytes()


def test_float_transfer_preserves_finite_samples_and_sanitizes_across_bands(tmp_path):
    import OpenEXR
    path = tmp_path / "bands.exr"
    values = np.linspace(-3, 25, 3 * 261, dtype=np.float32)
    values[3*127:3*128] = [np.inf, np.nan, -np.inf]
    values[3*128] = np.nan
    header = OpenEXR.Header(3, 261)
    out = OpenEXR.OutputFile(str(path), header)
    out.writePixels({c: values.tobytes() for c in "RGB"})
    out.close()
    _, parts = library_rgb.decoded(path, recipe(None))
    expected = np.nan_to_num(values, nan=0, posinf=65504, neginf=0)
    np.testing.assert_array_equal(np.frombuffer(parts[0], "<f4").reshape(-1, 3),
                                  np.repeat(expected[:, None], 3, axis=1))
