#!/bin/zsh
# Launch only this checkout with the experimental Clean Grain renderer.
set -eu
cd -- "${0:A:h}/../desktop"
export HDR_FINISHER_PREPARED_GRAIN=1
exec ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .
