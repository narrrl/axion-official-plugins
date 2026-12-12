# Official Axion plugins

Plugins for [Axion](https://github.com/narrrl/axion), the self-hosted,
end-to-end encrypted Drive server. Every Axion server knows this
repository and its signing key, so operators install from it by ID:

```sh
psh plugin search
psh plugin install markdown-viewer
psh plugin list
```

Users can turn each plugin off, pick a theme, and change a plugin's own
settings in Settings → Plugins.

| Plugin | What it does |
|---|---|
| `markdown-viewer` | Shows `.md` files formatted; edit them beside a live preview and save a new version. Adds **New Markdown note** to the New menu. Settings: text size, line length |
| `code-editor` | Source code, config and text files with syntax colours; edit and save a new version. Settings: wrapping, text size, tab width |
| `photo-info` | Shows a JPEG or WebP photo with when it was taken, camera, lens, exposure, size and location, with a map link. **Remove location** saves a copy without the coordinates as a new version. Settings: hide the location, details beside the photo or on request |
| `image-editor` | Rotates, flips and crops JPEG, PNG and WebP pictures and saves a new version; a JPEG keeps its date, camera and location. Settings: JPEG and WebP quality |
| `audio-player` | Plays MP3, FLAC, Ogg, Opus and WAV with title, artist, album and cover art from the file's tags, over a waveform you click or drag to seek. Settings: waveform, autoplay |
| `csv-viewer` | Shows `.csv` and `.tsv` files as a table you can sort and filter |
| `json-viewer` | JSON and JSON Lines as a tree you can fold and search |
| `archive-viewer` | Lists ZIP and tar archives and shows text files and pictures inside; pages through `.cbz` comics |
| `epub-reader` | Reads EPUB e-books with a table of contents and adjustable text size |
| `nord-theme`, `catppuccin-theme`, `gruvbox-theme`, `solarized-theme` | Colour themes, light and dark |
| `ntfy-notify` | Runs on the server: pushes failed sign-ins, quota warnings, failed backups and new accounts to an [ntfy.sh](https://ntfy.sh) topic. Set the topic with `psh plugin config ntfy-notify --set topic=…` or the dashboard's Settings |

## How server plugins work

A server plugin is a WebAssembly module the Axion server runs on instance
events (sign-ins, new accounts, shares, quota warnings, mail, backups),
never on file names or contents, which the server cannot read. It may
keep small values and call only the hosts it was granted at install.
`ntfy-notify` is written in Rust in `server/ntfy-notify/`; the ABI is in
Axion's `docs/PLUGINS.md`.

## How web plugins work

Files are encrypted in the browser, so the server never sees what a
plugin shows. A plugin's page runs in a sandboxed `<iframe>`
at an opaque origin: it cannot reach the user's session, keys or storage,
and its Content Security Policy allows no network beyond its own files.
It receives a file only when the user opens that file with it.

The protocol (see `sdk/axion-plugin.js`):

1. The page loads `axion-plugin.js`, which posts `{axion: 1, type: "ready"}`.
2. The app answers once with `{axion: 1, type: "open", file: {name, type, size}, data: ArrayBuffer, theme}`.
3. The page may post `{axion: 1, type: "error", message}` if it cannot show the file.

Editing, for a previewer with `edits = true` in the manifest. The app sets
`editable: true` in `open` when the user may change the file:

4. The page posts `{axion: 1, type: "changed", dirty}`; the app enables
   its Save button and asks before closing over unsaved changes.
5. The app's Save button posts `{axion: 1, type: "save-request"}`.
6. The page posts `{axion: 1, type: "save", data: ArrayBuffer}` (on a
   save request or on its own, e.g. Ctrl+S). The app encrypts and uploads
   it as a new version and answers `{axion: 1, type: "saved"}` or
   `{axion: 1, type: "save-failed", message}`.

`Axion.changed`, `Axion.onSaveRequest` and `Axion.save` wrap these steps.
Earlier versions stay in the file's version history.

`theme` carries the app's colours (`--bg`, `--text`, `--primary`, …) and
whether it is light or dark; `Axion.applyTheme` sets them on the page.

Themes are stylesheets that set Axion's CSS custom properties. They run
in the app's own page, so the server refuses any that use `url()`,
`@import` or `@font-face`.

## Layout

```
plugins/<id>/axion-plugin.toml   the manifest (docs/PLUGINS.md in Axion)
plugins/<id>/web/                the files the app serves
sdk/                             files shared by plugin pages (copied into
                                 each web/ that has a copy by build.sh)
scripts/build.sh                 packs everything into dist/ and signs it
dist/                            the published repository
```

## Developing a plugin

```sh
psh plugin pack plugins/markdown-viewer --out /tmp
psh plugin install --file /tmp/markdown-viewer-0.2.0.tar.gz
```

`--file` skips the signature check, so use it only for your own packages.
Bump `version` in the manifest for every change you publish.

## Publishing

`scripts/build.sh` needs `psh` and the repository's secret key (by
default `~/.config/axion/official-plugins.key`, which never goes into
git). Commit `dist/` afterwards; servers read it from
`https://raw.githubusercontent.com/narrrl/axion-official-plugins/main/dist/`.
Servers that still use the earlier default
`https://git.narl.io/nvrl/axion-official-plugins/raw/branch/main/dist/`
keep working: that repository is a read-only mirror of this one, synced
every 8 hours. The index is signed, so either host serves the same
trusted catalogue.

Your own repository works the same way: make a key with
`psh plugin keygen`, sign with `psh plugin sign`, host the folder over
HTTPS and add it with `psh plugin repo add <url> --key <public key>`.

## License

MIT
