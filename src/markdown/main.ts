import { download, fromDrop, MARKDOWN_FORMAT, pickFile, saveAs, saveToHandle, type PickedFile } from '../io/files';
import { $ } from '../util/dom';
import { isMarkdownName, MarkdownSession, type MarkdownIO } from './document';
import { MarkdownView } from './view';
import type { Mark } from './codec';

const session = new MarkdownSession();
const source = $('#md-source') as HTMLTextAreaElement;
let mode: 'visual' | 'source' = 'visual';
let sourceComposing = false;
let leaving = false;
let pending = 0;
let openRequest = 0;
const composing = () => sourceComposing || view.composing;

function feedback(message: string, error = false): void {
  const el = $('#feedback');
  el.setAttribute('role', error ? 'alert' : 'status');
  el.classList.toggle('error', error);
  el.textContent = message;
}
const view = new MarkdownView($('#md-visual'), () => session.current, update, (message) => feedback(message, true), history);

function update(): void {
  const doc = session.current;
  const parsed = doc.parsed;
  $('#file-name').textContent = `${doc.dirty ? '• ' : ''}${doc.name}`;
  $('#file-name').classList.toggle('dirty', doc.dirty);
  document.title = `${doc.dirty ? '• ' : ''}${doc.name} — Tweakerr Markdown`;
  $('#fallback').hidden = parsed.ok;
  $('#fallback').textContent = parsed.ok ? '' : `Source-only: ${parsed.reason}. Your literal source is preserved. This input requires Source view.`;
  ($('#visual-tab') as HTMLButtonElement).disabled = !parsed.ok;
  $('#visual-tab').setAttribute('aria-pressed', String(mode === 'visual'));
  $('#source-tab').setAttribute('aria-pressed', String(mode === 'source'));
  $('#md-visual').hidden = mode !== 'visual';
  $('#source-panel').hidden = mode !== 'source';
  ($('#formatting') as HTMLFieldSetElement).disabled = mode !== 'visual';
  const active = view.blocks[view.active];
  ($('#block-kind') as HTMLSelectElement).value = active?.kind === 'heading' ? `h${active.level}` : active?.kind ?? 'paragraph';
  ($('#undo') as HTMLButtonElement).disabled = !doc.canUndo;
  ($('#redo') as HTMLButtonElement).disabled = !doc.canRedo;
  $('#save-progress').textContent = pending ? `${pending} save${pending === 1 ? '' : 's'} pending…` : '';
  $('#save').setAttribute('aria-busy', String(pending > 0));
}

function ready(): boolean {
  if (!composing()) return true;
  feedback('Finish composing text before changing views, documents, formatting or saving.', true);
  return false;
}
function mayReplace(): boolean {
  return ready() && (!session.current.dirty || confirm('You have unsaved changes. Open another document and lose them?'));
}
function showMode(next: typeof mode, focus = true): void {
  if (!ready()) return;
  if (next === 'visual') {
    const parsed = session.current.parsed;
    if (!parsed.ok) { feedback(`Cannot switch to Visual: ${parsed.reason}. Source is unchanged.`, true); update(); return; }
    if (mode !== next) view.refresh();
  } else if (mode !== next) source.value = session.current.text;
  mode = next;
  update();
  if (focus) {
    if (mode === 'source') source.focus();
    else view.root.querySelector<HTMLElement>('[data-block]')?.focus();
  }
}
function load(picked: PickedFile): void {
  session.load(picked.text, picked.name, picked.handle);
  source.value = session.current.text;
  mode = session.current.parsed.ok ? 'visual' : 'source';
  view.active = 0;
  view.refresh();
  update();
  if (mode === 'source') source.focus();
  else view.root.querySelector<HTMLElement>('[data-block]')?.focus();
  feedback(`Opened ${picked.name}${mode === 'source' ? ' in Source (unsupported syntax kept literally)' : ''}.`);
}
async function open(pick: () => Promise<PickedFile | null>): Promise<void> {
  if (pending) { feedback('Wait for pending saves before opening a document.', true); return; }
  const request = ++openRequest;
  try {
    const file = await pick();
    if (!file || request !== openRequest) return;
    if (!isMarkdownName(file.name)) { feedback('Open a UTF-8 file ending in .md or .markdown. HTML belongs in the HTML editor.', true); return; }
    if (mayReplace()) load(file);
  } catch (error) { feedback(`Could not open UTF-8 Markdown: ${error instanceof Error ? error.message : String(error)}`, true); }
}
function newDocument(demo = false): void {
  if (!mayReplace()) return;
  ++openRequest;
  load({ name: demo ? 'markdown-demo.md' : 'untitled.md', text: demo ? DEMO : '', handle: null });
}

const io: MarkdownIO = {
  saveToHandle,
  saveAs: (name, text) => saveAs(name, text, MARKDOWN_FORMAT),
  download: (name, text) => download(name, text, MARKDOWN_FORMAT),
  downloadName: (name) => prompt('Download Markdown as (.md or .markdown):', name),
};
async function save(as = false): Promise<void> {
  if (!ready()) return;
  ++openRequest; // Even a cancelled/failed save invalidates reads started before it.
  pending++;
  update();
  try {
    const result = await session.save(as, io);
    if (result.status === 'cancelled') feedback('Save cancelled or write permission refused. No save was acknowledged.');
    else if (result.status === 'denied') feedback('Write permission refused. Try Save as…', true);
    else feedback(`${result.status === 'downloaded' ? 'Downloaded' : 'Saved'} ${result.name}${!result.relevant ? ' (earlier document or destination snapshot)' : session.current.dirty ? ' (newer edits are still unsaved)' : ''}.`);
  } catch (error) { feedback(`Save failed: ${error instanceof Error ? error.message : String(error)}`, true); }
  finally { pending--; update(); }
}
function history(redo: boolean): void {
  if (!ready()) return;
  if (redo) session.current.redo();
  else session.current.undo();
  if (mode === 'visual' && !session.current.parsed.ok) mode = 'source';
  if (mode === 'visual') view.refresh(true);
  else {
    const start = source.selectionStart;
    source.value = session.current.text;
    source.focus();
    source.setSelectionRange(Math.min(start, source.value.length), Math.min(start, source.value.length));
  }
  update();
}

source.addEventListener('compositionstart', () => { sourceComposing = true; });
source.addEventListener('compositionend', () => { sourceComposing = false; session.current.editSource(source.value); update(); });
source.addEventListener('input', (event) => {
  if (!sourceComposing && !(event as InputEvent).isComposing) { session.current.editSource(source.value); update(); }
});
source.addEventListener('beforeinput', (event) => {
  const input = event as InputEvent;
  if (!sourceComposing && (input.inputType === 'historyUndo' || input.inputType === 'historyRedo')) {
    event.preventDefault(); history(input.inputType === 'historyRedo');
  }
});

const commands: Record<string, () => void> = {
  open: () => { if (ready()) void open(() => pickFile(MARKDOWN_FORMAT)); },
  new: () => newDocument(), demo: () => newDocument(true),
  save: () => void save(), 'save-as': () => void save(true),
  undo: () => history(false), redo: () => history(true),
  visual: () => showMode('visual'), source: () => showMode('source'),
  add: () => { if (ready()) view.addParagraph(); }, remove: () => { if (ready()) view.removeBlock(); },
};
document.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button');
  if (!button || button.disabled) return;
  if (button.dataset.cmd) commands[button.dataset.cmd]?.();
  if (button.dataset.mark && ready()) view.format(button.dataset.mark as Mark);
});
// Keep the user's text selection when clicking an inline-format command.
for (const button of document.querySelectorAll<HTMLElement>('[data-mark]')) {
  button.addEventListener('mousedown', (event) => event.preventDefault());
}
$('#block-kind').addEventListener('change', (event) => {
  if (ready()) view.setKind((event.target as HTMLSelectElement).value);
});
$('#home').addEventListener('click', (event) => {
  const link = event.currentTarget as HTMLAnchorElement;
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey
    || (link.target && link.target.toLowerCase() !== '_self') || link.hasAttribute('download')) return;
  if (!ready() || (session.current.dirty && !confirm('You have unsaved changes. Leave this document and return home?'))) { event.preventDefault(); return; }
  leaving = true;
});
window.addEventListener('beforeunload', (event) => {
  if (!leaving && (session.current.dirty || composing())) { event.preventDefault(); event.returnValue = ''; }
});
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (event.isComposing || composing()) {
    // Leave IME text/history keys alone, but never let Save/Open fall through to
    // the browser's "save editor page" / navigate-away commands mid-composition.
    if (key === 'o' || key === 's') { event.preventDefault(); ready(); }
    return;
  }
  if (key === 'o') { event.preventDefault(); void open(() => pickFile(MARKDOWN_FORMAT)); }
  else if (key === 's') { event.preventDefault(); void save(event.shiftKey); }
  else if (key === 'z' || key === 'y') { event.preventDefault(); history(key === 'y' || event.shiftKey); }
  else if (mode === 'visual' && (key === 'b' || key === 'i')) { event.preventDefault(); view.format(key === 'b' ? 'bold' : 'italic'); }
});
// No HTML/text drops into contenteditables. A file drop takes the format-aware I/O path.
document.addEventListener('dragover', (event) => { event.preventDefault(); });
document.addEventListener('drop', (event) => {
  event.preventDefault();
  if (event.dataTransfer?.files.length && ready()) void open(() => fromDrop(event.dataTransfer!, MARKDOWN_FORMAT));
});

const DEMO = '# A little Markdown\n\nEdit these words directly. Select text for **bold**, *italic* or `inline code`.\n\n- One simple bullet\n- Another item\n\n1. First step\n2. Second step\n';
view.refresh();
update();
$('#startup-warning').hidden = true;
Object.assign(window, { tweakerrMarkdown: { session, view, get mode() { return mode; } } });
