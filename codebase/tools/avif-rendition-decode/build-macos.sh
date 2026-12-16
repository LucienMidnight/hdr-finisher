#!/usr/bin/env bash
# Build only the Library decoder. Never patch the source of the ordinary tools.
set -euo pipefail
[[ "$(uname -s)" == Darwin ]] || { echo "Requires macOS." >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
bin="${HDR_FINISHER_NATIVE_BIN_DIR:-$root/bin}"
work="$(mktemp -d /tmp/hdrf-library-avif.XXXXXX)"
trap 'rm -rf "$work"' EXIT
if [[ -x "$root/.venv/bin/cmake" ]]; then
  export PATH="$root/.venv/bin:$PATH"
fi
# The complete Mac build already fetched these sources. Standalone development
# builds use the same pinned revision and libavif's pinned local dependencies.
options=(-DAVIF_BUILD_TESTS=OFF)
if [[ $# == 2 ]]; then
  mkdir "$work/src"
  git -C "$1" archive HEAD | tar -x -C "$work/src"
  options+=("-DFETCHCONTENT_SOURCE_DIR_LIBAOM=$2/libaom-src" "-DFETCHCONTENT_SOURCE_DIR_LIBYUV=$2/libyuv-src")
  sources="$2"
elif [[ $# == 0 ]]; then
  git clone --depth 1 --branch "${HDR_FINISHER_LIBAVIF_REF:-v1.4.1}" \
    https://github.com/AOMediaCodec/libavif.git "$work/src"
  sources="$work/build/_deps"
else
  echo "Usage: $0 [libavif-checkout dependency-directory]" >&2
  exit 2
fi
python3 "$here/low_memory_decode.py" "$work/src"
cmake -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_ARCHITECTURES="$(uname -m)" -DBUILD_SHARED_LIBS=OFF \
  -DAVIF_CODEC_AOM=LOCAL -DAVIF_CODEC_AOM_ENCODE=OFF -DAVIF_LIBYUV=LOCAL \
  -DAVIF_BUILD_APPS=OFF "${options[@]}"
cmake --build "$work/build" --parallel 4 --target avif
tool=hdrf-library-avif-decode
xcrun clang++ -std=c++17 -O3 -arch "$(uname -m)" -I"$work/src/include" "$here/decode.cpp" \
  "$work/build/libavif_internal.a" "$work/build/_deps/libaom-build/libaom.a" \
  "$work/build/_deps/libyuv-build/libyuv.a" -o "$work/$tool"
if otool -L "$work/$tool" | tail -n +2 | grep -Ev '^[[:space:]]+/(usr/lib|System/Library)/'; then
  echo "Library AVIF decoder depends on a non-system library." >&2
  exit 1
fi
# Both builds ship the same notices. Catch a mismatched standalone toolchain.
cmp "$work/src/LICENSE" "$bin/licenses/libavif-LICENSE.txt"
for dep in libaom libyuv; do
  for notice in LICENSE PATENTS; do
    # The Windows checkout trims the final empty line from AOM notices.
    upstream="$sources/$dep-src/$notice"
    bundled="$bin/licenses/$dep-$notice.txt"
    if [[ ! -s "$bundled" || "$(cat "$upstream")" != "$(cat "$bundled")" ]]; then
      echo "Missing or mismatched notice: $bundled" >&2
      exit 1
    fi
  done
done
install -m 755 "$work/$tool" "$bin/$tool"
