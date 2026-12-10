import { compact, formatRuns, type Block, type BlockKind, type Mark, type Run } from './codec';
import type { MarkdownDocument } from './document';

type SelectionRange = { block: number; start: number; end: number };
const emptyBlock = (): Block => ({ kind: 'paragraph', level: 0, runs: [] });

/** Block-local contenteditables. Typing never replaces the editor DOM. Structural
 * commands, history and view changes may redraw; selections are restored explicitly.
 */
export class MarkdownView {
  blocks: Block[] = [];
  active = 0;
  composing = false;
  private selection: SelectionRange | null = null;

  constructor(
    readonly root: HTMLElement,
    private doc: () => MarkdownDocument,
    private changed: () => void,
    private error: (message: string) => void,
    private history: (redo: boolean) => void,
  ) {
    root.addEventListener('focusin', (event) => {
      const block = this.editable(event.target as Node);
      if (block) { this.active = Number(block.dataset.block); this.changed(); }
    });
    document.addEventListener('selectionchange', () => {
      const selection = this.readSelection();
      if (selection) this.selection = selection;
    });
    root.addEventListener('compositionstart', () => { this.composing = true; });
    root.addEventListener('compositionend', (event) => {
      this.composing = false;
      this.input(event.target as Node);
    });
    root.addEventListener('input', (event) => {
      if (!this.composing && !(event as InputEvent).isComposing) this.input(event.target as Node);
    });
    root.addEventListener('beforeinput', (event) => {
      const input = event as InputEvent;
      if (this.composing || input.isComposing) return;
      if (input.inputType === 'historyUndo' || input.inputType === 'historyRedo') {
        input.preventDefault(); this.history(input.inputType === 'historyRedo'); return;
      }
      if (!this.readSelection()) { input.preventDefault(); this.error('Edit one block at a time. Use Source for changes across blocks.'); return; }
      if (!['insertText', 'insertReplacementText'].includes(input.inputType) && !input.inputType.startsWith('delete')) input.preventDefault();
    });
    root.addEventListener('keydown', (event) => {
      if (event.isComposing || this.composing || event.keyCode === 229) return;
      if (event.key === 'Enter') { event.preventDefault(); this.addParagraph(); }
      // Native deletion never joins neighboring contenteditables.
    });
    root.addEventListener('paste', (event) => {
      event.preventDefault();
      if (this.composing) { this.error('Finish composing text before pasting.'); return; }
      this.insertText((event.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?|\n|\t/g, ' '));
    });
    root.addEventListener('click', (event) => {
      // Defense in depth. The renderer never creates an anchor.
      if ((event.target as Element).closest('a')) event.preventDefault();
    });
  }

  private editable(node: Node | null): HTMLElement | null {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node as Element : node?.parentElement;
    const block = el?.closest<HTMLElement>('[data-block]') ?? null;
    return block && this.root.contains(block) ? block : null;
  }

  private readSelection(): SelectionRange | null {
    const selection = window.getSelection();
    if (!selection?.rangeCount) {
      if (!document.activeElement?.closest('[data-mark]')) this.selection = null;
      return null;
    }
    const range = selection.getRangeAt(0);
    const start = this.editable(range.startContainer);
    if (!start || start !== this.editable(range.endContainer)) {
      // Never reuse a block-local cache for a live range touching the editor.
      // Only toolbar focus may retain it after the browser moves selection outside.
      if (range.intersectsNode(this.root) || !document.activeElement?.closest('[data-mark]')) this.selection = null;
      return null;
    }
    const prefix = document.createRange();
    prefix.selectNodeContents(start);
    prefix.setEnd(range.startContainer, range.startOffset);
    const begin = prefix.toString().length;
    return { block: Number(start.dataset.block), start: begin, end: begin + range.toString().length };
  }

  private restore(selection: SelectionRange): void {
    const el = this.root.querySelector<HTMLElement>(`[data-block="${selection.block}"]`);
    if (!el) return;
    el.focus();
    const point = (offset: number): [Node, number] => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if (offset <= (node.textContent?.length ?? 0)) return [node, offset];
        offset -= node.textContent?.length ?? 0;
      }
      return [el, el.childNodes.length];
    };
    const range = document.createRange();
    range.setStart(...point(selection.start));
    range.setEnd(...point(selection.end));
    const native = window.getSelection();
    native?.removeAllRanges();
    native?.addRange(range);
    this.selection = selection;
    this.active = selection.block;
  }

  refresh(focus = false): boolean {
    const parsed = this.doc().parsed;
    if (!parsed.ok) return false;
    const previous = this.readSelection() ?? this.selection;
    this.blocks = structuredClone(parsed.blocks.length ? parsed.blocks : [emptyBlock()]);
    this.active = Math.min(this.active, this.blocks.length - 1);
    this.draw();
    if (focus) this.restore({ block: this.active, start: previous?.start ?? 0, end: previous?.end ?? 0 });
    return true;
  }

  private draw(): void {
    const fragment = document.createDocumentFragment();
    let number = 0;
    let previous: BlockKind | null = null;
    this.blocks.forEach((block, i) => {
      const row = document.createElement('div');
      row.className = `md-row md-${block.kind}`;
      const marker = document.createElement('span');
      marker.className = 'md-marker';
      marker.setAttribute('aria-hidden', 'true');
      if (block.kind === 'bullet') marker.textContent = '•';
      if (block.kind === 'numbered') {
        number = previous === 'numbered' ? number + 1 : (block.start ?? 1);
        marker.textContent = `${number}.`;
      }
      if (block.kind === 'preserved') {
        const notice = document.createElement('div');
        notice.className = 'md-preserved-notice';
        notice.textContent = `${block.reason}. Preserved read-only — edit this section in Source.`;
        const code = document.createElement(block.reason === 'Horizontal rule' ? 'hr' : 'pre');
        if (block.reason !== 'Horizontal rule') code.textContent = block.raw ?? '';
        row.append(notice, code);
        fragment.append(row);
        previous = block.kind;
        return;
      }
      const el = document.createElement(block.kind === 'heading' ? `h${block.level}` : 'p');
      el.setAttribute('contenteditable', 'true');
      el.spellcheck = true;
      el.dataset.block = String(i);
      el.setAttribute('role', 'textbox');
      el.setAttribute('aria-multiline', 'false');
      el.setAttribute('aria-label', `${block.kind === 'heading' ? `Heading ${block.level}` : block.kind === 'paragraph' ? 'Paragraph' : 'List item'} ${i + 1}`);
      this.drawRuns(el, block.runs);
      row.append(marker, el);
      fragment.append(row);
      previous = block.kind;
    });
    this.root.replaceChildren(fragment);
    this.selection = null;
  }

  private drawRuns(el: HTMLElement, runs: Run[]): void {
    const fragment = document.createDocumentFragment();
    for (const run of runs) {
      if (run.mark === 'plain') fragment.append(document.createTextNode(run.text));
      else {
        const span = document.createElement(run.mark === 'bold' ? 'strong' : run.mark === 'italic' ? 'em' : 'code');
        span.textContent = run.text;
        fragment.append(span);
      }
    }
    el.replaceChildren(fragment);
  }

  private readRuns(el: HTMLElement): Run[] {
    const runs: Run[] = [];
    const walk = (node: Node, mark: Mark) => {
      if (node.nodeType === Node.TEXT_NODE) { runs.push({ text: node.textContent ?? '', mark }); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) throw new Error('Unsupported editor content. Previous source kept.');
      const tag = (node as Element).localName;
      const next = tag === 'strong' || tag === 'b' ? 'bold' : tag === 'em' || tag === 'i' ? 'italic' : tag === 'code' ? 'code' : mark;
      if (!['strong', 'b', 'em', 'i', 'code', 'span', 'br'].includes(tag) || (next !== mark && mark !== 'plain')) throw new Error('Nested formatting is Source-only. Previous source kept.');
      if (tag === 'br') {
        if ((el.textContent ?? '') !== '') throw new Error('Multiline blocks need Source. Previous source kept.');
        return;
      }
      node.childNodes.forEach((child) => walk(child, next));
    };
    el.childNodes.forEach((node) => walk(node, 'plain'));
    return compact(runs);
  }

  private commit(): boolean {
    try {
      this.doc().editVisual(this.blocks);
      // Rebase source spans after each commit without replacing live editable DOM.
      const parsed = this.doc().parsed;
      if (parsed.ok) {
        let i = 0;
        for (const block of this.blocks) {
          if (block.kind === 'preserved' || block.runs.some((r) => r.text)) {
            const fresh = parsed.blocks[i++];
            block.span = fresh.span; block.raw = fresh.raw;
          } else { delete block.span; delete block.raw; }
        }
      }
      this.changed();
      return true;
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error));
      this.refresh(true);
      this.changed();
      return false;
    }
  }

  private input(target: Node): void {
    const el = this.editable(target);
    if (!el) return;
    this.active = Number(el.dataset.block);
    try {
      this.blocks[this.active].runs = this.readRuns(el);
      this.commit();
    } catch (error) {
      this.error(error instanceof Error ? error.message : String(error));
      this.refresh(true);
    }
  }

  private insertText(text: string): void {
    const selection = this.readSelection();
    const native = window.getSelection();
    if (!selection || !native?.rangeCount) { this.error('Paste into one block at a time.'); return; }
    const range = native.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    native.removeAllRanges();
    native.addRange(range);
    this.input(node);
  }

  format(mark: Mark): void {
    if (this.composing) return;
    const selection = this.readSelection() ?? this.selection;
    if (!selection || selection.start === selection.end) { this.error('Select text within one block, then choose a format. Styles replace one another; they do not nest.'); return; }
    const block = this.blocks[selection.block];
    block.runs = formatRuns(block.runs, selection.start, selection.end, mark);
    if (this.commit()) {
      const el = this.root.querySelector<HTMLElement>(`[data-block="${selection.block}"]`)!;
      this.drawRuns(el, block.runs);
      this.restore(selection);
    }
  }

  setKind(value: string): void {
    if (this.composing) return;
    const block = this.blocks[this.active];
    if (!block || block.kind === 'preserved') return;
    const selection = this.readSelection() ?? this.selection ?? { block: this.active, start: 0, end: 0 };
    block.kind = value.startsWith('h') ? 'heading' : value as BlockKind;
    block.level = block.kind === 'heading' ? Number(value.slice(1)) : 0;
    if (block.kind === 'numbered') block.start = 1;
    else delete block.start;
    if (this.commit()) { this.draw(); this.restore(selection); }
  }

  addParagraph(): void {
    if (this.composing) return;
    this.blocks.splice(this.active + 1, 0, emptyBlock());
    this.active++;
    this.draw();
    this.restore({ block: this.active, start: 0, end: 0 });
    this.changed();
  }

  removeBlock(): void {
    if (this.composing) return;
    if (this.blocks[this.active]?.kind === 'preserved') { this.error('Protected sections need Source view.'); return; }
    // Only the following items in this exact contiguous numbered list change.
    // Blank-separated lists and protected boundaries must retain their bytes.
    const removed = this.blocks[this.active];
    if (removed?.kind === 'numbered' && removed.span) {
      let previous = removed;
      for (let i = this.active + 1; i < this.blocks.length; i++) {
        const next = this.blocks[i];
        // Empty view-only placeholders do not split the canonical source list.
        if (!next.span && next.kind !== 'preserved' && next.runs.every((run) => !run.text)) continue;
        if (next.kind !== 'numbered' || !next.span || !/^\r?\n$/.test(this.doc().source.slice(previous.span!.to, next.span.from))) break;
        next.start = (next.start ?? 1) - 1;
        previous = next;
      }
    }
    this.blocks.splice(this.active, 1);
    if (!this.blocks.length) this.blocks.push(emptyBlock());
    this.active = Math.min(this.active, this.blocks.length - 1);
    if (this.commit()) { this.draw(); this.restore({ block: this.active, start: 0, end: 0 }); }
  }
}
