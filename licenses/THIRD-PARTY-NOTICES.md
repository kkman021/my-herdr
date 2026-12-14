# Third-party notices

## Herdr

`herdr-app/mods/my-files`, `herdr-app/mods/my-tabs` and `herdr-app/layouts/my-layout.json` are modified copies of Herdr's shipped `files` mod, `tabs` mod and `main` layout (Herdr 0.1.18, https://github.com/herdrdev/herdr). A few helper snippets in `herdr-app/mods/claude-sessions/main.js` (`find`, `narrow`, `clean`, `duration`), `herdr-app/mods/ado/location.js` and `herdr-app/mods/file-actions/main.js` (key handling) are adapted from Herdr's shipped `agents`, `files` and `menu` mods. Herdr is licensed under the Apache License 2.0: see [herdr-Apache-2.0.txt](herdr-Apache-2.0.txt). The changes are listed in README.md and at the top of each modified `main.js`. The upstream repository had no NOTICE file when checked (2026-11-30).

## herdr-powertools

`herdr-app/mods/my-files/icons.js` is adapted from `packages/file-explorer/mods/file-explorer/icons.js` of herdr-powertools (https://github.com/stefanoginella/herdr-powertools, commit cee06bd, Copyright 2026 Stefano Ginella), and `scripts/icons.mjs` builds the icon subset from that package's bundled icons. herdr-powertools is licensed under the Apache License 2.0 (the same text as [herdr-Apache-2.0.txt](herdr-Apache-2.0.txt)). Changes: the asset path is `mods/my-files/icons/`, and the table is a generated subset.

## Material Icon Theme

`herdr-app/mods/my-files/icons/*.svg` are unmodified copies of a subset of Material Icon Theme's icons (https://github.com/material-extensions/vscode-material-icon-theme, version 5.40.0), and `herdr-app/mods/my-files/icons/map.js` is generated from its manifest by `scripts/icons.mjs`. Material Icon Theme is licensed under the MIT License; its license is in `herdr-app/mods/my-files/icons/LICENSE`.

## Lucide / Feather icons

`herdr-app/mods/my-files/collapse.svg` is Lucide's `chevrons-down-up`. `herdr-app/mods/my-files/chevron-down.svg` and `chevron-right.svg` are Lucide icons, copied with Herdr's `files` mod (`chevron-down` and `chevron-right` are derived from Feather). `herdr-app/mods/ado/board.svg` and `pull-request.svg` are drawn in Lucide's style; they are listed here as well in case they count as derived works. `herdr-app/mods/ado/chevron-down.svg` and `chevron-right.svg` are the same files as `my-files`'; `collapse-all.svg` is Lucide's `chevrons-down-up` and `expand-all.svg` is Lucide's `chevrons-up-down`; `pin.svg` and `pin-off.svg` are Lucide icons, copied from Herdr's shipped `workspace-chrome` mod on 2026-12-01 (Apache License 2.0). `herdr-app/mods/mail-tracking/mail.svg` is Lucide's `mail`.
https://github.com/lucide-icons/lucide

```
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---
```

MIT License for the Feather-derived icons (chevron-down, chevron-right):

```
The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
