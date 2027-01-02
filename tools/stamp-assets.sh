#!/bin/sh
# Gives every shell file an address of its own per content (?v=<hash>), so a phone never mixes two releases' files and
# a release asks it only for the files that changed (wizard-ux#3459). What is stamped, and why: tools/stamp_assets.py.
# Needs python3, which the image has (packaging/app-install.py runs on it).   usage: stamp-assets.sh <web-root>
set -eu
root="${1:?usage: stamp-assets.sh <web-root>}"
exec python3 "$(dirname "$0")/stamp_assets.py" "$root"
