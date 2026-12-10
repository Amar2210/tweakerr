import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownDocument } from '../../src/markdown/document';
import { MarkdownView } from '../../src/markdown/view';

function setup(source = 'One **bold** word') {
  const root = document.createElement('section');
  document.body.append(root);
  const doc = new MarkdownDocument(source);
  const changed = vi.fn();
  const error = vi.fn();
  const view = new MarkdownView(root, () => doc, changed, error, vi.fn());
  view.refresh();
  return { root, doc, changed, error, view };
}
function select(el: HTMLElement, start = 0, end = el.textContent!.length) {
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const point = (offset: number): [Node, number] => {
    walker.currentNode = el;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (offset <= node.textContent!.length) return [node, offset];
      offset -= node.textContent!.length;
    }
    return [el, el.childNodes.length];
  };
  range.setStart(...point(start)); range.setEnd(...point(end));
  const selection = window.getSelection()!;
  selection.removeAllRanges(); selection.addRange(range);
}
afterEach(() => { document.body.replaceChildren(); window.getSelection()?.removeAllRanges(); });

describe('block-local Markdown view', () => {
  it('renders safe formatted nodes, not untrusted source HTML', () => {
    const { root } = setup('A **bold** *italic* `code` and \\<img src\\=\\"x\\"\\>');
    expect(root.querySelector('strong')?.textContent).toBe('bold');
    expect(root.querySelector('em')?.textContent).toBe('italic');
    expect(root.querySelector('code')?.textContent).toBe('code');
    expect(root.querySelector('img, a, script')).toBeNull();
    expect(root.textContent).toContain('<img src="x">');
  });

  it('does not rerender or lose the active editable/caret during normal input', () => {
    const { root, doc, error } = setup('Text');
    const el = root.querySelector<HTMLElement>('[data-block]')!;
    el.focus(); el.textContent = 'Text typed'; select(el, 10, 10);
    const text = el.firstChild;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    expect(doc.source).toBe('Text typed');
    expect(root.querySelector('[data-block]')).toBe(el);
    expect(el.firstChild).toBe(text);
    expect(window.getSelection()?.anchorOffset).toBe(10);
    expect(document.activeElement).toBe(el);
    expect(error).not.toHaveBeenCalled();
  });

  it('formats a selected word with safe nodes and restores the selection', () => {
    const { root, view, doc } = setup('One two three');
    const el = root.querySelector<HTMLElement>('[data-block]')!;
    select(el, 4, 7); view.format('bold');
    expect(doc.source).toBe('One **two** three');
    expect(root.querySelector('strong')?.textContent).toBe('two');
    expect(window.getSelection()?.toString()).toBe('two');
    view.format('code');
    expect(doc.source).toBe('One `two` three');
    expect(root.querySelector('strong')).toBeNull();
    doc.undo(); view.refresh(); expect(root.querySelector('strong')?.textContent).toBe('two');
  });

  it('commits composition once at compositionend without replacing its DOM mid-composition', () => {
    const { root, view, doc } = setup('Before');
    const el = root.querySelector<HTMLElement>('[data-block]')!;
    el.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    el.textContent = 'Composed text';
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    expect(doc.source).toBe('Before'); expect(view.composing).toBe(true);
    expect(root.querySelector('[data-block]')).toBe(el);
    el.dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(doc.source).toBe('Composed text'); expect(view.composing).toBe(false);
    doc.undo(); expect(doc.source).toBe('Before'); expect(doc.canUndo).toBe(false);
  });

  it('pastes external content as plain text, flattening line breaks without injecting nodes', () => {
    const { root, doc, error } = setup('Before');
    const el = root.querySelector<HTMLElement>('[data-block]')!;
    select(el, 6, 6);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => type === 'text/plain' ? '<img src="https://example.test/i">\n[go](javascript:alert(1))' : '<b>rich</b>' } });
    el.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(root.querySelector('img, a, b')).toBeNull();
    expect(el.textContent).toBe('Before<img src="https://example.test/i"> [go](javascript:alert(1))');
    expect(doc.parsed.ok).toBe(true);
    expect(error).not.toHaveBeenCalled();
  });

  it('adds a paragraph after a block without splitting it, and omits empty placeholders', () => {
    const { root, doc, view } = setup('# Heading');
    view.addParagraph();
    expect(root.querySelectorAll('[data-block]')).toHaveLength(2);
    expect(doc.source).toBe('# Heading'); expect(doc.dirty).toBe(false);
    const paragraph = root.querySelector<HTMLElement>('[data-block="1"]')!;
    paragraph.textContent = 'New paragraph';
    paragraph.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(doc.source).toBe('# Heading\n\nNew paragraph');
    doc.undo(); view.refresh(); expect(root.querySelectorAll('[data-block]')).toHaveLength(1);
  });

  it('keeps previous source on unsupported nested DOM or unrepresentable visual edits', () => {
    const { root, doc, error } = setup('Before');
    const el = root.querySelector<HTMLElement>('[data-block]')!;
    const strong = document.createElement('strong'), em = document.createElement('em');
    em.textContent = 'nested'; strong.append(em); el.replaceChildren(strong);
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(doc.source).toBe('Before'); expect(doc.canUndo).toBe(false);
    expect(error).toHaveBeenCalled(); expect(root.textContent).toBe('Before');
  });

  it('refuses cross-block native mutations instead of merging blocks', () => {
    const { root, doc, error } = setup('One\n\nTwo');
    const [one, two] = root.querySelectorAll<HTMLElement>('[data-block]');
    const range = document.createRange(); range.setStart(one.firstChild!, 1); range.setEnd(two.firstChild!, 2);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    const event = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' });
    one.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true); expect(doc.source).toBe('One\n\nTwo'); expect(error).toHaveBeenCalled();
  });
});

for (const mark of ['bold', 'italic', 'code', 'plain'] as const) {
  it(`refuses ${mark} on a cross-block selection after caching a valid selection`, () => {
    const { root, view, doc, error } = setup('One\n\nTwo');
    const [one, two] = root.querySelectorAll<HTMLElement>('[data-block]');
    select(one, 0, 2);
    document.dispatchEvent(new Event('selectionchange'));
    const range = document.createRange();
    range.setStart(one.firstChild!, 1); range.setEnd(two.firstChild!, 2);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    // Both immediate commands and later selectionchange must invalidate the cache.
    view.format(mark);
    document.dispatchEvent(new Event('selectionchange'));
    view.format(mark);
    expect(error).toHaveBeenCalled();
    expect(doc.source).toBe('One\n\nTwo'); expect(doc.canUndo).toBe(false);
    expect(doc.dirty).toBe(false);
  });
}

it('retains a cached local selection for an inline toolbar focus transition', () => {
  const { root, view, doc } = setup('One two');
  const el = root.querySelector<HTMLElement>('[data-block]')!;
  select(el, 0, 3); document.dispatchEvent(new Event('selectionchange'));
  const button = document.createElement('button'); button.dataset.mark = 'bold';
  document.body.append(button); button.focus();
  window.getSelection()!.removeAllRanges(); document.dispatchEvent(new Event('selectionchange'));
  view.format('bold');
  expect(doc.source).toBe('**One** two');
});

it('rebases source spans during consecutive inputs without rerendering protected sections', () => {
  const { root, doc, view, error } = setup('Before\r\n\r\n```\n\n# inert\n```\n\nAfter');
  const code = root.querySelector('.md-preserved')!;
  const before = root.querySelector<HTMLElement>('[data-block="0"]')!;
  for (const text of ['Change', 'Changed longer']) {
    before.textContent = text;
    before.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(root.querySelector('.md-preserved')).toBe(code);
    expect(doc.source).toBe(text + '\r\n\r\n```\n\n# inert\n```\n\nAfter');
  }
  view.active = 1; view.removeBlock(); view.setKind('heading');
  expect(doc.source).toContain('```\n\n# inert\n```');
  expect(code.querySelector('[contenteditable]')).toBeNull();
  expect(error).toHaveBeenCalledWith('Protected sections need Source view.');
});

for (const closed of [true, false]) {
  it(`keeps interrupting ${closed ? 'closed' : 'unclosed'} comment payload out of editable DOM`, () => {
    const opaque = 'Intro\n<!--\n\n# hidden\n\n' + (closed ? '-->' : 'still hidden');
    const original = 'Before\r\n\r\n' + opaque + (closed ? '\n\nAfter' : '');
    const { root, doc, view, error } = setup(original);
    expect(root.querySelector('h1')).toBeNull();
    expect(root.querySelectorAll('[contenteditable="true"]')).toHaveLength(closed ? 2 : 1);
    expect(root.querySelector('.md-preserved pre')?.textContent).toBe(opaque);
    const before = root.querySelector<HTMLElement>('[data-block="0"]')!;
    before.textContent = 'Changed';
    before.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(doc.source).toBe(original.replace('Before', 'Changed'));
    doc.undo(); view.refresh(); expect(doc.source).toBe(original);
    doc.redo(); view.refresh();
    expect(root.querySelector('h1')).toBeNull();
    expect(root.querySelector('.md-preserved pre')?.textContent).toBe(opaque);
    expect(error).not.toHaveBeenCalled();
  });
}

for (const [kind, source, tag] of [
  ['paragraph', 'First', 'p'], ['h2', '## First', 'h2'], ['bullet', '- First', 'p'],
]) {
  it(`converts numbered to ${kind} without stale numbering metadata and supports history`, () => {
    const { root, doc, view, error } = setup('1. First');
    root.querySelector<HTMLElement>('[data-block="0"]')!.focus();
    view.setKind(kind);
    expect(doc.source).toBe(source);
    expect(view.blocks[0].start).toBeUndefined();
    expect(root.querySelector(`${tag}[data-block="0"]`)?.textContent).toBe('First');
    doc.undo(); view.refresh(); expect(doc.source).toBe('1. First');
    expect(view.blocks[0].start).toBe(1);
    doc.redo(); view.refresh(); expect(doc.source).toBe(source);
    expect(view.blocks[0].start).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });
}

it('converts paragraph to numbered and back with shared undo/redo', () => {
  const { root, doc, view, error } = setup('First');
  root.querySelector<HTMLElement>('[data-block="0"]')!.focus();
  view.setKind('numbered'); expect(doc.source).toBe('1. First');
  expect(view.blocks[0].start).toBe(1);
  view.setKind('paragraph'); expect(doc.source).toBe('First');
  expect(view.blocks[0].start).toBeUndefined();
  doc.undo(); view.refresh(); expect(doc.source).toBe('1. First');
  doc.undo(); view.refresh(); expect(doc.source).toBe('First');
  doc.redo(); view.refresh(); expect(doc.source).toBe('1. First');
  doc.redo(); view.refresh(); expect(doc.source).toBe('First');
  expect(error).not.toHaveBeenCalled();
});

for (const marker of ['-', '+', '*']) {
  it(`five fixes: repeated ${marker} item edits and formatting rebase with history`, () => {
    const original = `${marker} One\r\n${marker} Two\n`;
    const { root, doc, view, error } = setup(original);
    const el = root.querySelector<HTMLElement>('[data-block="0"]')!;
    for (const text of ['Longer one', 'Again']) {
      el.textContent = text; el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      expect(doc.source).toBe(`${marker} ${text}\r\n${marker} Two\n`);
    }
    select(el); view.format('bold');
    expect(doc.source).toBe(`${marker} **Again**\r\n${marker} Two\n`);
    doc.undo(); view.refresh(); expect(doc.source).toBe(`${marker} Again\r\n${marker} Two\n`);
    doc.redo(); view.refresh(); expect(doc.source).toBe(`${marker} **Again**\r\n${marker} Two\n`);
    expect(error).not.toHaveBeenCalled();
  });
}
for (const start of [1, 7]) {
  it(`five fixes: deleting middle numbered item starting at ${start} renumbers only contiguous suffix`, () => {
    const original = `Before\n\n${start}. One\r\n${start + 1}. Two\n${start + 2}. Three\r\n\r\n<!-- protected -->\n\n20. Other\n21. Last`;
    const { root, doc, view, error } = setup(original);
    view.active = 2; view.removeBlock();
    const deleted = original.replace(`\r\n${start + 1}. Two`, '').replace(`${start + 2}. Three`, `${start + 1}. Three`);
    expect(doc.source).toBe(deleted);
    doc.undo(); view.refresh(); expect(doc.source).toBe(original); expect(doc.canUndo).toBe(false);
    doc.redo(); view.refresh(); expect(doc.source).toBe(deleted);
    const suffix = root.querySelector<HTMLElement>('[data-block="2"]')!;
    suffix.textContent = 'Longer suffix'; suffix.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(doc.source).toBe(deleted.replace('Three', 'Longer suffix'));
    expect(error).not.toHaveBeenCalled();
  });
}
for (const [opener, closer] of [['<script />', '</script>'], ['<![CDATA[', ']]>'], ['<?synthetic', '?>']]) {
  for (const closed of [true, false]) for (const interrupt of [true, false]) {
    it(`five fixes: opaque DOM ${opener} closed=${closed} interrupt=${interrupt}`, () => {
      const opaque = (interrupt ? 'Intro\n' : '') + opener + '\n\n# inside\n\n' + (closed ? closer : 'tail');
      const original = 'Before\r\n\r\n' + opaque + (closed ? '\n\nAfter' : '');
      const { root, doc, view, error } = setup(original);
      expect(root.querySelectorAll('[contenteditable]')).toHaveLength(closed ? 2 : 1);
      expect(root.querySelector('h1')).toBeNull();
      view.active = 1; view.removeBlock(); expect(doc.source).toBe(original);
      const before = root.querySelector<HTMLElement>('[data-block="0"]')!;
      before.textContent = 'Changed'; before.dispatchEvent(new InputEvent('input', { bubbles: true }));
      expect(doc.source).toBe(original.replace('Before', 'Changed'));
      doc.undo(); view.refresh(); expect(doc.source).toBe(original);
      doc.redo(); view.refresh(); expect(root.querySelector('.md-preserved pre')?.textContent).toBe(opaque);
      expect(error).toHaveBeenCalledTimes(1);
    });
  }
}

it('five fixes: numbered deletion does not renumber a blank-separated independent list', () => {
  const original = '7. One\n8. Two\n9. Three\n\n20. Independent\n21. Last';
  const { doc, view, error } = setup(original);
  view.active = 1; view.removeBlock();
  expect(doc.source).toBe('7. One\n8. Three\n\n20. Independent\n21. Last');
  doc.undo(); expect(doc.source).toBe(original);
  expect(error).not.toHaveBeenCalled();
});

it('edge follow-up: interrupting fence info raw-tag text cannot expose interior editables', () => {
  const opaque = 'Intro\n```html <script>\n</script>\n\n# hidden\n\n```';
  const original = 'Before\n\n' + opaque + '\n\nAfter';
  const { root, doc, view, error } = setup(original);
  expect(root.querySelectorAll('[contenteditable]')).toHaveLength(2);
  expect(root.querySelector('h1, script, a, img')).toBeNull();
  expect(root.querySelector('.md-preserved pre')?.textContent).toBe(opaque);
  view.active = 1; view.removeBlock(); expect(doc.source).toBe(original);
  expect(error).toHaveBeenCalledWith('Protected sections need Source view.');
  for (const [index, text] of [[0, 'Changed'], [2, 'Later']] as const) {
    const el = root.querySelector<HTMLElement>(`[data-block="${index}"]`)!;
    el.textContent = text; el.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
  const changed = 'Changed\n\n' + opaque + '\n\nLater';
  expect(doc.source).toBe(changed);
  doc.undo(); doc.redo(); view.refresh();
  expect(doc.source).toBe(changed);
  expect(root.querySelector('.md-preserved pre')?.textContent).toBe(opaque);
  expect(error).toHaveBeenCalledTimes(1);
});
for (const start of [1, 7]) {
  it(`edge follow-up: numbered deletion skips Enter-created empty placeholder starting ${start}`, () => {
    const original = `${start}. One\n${start + 1}. Two\n${start + 2}. Three`;
    const { root, doc, view, error } = setup(original);
    const two = root.querySelector<HTMLElement>('[data-block="1"]')!;
    two.focus(); two.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(doc.source).toBe(original); expect(doc.canUndo).toBe(false);
    expect(view.blocks[2].span).toBeUndefined(); expect(view.blocks[2].runs).toEqual([]);
    root.querySelector<HTMLElement>('[data-block="1"]')!.focus(); view.removeBlock();
    const deleted = `${start}. One\n${start + 1}. Three`;
    expect(doc.source).toBe(deleted);
    doc.undo(); view.refresh(); expect(doc.source).toBe(original); expect(doc.canUndo).toBe(false);
    doc.redo(); view.refresh(); expect(doc.source).toBe(deleted);
    const suffix = root.querySelector<HTMLElement>('[data-block="1"]')!;
    suffix.textContent = 'Longer suffix'; suffix.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(doc.source).toBe(`${start}. One\n${start + 1}. Longer suffix`);
    expect(error).not.toHaveBeenCalled();
  });
}
