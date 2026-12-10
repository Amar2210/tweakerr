/**
 * Opening and saving files. Chrome/Edge get the File System Access API, so
 * Ctrl+S writes straight back to the opened file. Other browsers (or
 * file:// pages where the API is unavailable) fall back to a plain file
 * input and a download.
 */

export interface PickedFile {
  name: string;
  text: string;
  handle: FileSystemFileHandle | null;
}

type PickerType = { description: string; accept: Record<string, string[]> };
type Permission = 'granted' | 'denied' | 'prompt';

interface PickerWindow {
  showOpenFilePicker?: (opts: { types?: PickerType[]; multiple?: boolean; excludeAcceptAllOption?: boolean }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (opts: { suggestedName?: string; types?: PickerType[] }) => Promise<FileSystemFileHandle>;
}

interface PermissionHandle {
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<Permission>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<Permission>;
}

export interface FileFormat {
  types: PickerType[];
  accept: string;
  mime: string;
  /** Validate native Save As destinations before permission requests or writes. */
  validName?: (name: string) => boolean;
  preserveUTF8?: boolean;
}
export const HTML_FORMAT: FileFormat = {
  types: [{ description: 'HTML page', accept: { 'text/html': ['.html', '.htm'] } }],
  accept: '.html,.htm,text/html', mime: 'text/html;charset=utf-8',
};
export const MARKDOWN_FORMAT: FileFormat = {
  types: [{ description: 'Markdown document', accept: { 'text/markdown': ['.md', '.markdown'] } }],
  accept: '.md,.markdown,text/markdown', mime: 'text/markdown;charset=utf-8',
  validName: (name) => /\.(?:md|markdown)$/i.test(name), preserveUTF8: true,
};

/** File.text strips a UTF-8 BOM. Markdown must retain it, and refuse invalid UTF-8. */
export async function readFileText(file: File, format = HTML_FORMAT): Promise<string> {
  return format.preserveUTF8
    ? new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(await file.arrayBuffer())
    : file.text();
}

const pickerWindow = window as unknown as PickerWindow;

export const canSaveInPlace = typeof pickerWindow.showSaveFilePicker === 'function';

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/** Ask for a file (HTML by default). Resolves null if they cancel. */
export async function pickFile(format = HTML_FORMAT): Promise<PickedFile | null> {
  if (pickerWindow.showOpenFilePicker) {
    try {
      const [handle] = await pickerWindow.showOpenFilePicker({ types: format.types, multiple: false });
      const file = await handle.getFile();
      return { name: file.name, text: await readFileText(file, format), handle };
    } catch (err) {
      if (isAbort(err)) return null;
      if (err instanceof TypeError && format.preserveUTF8) throw err;
      // Some environments expose the API but refuse it; fall through to the input.
    }
  }
  return pickWithInput(format);
}

function pickWithInput(format: FileFormat): Promise<PickedFile | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = format.accept;
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      try {
        resolve(file ? { name: file.name, text: await readFileText(file, format), handle: null } : null);
      } catch (err) { reject(err); }
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    document.body.append(input);
    input.click();
  });
}

/** Read a dropped file, keeping a writable handle when the browser offers one. */
export async function fromDrop(dt: DataTransfer, format = HTML_FORMAT): Promise<PickedFile | null> {
  const item = Array.from(dt.items).find((i) => i.kind === 'file');
  if (!item) return null;
  const getHandle = (item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle;
  // Must be called synchronously inside the drop event, before any await.
  const handlePromise = getHandle ? getHandle.call(item).catch(() => null) : Promise.resolve(null);
  const file = item.getAsFile();
  const handle = await handlePromise;
  if (handle && handle.kind === 'file') {
    const fh = handle as FileSystemFileHandle;
    const f = await fh.getFile();
    return { name: f.name, text: await readFileText(f, format), handle: fh };
  }
  if (!file) return null;
  return { name: file.name, text: await readFileText(file, format), handle: null };
}

async function ensureWritable(handle: FileSystemFileHandle): Promise<boolean> {
  const h = handle as FileSystemFileHandle & PermissionHandle;
  if (!h.queryPermission || !h.requestPermission) return true;
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Overwrite the opened file. Returns false if permission was refused. */
export async function saveToHandle(handle: FileSystemFileHandle, text: string): Promise<boolean> {
  if (!(await ensureWritable(handle))) return false;
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
  return true;
}

/** Ask where to save. Returns a handle, null on cancellation/denial, or 'unsupported'. */
export async function saveAs(suggestedName: string, text: string, format = HTML_FORMAT): Promise<FileSystemFileHandle | null | 'unsupported'> {
  if (!pickerWindow.showSaveFilePicker) return 'unsupported';
  try {
    const handle = await pickerWindow.showSaveFilePicker({ suggestedName, types: format.types });
    if (format.validName && !format.validName(handle.name)) throw new Error('Choose a filename ending in .md or .markdown. Nothing was written.');
    if (!(await saveToHandle(handle, text))) return null;
    return handle;
  } catch (err) {
    if (isAbort(err)) return null;
    throw err;
  }
}

/** Save through the browser's download bar. */
export function download(name: string, text: string, format = HTML_FORMAT): void {
  const url = URL.createObjectURL(new Blob([text], { type: format.mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
