# -*- mode: python ; coding: utf-8 -*-

from pathlib import Path
import sys

from PyInstaller.utils.hooks import collect_all, collect_submodules


block_cipher = None

import runpy
runpy.run_path("tools/build_signed_ahd.py", run_name="__main__")

datas = [
    ("frontend", "frontend"),
    ("samples", "samples"),
    ("backend/hdr_finisher/film_stocks", "hdr_finisher/film_stocks"),
    ("../README.md", "."),
    ("../LICENSE", "."),
    ("../THIRD_PARTY_NOTICES.md", "."),
    ("../docs/getting-started", "docs/getting-started"),
    ("../docs/setup", "docs/setup"),
    ("../docs/user-guide", "docs/user-guide"),
    ("../docs/concepts", "docs/concepts"),
    ("../docs/workflows", "docs/workflows"),
    ("../docs/troubleshooting.md", "docs"),
    ("../docs/known-limitations.md", "docs"),
    ("../docs/glossary.md", "docs"),
]

# Native tools are built per target. Keep licenses and documentation on every
# platform, while including only the executable form for the current OS.
native_tool_names = {"avifenc", "avifdec", "avifgainmaputil", "hdrf-avif-decode", "ultrahdr_app"}
datas += [
    (str(source), str(source.parent))
    for source in Path("bin").rglob("*")
    if source.is_file()
    and (sys.platform == "win32" or source.parent != Path("bin") or source.suffix.lower() not in {".exe", ".dll"})
    and (source.name != "hdrf-library-avif-decode" or sys.platform == "darwin")
    and (
        source.stem not in native_tool_names
        or (sys.platform == "win32" and source.suffix.lower() == ".exe")
        or (sys.platform != "win32" and source.name in native_tool_names)
    )
]

imagecodecs_datas, imagecodecs_binaries, imagecodecs_hiddenimports = collect_all("imagecodecs")
datas += imagecodecs_datas
rawpy_datas, rawpy_binaries, rawpy_hiddenimports = collect_all("rawpy")
lensfun_datas, lensfun_binaries, lensfun_hiddenimports = collect_all("lensfunpy")
# The manylinux wheel stores Lensfun beside the Python package. Preserve that
# path so the native correction loads the same library as lensfunpy.
from importlib.metadata import distribution
lensfun_distribution = distribution("lensfunpy")
lensfun_binaries += [
    (str(lensfun_distribution.locate_file(entry)), str(entry.parent))
    for entry in lensfun_distribution.files
    if entry.parent.name == "lensfunpy.libs" and entry.name.startswith("liblensfun-")
]
# Native hue selection uses OpenCV filtering. collect_all retains the wheel's
# full LICENSE.txt and LICENSE-3RD-PARTY.txt as well as its native libraries.
cv2_datas, cv2_binaries, cv2_hiddenimports = collect_all("cv2")
vips_datas, vips_binaries, vips_hiddenimports = collect_all("pyvips")
# The binary wheel installs a top-level extension/DLL, not a pyvips_binary
# import package. Resolve its installed files rather than collecting a name
# which does not exist (and would silently omit the native decoder).
vips_distribution = distribution("pyvips-binary")
vips_native_binaries = [(str(vips_distribution.locate_file(file)), ".")
    for file in vips_distribution.files if str(file).endswith((".dll", ".pyd", ".so", ".dylib"))]
datas += vips_datas
cv2_binaries += vips_binaries + vips_native_binaries
cv2_hiddenimports += vips_hiddenimports + ["_libvips"]
datas += cv2_datas
datas += rawpy_datas + lensfun_datas

hiddenimports = collect_submodules("uvicorn") + collect_submodules("websockets") + imagecodecs_hiddenimports + rawpy_hiddenimports + lensfun_hiddenimports

a = Analysis(
    ["run_app.py"],
    pathex=["backend"],
    binaries=imagecodecs_binaries + rawpy_binaries + lensfun_binaries + cv2_binaries,
    datas=datas,
    hiddenimports=hiddenimports + cv2_hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter"],
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="HDR Finisher Backend",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="HDR Finisher Backend",
)
