import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { APP_URL, launch } from './helpers';

const MARKDOWN_URL = new URL('markdown.html', APP_URL).href;
async function launchMarkdown(page: Page, native = false) {
  if (!native) await page.addInitScript(() => {
    for (const key of ['showOpenFilePicker', 'showSaveFilePicker']) Object.defineProperty(window, key, { value: undefined, configurable: true });
  });
  await page.goto(MARKDOWN_URL);
  await expect(page.locator('#startup-warning')).toBeHidden();
}
async function openMarkdown(page: Page, name: string, text: string, shortcut = false) {
  const chooser = page.waitForEvent('filechooser');
  if (shortcut) await page.keyboard.press('Control+o');
  else await page.getByRole('button', { name: 'Open', exact: true }).click();
  await (await chooser).setFiles({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) });
  await expect(page.locator('#file-name')).toHaveText(name);
}
async function downloadMarkdown(page: Page, name: string, as = false) {
  page.once('dialog', (dialog) => { expect(dialog.type()).toBe('prompt'); return dialog.accept(name); });
  const event = page.waitForEvent('download');
  await page.keyboard.press(as ? 'Control+Shift+s' : 'Control+s');
  const file = await event;
  expect(file.suggestedFilename()).toBe(name);
  return readFileSync((await file.path())!);
}
async function selectWords(page: Page, block: number, text: string) {
  await page.locator(`[data-block="${block}"]`).focus();
  await page.evaluate(({ block, text }) => {
    const el = document.querySelector<HTMLElement>(`[data-block="${block}"]`)!;
    const offset = el.textContent!.indexOf(text);
    if (offset < 0) throw new Error('Selection text missing');
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const point = (offset: number): [Node, number] => {
      walker.currentNode = el;
      let node: Node | null;
      while ((node = walker.nextNode())) { if (offset <= node.textContent!.length) return [node, offset]; offset -= node.textContent!.length; }
      return [el, el.childNodes.length];
    };
    const range = document.createRange(); range.setStart(...point(offset)); range.setEnd(...point(offset + text.length));
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  }, { block, text });
}

for (const [label, original] of [
  ['empty', ''], ['BOM only', '\uFEFF'], ['no final newline', '# Heading\n\nWords'],
  ['BOM and CRLF', '\uFEFF# Heading\r\n\r\nSome **bold** text\r\n'], ['mixed newlines', 'One\r\n\r\nTwo\n'],
]) {
  test(`untouched ${label}: view switches and download save are byte exact`, async ({ page }) => {
    await launchMarkdown(page); await openMarkdown(page, 'notes.markdown', original, true);
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Source', exact: true }).click();
      await page.getByRole('button', { name: 'Visual', exact: true }).click();
    }
    expect(await downloadMarkdown(page, 'notes.markdown')).toEqual(Buffer.from(original));
    await expect(page.locator('#file-name')).not.toHaveClass(/dirty/);
  });
}

test('visual text, inline styles, block commands and history remain editable across views', async ({ page }) => {
  await launchMarkdown(page);
  await openMarkdown(page, 'basic.md', '# Title\n\nWrite these words\n\n- One\n- Two\n\n1. First\n2. Second');
  const paragraph = page.locator('[data-block="1"]');
  await page.locator('[data-block="0"]').fill('Changed title');
  await paragraph.fill('Write these new words');
  await selectWords(page, 1, 'these');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(paragraph.locator('strong')).toHaveText('these');
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  await expect(paragraph.locator('em')).toHaveText('these');
  await page.getByRole('button', { name: 'Code', exact: true }).click();
  await expect(paragraph.locator('code')).toHaveText('these');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#md-source')).toHaveValue(/Write `these` new words/);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#md-source')).toHaveValue(/Write \*these\* new words/);
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('#md-source')).toHaveValue(/Write `these` new words/);
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await paragraph.focus(); await page.getByLabel('Block', { exact: true }).selectOption('h2');
  await expect(page.locator('h2[data-block="1"]')).toHaveText('Write these new words');
  await page.keyboard.press('Enter');
  const added = page.locator('[data-block="2"]');
  await added.fill('New item');
  await page.getByLabel('Block', { exact: true }).selectOption('bullet');
  await expect(added).toHaveAttribute('aria-label', 'List item 3');
  await page.getByRole('button', { name: 'Delete block', exact: true }).click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-block="2"]')).toHaveText('New item');
  const saved = (await downloadMarkdown(page, 'basic.md')).toString('utf8');
  expect(saved).toContain('# Changed title'); expect(saved).toContain('## Write `these` new words');
  expect(saved).toContain('- New item'); expect(saved).not.toContain('Tweakerr change log');
  expect(saved).not.toContain('contenteditable');
});

test('unsupported HTML, links and extensions are locally protected; Source edits undo to exact bytes', async ({ page }) => {
  await launchMarkdown(page);
  const original = '\uFEFF---\r\ntitle: Keep\r\n---\r\n<script>window.BAD = true</script>\r\n[go](https://example.test)\r\n|a|b|\r\n|---|---|';
  await openMarkdown(page, 'unsafe.md', original);
  await expect(page.getByRole('button', { name: 'Visual', exact: true })).toBeEnabled();
  await expect(page.locator('#md-visual')).toBeVisible();
  await expect(page.locator('.md-preserved').first()).toContainText('Preserved read-only');
  expect(await page.evaluate(() => (window as any).BAD)).toBeUndefined();
  expect(await page.locator('#md-visual img, #md-visual a, #md-visual script').count()).toBe(0);
  expect(await downloadMarkdown(page, 'unsafe.md')).toEqual(Buffer.from(original));
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.locator('#md-source').fill('Now supported');
  await expect(page.getByRole('button', { name: 'Visual', exact: true })).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Visual', exact: true })).toBeEnabled();
  expect(await downloadMarkdown(page, 'unsafe.md', true)).toEqual(Buffer.from(original));
});

test('external rich paste inserts only inert plain text, and ordinary typing retains its editable DOM', async ({ page }) => {
  await launchMarkdown(page); await openMarkdown(page, 'paste.md', 'Words');
  const requests: string[] = []; page.on('request', (request) => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  const block = page.locator('[data-block="0"]'); await block.focus(); await page.keyboard.press('End');
  await page.evaluate(() => { (window as any).originalEditable = document.querySelector('[data-block="0"]'); });
  await page.keyboard.type(' typed');
  expect(await page.evaluate(() => document.querySelector('[data-block="0"]') === (window as any).originalEditable)).toBe(true);
  await block.evaluate((el) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', '<img src="https://example.test/i">\n[go](javascript:alert(1))');
    clipboard.setData('text/html', '<img src="https://example.test/i"><a href="https://example.test/">go</a>');
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
  });
  await expect(block).toContainText('Words typed<img src="https://example.test/i"> [go](javascript:alert(1))');
  expect(await block.locator('a, img, script').count()).toBe(0);
  await block.click(); expect(page.url()).toBe(MARKDOWN_URL); expect(requests).toEqual([]);
  const saved = (await downloadMarkdown(page, 'paste.md')).toString('utf8');
  expect(saved).toContain('\\<img'); expect(saved).toContain('\\[go\\]');
});

test('dirty guards cover New, Open, home and refresh; cancelling retains history', async ({ page }) => {
  await launchMarkdown(page); await openMarkdown(page, 'dirty.md', 'Before');
  await page.locator('[data-block="0"]').fill('After');
  page.once('dialog', async (dialog) => { expect(dialog.message()).toContain('unsaved changes'); await dialog.dismiss(); });
  await page.getByRole('button', { name: 'New', exact: true }).click();
  page.once('dialog', async (dialog) => { expect(dialog.message()).toContain('unsaved changes'); await dialog.dismiss(); });
  await page.getByRole('link', { name: 'Tweakerr home' }).click();
  const chooser = page.waitForEvent('filechooser'); await page.keyboard.press('Control+o');
  const openWarning = page.waitForEvent('dialog');
  await (await chooser).setFiles({ name: 'other.md', mimeType: 'text/markdown', buffer: Buffer.from('Other') });
  const refusedOpen = await openWarning; expect(refusedOpen.type()).toBe('confirm'); await refusedOpen.dismiss();
  await expect(page.locator('#file-name')).toHaveText('• dirty.md');
  const unload = page.waitForEvent('dialog');
  await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
  const dialog = await unload; expect(dialog.type()).toBe('beforeunload'); await dialog.dismiss();
  await expect(page.locator('[data-block="0"]')).toHaveText('After');
  await page.keyboard.press('Control+z'); await expect(page.locator('[data-block="0"]')).toHaveText('Before');
  await expect(page.locator('#file-name')).toHaveText('dirty.md');
});

async function nativeSetup(page: Page, source = '\uFEFF# Native\r\n') {
  await page.addInitScript(({ source }) => {
    const state = (window as any).mdNative = { source, writes: [] as { name: string; text: string }[], denied: false, defer: false, release: () => {}, nextName: 'copy.markdown', openOptions: null as any, saveOptions: null as any };
    const makeHandle = (name: string) => ({
      kind: 'file', name,
      getFile: async () => new File([state.source], name, { type: 'text/markdown' }),
      queryPermission: async () => state.denied ? 'denied' : 'granted', requestPermission: async () => state.denied ? 'denied' : 'granted',
      createWritable: async () => ({
        write: async (text: string) => { state.writes.push({ name, text }); if (state.defer) await new Promise<void>((resolve) => { state.release = resolve; }); },
        close: async () => {},
      }),
    });
    Object.defineProperty(window, 'showOpenFilePicker', { configurable: true, value: async (options: unknown) => { state.openOptions = options; return [makeHandle('native.md')]; } });
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: async (options: unknown) => { state.saveOptions = options; return makeHandle(state.nextName); } });
  }, { source });
  await launchMarkdown(page, true);
  await page.keyboard.press('Control+o'); await expect(page.locator('#file-name')).toHaveText('native.md');
}

test('native UTF-8 open/save, Markdown picker types, denied writes and extension validation', async ({ page }) => {
  const source = '\uFEFF# Native\r\n'; await nativeSetup(page, source);
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => (window as any).mdNative.writes.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).mdNative.writes[0].text)).toBe(source);
  expect(await page.evaluate(() => (window as any).mdNative.openOptions.types[0].accept)).toEqual({ 'text/markdown': ['.md', '.markdown'] });
  await page.locator('[data-block="0"]').fill('Edited');
  await page.evaluate(() => { (window as any).mdNative.denied = true; });
  await page.keyboard.press('Control+s'); await expect(page.locator('#feedback')).toContainText('permission refused');
  await page.keyboard.press('Control+Shift+s'); await expect(page.locator('#feedback')).toContainText('No save was acknowledged');
  await expect(page.locator('#file-name')).toHaveText('• native.md');
  await page.evaluate(() => { Object.assign((window as any).mdNative, { denied: false, nextName: 'not-markdown.html' }); });
  await page.keyboard.press('Control+Shift+s'); await expect(page.locator('#feedback')).toContainText('Nothing was written');
  expect(await page.evaluate(() => (window as any).mdNative.writes.length)).toBe(1);
  await page.evaluate(() => { (window as any).mdNative.nextName = 'valid.markdown'; });
  await page.keyboard.press('Control+Shift+s'); await expect(page.locator('#file-name')).toHaveText('valid.markdown');
  expect(await page.evaluate(() => (window as any).mdNative.saveOptions.types[0].accept)).toEqual({ 'text/markdown': ['.md', '.markdown'] });
});

test('native pending write keeps newer visual edits dirty and cannot rename a new session', async ({ page }) => {
  await nativeSetup(page, 'Original');
  await page.locator('[data-block="0"]').fill('Snapshot');
  await page.evaluate(() => { (window as any).mdNative.defer = true; });
  await page.keyboard.press('Control+Shift+s');
  await expect.poll(() => page.evaluate(() => (window as any).mdNative.writes.length)).toBe(1);
  await page.locator('[data-block="0"]').fill('Newer');
  await page.evaluate(() => (window as any).mdNative.release());
  await expect(page.locator('#file-name')).toHaveText('• copy.markdown');
  expect(await page.evaluate(() => (window as any).mdNative.writes[0].text)).toBe('Snapshot');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => (window as any).mdNative.writes.length)).toBe(2);
  page.once('dialog', (dialog) => dialog.accept()); await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.locator('[data-block="0"]').fill('Different session');
  await page.evaluate(() => (window as any).mdNative.release());
  await expect(page.locator('#save-progress')).toBeEmpty();
  await expect(page.locator('#file-name')).toHaveText('• untitled.md');
});

test('download Save As rejects non-Markdown filenames without cleaning', async ({ page }) => {
  await launchMarkdown(page); await page.locator('[data-block="0"]').fill('Unsaved');
  page.once('dialog', (dialog) => dialog.accept('bad.html'));
  await page.keyboard.press('Control+Shift+s'); await expect(page.locator('#feedback')).toContainText('Nothing was written');
  await expect(page.locator('#file-name')).toHaveText('• untitled.md');
});

test('file:// sibling home navigation works offline; both pages have inline assets and narrow layout holds', async ({ page, context }) => {
  test.skip(new URL(APP_URL).protocol !== 'file:', 'Offline distribution test requires the built file:// pages');
  await context.setOffline(true);
  const remote: string[] = []; page.on('request', (request) => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
  await launch(page);
  await page.getByRole('link', { name: 'Open Markdown', exact: true }).click();
  await expect(page.locator('#startup-warning')).toBeHidden(); expect(page.url()).toBe(MARKDOWN_URL);
  expect(await page.locator('script[src], link[rel="stylesheet"], iframe').count()).toBe(0);
  expect(await page.locator('img.logo').getAttribute('src')).toMatch(/^data:/);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(page.locator('#md-visual')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Tweakerr home' }).click(); await expect(page.locator('#empty')).toBeVisible();
  expect(await page.locator('script[src], link[rel="stylesheet"]').count()).toBe(0); expect(remote).toEqual([]);
});

for (const label of ['Bold', 'Italic', 'Code', 'Plain']) {
  test(`cross-block ${label} refuses a stale local selection without a history step`, async ({ page }) => {
    await launchMarkdown(page); await openMarkdown(page, 'selection.md', 'One\n\nTwo');
    await selectWords(page, 0, 'On');
    await page.evaluate(() => document.dispatchEvent(new Event('selectionchange')));
    await page.evaluate(() => {
      const one = document.querySelector('[data-block="0"]')!;
      const two = document.querySelector('[data-block="1"]')!;
      const range = document.createRange(); range.setStart(one.firstChild!, 1); range.setEnd(two.firstChild!, 2);
      const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    });
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('#feedback')).toContainText('Select text within one block');
    expect(await page.evaluate(() => {
      const doc = (window as any).tweakerrMarkdown.session.current;
      return { source: doc.source, undo: doc.canUndo, dirty: doc.dirty };
    })).toEqual({ source: 'One\n\nTwo', undo: false, dirty: false });
  });
}

test('UAT ordinary Markdown opens visually, edits bold-label bullets and saves/reopens', async ({ page }) => {
  const original = '# Notes\n\nA short introduction.\n\n- **Current file:** `example.html`\n- **Status:** ready\n\nhttps://example.test\n\n---\n\nAfter';
  await launchMarkdown(page); await openMarkdown(page, 'ordinary.md', original);
  await expect(page.locator('#visual-tab')).toBeEnabled();
  await expect(page.locator('#visual-tab')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('h1[data-block="0"]')).toHaveText('Notes');
  await expect(page.locator('[data-block="2"] strong')).toHaveText('Current file:');
  await expect(page.locator('[data-block="4"]')).toHaveText('https://example.test');
  await page.locator('[data-block="0"]').fill('Edited notes');
  await page.locator('[data-block="3"]').fill('Status updated');
  await selectWords(page, 3, 'Status updated');
  await page.getByRole('button', { name: 'Plain', exact: true }).click();
  const saved = await downloadMarkdown(page, 'ordinary.md');
  expect(saved.toString()).toBe(original.replace('# Notes', '# Edited notes').replace('- **Status:** ready', '- Status updated'));
  await openMarkdown(page, 'ordinary.md', saved.toString());
  await expect(page.locator('#md-visual')).toBeVisible();
  await expect(page.locator('h1[data-block="0"]')).toHaveText('Edited notes');
  await expect(page.locator('[data-block="3"]')).toHaveText('Status updated');
});

for (const [label, payload, first] of [
  ['table', '| A | B |\r\n|---|---|\n| x | y |', false],
  ['nested list', '- parent\r\n  - nested\n\n    continued', false],
  ['frontmatter', '---\r\ntitle: Synthetic\n\n# not a heading\r\n---', true],
  ['fence', '```js\r\nconst n = 1;\n\n# not a heading\n\n- not a list\r\n```', false],
  ['raw HTML', '<div>\n\n# not a heading\n<script>window.BAD = true</script>\n<img src="https://example.test/asset">\n<a href="https://example.test/">label</a>\n</div>', false],
  ['link', '[label](https://example.test/path)', false],
] as const) {
  test(`mixed ${label}: editable neighbors, structural/history/view/save preservation and inert rendering`, async ({ page }) => {
    const remote: string[] = [];
    page.on('request', (request) => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
    const original = (first ? '\uFEFF' : '\uFEFFBefore\r\n\r\n') + payload + '\n\r\nAfter';
    await launchMarkdown(page); await openMarkdown(page, 'mixed.md', original);
    await expect(page.locator('#visual-tab')).toBeEnabled();
    await expect(page.locator('#md-visual')).toBeVisible();
    await expect(page.locator('.md-preserved')).toHaveCount(1);
    expect(await page.locator('.md-preserved pre').textContent()).toBe(payload);
    await expect(page.locator('.md-preserved [contenteditable]')).toHaveCount(0);
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(first ? 1 : 2);
    const after = first ? 1 : 2;
    await page.locator(`[data-block="${after}"]`).fill('Later');
    await page.keyboard.press('Control+z');
    await expect(page.locator(`[data-block="${after}"]`)).toHaveText('After');
    await page.keyboard.press('Control+Shift+z');
    await expect(page.locator(`[data-block="${after}"]`)).toHaveText('Later');
    if (!first) {
      await page.locator('[data-block="0"]').fill('Changed');
      await page.keyboard.press('Enter');
      await page.locator('[data-block="1"]').fill('Added');
      await page.getByRole('button', { name: 'Delete block', exact: true }).click();
      await page.keyboard.press('Control+z');
      await expect(page.locator('[data-block="1"]')).toHaveText('Added');
      await page.keyboard.press('Control+Shift+z');
      await page.locator('[data-block="0"]').focus();
      await page.getByRole('button', { name: 'Delete block', exact: true }).click();
      await expect(page.locator('.md-preserved')).toHaveCount(1);
      await page.keyboard.press('Control+z');
    }
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Source', exact: true }).click();
      await page.getByRole('button', { name: 'Visual', exact: true }).click();
    }
    const saved = await downloadMarkdown(page, 'mixed.md');
    expect(saved).toEqual(Buffer.from(original.replace('Before', 'Changed').replace(/After$/, 'Later')));
    await openMarkdown(page, 'mixed.md', saved.toString());
    expect(await page.locator('.md-preserved pre').textContent()).toBe(payload);
    await expect(page.locator('#md-visual a, #md-visual img, #md-visual script')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).BAD)).toBeUndefined();
    await page.locator('.md-preserved').click();
    expect(page.url()).toBe(MARKDOWN_URL); expect(remote).toEqual([]);
  });
}

for (const closed of [true, false]) {
  test(`review regression: interrupting ${closed ? 'closed' : 'unclosed'} comments stay opaque through edit/history/views/save`, async ({ page }) => {
    const opaque = 'Intro\n<!--\n\n# hidden\n\n' + (closed ? '-->' : 'still hidden');
    const original = '\uFEFFBefore\r\n\r\n' + opaque + (closed ? '\n\nAfter' : '');
    await launchMarkdown(page); await openMarkdown(page, 'comments.md', original);
    await expect(page.locator('#md-visual')).toBeVisible();
    await expect(page.locator('#md-visual h1')).toHaveCount(0);
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(closed ? 2 : 1);
    expect(await page.locator('.md-preserved pre').textContent()).toBe(opaque);
    await expect(page.locator('.md-preserved [contenteditable]')).toHaveCount(0);
    await page.locator('[data-block="0"]').fill('Changed');
    if (closed) await page.locator('[data-block="2"]').fill('Later');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+Shift+z');
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Source', exact: true }).click();
      await page.getByRole('button', { name: 'Visual', exact: true }).click();
    }
    const expected = original.replace('Before', 'Changed').replace(/After$/, 'Later');
    const saved = await downloadMarkdown(page, 'comments.md');
    expect(saved).toEqual(Buffer.from(expected));
    await openMarkdown(page, 'comments.md', saved.toString());
    await expect(page.locator('#md-visual h1')).toHaveCount(0);
    expect(await page.locator('.md-preserved pre').textContent()).toBe(opaque);
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(closed ? 2 : 1);
  });
}

for (const [kind, source, tag] of [
  ['paragraph', 'First', 'p'], ['h2', '## First', 'h2'], ['bullet', '- First', 'p'],
]) {
  test(`review regression: numbered to ${kind} succeeds with undo/redo`, async ({ page }) => {
    await launchMarkdown(page); await openMarkdown(page, 'style.md', '1. First');
    await page.locator('[data-block="0"]').focus();
    await page.getByLabel('Block', { exact: true }).selectOption(kind);
    await expect(page.locator(`${tag}[data-block="0"]`)).toHaveText('First');
    expect(await page.evaluate(() => {
      const app = (window as any).tweakerrMarkdown;
      return { source: app.session.current.source, start: app.view.blocks[0].start ?? null };
    })).toEqual({ source, start: null });
    await page.keyboard.press('Control+z');
    await expect(page.getByLabel('Block', { exact: true })).toHaveValue('numbered');
    await page.keyboard.press('Control+Shift+z');
    await expect(page.getByLabel('Block', { exact: true })).toHaveValue(kind);
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(page.locator('#md-source')).toHaveValue(source);
  });
}

test('review regression: paragraph to numbered to paragraph shares undo/redo history', async ({ page }) => {
  await launchMarkdown(page); await openMarkdown(page, 'style.md', 'First');
  await page.locator('[data-block="0"]').focus();
  const blockKind = page.getByLabel('Block', { exact: true });
  await blockKind.selectOption('numbered');
  await expect(blockKind).toHaveValue('numbered');
  await blockKind.selectOption('paragraph');
  await expect(blockKind).toHaveValue('paragraph');
  await page.keyboard.press('Control+z'); await expect(blockKind).toHaveValue('numbered');
  await page.keyboard.press('Control+z'); await expect(blockKind).toHaveValue('paragraph');
  await page.keyboard.press('Control+Shift+z'); await expect(blockKind).toHaveValue('numbered');
  await page.keyboard.press('Control+Shift+z'); await expect(blockKind).toHaveValue('paragraph');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('#md-source')).toHaveValue('First');
});

for (const dirtyBefore of [true, false]) {
  test(`five fixes: native Ctrl-click Home keeps original tab guarded (dirty before=${dirtyBefore})`, async ({ page, context }) => {
    await launchMarkdown(page); await openMarkdown(page, 'guard.md', 'Before');
    if (dirtyBefore) await page.locator('[data-block="0"]').fill('After');
    const opened = context.waitForEvent('page');
    await page.getByRole('link', { name: 'Tweakerr home' }).click({ modifiers: ['Control'] });
    const home = await opened; await home.waitForLoadState();
    expect(home.url()).toBe(APP_URL); await home.close(); await page.bringToFront();
    if (!dirtyBefore) await page.locator('[data-block="0"]').fill('After');
    const unload = page.waitForEvent('dialog');
    await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
    const dialog = await unload; expect(dialog.type()).toBe('beforeunload'); await dialog.dismiss();
    await expect(page.locator('[data-block="0"]')).toHaveText('After');
    await page.keyboard.press('Control+z'); await expect(page.locator('[data-block="0"]')).toHaveText('Before');
    await page.keyboard.press('Control+Shift+z'); await expect(page.locator('[data-block="0"]')).toHaveText('After');
    page.once('dialog', d => d.dismiss());
    await page.getByRole('link', { name: 'Tweakerr home' }).click();
    await expect(page.locator('[data-block="0"]')).toHaveText('After');
  });
}
for (const marker of ['-', '+', '*']) {
  test(`five fixes: native ${marker} bullet item edits format and history preserve sibling`, async ({ page }) => {
    await launchMarkdown(page); await openMarkdown(page, 'bullets.md', `${marker} One\r\n${marker} Two\n`);
    await page.locator('[data-block="0"]').fill('Longer one');
    await page.locator('[data-block="0"]').fill('Again');
    await selectWords(page, 0, 'Again'); await page.getByRole('button', { name: 'Bold', exact: true }).click();
    await page.keyboard.press('Control+z'); await expect(page.locator('[data-block="0"] strong')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+z'); await expect(page.locator('[data-block="0"] strong')).toHaveText('Again');
    expect(await downloadMarkdown(page, 'bullets.md')).toEqual(Buffer.from(`${marker} **Again**\r\n${marker} Two\n`));
  });
}
for (const start of [1, 7]) {
  test(`five fixes: native middle numbered deletion starting ${start} is one history step`, async ({ page }) => {
    const original = `${start}. One\n${start + 1}. Two\n${start + 2}. Three\n\n<!-- opaque -->\n\n20. Other\n21. Last`;
    await launchMarkdown(page); await openMarkdown(page, 'numbered.md', original);
    await page.locator('[data-block="1"]').focus();
    await page.getByRole('button', { name: 'Delete block', exact: true }).click();
    await expect(page.locator('[data-block="1"]')).toHaveText('Three');
    await page.keyboard.press('Control+z'); await expect(page.locator('[data-block="1"]')).toHaveText('Two');
    await expect(page.locator('#undo')).toBeDisabled();
    await page.keyboard.press('Control+Shift+z'); await expect(page.locator('[data-block="1"]')).toHaveText('Three');
    await page.locator('[data-block="1"]').fill('Longer suffix');
    expect(await downloadMarkdown(page, 'numbered.md')).toEqual(Buffer.from(original.replace(`${start + 1}. Two\n`, '').replace(`${start + 2}. Three`, `${start + 1}. Longer suffix`)));
  });
}
for (const [opener, closer] of [['<script />', '</script>'], ['<![CDATA[', ']]>'], ['<?synthetic', '?>']]) {
  test(`five fixes: native opaque ${opener} stays exact through history/views/save/reopen`, async ({ page }) => {
    const opaque = 'Intro\n' + opener + '\n\n# inside\n\n' + closer;
    const original = '\uFEFFBefore\r\n\r\n' + opaque + '\n\nAfter';
    await launchMarkdown(page); await openMarkdown(page, 'opaque.md', original);
    await expect(page.locator('[contenteditable="true"]')).toHaveCount(2);
    await expect(page.locator('#md-visual h1')).toHaveCount(0);
    await page.locator('[data-block="0"]').fill('Changed');
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+Shift+z');
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    await page.getByRole('button', { name: 'Visual', exact: true }).click();
    const saved = await downloadMarkdown(page, 'opaque.md'); expect(saved).toEqual(Buffer.from(original.replace('Before', 'Changed')));
    await openMarkdown(page, 'opaque.md', saved.toString());
    expect(await page.locator('.md-preserved pre').textContent()).toBe(opaque);
    await expect(page.locator('.md-preserved [contenteditable], #md-visual script, #md-visual a, #md-visual img')).toHaveCount(0);
  });
}
for (const alias of [false, true]) {
  test(`five fixes: native I/O pending close refuses same-entry reopen alias=${alias} and invalidates delayed reads`, async ({ page }) => {
    await page.addInitScript(({ alias }) => {
      const state = (window as any).race = { disk: 'zero', opens: 0, deferClose: false, deferRead: false, releaseClose: () => {}, releaseRead: () => {} };
      const makeHandle = () => ({
        kind: 'file', name: 'same.md', isSameEntry: async () => true,
        queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => {
          const file = new File([state.disk], 'same.md', { type: 'text/markdown' });
          if (state.deferRead) await new Promise<void>(resolve => { state.releaseRead = resolve; });
          return file;
        },
        createWritable: async () => {
          let text = '';
          return { write: async (value: string) => { text = value; }, close: async () => {
            if (state.deferClose) await new Promise<void>(resolve => { state.releaseClose = resolve; });
            state.disk = text;
          } };
        },
      });
      const handle = makeHandle();
      Object.defineProperty(window, 'showOpenFilePicker', { configurable: true, value: async () => { state.opens++; return [alias ? makeHandle() : handle]; } });
    }, { alias });
    await launchMarkdown(page, true); await page.keyboard.press('Control+o');
    await expect(page.locator('#file-name')).toHaveText('same.md');
    await page.locator('[data-block="0"]').fill('one');
    await page.evaluate(() => { (window as any).race.deferClose = true; });
    await page.keyboard.press('Control+s'); await expect(page.locator('#save-progress')).toContainText('1 save');
    await page.keyboard.press('Control+o'); await expect(page.locator('#feedback')).toContainText('Wait for pending saves');
    expect(await page.evaluate(() => (window as any).race.opens)).toBe(1);
    await page.evaluate(() => (window as any).race.releaseClose());
    await expect(page.locator('#save-progress')).toBeEmpty();
    await expect(page.locator('[data-block="0"]')).toHaveText('one');
    await page.evaluate(() => { Object.assign((window as any).race, { deferClose: false, deferRead: true }); });
    await page.keyboard.press('Control+o');
    await expect.poll(() => page.evaluate(() => (window as any).race.opens)).toBe(2);
    await page.locator('[data-block="0"]').fill('two'); await page.keyboard.press('Control+s');
    await expect(page.locator('#save-progress')).toBeEmpty();
    await page.evaluate(() => (window as any).race.releaseRead());
    await expect(page.locator('[data-block="0"]')).toHaveText('two');
    expect(await page.evaluate(() => {
      const doc = (window as any).tweakerrMarkdown.session.current;
      return { disk: (window as any).race.disk, source: doc.source, saved: doc.savedSource, dirty: doc.dirty };
    })).toEqual({ disk: 'two', source: 'two', saved: 'two', dirty: false });
  });
}

test('edge follow-up: native interrupting fence info cannot override its closing fence', async ({ page }) => {
  const opaque = 'Intro\n```html <script>\n</script>\n\n# hidden\n\n```';
  const original = 'Before\n\n' + opaque + '\n\nAfter';
  await launchMarkdown(page); await openMarkdown(page, 'fence-edge.md', original);
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(2);
  await expect(page.locator('#md-visual h1, #md-visual script, #md-visual a, #md-visual img')).toHaveCount(0);
  expect(await page.locator('.md-preserved pre').textContent()).toBe(opaque);
  await page.evaluate(() => { (window as any).tweakerrMarkdown.view.active = 1; });
  await page.getByRole('button', { name: 'Delete block', exact: true }).click();
  await expect(page.locator('#feedback')).toContainText('Protected sections need Source view');
  await expect(page.locator('#undo')).toBeDisabled();
  await page.locator('[data-block="0"]').fill('Changed');
  await page.locator('[data-block="2"]').fill('Later');
  await page.keyboard.press('Control+z'); await expect(page.locator('[data-block="2"]')).toHaveText('After');
  await page.keyboard.press('Control+Shift+z'); await expect(page.locator('[data-block="2"]')).toHaveText('Later');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  const saved = await downloadMarkdown(page, 'fence-edge.md');
  expect(saved).toEqual(Buffer.from('Changed\n\n' + opaque + '\n\nLater'));
  await openMarkdown(page, 'fence-edge.md', saved.toString());
  expect(await page.locator('.md-preserved pre').textContent()).toBe(opaque);
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(2);
  await expect(page.locator('#md-visual h1, #md-visual script, #md-visual a, #md-visual img')).toHaveCount(0);
});
for (const start of [1, 7]) {
  test(`edge follow-up: native numbered deletion skips Enter placeholder starting ${start}`, async ({ page }) => {
    const original = `${start}. One\n${start + 1}. Two\n${start + 2}. Three`;
    await launchMarkdown(page); await openMarkdown(page, 'placeholder-edge.md', original);
    await page.locator('[data-block="1"]').focus(); await page.keyboard.press('Enter');
    await expect(page.locator('[data-block="2"]')).toBeEmpty();
    await expect(page.locator('#undo')).toBeDisabled();
    await page.locator('[data-block="1"]').focus();
    await page.getByRole('button', { name: 'Delete block', exact: true }).click();
    expect(await page.evaluate(() => (window as any).tweakerrMarkdown.session.current.source)).toBe(`${start}. One\n${start + 1}. Three`);
    await page.keyboard.press('Control+z'); await expect(page.locator('[data-block="1"]')).toHaveText('Two');
    await expect(page.locator('#undo')).toBeDisabled();
    await page.keyboard.press('Control+Shift+z'); await expect(page.locator('[data-block="1"]')).toHaveText('Three');
    await page.locator('[data-block="1"]').fill('Longer suffix');
    expect(await downloadMarkdown(page, 'placeholder-edge.md')).toEqual(Buffer.from(`${start}. One\n${start + 1}. Longer suffix`));
  });
}
