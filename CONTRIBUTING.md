# Contributing to Tweakerr

Thanks for helping. This page covers the layout of the code, the few rules that keep saved files clean, and how to run the tests.

## Setup

```sh
npm install
npx playwright install chromium   # once, for the browser tests
npm run dev                        # http://localhost:5173/tweakerr.html
```

| Script | What it does |
|---|---|
| `npm run build` | Type-check, then sequentially build independent `dist/tweakerr.html` and `dist/markdown.html` (all required assets inline). |
| `npm test` | Vitest + jsdom units, then the dependency-free Markdown core suite. |
| `npm run test:markdown-core` | Node-native codec/source/history/save/I/O checks; no dependencies, DOM or browser. Requires Node 22.15+ (24 recommended). |
| `npm run test:e2e` | Build, then drive the real editor in Chromium (Playwright). |
| `npm run check` | All of the above. Run it before sending a change. |

The stack is TypeScript, Vite and `vite-plugin-singlefile`, with no UI framework.

## How it works

```
tweakerr.html          layout: toolbar · layers · canvas · properties · status bar
src/main.ts            boot: direct editor, native Open/Save, keyboard and page export
src/editor.ts          shared state + events (load, selection, change, layout…); the selection is a list
src/canvas/
  stage.ts             the user's page in a sandboxed iframe; zoom; coordinates
  livepage.ts          is this a live page? keeping the editor in step when it redraws
  overlay.ts           glass layer on top: hover/selection boxes, handles, guides
  pointer.ts           mouse: select, drag (with snapping), resize, double-click
  transform.ts         how each kind of element moves and resizes
  arrow.ts             arrow dots: move an end, bend the middle (live pages: a `d` rule)
  magnet.ts            an arrow end snaps onto the nearest box edge
  textedit.ts          typing in place
  comments.ts          editor-only revision markers, shared-note popovers and input
src/doc/
  history.ts           undo/redo, recorded with a MutationObserver
  changelog.ts         saved comment with immutable before/after edit records
  comments.ts          revision-request sidecar state + versioned HTML-comment metadata
  comment-targets.ts   stable IDs/data keys and conservative anonymous target matching
  serialize.ts         document -> HTML file
  style.ts             read computed styles, write inline styles (or live rules)
  live.ts              live pages: edits as style rules keyed by selector, text swaps
  livefile.ts          saving a live page: original text + edits block + swaps
  markers.ts           SVG arrowheads (copy-on-write for shared markers)
  actions.ts           delete, duplicate, hide, nudge, select parent/child/siblings
  similar.ts           "select all like this": same type, same colour
  kinds.ts, palette.ts helpers: what kind of element, page colours/fonts
  keys.ts              a stable id per element (merges edits; kept across live redraws)
src/panel/             properties, layers, and resolved/unavailable revision history
src/io/files.ts        format-aware File System Access API + input/download fallbacks (HTML defaults)
markdown.html          dedicated basic Markdown editor, with a sibling return-home link
src/markdown/
  main.ts              Markdown-only controller: open/save, shortcuts, dirty/view state
  codec.ts             bounded parser/writer; source-span editing with locally protected sections
  document.ts          canonical source, shared undo/redo and independent snapshot-safe saves
  view.ts              safe DOM block-local contenteditables (no per-keystroke rerender)
  markdown.css         standalone UI using the existing editor's design roles
src/util/path.ts       SVG path data: parse, move an end, bend, straighten
```

The editor runs directly in the root document. The imported page is the `#frame` sandboxed `srcdoc` iframe; `allow-same-origin` lets the editor read and change its DOM. Scripts execute during live-page detection and remain enabled for live pages. Open only trusted HTML: this is not a security boundary or sanitizer for hostile pages, and imported scripts/assets may make their own network requests. Native Open, Save, Save As, drag-and-drop and keyboard shortcuts use the direct editor paths.

Clicks are matched to page elements with `elementFromPoint`. So that SVG labels the page made click-through (`pointer-events: none`) can still be picked, `Stage` adds one adopted stylesheet. It isn't in the DOM, so it never reaches history or the saved file.

**Live pages.** If the page has scripts, `Stage.mount` first loads it with `allow-scripts`, waits for it to settle, and compares it with the page as written (`drawsItself`). If the scripts drew a real part of it, the page stays live: a `LiveEdits` (src/doc/live.ts) is attached. Otherwise it's reloaded with scripts off.

On a live page, `setStyle`/`setAttr` write into one `<style id="tweakerr-edits">` instead of inline styles. Each element gets a rule keyed by a selector: its id, else a `data-id`-like attribute, else an `:nth-child` path from the nearest ancestor with one. All rules are `!important`, because page code often sets inline styles. The rules live in the style element's single text node, and text swaps in one of its attributes, so history records them like any other DOM change. Saving (`livefile.ts`) writes the original file text plus that block, with swaps applied; the DOM is never serialised. HTML boxes move with `left`/`top` rather than `translate`, because connector code often measures with `offsetLeft`. After such a change, `watchPage` fires a `resize` so the page can redraw, then finds the selection again by selector. Code that redraws often replaces its elements, so anything holding an old copy goes through `LiveEdits.relocate` (`computed()` and the selection do this) to reach the one on the page. A reshaped arrow on a live page is a `d: path("…")` rule, which also applies to the copies the code draws later.

**Revision comments.** The editor keeps request records outside the page DOM. Saving prefixes their versioned metadata and portable external-LLM instructions; Tweakerr has no API connection. Preserve resolved records, stable IDs, target keys, and optional `resolution` summaries even though the short handoff instruction asks for no new summaries.

**Development loading.** The production file has inline assets. In dev mode Vite serves the root editor and its source modules directly; no opaque workspace, message bridge, or special `null`-origin permission is needed.

## Markdown boundaries

The HTML home (`tweakerr.html`) remains the HTML editor. Its Markdown link opens the separate `markdown.html`; never mount Markdown in `Stage`, import HTML canvas code into the Markdown bundle, or add HTML revision/change-log comments to `.md`. The Markdown controller owns its own small document/history; do not refactor the HTML editor into a shared session architecture to add formats.

`codec.ts` keeps headings, paragraphs, simple non-nested bold/italic/code and flat lists editable. Bare URLs are inert editable text. Unsupported syntax is a locally preserved read-only section, not a whole-document Source lock. Links/destinations, images, tables, nested lists, frontmatter, quotes, fences, raw HTML and ambiguous syntax remain exact text with a local reason and Source available. Container interiors (including blank lines) must never become editable paragraphs. Unknown boundaries protect a larger local section; unclosed containers may protect the remainder. This is not CommonMark/GFM compliance.

Canonical source is never rebuilt for display or view switches. Visual writes apply source-span replacements only to changed supported blocks, preserve all untouched spans and existing separators verbatim, and reparse/compare the result before accepting it. Additions need explicit safe boundaries; deletion cannot remove protected blocks. Tests must cover structural edits beside protected sections and exact BOM/EOL/final-newline preservation, not merely semantic writer round-trips. Invalid UTF-8 is an error; controls may require whole-document Source fallback.

Build document DOM with text nodes / `textContent`, never source-derived `innerHTML`. No navigable document links, URL attributes or document assets; HTML stays inert and external paste is plain text. Enter adds a new paragraph after the active block, not a word-processor split or list continuation. Empty placeholders have no saved representation. Each input/format action is an undo step shared with Source. Composition commits only at composition end; browser/mobile/IME coverage must not be inferred from core tests. See the UI help and README for limits.

Both pages are built with `vite-plugin-singlefile` in **separate invocations**. The second (`--mode markdown`) keeps the first output rather than sharing chunks. Verify both from `file://`, inline CSS/JS/logo, sibling navigation and per-page raw/gzip sizes after a real build. Keep both outputs together for offline use. The Pages job keeps the existing `index.html` HTML home alias and deploys both named pages. Do not start publishing/release workflows as part of local validation.

## Rules that keep saved files clean (HTML editor)

1. **Never draw editor UI inside the page.** Selection boxes, handles, labels, guides and revision comment controls all live in the editor's own document. Serialising the page must give back the user's file plus their edits. Saving prefixes the separately managed change-log and revision-comment blocks; neither may be inserted into the editable DOM.
2. **Every page change goes through `editor.edit(label, fn, mergeKey?)`** (or `history.begin/end` for gestures). Editor-only revision state uses `history.recordState` after the page transaction has ended. That state is undoable but never included in the immutable exported page-change log: deleting a note must not leave its text behind in journal snapshots. A page change made outside a transaction won't be undone, and may silently end up in the saved file.
3. **Temporary attributes stay outside transactions.** Example: the `contenteditable` that text editing needs is added before `begin()` and removed after `end()`.
4. **Watch for cross-frame objects.** Page nodes come from the iframe's window, so `el instanceof HTMLElement` is false for them. Check `namespaceURI` or `localName` instead.
5. **Think in selections.** `editor.selection` is a list, and `editor.selected` is the main (last picked) element. The panel reads values from the main one and writes to all of them. Commands that move or delete use `editor.selectionRoots`, so a card and its heading selected together are only moved once.
6. **Write styles through `setStyle`/`setAttr`** (src/doc/style.ts), never `el.style` or `setAttribute` directly, so live pages get rules for free. An attribute with no CSS twin (line ends, `href`) can't be saved on a live page, so its control is hidden there.
7. **Offline editing and manual handoff.** Keep editor assets inline: no CDN or remote fonts for the app. The build must work opened from disk, without model requests. Sharing saved HTML with an external LLM is the user's separate action. Imported page scripts/assets may have their own network behaviour.
8. **A Save acknowledges its snapshot and destination.** Keep independent in-flight Save/Save As operations tied to their captured history checkpoints. An older in-place write finishing after Save As must not clean or rename the newer destination. Do not add a global Save mutex.
9. **Separate visible comment numbers from stable record IDs.** Compact `#1`, `#2`, … labels are derived UI ordinals, never renamed historical IDs or extra saved fields. Cancel/Escape removes a fresh draft, while existing-note Escape and ordinary outside-close/Save retain autosave behavior.

## Tests

- `node --test tests/runtime/markdown-core.test.mjs` runs focused codec, exact UTF-8, local preservation, shared history, permission and asynchronous-save race tests without installed development packages. `tests/unit/markdown-view.test.ts` adds jsdom DOM/selection/composition coverage; `tests/e2e/markdown.spec.ts` covers the new built page (native picker mocks + download, visual edits, shortcuts, warnings, inert paste/HTML and offline sibling navigation). Neither Node nor jsdom results constitute visual or IME/browser validation.
- A bounded browser smoke selection is `playwright test markdown.spec.ts home.spec.ts save-pending.spec.ts save-shortcuts.spec.ts --workers=1 --output /tmp/tweakerr-out` after a build. Do not restart a stopped full E2E suite without approval. Keep test outputs outside this repository.
- Browser tests live in `tests/e2e/` and run against the built `dist/tweakerr.html` (or `dist/markdown.html` for Markdown). Toolbar, native file permissions, canvas controls, comments and `window.tweakerr` are in the root page; `page.frameLocator('#frame')` accesses the imported document. Keep a real native Open helper and test keyboard Save without a workspace bridge or approval click.
- Comment lifecycle/numbering and overlay clipping regressions are in `tests/unit/comment-lifecycle-numbering.test.ts` and `tests/unit/comment-overlay-clipping.test.ts`. IDs and target keys must remain stable, and deleted/cancelled comment text must not enter the page-edit journal.
- The bounded `tests/runtime/comment-lifecycle-native-smoke.mjs` check uses installed native Chrome/Playwright and disposable local fixtures. It covers draft Cancel/Escape, keyboard Save, compact numbering, export/journal contents, Undo/Redo, and a narrow-screen footer. It makes no provider requests and does not replace or authorize restarting the stopped E2E regression suite.
- `helpers.ts` has `domDiff(before, after)`. It parses both files and lists every attribute, text and child-list difference. Most tests end with "save, then the diff must be exactly these lines". Please keep that habit for new features.
- `tests/fixtures/board.html` is a typical AI-written page: a `<style>` block, an `!important` rule, flex cards, an absolutely positioned badge, SVG arrows (two sharing one arrowhead), and a script that does not draw the page. Detection can execute a script before static fallback, even if scripts are disabled in the replacement iframe. Use only trusted fixtures; the direct editor does not isolate hostile page code.
- `tests/e2e/real-files.spec.ts` runs the same done-check against any files you point it at:

  ```sh
  TWEAKERR_FILES="/path/a.html:/path/b.html" npx playwright test real-files --output /tmp/tweakerr-out
  ```

  Keep `--output` outside the repo, because it holds edited copies of your files. Never commit real or private files as fixtures.

## Releasing

GitHub Actions does the building and publishing (`.github/workflows/`):

- **Every push to `main`** updates the web version at https://amar2210.github.io/tweakerr/ (`pages.yml`).
- **Every pushed `v*` tag** builds both pages, publishes the legacy `tweakerr.html` asset and a `tweakerr-offline.zip` containing `tweakerr.html` + `markdown.html` (`release.yml`). The download link `releases/latest/download/tweakerr.html` remains compatible; extract the archive for both editors with offline sibling navigation.

To make a release:

Use three-part semantic versions: **MAJOR.MINOR.PATCH**. Git tags include a `v` prefix, while `package.json` and `package-lock.json` contain the same version without it. The current package version and latest published release are `0.6.0` / `v0.6.0`. Subsequent comment improvements on `main` have not been tagged as a new release.

| Change | Example next version from `0.6.0` |
|---|---|
| Bug fix with no breaking changes | `0.6.1` |
| New feature with no breaking changes | `0.7.0` |
| Breaking change | `1.0.0` |

Reset PATCH to zero when MINOR increases; reset MINOR and PATCH to zero when MAJOR increases. Documentation-only updates do not require a new release. Never reuse a published release tag.

1. Run `npm run check`.
2. Choose the release version. For a future bug fix, for example, `npm version 0.6.1 --no-git-tag-version` updates `package.json` and `package-lock.json`. Keep the README consistent and commit the changes only once release checks and approval are complete.
3. Tag it. The tag's message becomes the release notes:

   ```sh
   git tag -a v0.6.1 -m "Tweakerr v0.6.1

   - What's new, one line each"
   ```

4. Push the commit and tag together: `git push --atomic origin main v0.6.1`.

The release job stops if the tag doesn't match `package.json`, so a forgotten bump is caught. Keep the legacy attached file named `tweakerr.html`, or the "latest" download link breaks. Keep both named pages at the root of `tweakerr-offline.zip` and verify them offline before a future release.

## Notes for WSL / machines without sudo

The development server polls for file changes in WSL, so edits made from Windows are reflected at `http://localhost:5173/tweakerr.html`. To test the served preview instead of the built file, set `TWEAKERR_URL` when running Playwright. Link regression tests cover every link in a supplied file when `TWEAKERR_LINK_FILE` is set.

**Chromium won't start** (`libnspr4.so: cannot open shared object file`). If you can't `sudo npx playwright install-deps`, unpack the three missing libraries into your home folder:

```sh
mkdir -p ~/.local/pw-libs && cd ~/.local/pw-libs
apt-get download libnspr4 libnss3 libasound2t64
for f in *.deb; do dpkg -x "$f" root; done
```

`playwright.config.ts` adds `~/.local/pw-libs/root/usr/lib/x86_64-linux-gnu` to `LD_LIBRARY_PATH` automatically if that folder exists.

**Very slow tests** (`Timeout waiting for worker`) when the project is on a Windows drive (`/mnt/c/...`). Node reading `node_modules` over the Windows bridge is about 100 times slower. Keep `node_modules` on the Linux disk and link it:

```sh
mkdir -p ~/.local/share/tweakerr
cp package.json package-lock.json ~/.local/share/tweakerr/
(cd ~/.local/share/tweakerr && npm ci)
rm -rf node_modules && ln -s ~/.local/share/tweakerr/node_modules node_modules
```

`npm install <package>` run in the project replaces the link with a real folder. After adding a dependency, repeat the steps above.
