import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ pick: vi.fn(), write: vi.fn(), drop: vi.fn() }));
vi.mock('../../src/io/files', async (original) => ({
  ...await original<typeof import('../../src/io/files')>(),
  pickFile: mocks.pick, saveToHandle: mocks.write, fromDrop: mocks.drop,
}));
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

it('five fixes: all Open paths refuse pending saves and reads are invalidated even by completed/cancelled/failed saves', async () => {
  document.body.innerHTML = readFileSync('markdown.html', 'utf8').split('<body>')[1].split('</body>')[0];
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  await import('../../src/markdown/main');
  const app = (window as any).tweakerrMarkdown;
  const click = (command: string) => document.querySelector<HTMLButtonElement>(`[data-cmd="${command}"]`)!.click();
  const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  const handle = { name: 'same.md', isSameEntry: async () => true } as unknown as FileSystemFileHandle;
  const alias = { name: 'alias.md', isSameEntry: async () => true } as unknown as FileSystemFileHandle;
  for (const entry of [handle, alias]) {
    app.session.load('zero', 'same.md', handle); app.session.current.edit('one');
    const write = deferred<boolean>(); mocks.write.mockReturnValueOnce(write.promise);
    mocks.pick.mockResolvedValue({ text: 'zero', name: entry.name, handle: entry });
    click('save'); click('open');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true, cancelable: true }));
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [{}] } }); document.dispatchEvent(drop);
    await settle();
    expect(mocks.pick).not.toHaveBeenCalled(); expect(mocks.drop).not.toHaveBeenCalled();
    expect(app.session.current.source).toBe('one');
    write.resolve(true); await settle();
    expect(app.session.current.savedSource).toBe('one');
  }
  for (const outcome of ['saved', 'denied', 'failed', 'cancelled']) {
    app.session.load('zero', 'same.md', outcome === 'cancelled' ? null : handle);
    const read = deferred<any>(); mocks.pick.mockReturnValueOnce(read.promise);
    click('open'); await settle();
    app.session.current.edit('one');
    if (outcome === 'failed') mocks.write.mockRejectedValueOnce(new Error('synthetic failure'));
    else mocks.write.mockResolvedValueOnce(outcome === 'saved');
    // No native Save As picker: cancel before the download fallback acknowledges anything.
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue(null);
    click('save'); await settle();
    read.resolve({ text: 'zero', name: 'same.md', handle }); await settle();
    expect(app.session.current.source).toBe('one');
    expect(app.session.current.dirty).toBe(outcome !== 'saved');
    prompt.mockRestore();
  }
  mocks.pick.mockResolvedValueOnce(null); click('open'); await settle();
  expect(app.session.current.source).toBe('one');
  mocks.pick.mockRejectedValueOnce(new Error('synthetic read failure')); click('open'); await settle();
  expect(app.session.current.source).toBe('one');
  expect(document.querySelector('#feedback')!.textContent).toContain('synthetic read failure');
});
