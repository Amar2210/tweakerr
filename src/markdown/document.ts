import { editedSource, parseMarkdown, sourceText, writeMarkdown, type Block } from './codec';

/** One history for both views. View-only transitions do not create checkpoints. */
export class MarkdownDocument {
  source: string;
  savedSource: string;
  name: string;
  handle: FileSystemFileHandle | null;
  destination = 0;
  copyRequest = 0;
  private history: string[];
  private position = 0;

  constructor(source = '', name = 'untitled.md', handle: FileSystemFileHandle | null = null) {
    this.source = this.savedSource = source;
    this.name = name;
    this.handle = handle;
    this.history = [source];
  }

  get dirty(): boolean { return this.source !== this.savedSource; }
  get canUndo(): boolean { return this.position > 0; }
  get canRedo(): boolean { return this.position < this.history.length - 1; }
  get parsed() { return parseMarkdown(this.source); }
  get text(): string { return sourceText(this.source); }

  edit(source: string): boolean {
    if (source === this.source) return false;
    this.source = source;
    this.history.splice(++this.position);
    this.history.push(source);
    return true;
  }

  editSource(text: string): boolean { return this.edit(editedSource(text, this.source)); }
  editVisual(blocks: Block[]): boolean { return this.edit(writeMarkdown(blocks, this.source)); }
  undo(): void { if (this.canUndo) this.source = this.history[--this.position]; }
  redo(): void { if (this.canRedo) this.source = this.history[++this.position]; }
}

export interface MarkdownIO {
  saveToHandle(handle: FileSystemFileHandle, source: string): Promise<boolean>;
  saveAs(name: string, source: string): Promise<FileSystemFileHandle | null | 'unsupported'>;
  download(name: string, source: string): void;
  downloadName(name: string): string | null;
}
export interface SaveResult {
  status: 'saved' | 'downloaded' | 'cancelled' | 'denied';
  name: string;
  relevant: boolean;
}
export function isMarkdownName(name: string): boolean { return /\.(?:md|markdown)$/i.test(name); }

interface CompletedWrite { handle: FileSystemFileHandle; source: string }
interface SaveBatch { pending: number; revision: number; writes: CompletedWrite[] }

/** Independent writes: destination adoption follows request order, while saved bytes
 * follow completion order for the active entry (including picker-returned aliases).
 */
export class MarkdownSession {
  current = new MarkdownDocument();
  private batches = new WeakMap<MarkdownDocument, SaveBatch>();

  load(source: string, name: string, handle: FileSystemFileHandle | null = null): void {
    this.current = new MarkdownDocument(source, name, handle);
  }

  async save(as: boolean, io: MarkdownIO): Promise<SaveResult> {
    const doc = this.current;
    let batch = this.batches.get(doc);
    if (!batch) {
      batch = { pending: 0, revision: 0, writes: [] };
      this.batches.set(doc, batch);
    }
    batch.pending++;
    try { return await this.saveSnapshot(doc, batch, as, io); }
    finally { if (!--batch.pending) this.batches.delete(doc); }
  }

  private async acknowledge(doc: MarkdownDocument, batch: SaveBatch, handle: FileSystemFileHandle, source: string): Promise<boolean> {
    // Record before awaiting identity: slow isSameEntry must not reorder writes.
    batch.writes.push({ handle, source });
    const revision = ++batch.revision;
    const active = doc.handle;
    const destination = doc.destination;
    const matches = await Promise.all(batch.writes.map(async (write) => {
      if (write.handle === active) return true;
      if (!active || !write.handle.isSameEntry) return false;
      try { return await write.handle.isSameEntry(active); }
      catch { return false; } // Identity failure cannot acknowledge an unknown entry.
    }));
    if (this.current !== doc || doc.destination !== destination || batch.revision !== revision) return false;
    const last = matches.lastIndexOf(true);
    if (last >= 0) doc.savedSource = batch.writes[last].source;
    return matches.at(-1) ?? false;
  }

  private async saveSnapshot(doc: MarkdownDocument, batch: SaveBatch, as: boolean, io: MarkdownIO): Promise<SaveResult> {
    const { source, name, handle } = doc;
    const copy = as || !handle;
    const destination = doc.destination;
    const request = copy ? ++doc.copyRequest : 0;
    // A cancelled picker changes no destination. Only the latest successful copy
    // adopts a destination; actual writes are acknowledged separately by entry.
    const relevant = () => this.current === doc && (copy ? doc.copyRequest === request : doc.destination === destination);
    const result = (status: SaveResult['status'], savedName = name, applies = relevant()) => ({ status, name: savedName, relevant: applies });
    if (!copy && handle) {
      if (!(await io.saveToHandle(handle, source))) return result('denied');
      const applies = await this.acknowledge(doc, batch, handle, source);
      return result('saved', name, applies);
    }
    const target = await io.saveAs(name, source);
    if (target === null) return result('cancelled');
    if (target === 'unsupported') {
      const chosen = io.downloadName(name);
      if (chosen === null) return result('cancelled');
      if (!isMarkdownName(chosen)) throw new Error('Choose a filename ending in .md or .markdown. Nothing was written.');
      io.download(chosen, source);
      const applies = relevant();
      if (applies) {
        batch.revision++;
        doc.destination++;
        doc.handle = null;
        doc.name = chosen;
        doc.savedSource = source;
      }
      return result('downloaded', chosen, applies);
    }
    // The I/O boundary validates the extension BEFORE creating a writable.
    const applies = relevant();
    if (applies) {
      doc.destination++;
      doc.handle = target;
      doc.name = target.name;
    }
    const acknowledged = await this.acknowledge(doc, batch, target, source);
    return result('saved', target.name, applies || acknowledged);
  }
}
