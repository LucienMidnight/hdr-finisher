# HDR Finisher Flatpak

The checked-in manifest builds the current working tree for CI and local validation. It uses Freedesktop 25.08, Electron2.BaseApp, Zypak, a bundled CPython 3.12 interpreter, pinned native encoders, and committed offline npm/Python source manifests.

Build and install locally:

```bash
flatpak-builder --force-clean --user --install build-flatpak io.github.LucienMidnight.hdr-finisher.yml
flatpak run io.github.LucienMidnight.hdr-finisher
```

The sandbox intentionally has Wayland/fallback-X11, DRI, IPC, and network access, with no `home` or `host` filesystem grant. Electron file dialogs use XDG portals. Projects opened by a document portal may require relinking if their document grant is unavailable after moving between the Flatpak and `.deb` builds.

Before submitting to Flathub, copy this manifest and metadata into the Flathub repository, replace the local `type: dir` application source with the archive for the approved release tag and its verified SHA-256, and validate with `flatpak-builder-lint manifest` and `flatpak-builder-lint repo`. `generate-sources.sh` reproduces the offline dependency manifests; run it with Python 3.12 and the official `flatpak-builder-tools` generators.

The manifest separately pins x86_64 lensfunpy and pyvips. Keep these in sync
with the backend requirements. For pyvips, include the source distribution,
its isolated build requirements, the Python 3.12 cffi wheel and the matching
libvips binary wheel. Verify SHA-256 against PyPI for every file. The offline
build imports the binding, checks the native version and reads a synthetic
image. Also test a large photo through Library in the packaged sandbox.

The Python build links a private static Expat for DNG metadata. Keep the
archive checksums, build-time version checks and third-party notices in
sync when updating Perl, Python or Expat. Preserve the Expat notice when
removing its build files.
