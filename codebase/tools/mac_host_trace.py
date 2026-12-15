"""Additional V1-083 observations only. Never substitute these for app or reserve checks."""
import ctypes as c
import subprocess
import time


def host_trace(memory, rows, include_others):
    lib = c.CDLL("/usr/lib/libSystem.B.dylib")
    level = c.c_int()
    size = c.c_size_t(c.sizeof(level))
    if (lib.sysctlbyname(b"kern.memorystatus_level", c.byref(level), c.byref(size), None, 0)
            or size.value != c.sizeof(level) or not 0 <= level.value <= 100):
        raise OSError("Unavailable kernel memory percentage")
    host = lib.mach_host_self()
    try:
        pages = (c.c_uint32 * 15)()
        count = c.c_uint32(len(pages))
        page_size = c.c_uint32()
        if (lib.host_page_size(host, c.byref(page_size))
                or lib.host_statistics(host, 2, pages, c.byref(count)) or count.value < 15):
            raise OSError("Unavailable Mach VM statistics")
    finally:
        lib.mach_port_deallocate(c.c_uint32.in_dll(lib, "mach_task_self_").value, host)
    total = memory.total_ram_bytes
    mach = (pages[0] + pages[2] - pages[14]) * page_size.value
    result = dict(at=time.time()*1000, percentBytes=total * level.value // 100,
                  machBytes=min(total, max(0, mach)))
    if include_others or memory.mac_pressure_level != 1:
        owned = {row["pid"] for row in rows}
        proc = c.CDLL("/usr/lib/libproc.dylib")
        proc.proc_pid_rusage.argtypes = [c.c_int, c.c_int, c.c_void_p]

        class Usage(c.Structure):
            _fields_ = [("uuid", c.c_uint8 * 16)] + [(key, c.c_uint64) for key in
                ("user", "system", "idle", "interrupt", "pageins", "wired", "resident", "footprint", "start", "exit")]

        others = []
        unreadable = 0
        for line in subprocess.check_output(["/bin/ps", "-axo", "pid=,ucomm="], text=True).splitlines():
            pid, _, name = line.strip().partition(" ")
            if int(pid) in owned:
                continue
            usage = Usage()
            if proc.proc_pid_rusage(int(pid), 0, c.byref(usage)):
                unreadable += 1
                continue
            others.append((usage.footprint, int(pid), name.strip()))
        result.update(otherLargest=sorted(others, reverse=True)[:12], unreadable=unreadable,
                      otherReadableBytes=sum(row[0] for row in others))
    return result
