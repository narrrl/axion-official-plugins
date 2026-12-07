#!/bin/sh
# Packs every plugin into dist/ and signs the index.
#   PSH=path/to/psh  KEY=path/to/secret.key  scripts/build.sh
# The shared files in sdk/ are copied first into each plugin's web/ that
# already holds a copy, so the plugin folders stay installable on their own.
set -eu
cd "$(dirname "$0")/.."
psh="${PSH:-psh}"
key="${KEY:-$HOME/.config/axion/official-plugins.key}"

for plugin in plugins/*/; do
    for shared in sdk/*; do
        name=$(basename "$shared")
        if [ -f "$plugin/web/$name" ]; then
            cp "$shared" "$plugin/web/$name"
        fi
    done
done
rm -f dist/*.tar.gz dist/index.json dist/index.json.sig
mkdir -p dist
for plugin in plugins/*/; do
    "$psh" plugin pack "$plugin" --out dist
done
"$psh" plugin sign dist --key "$key"
