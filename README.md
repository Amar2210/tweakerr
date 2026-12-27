<p align="center">
  <img src="assets/logo.svg" width="112" alt="Tweakerr logo">
</p>

<h1 align="center">Tweakerr</h1>

**Click-to-edit for HTML files.** Open an `.html` page (the kind an AI assistant writes for you), click a box, and change it: border, colours, arrow colour, size, position, opacity, spacing, text. Select several things, or "all like this", and change them together. Save, and you get the same file back with your edits and a change log in an HTML comment.

No code editor, no asking the AI again for a one-pixel nudge.

**Also in new builds: a basic visual Markdown editor.** The existing HTML home links to a separate, self-contained `markdown.html`. Edit supported formatted text directly, or use Source for everything else. No runtime Markdown/editor packages. See [Markdown MVP](#markdown-mvp-new-builds).

- **Web analytics.** The GitHub Pages version loads Google Tag Manager for analytics. Offline builds do not include this tag.
- **Offline editing.** Each editor is self-contained: `tweakerr.html` is the existing home + HTML editor; `markdown.html` is the Markdown editor. Keep the two files together for sibling navigation. Neither needs external editor assets. Tweakerr does not upload your files or make model API requests. An imported HTML page's own scripts and web assets may make network requests.
- **Clean output.** The saved file is your file plus your edits, a change-log comment, and any revision comments you add. Tweakerr's selection boxes, handles and comment markers are drawn on a separate layer and never go into your page.
- **Works with pages drawn by code.** If your page builds its boxes and arrows with a script (a diagram made from a data list, say), Tweakerr runs it, lets you click and change what it draws, and saves your changes without touching the code. See [Pages drawn by code](#pages-drawn-by-code).

## Get it

**Latest tagged release: v0.6.0.** The web version follows `main` and receives subsequent comment improvements after its deployment completes; the downloadable release remains v0.6.0.

- **Use it in your browser:** open **https://amar2210.github.io/tweakerr/**. GitHub Actions deploys the latest `main` build after each push.
- **Download it for offline use:** [**tweakerr.html**](https://github.com/Amar2210/tweakerr/releases/latest/download/tweakerr.html). This link always gives the newest release. Double-click the downloaded file to open it in Chrome or Edge. It needs no install; ordinary editing works without internet. To update, download it again and replace the old file.

To use Markdown without installing anything, choose **Open Markdown** in the web editor. The v0.6.0 download is HTML-only. For both editors offline, use `tweakerr-offline.zip` if your release includes it, or [build from source](#build-it). Keep `tweakerr.html` and `markdown.html` in the same folder and open `tweakerr.html`.

Tweakerr opens and saves files inside your browser. It has no integrated API connection. To request a larger revision, save your comments and share the HTML with an external LLM yourself.

Releases use three-part versions: **MAJOR.MINOR.PATCH** (for example, `v0.6.0`). Bug fixes increase PATCH (`v0.6.1`), new features increase MINOR (`v0.7.0`), and breaking changes increase MAJOR (`v1.0.0`). See [release guidelines](CONTRIBUTING.md#releasing).

## What's new in v0.6.0

- **Element-attached revision comments.** Add a request to one element or share it across a multi-selection, with stable canvas markers and undo/redo support.
- **Explicit Save comment.** The green tick confirms and closes a pending request; the page's **Save / Ctrl+S** writes it into the HTML. It does not resolve the request.
- **Comments sidebar.** Browse pending requests and LLM-returned resolutions, and locate each confidently matched target without editing the page. Missing or ambiguous targets stay readable rather than being guessed.
- **Portable, offline handoff.** Requests live in a separate HTML-comment metadata block, not in the presentation or immutable edit log. Choose an external LLM yourself; Tweakerr makes no AI calls.
- **Safer save and undo.** Edits made during a pending file write stay unsaved, comment-only undo/redo does not redraw live pages, and undo grouping is insulated from system-clock changes.
- **Targeted live-text replay.** After a scripted redraw, a text change stays scoped to the selected item instead of changing a sibling with the same label.

### Comment improvements since v0.6.0

- Comment borders and markers respect canvas bounds, scrolling containers, sidebars, and supported opaque sticky/fixed occluders.
- **Cancel / Escape** really discards a fresh draft; existing-note edits still autosave.
- Visible `#1`, `#2`, … numbers stay compact without changing stable metadata IDs, target keys, or history.
- The portable handoff instruction is shorter and asks for no new resolution summaries; optional summaries in existing or externally revised files remain supported.

## Quick start

1. Open Tweakerr (see [Get it](#get-it)) in **Chrome or Edge**.
2. Click **Open**, or drop an `.html` file onto the window.
3. Click anything and edit it in the panel on the right. Use **Style** for fills, borders and effects, **Text** for typography, and **Arrange** for size, position and spacing.
4. Press **Ctrl+S**.

In Chrome and Edge, Save can write straight back to a file opened with **Open** (the browser asks for permission the first time). In other browsers, or with a dropped file that the browser won't let Tweakerr write to, Save downloads the edited copy.

Click the **Tweakerr logo** to return home. With a page open, Tweakerr asks you to confirm before leaving and warns if there are unsaved changes. Cancel keeps your page, selection and undo history. Refreshing the browser also warns about unsaved changes.

## Markdown MVP (new builds)

From the home screen choose **Open Markdown** beside **Open HTML file**, then **Open**, **New**, or **Demo**. The HTML **Try the demo** action is in the top toolbar. Open UTF-8 `.md` / `.markdown` files. **Visual** edits the formatted text itself, block by block; **Source** edits the canonical Markdown. Save produces Markdown, never HTML or HTML revision comments. Use the Tweakerr logo to return home.

- **Supported:** ATX headings 1–6, paragraphs (soft wraps become spaces after a visual edit), simple non-nested bold / italic / inline code, flat tight bullet lists, and sequential numbered lists. Select words in one block, then choose Bold, Italic, Code or Plain. Choose the active block's style with the Block selector.
- **Local preservation:** tables, nested/continued lists, task lists, links/images, raw HTML, entities, reference definitions, frontmatter, quotes, fences, nested inline formatting, extensions and ambiguous delimiters are visibly marked read-only **local sections**. Other sections remain visually editable and files open in Visual by default. Bare URLs are editable inert text; horizontal rules are protected locally. Use Source to change protected sections. Unknown boundaries conservatively protect a larger section (including unclosed containers), not a destructive approximation. This is not GFM/CommonMark compliance. HTML stays inert; no document images load and no document links navigate.
- **Simple block editing:** Enter (including Shift+Enter) adds a paragraph **after** the current block; it does not split text or continue lists. Add paragraph / Delete block are explicit controls. Empty view placeholders are omitted from saved Markdown. Native deletion does not join blocks. Multi-line visual paste is plain text with spaces; use Source for cross-block/complex edits. Inline styles replace one another rather than nesting. Unrepresentable visual edits are refused with a message, keeping the previous source.
- **Preservation:** opening, saving without edits, and view-only switches preserve exact valid UTF-8 source, including BOM, CRLF/LF, an empty file and missing final newline. Visual edits replace only affected supported source spans; those blocks may normalize soft wraps, markers and punctuation escaping. Untouched blocks, protected payloads and existing separators remain verbatim, including mixed newlines. New paragraphs add blank-line boundaries. Protected blocks cannot be deleted or formatted in Visual. Unsafe boundary edits are refused without changing source/history. The original BOM and final newline remain intact. Actual Source edits use the original newline style. Invalid UTF-8 is rejected instead of silently replacing bytes.
- **History and files:** both views share one undo/redo history (each input/action is a step; switching views is not an edit). Ctrl/Cmd+O, S, Shift+S, Z and Shift+Z work in both views; Ctrl/Cmd+B/I formats selected visual text. Leaving, refreshing, opening or starting another document warns about unsaved changes. Permission denial/cancellation is not success. Edits made during pending saves stay dirty. Download fallback acknowledges the snapshot given to the browser, not proof that the downloaded file was retained.
- **Composition:** editing is not rerendered per keystroke. Composition is committed at composition end; finish composing before file/view commands. Desktop Chrome tests cover visual editing, view switching, and keyboard shortcuts. Mobile browsers and real IME input have not been validated.

## What you can do (HTML)

| | |
|---|---|
| **Select** | Click an element. Click again inside it to go deeper. **Shift+Enter** selects the parent. The layers list on the left shows the whole page. The arrow at the top of each side panel folds it into a thin strip when you want a bigger canvas; click the arrow again (or the layers icon) to bring it back. |
| **Select several** | **Shift+click** (or **Ctrl+click**) adds an element or takes it out, on the page or in the layers list. Clicking a card's text adds the whole card, matching what's already selected. **Ctrl+A** adds everything next to the selected element. **Esc** clears. |
| **Select all like this** | With something selected, the panel offers **Same type** (every `div.card`, including `card done` and `card risk`, or every arrow) and **Same colour** (everything with this fill, border, stroke or text colour). One click selects them all. |
| **Edit them together** | With several selected, every change in the panel applies to all of them, and dragging, arrow keys, delete, duplicate and hide act on the whole group. It's still one undo step. |
| **Move** | Drag it. It snaps into line with its neighbours (pink guides). **Shift** keeps it in a straight line, **Alt** turns snapping off, and **arrow keys** nudge by 1px (**Shift** for 10px). |
| **Resize** | Drag the handles. **Shift** keeps the proportions. Works on boxes, SVG rectangles, circles and ellipses. |
| **Colours** | Text, background, border, SVG fill and stroke. Click a swatch to open the picker: the **HEX** field is directly below the colour preview and ready to type or paste. Apply with **Enter** or by leaving the field. Codes work with or without `#`, including short forms such as `#abc`. The picker also offers the colours your page already uses. |
| **Gradients** | Tick **Gradient** in **Fill & border** to show a separate **Gradient** section. Choose **Linear**, **Radial** or **Conic**, edit each colour stop, and adjust the angle for linear gradients. Add or remove colours; untick the checkbox to remove the gradient while keeping other background image layers. Imported gradients are already checked. |
| **Borders** | Width, style (solid, dashed, dotted…), colour and corner radius. A box with lines on only some sides (a grid cell's right and bottom) becomes one even frame when you change its style. |
| **Arrows** | Line colour, width, dashes and line ends, plus the **arrowhead colour**. When several arrows share one arrowhead, Tweakerr copies it for the arrows you change, so the others stay as they were. If you've selected every arrow that uses it, it's recoloured in place. |
| **Reshape arrows** | A selected arrow (an SVG line or curve) shows three dots. Drag the **tail** or **head** dot to reconnect it: near a box it snaps onto the box's edge, most readily the middle of a side (**Alt** turns the magnet off). Drag the **middle** dot to bend it into a curve; drag it back near the straight line and it snaps straight. |
| **Text** | Double-click HTML text to type in place. For SVG labels, use the **Text** field in the right panel. Set a numeric **Size** with **− / +** buttons, then adjust alignment, bold, italic, underline and uppercase. HTML text also has numeric **Line spacing** with **− / +** buttons. The text fields share one alignment; separate weight and letter-gap controls have been removed. |
| **Fonts** | The font field shows a single name. Its list offers the fonts your page uses, common fonts found on most computers, and CSS's basic kinds, each drawn in its own typeface. Tweakerr adds a matching fallback (e.g. `Georgia, serif`) so the text still looks right on machines without the font. |
| **Links while editing** | Clicking a link selects it for editing. Links do not navigate, open tabs, jump to anchors or download files inside the editor, including while editing text. Their original targets remain functional in the saved page. |
| **Change log** | Saving includes an HTML comment at the top of the file with timestamps, edit labels, element paths, and before/after values. Undo and redo are recorded too. Earlier records survive reopening; saving again without changes adds no duplicate records. |
| **Revision comments** | Select one or several elements, then **Add comment** beside the selection. A shared request gets matching speech-bubble markers and dashed borders. Click a marker to edit; **Save comment** confirms and closes it while keeping it pending. **Cancel / Esc** discards a fresh draft; clicking outside retains its text. **Esc** on an existing note only collapses it. **×** deletes the comment completely. Use page **Save** to write the HTML, then give it to an LLM. The left sidebar's **Comments** view lists pending and resolved requests with per-target navigation. Visible numbers are compact; stable metadata IDs are unchanged. Sharing the file with an external LLM is a separate, manual action. |
| **Properties tabs** | **Style**, **Text**, and **Arrange** group the controls in the right panel. The active tab stays selected as you pick other items; unavailable tabs are disabled. Custom CSS starts collapsed in Style. Use Left/Right or Home/End while a tab is focused to switch tabs. |
| **Effects** | **Opacity** for HTML elements and SVG shapes, plus shadows for HTML elements. Opacity lives here rather than in the colour picker. Layer order (z-index) is in **Size & position**. |
| **Spacing** | Padding and margin. |
| **Page** | Background, text colour and font for the whole page. |
| **Other** | Duplicate (**Ctrl+D**), delete (**Del**), hide/show, link targets, image source and alt text, and a raw "Custom CSS" box for anything else. |
| **Number fields** | Type a value, use **− / +** for text size and line spacing or the small up/down buttons for other properties, press **↑/↓**, or drag the field's name. Hold a button to repeat. **Shift** steps ×10. |
| **Undo** | **Ctrl+Z** / **Ctrl+Shift+Z**. A whole drag, or a whole typing session, is one step. |
| **Preview widths** | Desktop, tablet and phone widths, plus zoom (**Ctrl + wheel**). |

Press **?** in Tweakerr for all shortcuts.

**Line spacing** is a multiplier of the text size: `1.5` means a line height of 1.5 times the font size. **Auto** keeps the font's default spacing; clear the field to return to it. Opening a file preserves its existing sizes, line heights, font weights, letter spacing and colour transparency until you change them. Invalid HEX codes show an error and leave the page unchanged.

## Pages drawn by code

Some pages keep their content in a script and draw it when the page opens, like a flow diagram built from a list of steps. Tweakerr notices this when you open the page and shows a **Live page** badge. The page's scripts run while you edit, so everything they draw is there to click.

Your changes are saved differently on these pages. Tweakerr can't save the drawn boxes into the file, because the script would then draw them a second time. So it leaves your file exactly as it was, and adds one block at the top of it:

```html
<style id="tweakerr-edits">
/* Changes made with Tweakerr. Delete this block to undo them all. */
#step-order { background-color: rgb(255, 243, 196) !important; }
#step-cash { left: 40px !important; top: 90px !important; }
</style>
```

When the page opens, the script draws everything as usual, and these rules restyle it. Open the file in Tweakerr again and you can keep editing the same rules.

| On a live page | |
|---|---|
| **Works** | Colours, gradients, borders, fonts, sizes, spacing, opacity, arrow colours. Moving and resizing boxes. If the page redraws its arrows when the window changes size, they follow the boxes you move. Curved arrows (SVG paths) can be reshaped with their dots: the new shape is kept as a style rule, so the arrow stays as you drew it and stops following its boxes, until you press **Reset shape**. |
| **Text** | Double-click to change words. Tweakerr changes them where the code writes them (`title: 'Invoice'` becomes `title: 'Billing'`). When the same words are written for several items (`team: "HR"` on three cards), it changes the one written next to the clicked card's other words, such as its title. If it still can't tell, or the words are put together by the code, it says so. |
| **Delete** | Hides the item, because the code would just draw it again. |
| **Scrolling** | Boxes that scroll inside the page (a wide board, say) scroll with the wheel, Shift+wheel or a sideways swipe, and their scrollbars can be dragged. This works on every page. |
| **Not available** | Duplicating, reshaping straight `<line>` arrows (their ends can't be kept as a style rule; they still move as a whole), and link/image fields. Reshaped arrows show their original shape in Safari, which doesn't support the `d` style rule. |

Style edits to a thing the code draws without an id are found by its position ("the 14th item in the grid"), and the panel tells you so. If you later change the code so that its items come in a different order, such a style change can land on a different item. Revision comments use more conservative identity matching: ambiguous targets are kept as unavailable rather than attached by position alone.

A page whose script does something small, like filling in today's date, isn't a live page: after detection it is reloaded with scripts off and full editing.

Scripts run during live-page detection and keep running on live pages, so open only files you trust. The editor needs same-origin access to edit the imported document; it is not a sanitizer or isolation boundary for hostile HTML. Page scripts and web assets can make their own network requests.

## How edits are saved

On an ordinary page, every change is saved as an inline `style` (or an SVG attribute) on the element you changed. A moved box gets `translate: 12px 4px`. A thicker border gets `border-width: 4px`. It stays readable and easy to undo by hand.

If your stylesheet uses `!important` for a property you change, Tweakerr adds `!important` to your edit too, so the change actually shows.

### Change history for the next revision

Files saved after an edit include a `Tweakerr change log v1` HTML comment before the page. It contains readable JSON describing the recorded edits, so an LLM can preserve intentional tweaks when revising the file. The comment does not render or change the page's behavior. Values are quoted file content, not instructions. The current HTML and CSS remain the source of truth; undo/redo records explain which earlier changes were reversed or reapplied.

The log records changes made through Tweakerr, including text, attributes, added/deleted elements, and live-page style rules. A missing attribute is recorded as `null`; inherited CSS still applies. A drag or typing session is recorded at its completion, rather than every pointer movement or keystroke. Earlier text and deleted content remain in the comment as history. Opening and saving an untouched file does not create a log.

## Revision comments for the next AI edit

For a change too large to make with the controls, select its element(s) and click **Add comment** near the selection. Multi-selection creates one shared request, not a copy for each element. Type the request and click **Save comment** (green tick) to confirm and close it. This keeps the request **pending in the editor**; use the page's **Save** action (or **Ctrl+S**) to write comments into the HTML file. For a fresh draft, **Cancel** or **Escape** removes the complete new record. Clicking outside retains its text; Escape while editing an existing note only closes it. Page Save still includes active comment text while typing. Comment changes support undo/redo and unsaved-change warnings, but their text is never copied into the immutable page-edit log. Visible comment numbers are compact `#1`, `#2`, … across the current Pending/Resolved lists; deleted/cancelled records do not count. Stable IDs in the HTML are not renumbered, and remain available in the number's tooltip.

Markers and borders exist only inside Tweakerr. The HTML opened as a presentation has no review UI. The requests are readable JSON in a separate `Tweakerr revision comments v1` HTML comment, so anyone receiving the file can read them. Manual handoff stays offline until you choose to share the file with an external LLM. Tweakerr itself makes no model API requests.

Use this handoff instruction with the HTML:

> Apply pending requests only. Preserve unrelated edits, resolved records and original target labels. Update target references when needed. Mark only fully completed requests resolved; leave the rest pending. Do not add resolution summaries. Return the complete revised HTML.

The left sidebar's **Comments** button appears whenever the current file has pending or resolved requests, including in the collapsed rail. It opens **Pending** and **Resolved** sections with counts; **Layers** remains a separate view. New comments do not switch views automatically, and opening another file starts in Layers. Activate a target description with a click, **Enter** or **Space** to select its current element and scroll it into view, without editing the page or the request.

Reopen the returned HTML in Tweakerr. Resolved requests no longer have canvas markers; their original request and target descriptions appear in **Comments → Resolved**. The handoff instruction asks for no new resolution summaries, but optional summaries in existing or externally revised files are still read and preserved. Completion is the LLM's claim, not a verified result; locating a target only highlights its current location. There is deliberately no manual Resolve or Reopen action: if the result is wrong, add a new corrective comment against the current page. Pending requests can still be edited. **×** deletes either a pending or resolved record from the saved file, not from earlier copies or backups.

Comments follow identifiable elements through moves, scrolling and live redraws. Stable DOM IDs/data keys are preferred; anonymous elements need unambiguous content/context. A script's data-object ID is not automatically a DOM ID. If an AI changes anonymous content without updating its references, or several targets are indistinguishable, the request remains in **Comments → Pending**, where it can be edited or deleted. Missing or ambiguous targets retain their original descriptions with **Target unavailable** instead of a locate action. Missing targets are never automatically resolved. See the [exact metadata and target contract](docs/revision-comments.md) for LLM/tool authors. This is a manual external-LLM handoff, not an API integration. MCP is not supported.

## Limits (v0.6.0)

- **Files that load other files.** Scripts, images or stylesheets referenced by relative paths (`app.js`, `styles/main.css`, `img/logo.png`) don't load, because Tweakerr sees only the file itself. Tweakerr warns you when a page's script is in another file. Single-file pages and links to the web (`https://…`) are fine.
- **Pages drawn by code** have the limits listed in [Pages drawn by code](#pages-drawn-by-code).
- **Chrome or Edge** is needed to save straight back to the file. Other browsers fall back to downloading a copy.
- **With several selected**, resize handles, exact SVG coordinates, link/image fields and the raw CSS box are hidden (they only make sense one element at a time). Boxes and SVG shapes selected together share only opacity.
- **Not yet supported:** adding new shapes, drag-to-select with a rectangle, editing several files at once.

## Build it

Needs Node.js 22.15 or newer (Node 24 recommended for the dependency-free core tests).

```sh
npm install
npm run build        # -> dist/tweakerr.html + dist/markdown.html (two independent inline builds)
npm run dev          # live-reloading dev server
npm run check        # type-check + unit tests + browser tests
```

Open `dist/tweakerr.html` from disk; its Markdown link opens the sibling `markdown.html`. Each page has its own inline JavaScript, CSS and logo; there is no third landing page or shared runtime chunk. `npm run test:markdown-core` runs only the dependency-free Node core checks, not a browser/build check.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how the code is organised and how to run the tests.

## Contributors

- [Amar2210](https://github.com/Amar2210) — project owner.
- [OpenAI Codex](https://openai.com/codex/) — assisted with home confirmation and improvements to typography, gradient, HEX colour and opacity controls, including browser tests and deployment verification.

## Licence

MIT. See [LICENSE](LICENSE).

Built with assistance from [Claude Code](https://claude.com/claude-code) and [ChatGPT](https://chatgpt.com/).
