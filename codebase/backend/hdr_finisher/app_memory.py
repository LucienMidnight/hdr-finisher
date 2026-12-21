"""Single RAM budget owner. Disk and dedicated GPU memory are separate.

Windows charges private commit for each process in the app tree.
"""
import ctypes
import errno
from itertools import count
from ctypes import wintypes
import os
import platform
import sys
from threading import RLock, Lock
import time
import weakref
import tracemalloc

from .diagnostics import log as diagnostic
from . import resource_preflight
from .resource_preflight import mac_vm_pressure_level, windows_memory_status

# Opt-in for the one-off diagnostic only: tracing allocations has overhead.
if os.environ.get("HDR_FINISHER_TRACE_ALLOCATIONS") == "1":
    tracemalloc.start(1)

def backend_heap():
    tracing = tracemalloc.is_tracing()
    live, peak = tracemalloc.get_traced_memory() if tracing else (None, None)
    # NumPy data allocations participate in tracemalloc. No heap walk/snapshot.
    return dict(tracing=tracing, liveBytes=live, peakBytes=peak,
                pythonAllocatedBlocks=sys.getallocatedblocks())


WORKING = 600_000_000
STARTING = 1_300_000_000
SHARES = dict(thumbnails=512*1024**2, sharp=512_000_000,
              camera=64_000_000, raw=768_000_000, handoff=256_000_000,
              working=WORKING)
_lock = RLock()
_reservations = {}
_waiting_until = 0
_caches = {}
_sample = (0, None)
_sample_lock = Lock()
_cache_revisions = count(1)
_remote_claim = None
grade_bytes_provider = lambda: 0
NEO_RAM = 8 * 1024**3
LARGE_GRADE_BYTES = 384_000_000
GRADE_TRIMMED_SHARES = frozenset(("thumbnails", "sharp", "camera", "raw"))


def unified_memory():
    return (os.environ.get("HDR_FINISHER_MEMORY_PROFILE") == "unified-8gb"
            or (sys.platform == "darwin" and platform.machine() == "arm64"))


def is_8gb_neo():
    """Restrict the qualified delivery policy to the measured MacBook Neo."""
    if sys.platform != "darwin" or not unified_memory() or machine_memory() != NEO_RAM:
        return False
    model = ctypes.create_string_buffer(64)
    size = ctypes.c_size_t(ctypes.sizeof(model))
    try:
        libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
        return (libc.sysctlbyname(b"hw.model", model, ctypes.byref(size), None, 0) == 0
                and model.value == b"Mac17,5")
    except (OSError, AttributeError):
        return False


def grade_cache_trim_active(grade_bytes):
    return unified_memory() and machine_memory() <= NEO_RAM and grade_bytes >= LARGE_GRADE_BYTES


def machine_memory():
    if os.environ.get("HDR_FINISHER_MEMORY_PROFILE") == "unified-8gb":
        return NEO_RAM
    if os.name == 'nt':
        try:
            return windows_memory_status().ullTotalPhys
        except OSError:
            pass
    if sys.platform=='darwin':
        value=ctypes.c_uint64();size=ctypes.c_size_t(ctypes.sizeof(value))
        libc=ctypes.CDLL('/usr/lib/libSystem.B.dylib')
        if libc.sysctlbyname(b'hw.memsize',ctypes.byref(value),ctypes.byref(size),None,0)==0:return value.value
    try: return os.sysconf('SC_PAGE_SIZE')*os.sysconf('SC_PHYS_PAGES')
    except (ValueError,AttributeError): return 8*1024**3


def memory_options(ram=None):
    ram = ram or machine_memory()
    minimum = 4_000_000_000
    if os.name == "nt" and os.environ.get("HDR_FINISHER_MEMORY_PROFILE") != "unified-8gb":
        minimum = 6_000_000_000
    maximum = max(minimum, ram-max(2_000_000_000, ram//10))
    return dict(minimumBytes=minimum, maximumBytes=maximum,
        defaultBytes=minimum, ramBytes=ram)


def budgets(ram=None, chosen=None):
    options=memory_options(ram)
    ceiling=options['defaultBytes'] if chosen is None else max(options['minimumBytes'],min(options['maximumBytes'],int(chosen)))
    # Keep the original cache growth per extra byte above the platform default.
    # The thumbnail pool and working room are fixed.
    reference_pool = 4_000_000_000-STARTING-WORKING-SHARES['thumbnails']
    scale = (reference_pool + ceiling - options['defaultBytes']) / reference_pool
    return ceiling,{key:int(value*(scale if key not in ('thumbnails','working') else 1))
                    for key,value in SHARES.items()}

CEILING, LIMITS = budgets(chosen=os.environ.get("HDR_FINISHER_MEMORY_BYTES") or None)
TARGET = CEILING-WORKING


def configure(chosen=None):
    global CEILING, TARGET, LIMITS
    ceiling, limits = budgets(chosen=chosen)
    with _lock:
        CEILING, TARGET, LIMITS = ceiling, ceiling-WORKING, limits
        os.environ["HDR_FINISHER_MEMORY_BYTES"] = str(ceiling)
    return dict(memory_options(), ceilingBytes=ceiling, targetBytes=TARGET)


def _share_limit(share, grade_trim):
    cap = LIMITS[share]
    return cap // 2 if grade_trim and share in GRADE_TRIMMED_SHARES else cap


def limit(share):
    return _share_limit(share, share in GRADE_TRIMMED_SHARES and grade_cache_trim_active(grade_bytes_provider()))


def trim_library_shares(caps=None):
    remaining = dict(caps) if caps is not None else {share: LIMITS[share] // 2 for share in GRADE_TRIMMED_SHARES}
    with _lock:
        callbacks = []
        # The worker and backend enforce their local owners. Aggregate claims
        # keep both processes under the same limits as new entries arrive.
        for key, entry in _caches.items():
            share = entry['share']
            if share not in remaining or (caps is None and key.startswith('helper-')):
                continue
            target = min(remaining[share], entry['bytes'])
            remaining[share] -= target
            if entry.get('trim') and target < entry['bytes']:
                callbacks.append((entry['trim'](), target))
    for callback, target in callbacks:
        if callback:
            callback(target)
    return remaining


def register(key, share, trim=None, *, trim_moderate=None):
    def reference(callback):
        if callback is None:
            return None
        if getattr(callback, '__self__', None) is not None:
            return weakref.WeakMethod(callback)
        return lambda: callback

    with _lock:
        _caches[key] = dict(share=share, bytes=0, trim=reference(trim), trim_moderate=reference(trim_moderate))


def claim(key, share, size):
    """Atomic aggregate share admission; callers evict their oldest first."""
    size=max(0,int(size))
    if _remote_claim is not None:
        granted=_remote_claim(key,share,size)
        if granted: report(key,share,size)
        return granted
    with _lock:
        # Dead cache objects no longer retain bytes. Admission must discard
        # their reports too, even before the next periodic telemetry sample.
        for dead in [k for k,v in _caches.items() if v.get('trim') and v['trim']() is None]:
            forget(dead)
        previous=_caches.get(key,{}).get('bytes',0)
        used=sum(v['bytes'] for v in _caches.values() if v['share']==share)-previous
        # Temporary reservations do not consume retained cache shares.
        if size>previous and used+size>limit(share): return False
        if share != 'handoff' and size>previous and _sample[1]:
            total=sum(r.get('chargedBytes',r['workingSetBytes']) for r in _sample[1])
            if total+size-previous>TARGET: return False
        entry=_caches.setdefault(key,dict(share=share,trim=None))
        entry['bytes']=size
        return True


def report(key,share,size):
    # Telemetry is always actual retained bytes, even when admission was refused.
    with _lock:
        entry=_caches.setdefault(key,dict(share=share,trim=None))
        entry['bytes']=max(0,int(size))


def forget(key):
    with _lock: entry=_caches.get(key)
    if entry and _remote_claim is not None:_remote_claim(key,entry['share'],0)
    with _lock: _caches.pop(key,None)


def cache_snapshot(grade_trim=None):
    with _lock:
        dead=[key for key,v in _caches.items() if v.get('trim') and v['trim']() is None]
        for key in dead: forget(key)
        if grade_trim is None:
            grade_trim = grade_cache_trim_active(grade_bytes_provider())
        return {share:dict(bytes=sum(v['bytes'] for v in _caches.values() if v['share']==share),
                           limitBytes=_share_limit(share, grade_trim)) for share in LIMITS}


def reclaim(level='moderate', needed=None):
    if needed is None:
        return reclaim_all(level)
    remaining = max(0, int(needed))
    # Rebuildable working data first; packed handoffs can require disk I/O.
    with _lock:
        owners = [(key, v['trim']()) for share in ('working', 'raw', 'handoff')
                  for key, v in _caches.items() if v['share'] == share and v.get('trim')]
    for key, callback in owners:
        if remaining <= 0: break
        if not callback: continue
        with _lock: before = _caches.get(key, {}).get('bytes', 0)
        callback(max(0, before-remaining))
        with _lock: after = _caches.get(key, {}).get('bytes', 0)
        remaining -= max(0, before-after)
    freed = max(0, int(needed)-remaining)
    if freed:
        diagnostic("memory", "cache_trimmed", route="cpu", reason="memory_reclaim",
                   requested_bytes=int(needed), freed_bytes=freed, pressure_level=level)
    return freed


def reclaim_all(level='moderate'):
    with _lock:
        callbacks=[((v.get('trim_moderate') or v['trim'])() if level == 'moderate' else v['trim'](),
                    0 if level in ('critical','shortage') else v['bytes']//2)
                   for v in _caches.values() if v.get('trim') and
                   (level != 'shortage' or v['share'] in ('raw','handoff','working'))]
    for callback,target in callbacks:
        if callback: callback(target)


_mac_pressure='none'
_mac_source=None
_mac_callback=None


def _start_mac_pressure():
    global _mac_source,_mac_callback
    if sys.platform!='darwin' or _mac_source is not None:return
    dispatch=ctypes.CDLL('/usr/lib/system/libdispatch.dylib')
    dispatch.dispatch_get_global_queue.restype=ctypes.c_void_p
    dispatch.dispatch_source_create.argtypes=[ctypes.c_void_p,ctypes.c_size_t,ctypes.c_ulong,ctypes.c_void_p]
    dispatch.dispatch_source_create.restype=ctypes.c_void_p
    dispatch.dispatch_source_get_data.argtypes=[ctypes.c_void_p]
    dispatch.dispatch_source_get_data.restype=ctypes.c_ulong
    dispatch.dispatch_source_set_event_handler_f.argtypes=[ctypes.c_void_p,ctypes.c_void_p]
    dispatch.dispatch_resume.argtypes=[ctypes.c_void_p]
    kind=ctypes.addressof(ctypes.c_byte.in_dll(dispatch,'_dispatch_source_type_memorypressure'))
    source=dispatch.dispatch_source_create(kind,0,1|2|4,dispatch.dispatch_get_global_queue(0,0))
    if not source:raise OSError('macOS memory-pressure source unavailable')
    @ctypes.CFUNCTYPE(None,ctypes.c_void_p)
    def changed(context):
        global _mac_pressure
        flags=dispatch.dispatch_source_get_data(source)
        _mac_pressure='critical' if flags&4 else 'moderate' if flags&2 else 'none'
    _mac_callback=changed;_mac_source=source
    dispatch.dispatch_source_set_event_handler_f(source,changed)
    dispatch.dispatch_resume(source)


_pressure_handle=None

def system_pressure():
    global _pressure_handle
    if sys.platform=='darwin':
        _start_mac_pressure()
        # A per-process dispatch notification can miss a system warning
        # spanning several desktop samples. Check the same kernel signal
        # as preflight, preserving stronger notifications on either path.
        current = mac_vm_pressure_level()
        notified = _mac_pressure
        if current == 4 or notified == 'critical':
            return 'critical'
        if current == 2 or notified == 'moderate':
            return 'moderate'
        return 'none'
    if os.name=='nt':
        kernel=ctypes.WinDLL('kernel32',use_last_error=True)
        kernel.CreateMemoryResourceNotification.restype=wintypes.HANDLE
        kernel.QueryMemoryResourceNotification.argtypes=[wintypes.HANDLE,ctypes.POINTER(wintypes.BOOL)]
        if _pressure_handle is None: _pressure_handle=kernel.CreateMemoryResourceNotification(0)
        low=wintypes.BOOL()
        physical_low = (_pressure_handle
                        and kernel.QueryMemoryResourceNotification(_pressure_handle,ctypes.byref(low))
                        and low.value)
        try:
            memory = windows_memory_status()
        except OSError:
            return 'moderate' if physical_low else 'none'
        available = memory.available_bytes
        if available < max(256_000_000, memory.ullTotalPhys//50):
            return 'critical'
        if physical_low or available < max(2_000_000_000, memory.ullTotalPhys//10):
            return 'moderate'
    return 'none'


def linux_pss(pid, fallback):
    from pathlib import Path
    try:
        for line in Path(f'/proc/{pid}/smaps_rollup').read_text().splitlines():
            if line.startswith('Pss:'): return int(line.split()[1])*1024
    except OSError: pass
    return fallback

def mac_process_tree(root):
    import subprocess
    class Usage(ctypes.Structure):
        _fields_=[('uuid',ctypes.c_uint8*16)]+[(k,ctypes.c_uint64) for k in
            ('user','system','idle','interrupt','pageins','wired','resident','footprint','start','exit')]
    lib=ctypes.CDLL('/usr/lib/libproc.dylib',use_errno=True)
    lib.proc_pid_rusage.argtypes=[ctypes.c_int,ctypes.c_int,ctypes.c_void_p]
    rows={}
    zombies=set()
    for line in subprocess.check_output(['/bin/ps','-axo','pid=,ppid=,stat=,comm='],text=True).splitlines():
        fields=line.split(None,3)
        if len(fields)==4:
            pid=int(fields[0]);rows[pid]=(int(fields[1]),fields[3])
            if fields[2].startswith('Z'):zombies.add(pid)
    owned={root}
    while True:
        added={pid for pid,(parent,_) in rows.items() if parent in owned}-owned
        if not added:break
        owned.update(added)
    result=[]
    for pid in owned:
        # An unreaped child has exited and owns no resident/footprint memory.
        # libproc may report EPERM rather than ESRCH for these on macOS.
        if pid!=root and pid in zombies:continue
        usage=Usage()
        if lib.proc_pid_rusage(pid,0,ctypes.byref(usage)):
            error=ctypes.get_errno()
            # A child that exited since ps listed it (ps itself is one) holds no
            # memory. Only an unreadable live process, or the app itself, fails.
            if pid not in rows or (pid!=root and error==errno.ESRCH):continue
            raise OSError(error,f'proc_pid_rusage failed for {pid} ({rows[pid][1]}); memory gate unavailable')
        result.append(dict(pid=pid,parentPid=rows.get(pid,(0,''))[0],name=rows.get(pid,(0,''))[1],
            workingSetBytes=usage.resident,chargedBytes=usage.footprint))
    return result


def process_tree(root):
    names={}
    if sys.platform=='darwin':
        return mac_process_tree(root)
    if os.name != 'nt':
        rows = {}
        from pathlib import Path
        for item in Path('/proc').glob('[0-9]*'):
            try:
                fields = (item/'stat').read_text().rsplit(')', 1)[1].split()
                rows[int(item.name)] = (int(fields[1]), int(fields[21])*os.sysconf('SC_PAGE_SIZE'))
            except (OSError, ValueError, IndexError): pass
    else:
        class Entry(ctypes.Structure):
            _fields_ = [('size',wintypes.DWORD),('usage',wintypes.DWORD),('pid',wintypes.DWORD),('heap',ctypes.c_size_t),('module',wintypes.DWORD),('threads',wintypes.DWORD),('parent',wintypes.DWORD),('priority',wintypes.LONG),('flags',wintypes.DWORD),('name',wintypes.WCHAR*260)]
        class Memory(ctypes.Structure):
            _fields_ = [('size',wintypes.DWORD),('faults',wintypes.DWORD),('peak',ctypes.c_size_t),('working',ctypes.c_size_t),('paged_peak',ctypes.c_size_t),('paged',ctypes.c_size_t),('nonpaged_peak',ctypes.c_size_t),('nonpaged',ctypes.c_size_t),('pagefile',ctypes.c_size_t),('pagefile_peak',ctypes.c_size_t),('private',ctypes.c_size_t)]
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        psapi = ctypes.WinDLL('psapi', use_last_error=True)
        kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.Process32FirstW.argtypes = [wintypes.HANDLE,ctypes.POINTER(Entry)]
        kernel.Process32NextW.argtypes = [wintypes.HANDLE,ctypes.POINTER(Entry)]
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE,ctypes.POINTER(Memory),wintypes.DWORD]
        snapshot = kernel.CreateToolhelp32Snapshot(2,0)
        if snapshot == ctypes.c_void_p(-1).value: raise ctypes.WinError(ctypes.get_last_error())
        rows = {}
        try:
            entry = Entry(); entry.size = ctypes.sizeof(entry)
            more = kernel.Process32FirstW(snapshot,ctypes.byref(entry))
            while more:
                rows[entry.pid] = (entry.parent,0)
                names[entry.pid]=entry.name
                more = kernel.Process32NextW(snapshot,ctypes.byref(entry))
        finally: kernel.CloseHandle(snapshot)
    owned = {root}
    while True:
        added = {pid for pid,(parent,_) in rows.items() if parent in owned} - owned
        if not added: break
        owned.update(added)
    result = []
    for pid in owned:
        working = rows.get(pid,(0,0))[1]
        if os.name == 'nt':
            handle = kernel.OpenProcess(0x410,False,pid)
            if not handle:
                error = ctypes.get_last_error()
                if error == 87: continue  # PID exited after the tree snapshot.
                raise ctypes.WinError(error)
            try:
                memory = Memory(); memory.size = ctypes.sizeof(memory)
                if not psapi.GetProcessMemoryInfo(handle,ctypes.byref(memory),memory.size):
                    error = ctypes.get_last_error()
                    status = wintypes.DWORD()
                    kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
                    if kernel.GetExitCodeProcess(handle,ctypes.byref(status)) and status.value != 259: continue
                    raise ctypes.WinError(error)
                working = memory.working
            finally: kernel.CloseHandle(handle)
        row = {'pid':pid,'parentPid':rows.get(pid,(0,0))[0],'name':names.get(pid,''),
               'workingSetBytes':working}
        if os.name == 'nt':
            row.update(chargedBytes=memory.private, privateBytes=memory.private,
                       peakPrivateBytes=memory.pagefile_peak)
        else:
            row.update(chargedBytes=linux_pss(pid, working), privateBytes=None)
        result.append(row)
    return result


def _host_headroom():
    # The app ceiling alone cannot protect other programs on unified memory.
    # Use the same pressure-dependent reading and minimum reserve as Library.
    resources = resource_preflight.detect_memory_resources()
    if resources.available_ram_bytes is None:
        return None
    reserve = resource_preflight.system_reserve_bytes(resources.total_ram_bytes)
    return max(0, resources.available_ram_bytes - reserve)


def _admission_room(value):
    app = CEILING - value['totalBytes']
    host = value.get('hostHeadroomBytes')
    if host is not None and host < app:
        return host, "system_reserve"
    return app, "app_memory_ceiling"


def snapshot(refresh=False, cached_only=False):
    global _sample
    now=time.monotonic()
    with _lock:
        cached=_sample
    if refresh or (not cached_only and now-cached[0]>.45) or cached[1] is None:
        # Readers can use the latest completed census while the grant lane
        # refreshes it. Never queue HTTP reads behind a slow OS working-set walk.
        acquired = _sample_lock.acquire(blocking=refresh or cached[1] is None)
        if acquired:
            try:
                with _lock: cached = _sample
                if refresh or time.monotonic()-cached[0]>.45 or cached[1] is None:
                    rows=process_tree(int(os.environ.get('HDR_FINISHER_DESKTOP_PID',os.getppid())))
                    with _lock: cached = _sample = (time.monotonic(), rows)
            finally: _sample_lock.release()
    sample_time, rows = cached
    total=sum(row.get('chargedBytes',row['workingSetBytes']) for row in rows)
    with _lock:
        for key,(_,expires) in list(_reservations.items()):
            if expires<now: _reservations.pop(key,None)
        reserved=sum(row[0] for row in _reservations.values())
        waiting=now<_waiting_until
    pressure=system_pressure()
    with _lock:
        grade_bytes = grade_bytes_provider()
        grade_trim = grade_cache_trim_active(grade_bytes)
        caches = cache_snapshot(grade_trim)
        # The HTTP report and Desktop relay can both reuse a process census.
        # Order their caps at capture, independently of the census or delivery.
        cache_revision = next(_cache_revisions)
    safety_total=max(0,total-grade_bytes)
    level=pressure_level(safety_total,pressure)
    # A refused admission ("waiting") is reported for logs only. It is never
    # pressure: only measured memory and the operating system are.
    measurement = 'private-commit' if os.name == 'nt' else 'proportional-resident'
    unified = unified_memory()
    return dict(hostHeadroomBytes=_host_headroom() if unified else None,
                backendPid=os.getpid(), backendHeap=backend_heap(), totalBytes=total,workingSetBytes=sum(r['workingSetBytes'] for r in rows),
                measurement='physical-footprint' if sys.platform=='darwin' else measurement,processes=rows,ceilingBytes=CEILING,
                targetBytes=TARGET,reservedBytes=reserved,caches=caches,cacheRevision=cache_revision,
                pressure=pressure,level=level,waiting=waiting,budgetPressure=safety_total>TARGET,gradeBytes=grade_bytes,
                sampleId=sample_time, gradePressure=pressure_level(total,pressure), unifiedMemory=unified,
                gradeCacheTrim=grade_trim, compactGrainFit=is_8gb_neo(), reclaim=level!='none')


def refresh_after_scratch(additional_bytes):
    """Refresh an existing census if its reading could reject cache growth."""
    with _lock:
        rows = _sample[1]
        if not rows:
            return None
        total = sum(row.get("chargedBytes", row["workingSetBytes"]) for row in rows)
        if total + additional_bytes <= TARGET:
            return None
    try:
        return total, snapshot(refresh=True)["totalBytes"]
    except OSError:
        return None  # Keep the last successful census.


def pressure_level(total,system='none'):
    """Real shortage only. Measured memory above the target is moderate: caches
    halve, again each cool-down while it lasts. Only operating-system critical
    pressure drops everything rebuildable, because over our own ceiling the
    dropped pictures could not be made again."""
    if system=='critical': return 'critical'
    if system=='moderate' or total>TARGET: return 'moderate'
    return 'none'


def admit(key,size,release=False,*,refresh=False,minimum=None,scoped=False):
    """Reserve the request, or a safe smaller amount when a minimum is given."""
    global _waiting_until
    if release:
        with _lock: _reservations.pop(key,None)
        return dict(granted=True)
    with _lock:
        if not refresh and key in _reservations:
            previous_size=_reservations[key][0]
            _reservations[key]=(previous_size,time.monotonic()+30)
            return dict(granted=True,grantedBytes=previous_size)
    value=snapshot(refresh=True) if refresh else snapshot()
    size=max(1,int(size))
    minimum=size if minimum is None else max(1,int(minimum))
    with _lock:
        reserved=sum(row[0] for owner,row in _reservations.items() if owner!=key)
    # Retained Grade levels need eviction only when total RAM is needed.
    # Ordinary admission and lease renewal must not destroy another owner.
    room, reason = _admission_room(value)
    if reserved + minimum > room and value['caches']['working']['bytes']:
        diagnostic("memory", "cache_trim_requested", route="cpu", reason=reason,
                   requested_bytes=size, budget_bytes=CEILING, app_ram_bytes=value['totalBytes'],
                   reserved_bytes=reserved, resident_bytes=value['caches']['working']['bytes'])
        with _lock: callbacks=[v['trim']() for v in _caches.values() if v['share']=='working' and v.get('trim')]
        for callback in callbacks:
            if callback: callback(0)
        value=snapshot(refresh=True)
    with _lock:
        # Shares cap retained caches. WORKING is the minimum room caches
        # leave free, not a combined job limit or a per-job maximum.
        reserved=sum(row[0] for owner,row in _reservations.items() if owner!=key)
        room, reason = _admission_room(value)
        granted_bytes = min(size, room - reserved)
        granted=granted_bytes>=minimum
        # In-process callers with a finally block own the lease until they
        # stop using scratch. Remote callers still expire if they disappear.
        if granted: _reservations[key]=(granted_bytes,float('inf') if scoped else time.monotonic()+30)
        else: _waiting_until=time.monotonic()+2
    if not granted:
        diagnostic("memory", "admission_refused", level="warn", route="refused", reason=reason,
                   requested_bytes=size, budget_bytes=CEILING, app_ram_bytes=value['totalBytes'],
                   reserved_bytes=reserved, pressure_level=value['pressure'])
    return dict(value,granted=granted,grantedBytes=granted_bytes if granted else 0)
