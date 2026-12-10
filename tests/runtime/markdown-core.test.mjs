// Dependency-free core tests, runnable even before the development tools are restored.
// Node 24's built-in type stripper loads only these project TypeScript modules.
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !/\.[a-z]+$/i.test(specifier)) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }), shortCircuit: true };
    return next(url, context);
  },
});
const { parseMarkdown, writeMarkdown, formatRuns } = await import('../../src/markdown/codec.ts');
const { MarkdownDocument, MarkdownSession } = await import('../../src/markdown/document.ts');
globalThis.window = {};
const files = await import('../../src/io/files.ts');
const plain = (text) => [{ text, mark: 'plain' }];
const parse = (source) => { const result = parseMarkdown(source); assert.equal(result.ok, true, result.reason); return result.blocks; };
const defer = () => { let release; const promise = new Promise((resolve) => { release = resolve; }); return { promise, release }; };
const handle = (name) => ({ name, kind: 'file' });
const adapter = (overrides = {}) => ({
  saveToHandle: async () => true, saveAs: async () => 'unsupported',
  download: () => {}, downloadName: (name) => name, ...overrides,
});

test('open, view-only parsing and save preserve exact valid UTF-8 bytes', async () => {
  for (const source of ['', '\uFEFF', '# Hi', '\uFEFF# Hi\r\n\r\nText\r\n', 'a\nb', 'a\r\nb\n', '\n\n', '| A |\r\n|---|\r\n']) {
    const file = new File([source], 'notes.md');
    const decoded = await files.readFileText(file, files.MARKDOWN_FORMAT);
    assert.equal(decoded, source);
    const doc = new MarkdownDocument(decoded, 'notes.md');
    for (let i = 0; i < 3; i++) void doc.parsed;
    assert.equal(doc.source, source);
    assert.equal(doc.dirty, false);
    assert.equal(doc.canUndo, false);
    const session = new MarkdownSession();
    session.current = doc;
    let written;
    await session.save(false, adapter({ download: (_, text) => { written = text; } }));
    assert.deepEqual(Buffer.from(written), Buffer.from(source));
  }
});

test('invalid UTF-8 is rejected rather than replaced; HTML reading retains its old File.text behavior', async () => {
  await assert.rejects(files.readFileText(new File([new Uint8Array([0xff])], 'bad.md'), files.MARKDOWN_FORMAT));
  assert.equal(await files.readFileText(new File(['\uFEFF<p>HTML</p>'], 'page.html')), '<p>HTML</p>');
});

test('bounded grammar: headings, soft-wrap paragraphs, flat lists and non-nested inline styles', () => {
  const blocks = parse('# Title\n\nSome **bold**, *italic*, _also italic_ and `code`.\nsoft wrap\n\n+ Alpha\n+ Beta\n\n3. Three\n4. Four');
  assert.deepEqual(blocks.map((b) => b.kind), ['heading', 'paragraph', 'bullet', 'bullet', 'numbered', 'numbered']);
  assert.equal(blocks[1].runs.map((r) => r.text).join(''), 'Some bold, italic, also italic and code. soft wrap');
  assert.equal(blocks[4].start, 3);
  assert.equal(parse('###### Small')[0].level, 6);
  assert.equal(parse('Use \\*literal\\* and `` `code` ``.')[0].runs[1].text, '`code`');
});

test('unsupported or ambiguous sections are locally protected, without modifying literal source', () => {
  for (const source of [
    '| A | B |\n|---|---|', '- parent\n  - nested', '<script>alert(1)</script>',
    '-', '+', '1.', '2)', '- - child', '- # nested heading', '- -', '- 1.', 'term\n: definition', '% Pandoc title',
    '[ref]: https://example.test', '---\ntitle: hi\n---', '```js\nhi\n```', '> quote', '[go](javascript:alert(1))',
    '![image](https://example.test/image.png)', '- [ ] task', '~~strike~~', '***nested***', '**a *nested* b**',
    'a  \nb', 'Title\n===', '- item\ncontinued', '2) alternate list', '## closed ##', '**unmatched',
    'one &amp; two', '$math$', '{{extension}}',
    'word\tword',
  ]) {
    const doc = new MarkdownDocument(source);
    const result = doc.parsed;
    assert.equal(result.ok, true, JSON.stringify(source));
    assert.equal(result.blocks[0].kind, 'preserved', JSON.stringify(source));
    assert.ok(result.blocks[0].reason.length);
    assert.equal(result.blocks[0].raw, source);
    assert.equal(doc.source, source);
    assert.equal(doc.dirty, false);
  }
});

test('visual edits normalize only on actual edit and preserve BOM/newline/final newline policy', () => {
  const original = '\uFEFF# Title\r\n\r\nSome _italic_\r\nwords.\r\n\r\n+ item\r\n';
  const doc = new MarkdownDocument(original);
  const blocks = parse(original);
  blocks[0].runs = plain('Changed');
  doc.editVisual(blocks);
  assert.equal(doc.source, original.replace('# Title', '# Changed'));
  assert.equal(doc.dirty, true);
  doc.undo(); assert.equal(doc.source, original); assert.equal(doc.dirty, false);
  doc.redo(); assert.match(doc.source, /Changed/);
  const noFinal = new MarkdownDocument('Text');
  noFinal.editVisual([{ kind: 'paragraph', level: 0, runs: plain('New text') }]);
  assert.equal(noFinal.source, 'New text');
});

test('formatting operates on selected text without exposing syntax; literals and inline code round-trip', () => {
  const runs = formatRuns(plain('one two three'), 4, 7, 'bold');
  assert.deepEqual(runs, [{ text: 'one ', mark: 'plain' }, { text: 'two', mark: 'bold' }, { text: ' three', mark: 'plain' }]);
  const source = writeMarkdown([{ kind: 'paragraph', level: 0, runs }], '');
  assert.equal(source, 'one **two** three');
  const selectedWithSpace = writeMarkdown([{ kind: 'paragraph', level: 0, runs: formatRuns(plain('one two three'), 4, 8, 'bold') }], '');
  assert.equal(selectedWithSpace, 'one **two** three');
  for (const text of ['<img src="https://example.test/i">', '[x](javascript:alert(1))', '**literal**', 'https://example.test', '$literal$']) {
    const output = writeMarkdown([{ kind: 'paragraph', level: 0, runs: plain(text) }], '');
    assert.deepEqual(parse(output)[0].runs, plain(text));
  }
  for (const text of ['x < y', '`literal`', ' both ', '   ', 'a``b']) {
    const output = writeMarkdown([{ kind: 'paragraph', level: 0, runs: [{ text, mark: 'code' }] }], '');
    assert.deepEqual(parse(output)[0].runs, [{ text, mark: 'code' }]);
  }
});

test('failed visual transitions/edits preserve source and history; Source and Visual share undo', () => {
  const doc = new MarkdownDocument('\uFEFFText\r\n');
  doc.editSource('| table |\n|---|\n');
  const unsupported = doc.source;
  assert.equal(doc.parsed.ok, true);
  assert.equal(doc.parsed.blocks[0].kind, 'preserved');
  assert.throws(() => doc.editVisual([{ kind: 'paragraph', level: 0, runs: plain('a\nb') }]));
  assert.equal(doc.source, unsupported);
  doc.undo(); assert.equal(doc.source, '\uFEFFText\r\n');
  const blocks = parse(doc.source); blocks[0].runs = plain('Visual'); doc.editVisual(blocks);
  assert.equal(doc.canRedo, false);
  doc.editSource('Source'); doc.undo(); assert.equal(doc.text, 'Visual\n');
  doc.undo(); assert.equal(doc.source, '\uFEFFText\r\n');
});

test('native in-place save acknowledges captured bytes, not newer edits; undo returns to saved snapshot', async () => {
  const wait = defer(); const session = new MarkdownSession(); const target = handle('a.md');
  session.load('initial', 'a.md', target);
  session.current.editSource('snapshot');
  let written;
  const saving = session.save(false, adapter({ saveToHandle: async (h, text) => { assert.equal(h, target); written = text; await wait.promise; return true; } }));
  session.current.editSource('newer'); wait.release(); await saving;
  assert.equal(written, 'snapshot'); assert.equal(session.current.source, 'newer'); assert.equal(session.current.dirty, true);
  session.current.undo(); assert.equal(session.current.dirty, false);
});

test('denied writes and cancelled/invalid Save As are not success and do not rename or clean', async () => {
  const session = new MarkdownSession(); session.load('old', 'a.md', handle('a.md')); session.current.editSource('dirty');
  assert.equal((await session.save(false, adapter({ saveToHandle: async () => false }))).status, 'denied');
  assert.equal((await session.save(true, adapter({ saveAs: async () => null }))).status, 'cancelled');
  await assert.rejects(session.save(true, adapter({ downloadName: () => 'not-html.html' })), /\.md/);
  assert.equal(session.current.name, 'a.md'); assert.equal(session.current.dirty, true);
});

test('pending Save As cannot clean or rename a newly opened document', async () => {
  const wait = defer(); const session = new MarkdownSession(); session.current.editSource('snapshot');
  const saving = session.save(true, adapter({ saveAs: async () => { await wait.promise; return handle('old-copy.md'); } }));
  session.load('second', 'second.markdown'); session.current.editSource('dirty second');
  wait.release(); const result = await saving;
  assert.equal(result.relevant, false); assert.equal(session.current.name, 'second.markdown'); assert.equal(session.current.dirty, true);
});

test('independent saves: older in-place completion cannot clean a newer Save As destination', async () => {
  const first = defer(), second = defer(); const session = new MarkdownSession();
  const a = handle('a.md'), b = handle('b.md'); session.load('initial', 'a.md', a);
  session.current.editSource('copy snapshot');
  const copy = session.save(true, adapter({ saveAs: async () => { await second.promise; return b; } }));
  session.current.editSource('newer A snapshot');
  const inplace = session.save(false, adapter({ saveToHandle: async () => { await first.promise; return true; } }));
  second.release(); await copy;
  first.release(); assert.equal((await inplace).relevant, false);
  assert.equal(session.current.name, 'b.md'); assert.equal(session.current.handle, b); assert.equal(session.current.dirty, true);
});

test('two Save As operations retain the newer destination even when the older completes last', async () => {
  const old = defer(), recent = defer(); const session = new MarkdownSession(); session.current.editSource('first');
  const p1 = session.save(true, adapter({ saveAs: async () => { await old.promise; return handle('old.md'); } }));
  session.current.editSource('second');
  const p2 = session.save(true, adapter({ saveAs: async () => { await recent.promise; return handle('recent.md'); } }));
  recent.release(); await p2; old.release(); assert.equal((await p1).relevant, false);
  assert.equal(session.current.name, 'recent.md'); assert.equal(session.current.dirty, false);
});

test('same-destination out-of-order writes acknowledge what actually completed last', async () => {
  const old = defer(), recent = defer(); const session = new MarkdownSession(); session.load('initial', 'a.md', handle('a.md'));
  session.current.editSource('old');
  const p1 = session.save(false, adapter({ saveToHandle: async () => { await old.promise; return true; } }));
  session.current.editSource('recent');
  const p2 = session.save(false, adapter({ saveToHandle: async () => { await recent.promise; return true; } }));
  recent.release(); await p2; assert.equal(session.current.dirty, false);
  old.release(); await p1; assert.equal(session.current.dirty, true); assert.equal(session.current.savedSource, 'old');
});

test('cancelling Save As does not hide an in-place write that finishes after undo', async () => {
  const wait = defer(); const session = new MarkdownSession(); session.load('zero', 'a.md', handle('a.md'));
  session.current.editSource('one');
  const saving = session.save(false, adapter({ saveToHandle: async () => { await wait.promise; return true; } }));
  session.current.undo(); assert.equal(session.current.dirty, false);
  await session.save(true, adapter({ saveAs: async () => null }));
  wait.release(); await saving;
  assert.equal(session.current.savedSource, 'one');
  assert.equal(session.current.source, 'zero'); assert.equal(session.current.dirty, true);
});

test('shared Save As regression: denial returns null, never a successful handle (HTML defaults)', async () => {
  let writes = 0, options;
  window.showSaveFilePicker = async (opts) => { options = opts; return {
    name: 'a.html', queryPermission: async () => 'denied', requestPermission: async () => 'denied', createWritable: async () => { writes++; },
  }; };
  assert.equal(await files.saveAs('a.html', '<p>html</p>'), null);
  assert.equal(writes, 0); assert.deepEqual(options.types[0].accept, { 'text/html': ['.html', '.htm'] });
});

test('shared format-aware Save As validates Markdown extension BEFORE writing; cancellation is null', async () => {
  let writes = 0, options;
  window.showSaveFilePicker = async (opts) => { options = opts; return { name: 'bad.html', createWritable: async () => { writes++; } }; };
  await assert.rejects(files.saveAs('notes.md', '# Text', files.MARKDOWN_FORMAT), /Nothing was written/);
  assert.equal(writes, 0); assert.deepEqual(options.types[0].accept, { 'text/markdown': ['.md', '.markdown'] });
  window.showSaveFilePicker = async () => { throw new DOMException('cancel', 'AbortError'); };
  assert.equal(await files.saveAs('notes.md', '', files.MARKDOWN_FORMAT), null);
});

test('native Markdown pick/drop retain exact UTF-8 source and picker format', async () => {
  const source = '\uFEFF# Open\r\n\r\nText';
  const native = { name: 'open.markdown', kind: 'file', getFile: async () => new File([source], 'open.markdown') };
  let options;
  window.showOpenFilePicker = async (opts) => { options = opts; return [native]; };
  const picked = await files.pickFile(files.MARKDOWN_FORMAT);
  assert.equal(picked.text, source); assert.equal(picked.handle, native);
  assert.deepEqual(options.types[0].accept, { 'text/markdown': ['.md', '.markdown'] });
  let synchronouslyRequested = false;
  const droppedPromise = files.fromDrop({ items: [{ kind: 'file', getAsFile: () => null, getAsFileSystemHandle: () => { synchronouslyRequested = true; return Promise.resolve(native); } }] }, files.MARKDOWN_FORMAT);
  assert.equal(synchronouslyRequested, true);
  const dropped = await droppedPromise;
  assert.equal(dropped.text, source); assert.equal(dropped.handle, native);
});

test('real shared native I/O waits for close, writes captured Markdown bytes, and keeps later edits dirty', async () => {
  const closing = defer(); let textOnDisk, closingStarted = false;
  const target = {
    name: 'written.md', kind: 'file',
    createWritable: async () => ({ write: async (text) => { textOnDisk = text; }, close: async () => { closingStarted = true; await closing.promise; } }),
  };
  window.showSaveFilePicker = async () => target;
  const session = new MarkdownSession(); session.load('\uFEFFText\r\n', 'notes.md');
  session.current.editSource('Snapshot\n');
  const saving = session.save(true, adapter({ saveAs: (name, text) => files.saveAs(name, text, files.MARKDOWN_FORMAT) }));
  for (let i = 0; i < 10 && !closingStarted; i++) await Promise.resolve();
  assert.equal(closingStarted, true); assert.equal(session.current.name, 'notes.md');
  session.current.editSource('Newer\n');
  closing.release(); await saving;
  assert.equal(textOnDisk, '\uFEFFSnapshot\r\n');
  assert.equal(session.current.name, 'written.md'); assert.equal(session.current.dirty, true);
  assert.equal(session.current.source, '\uFEFFNewer\r\n');
});

for (const copyFirst of [false, true]) for (const alias of [false, true]) {
  test(`same-entry late write is acknowledged: first=${copyFirst ? 'Save As' : 'in-place'}, alias=${alias}`, async () => {
    const old = defer(), recent = defer();
    const a = handle('a.md');
    const b = alias ? { ...handle('a.md'), isSameEntry: async (other) => other === a || other === b } : a;
    a.isSameEntry = async (other) => other === a || other === b;
    const session = new MarkdownSession(); session.load('initial', 'a.md', a);
    let disk;
    session.current.editSource('old');
    const p1 = session.save(copyFirst, adapter({
      saveToHandle: async (_, text) => { await old.promise; disk = text; return true; },
      saveAs: async (_, text) => { await old.promise; disk = text; return a; },
    }));
    session.current.editSource('recent');
    const p2 = session.save(true, adapter({ saveAs: async (_, text) => { await recent.promise; disk = text; return b; } }));
    recent.release(); await p2; old.release(); await p1;
    assert.equal(disk, 'old'); assert.equal(session.current.source, 'recent');
    assert.equal(session.current.savedSource, disk); assert.equal(session.current.dirty, true);
    assert.equal(session.current.handle, b);
  });
}

test('emphasis flanking uses whole astral/BMP symbols and refuses edits without changing history', () => {
  for (const symbol of ['😀', '♥', '𐄀']) {
    const source = `happy${symbol}day`;
    const doc = new MarkdownDocument(source);
    const blocks = parse(source);
    blocks[0].runs = formatRuns(blocks[0].runs, 5, 5 + symbol.length, 'italic');
    assert.throws(() => doc.editVisual(blocks), /cannot be represented/);
    assert.equal(doc.source, source); assert.equal(doc.canUndo, false); assert.equal(doc.dirty, false);
    assert.equal(parse(`happy*${symbol}*day`)[0].kind, 'preserved');
    assert.equal(parse(`*${symbol}*`)[0].runs[0].mark, 'italic');
  }
});

test('closing heading hashes at content boundary stay locally protected', () => {
  for (const heading of ['# #', '## ##', '###### #', '# text #', '# ### ']) {
    const source = `${heading}\n\nOther`;
    const doc = new MarkdownDocument(source);
    assert.equal(doc.parsed.ok, true, heading);
    assert.equal(doc.parsed.blocks[0].kind, 'preserved');
    assert.equal(doc.parsed.blocks[0].raw, heading);
    assert.match(doc.parsed.blocks[0].reason, /closing heading markers/);
    assert.equal(doc.parsed.blocks[1].kind, 'paragraph');
    assert.equal(doc.source, source); assert.equal(doc.canUndo, false); assert.equal(doc.dirty, false);
  }
  for (const heading of ['# #text', '# text#', '# \\#']) assert.equal(parseMarkdown(heading).ok, true, heading);
});

test('cross-block live selection invalidates cached formatting (method-level, no DOM renderer)', async () => {
  const { MarkdownView } = await import('../../src/markdown/view.ts');
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  try {
    const one = {}, two = {};
    globalThis.window = { getSelection: () => ({ rangeCount: 1, getRangeAt: () => ({ startContainer: one, endContainer: two, intersectsNode: () => true }) }) };
    // No DOM emulation: exercise only selection rejection before any DOM operation.
    globalThis.document = { activeElement: null };
    for (const mark of ['bold', 'italic', 'code', 'plain']) {
      const doc = new MarkdownDocument('One\n\nTwo');
      const view = Object.create(MarkdownView.prototype);
      Object.assign(view, { composing: false, root: {}, blocks: parse(doc.source), selection: { block: 0, start: 0, end: 2 }, editable: (node) => node, error: () => {}, commit: () => { doc.editVisual(view.blocks); return false; } });
      view.format(mark);
      assert.equal(doc.source, 'One\n\nTwo'); assert.equal(doc.canUndo, false); assert.equal(view.selection, null);
    }
  } finally { globalThis.window = originalWindow; globalThis.document = originalDocument; }
});

test('delayed alias identity checks cannot reorder completed write acknowledgments', async () => {
  const identity = defer(), checking = defer(), old = defer();
  const a = handle('a.md');
  let checks = 0;
  const b = { ...handle('a.md'), isSameEntry: async () => {
    if (++checks === 1) { checking.release(); await identity.promise; }
    return true;
  } };
  a.isSameEntry = async () => true;
  const session = new MarkdownSession(); session.load('initial', 'a.md', a);
  session.current.editSource('old');
  const p1 = session.save(false, adapter({ saveToHandle: async () => { await old.promise; return true; } }));
  session.current.editSource('recent');
  // This stale copy completion starts a slow identity check without adopting a destination.
  const copy = defer();
  const p2 = session.save(true, adapter({ saveAs: async () => { await copy.promise; return b; } }));
  await session.save(true, adapter({ saveAs: async () => null }));
  copy.release(); await checking.promise;
  old.release(); await p1;
  assert.equal(session.current.savedSource, 'old');
  identity.release(); await p2;
  assert.equal(session.current.savedSource, 'old'); assert.equal(session.current.dirty, true);
});

test('same names are not file identity, and a failed Save As does not acknowledge bytes', async () => {
  const old = defer(); const a = handle('a.md'), b = handle('a.md');
  a.isSameEntry = async () => false; b.isSameEntry = async () => false;
  const session = new MarkdownSession(); session.load('initial', 'a.md', a);
  session.current.editSource('old');
  const p1 = session.save(false, adapter({ saveToHandle: async () => { await old.promise; return true; } }));
  session.current.editSource('recent');
  await session.save(true, adapter({ saveAs: async () => b }));
  old.release(); assert.equal((await p1).relevant, false);
  assert.equal(session.current.savedSource, 'recent'); assert.equal(session.current.handle, b);
  session.current.editSource('unsaved');
  await assert.rejects(session.save(true, adapter({ saveAs: async () => { throw new Error('write failed'); } })), /write failed/);
  assert.equal(session.current.savedSource, 'recent'); assert.equal(session.current.handle, b); assert.equal(session.current.dirty, true);
});

test('only fatal controls require whole-document fallback', () => {
  for (const source of ['\u0000', '\uFEFFa\uFEFFb', 'a\rb']) assert.equal(parseMarkdown(source).ok, false);
});

test('ordinary bold-label bullets and inert bare URLs remain editable', () => {
  const source = '# Notes\n\nA short introduction.\n\n- **Current file:** `example.html`\n- **Status:** ready\n\nhttps://example.test\n\n---\n\nAfter';
  const blocks = parse(source);
  assert.deepEqual(blocks.map((b) => b.kind), ['heading', 'paragraph', 'bullet', 'bullet', 'paragraph', 'preserved', 'paragraph']);
  assert.equal(blocks[2].runs[0].mark, 'bold');
  blocks[0].runs = plain('Edited');
  const doc = new MarkdownDocument(source); doc.editVisual(blocks);
  assert.equal(doc.source, source.replace('# Notes', '# Edited'));
});

const protectedSections = [
  '| A | B |\r\n|---|---|\n| x | y |',
  '- parent\r\n  - nested\n\n    continued',
  '```js\r\nconst value = 1;\n\n# not a heading\n\n- not a list\r\n```',
  '<script>\r\nwindow.BAD = true;\n\n# not a heading\n</script>',
  '<div>\n\n# not a heading\n\n<script>bad()</script>\n</div>',
  '[label](https://example.test/path)',
  '---\r\ntitle: Synthetic\n\n# hidden\r\n---',
];
test('mixed source-span editing, structural edits and history preserve opaque payloads and boundaries verbatim', () => {
  for (const payload of protectedSections) {
    const original = '\uFEFFBefore\r\n\r\n' + payload + '\n\r\nAfter';
    const doc = new MarkdownDocument(original);
    let blocks = parse(doc.source);
    assert.deepEqual(blocks.map((b) => b.kind), ['paragraph', 'preserved', 'paragraph'], payload);
    blocks[0].runs = plain('Changed'); doc.editVisual(blocks);
    assert.equal(doc.source, original.replace('Before', 'Changed'));
    blocks = parse(doc.source); blocks[2].runs = plain('Later'); doc.editVisual(blocks);
    assert.equal(doc.source, original.replace('Before', 'Changed').replace('After', 'Later'));
    doc.undo(); doc.redo();
    blocks = parse(doc.source); blocks.splice(1, 0, { kind: 'paragraph', level: 0, runs: plain('Added') }); doc.editVisual(blocks);
    assert.ok(doc.source.includes('\r\n\r\n' + payload + '\n\r\n'));
    blocks = parse(doc.source); blocks.splice(1, 1); doc.editVisual(blocks);
    assert.equal(doc.source, original.replace('Before', 'Changed').replace('After', 'Later'));
    const saved = doc.source;
    blocks = parse(doc.source); blocks.splice(1, 1);
    assert.throws(() => doc.editVisual(blocks), /Protected/);
    assert.equal(doc.source, saved);
  }
  const doc = new MarkdownDocument('---\r\ntitle: Synthetic\n\n# not heading\r\n---\n\nAfter');
  const blocks = parse(doc.source);
  assert.deepEqual(blocks.map((b) => b.kind), ['preserved', 'paragraph']);
  blocks[1].runs = plain('Edited'); doc.editVisual(blocks);
  assert.equal(doc.source, '---\r\ntitle: Synthetic\n\n# not heading\r\n---\n\nEdited');
});

test('loose flat list units keep their original blank boundaries on text edit', () => {
  const source = '- one\n\n- loose';
  const blocks = parse(source); blocks[0].runs = plain('Changed');
  assert.equal(writeMarkdown(blocks, source), '- Changed\n\n- loose');
});


test('interrupted and unclosed containers never expose Markdown-looking interiors', () => {
  for (const payload of [
    'intro\n```\n\n# hidden\n\n- hidden\n```',
    'intro\n<script>\n\n# hidden\n</script>',
    'intro <script>\n\n# hidden\n</script>',
    'intro\n<div>\n\n# hidden\n<div>inner</div>\n\n- hidden\n</div>',
    '```\n\n# hidden', '<script>\n\n# hidden',
    '<div>\n\n# hidden', '---\ntitle: synthetic\n\n# hidden',
  ]) {
    const blocks = parse(payload);
    assert.equal(blocks.length, 1, payload);
    assert.equal(blocks[0].kind, 'preserved', payload);
    assert.equal(blocks[0].raw, payload);
  }
  assert.deepEqual(parse('---\n\nOrdinary text').map((b) => b.kind), ['preserved', 'paragraph']);
});

for (const closed of [true, false]) {
  test(`interrupting ${closed ? 'closed' : 'unclosed'} HTML comment preserves its whole opaque region`, async () => {
    const opaque = 'Intro\n<!--\n\n# hidden\n\n' + (closed ? '-->' : 'still hidden');
    const original = '\uFEFFBefore\r\n\r\n' + opaque + (closed ? '\n\nAfter' : '');
    const doc = new MarkdownDocument(original);
    const blocks = parse(original);
    assert.deepEqual(blocks.map((b) => b.kind), closed ? ['paragraph', 'preserved', 'paragraph'] : ['paragraph', 'preserved']);
    assert.equal(blocks[1].raw, opaque);
    blocks[0].runs = plain('Changed'); doc.editVisual(blocks);
    if (closed) {
      const next = parse(doc.source); next[2].runs = plain('Later'); doc.editVisual(next);
    }
    const expected = original.replace('Before', 'Changed').replace(/After$/, 'Later');
    assert.equal(doc.source, expected);
    doc.undo(); doc.redo(); assert.equal(doc.source, expected);
    for (let i = 0; i < 3; i++) assert.equal(parse(doc.source)[1].raw, opaque);
    const session = new MarkdownSession(); session.current = doc;
    let saved;
    await session.save(false, adapter({ download: (_, text) => { saved = text; } }));
    assert.deepEqual(Buffer.from(saved), Buffer.from(expected));
  });
}

for (const [opener, closer] of [['<script />', '</script>'], ['<![CDATA[', ']]>'], ['<?synthetic', '?>']]) {
  for (const closed of [true, false]) for (const interrupt of [true, false]) {
    test(`five fixes: opaque ${opener} closed=${closed} interrupt=${interrupt}`, () => {
      const opaque = (interrupt ? 'Intro\n' : '') + opener + '\n\n# inside\n\n' + (closed ? closer : 'tail');
      const original = '\uFEFFBefore\r\n\r\n' + opaque + (closed ? '\n\nAfter' : '');
      const blocks = parse(original);
      assert.deepEqual(blocks.map(b => b.kind), closed ? ['paragraph', 'preserved', 'paragraph'] : ['paragraph', 'preserved']);
      assert.equal(blocks[1].raw, opaque);
      assert.throws(() => writeMarkdown(blocks.filter((_, i) => i !== 1), original), /Protected/);
      blocks[0].runs = plain('Changed');
      assert.equal(writeMarkdown(blocks, original), original.replace('Before', 'Changed'));
    });
  }
}
for (const marker of ['-', '+', '*']) {
  test(`five fixes: edit existing ${marker} bullet without changing sibling bytes`, () => {
    let source = `${marker} One\r\n${marker} Two\n`;
    for (const text of ['Longer one', 'Again']) {
      const blocks = parse(source); blocks[0].runs = plain(text);
      source = writeMarkdown(blocks, source);
      assert.equal(source, `${marker} ${text}\r\n${marker} Two\n`);
    }
    const blocks = parse(source); blocks[0].runs = [{ text: 'Again', mark: 'bold' }];
    assert.equal(writeMarkdown(blocks, source), `${marker} **Again**\r\n${marker} Two\n`);
  });
}
for (const tag of ['script', 'style', 'pre', 'textarea']) {
  test(`five fixes: ${tag} slash opener still requires raw terminator`, () => {
    const opaque = `<${tag}/>\n\n# inside\n\n</${tag}>`;
    assert.deepEqual(parse(opaque + '\n\nAfter').map(b => [b.kind, b.raw]), [['preserved', opaque], ['paragraph', 'After']]);
  });
}
test('five fixes: an opaque declaration owns its terminator even when its opener contains raw-tag text', () => {
  for (const [open, close] of [['<!-- <script>', '-->'], ['<![CDATA[<script>', ']]>'], ['<?synthetic <script>', '?>']]) {
    const opaque = open + '\n\n# inside\n\n' + close;
    assert.deepEqual(parse(opaque + '\n\nAfter').map(b => [b.kind, b.raw]), [['preserved', opaque], ['paragraph', 'After']]);
  }
});

test('edge follow-up: interrupting fence wins over raw-tag text in its info string', () => {
  const opaque = 'Intro\n```html <script>\n</script>\n\n# hidden\n\n```';
  const original = 'Before\n\n' + opaque + '\n\nAfter';
  const blocks = parse(original);
  assert.deepEqual(blocks.map(b => b.kind), ['paragraph', 'preserved', 'paragraph']);
  assert.equal(blocks[1].raw, opaque);
  assert.throws(() => writeMarkdown(blocks.filter((_, i) => i !== 1), original), /Protected/);
  blocks[0].runs = plain('Changed'); blocks[2].runs = plain('Later');
  const changed = writeMarkdown(blocks, original);
  assert.equal(changed, 'Changed\n\n' + opaque + '\n\nLater');
  assert.equal(parse(changed)[1].raw, opaque);
});
