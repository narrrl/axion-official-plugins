# Official Axion plugins

Plugins for [Axion](https://git.narl.io/nvrl/axion), the self-hosted,
end-to-end encrypted Drive server. Every Axion server knows this
repository and its signing key, so operators install from it by ID:

```sh
psh plugin search
psh plugin install markdown-viewer
psh plugin list
```

Users can turn each plugin off, and pick a theme, in Settings → Plugins.

| Plugin | What it does |
|---|---|
| `markdown-viewer` | Shows `.md` files formatted, with a source view |
| `csv-viewer` | Shows `.csv` and `.tsv` files as a table you can sort and filter |
| `nord-theme` | The Nord colour palette, light and dark |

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

`theme` carries the app's colours (`--bg`, `--text`, `--primary`, …) and
whether it is light or dark; `Axion.applyTheme` sets them on the page.

Themes are stylesheets that set Axion's CSS custom properties. They run
in the app's own page, so the server refuses any that use `url()`,
`@import` or `@font-face`.

## Layout

```
plugins/<id>/axion-plugin.toml   the manifest (docs/PLUGINS.md in Axion)
plugins/<id>/web/                the files the app serves
sdk/                             files shared by every plugin page
scripts/build.sh                 packs everything into dist/ and signs it
dist/                            the published repository
```

## Developing a plugin

```sh
psh plugin pack plugins/markdown-viewer --out /tmp
psh plugin install --file /tmp/markdown-viewer-0.1.0.tar.gz
```

`--file` skips the signature check, so use it only for your own packages.
Bump `version` in the manifest for every change you publish.

## Publishing

`scripts/build.sh` needs `psh` and the repository's secret key (by
default `~/.config/axion/official-plugins.key`, which never goes into
git). Commit `dist/` afterwards; servers read it from
`https://git.narl.io/nvrl/axion-official-plugins/raw/branch/main/dist/`.

Your own repository works the same way: make a key with
`psh plugin keygen`, sign with `psh plugin sign`, host the folder over
HTTPS and add it with `psh plugin repo add <url> --key <public key>`.

## License

MIT
