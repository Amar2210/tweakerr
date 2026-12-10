/** A deliberately small Markdown codec, NOT a CommonMark/GFM implementation.
 * Unsupported local sections retain exact source spans and are never editable.
 * Parsing never writes source. Only an actual visual edit invokes the writer.
 */
export type Mark = 'plain' | 'bold' | 'italic' | 'code';
export interface Run { text: string; mark: Mark }
export type BlockKind = 'paragraph' | 'heading' | 'bullet' | 'numbered' | 'preserved';
export interface Block { kind: BlockKind; level: number; runs: Run[]; start?: number; span?: { from: number; to: number }; reason?: string; raw?: string }
export type ParseResult = { ok: true; blocks: Block[] } | { ok: false; reason: string };

const punctuation = /[\p{P}\p{S}]/u;
const asciiPunctuation = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;
const space = (s: string) => !s || /\s/u.test(s);

export function compact(runs: Run[]): Run[] {
  const merged: Run[] = [];
  const append = (out: Run[], text: string, mark: Mark) => {
    if (!text) return;
    const last = out.at(-1);
    if (last?.mark === mark) last.text += text;
    else out.push({ text, mark });
  };
  for (const run of runs) append(merged, run.text, run.mark);
  const out: Run[] = [];
  for (const run of merged) {
    if (run.mark === 'bold' || run.mark === 'italic') {
      // Emphasis cannot own boundary whitespace. Keep the characters as plain text
      // so selecting a word plus its space, or typing a space in <strong>, still works.
      const [, before, value, after] = /^(\s*)(.*?)(\s*)$/.exec(run.text)!;
      append(out, before, 'plain'); append(out, value, run.mark); append(out, after, 'plain');
    } else append(out, run.text, run.mark);
  }
  return out;
}

function flanking(text: string, at: number, length: number, marker: string): { open: boolean; close: boolean } {
  // Delimiter offsets are UTF-16, but Unicode punctuation must see whole codepoints.
  const prior = text.charCodeAt(at - 1);
  const beforeAt = prior >= 0xDC00 && prior <= 0xDFFF ? at - 2 : at - 1;
  const before = at ? String.fromCodePoint(text.codePointAt(beforeAt)!) : '';
  const next = text.codePointAt(at + length);
  const after = next === undefined ? '' : String.fromCodePoint(next);
  const left = !space(after) && (space(before) || !punctuation.test(after) || punctuation.test(before));
  const right = !space(before) && (space(after) || !punctuation.test(before) || punctuation.test(after));
  return marker === '_'
    ? { open: left && (!right || punctuation.test(before)), close: right && (!left || punctuation.test(after)) }
    : { open: left, close: right };
}

function inline(text: string): Run[] {
  const runs: Run[] = [];
  const add = (text: string, mark: Mark = 'plain') => runs.push({ text, mark });
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === '\\') {
      if (asciiPunctuation.test(text[i + 1] ?? '') && text[i + 1]) { add(text[i + 1]); i += 2; continue; }
      throw new Error('Backslash escapes outside the basic punctuation grammar');
    }
    if (c === '`') {
      const delimiter = /^`+/.exec(text.slice(i))![0];
      const closing = Array.from(text.slice(i + delimiter.length).matchAll(/`+/g)).find((m) => m[0].length === delimiter.length);
      if (!closing) throw new Error('Unmatched or ambiguous inline code');
      const end = i + delimiter.length + closing.index;
      let value = text.slice(i + delimiter.length, end);
      if (!value || /[\r\n]/.test(value)) throw new Error('Empty or multiline inline code');
      if (value.startsWith(' ') && value.endsWith(' ') && /[^ ]/.test(value)) value = value.slice(1, -1);
      add(value, 'code');
      i = end + delimiter.length;
      continue;
    }
    if (c === '*' || c === '_') {
      const length = text[i + 1] === c ? 2 : 1;
      if (text[i + length] === c || !flanking(text, i, length, c).open) throw new Error('Ambiguous emphasis delimiters');
      const delimiter = c.repeat(length);
      let end = i + length;
      let value = '';
      for (; end < text.length; end++) {
        if (text[end] === '\\' && asciiPunctuation.test(text[end + 1] ?? '') && text[end + 1]) {
          value += text[++end];
          continue;
        }
        if (text.startsWith(delimiter, end) && text[end + length] !== c && flanking(text, end, length, c).close) break;
        // No nested emphasis/code/HTML/extensions in the basic inline grammar.
        if (/[\*_`<>\[\]&~|{}^$=]/.test(text[end])) throw new Error('Nested formatting or unsupported inline syntax');
        value += text[end];
      }
      if (end === text.length || !value || value.trim() !== value) throw new Error('Unmatched or whitespace-padded emphasis');
      add(value, length === 2 ? 'bold' : 'italic');
      i = end + length;
      continue;
    }
    if (/[<>\[\]&~|{}^$=]/.test(c) || (c === '!' && text[i + 1] === '[')) {
      throw new Error('Links, images, HTML, entities, tables or extension syntax');
    }
    // Bare URLs are inert plain text: never create navigation or asset attributes.
    add(c);
    i++;
  }
  return compact(runs);
}

function parseBasic(source: string): ParseResult {
  try {
    const text = source.replace(/^\uFEFF/, '');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uFEFF]/.test(text) || /\r(?!\n)/.test(text)) {
      throw new Error('Control characters, interior BOM or bare CR line endings');
    }
    if (!text) return { ok: true, blocks: [] };
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const blocks: Block[] = [];
    let paragraph: string[] = [];
    let afterBlank = true;
    let previousList: BlockKind | null = null;
    let listNumber = 0;
    let listMarker = '';
    const flush = () => {
      if (paragraph.length) blocks.push({ kind: 'paragraph', level: 0, runs: inline(paragraph.join(' ')) });
      paragraph = [];
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) { flush(); afterBlank = true; continue; }
      if (/^\s|\s{2,}$|\t/.test(line)) throw new Error(`Line ${i + 1}: indentation, nested/continued lists or hard line breaks`);
      if (/^(?:(?:-(?:[ \t]*-){2,}|\*(?:[ \t]*\*){2,}|_(?:[ \t]*_){2,})[ \t]*$|={2,}|-{2,}|`{3,}|~{3,}|>|#{7,}|\+\+\+|:::|\$\$)/.test(line)) {
        throw new Error(`Line ${i + 1}: frontmatter, rules, setext headings, quotes, fences or extensions`);
      }
      const heading = /^(#{1,6}) (.+)$/.exec(line);
      const bullet = /^([-+*]) (.+)$/.exec(line);
      const numbered = /^(\d{1,9})\. (.+)$/.exec(line);
      if (heading) {
        flush();
        if (/(?:^|\s)#+\s*$/.test(heading[2])) throw new Error(`Line ${i + 1}: closing heading markers`);
        blocks.push({ kind: 'heading', level: heading[1].length, runs: inline(heading[2]) });
        previousList = null;
      } else if (bullet || numbered) {
        if (paragraph.length) throw new Error(`Line ${i + 1}: lists need a blank line before them in this editor`);
        const kind = bullet ? 'bullet' : 'numbered';
        const marker = bullet?.[1] ?? '.';
        const number = numbered ? Number(numbered[1]) : 0;
        if (previousList === kind) {
          if (afterBlank || marker !== listMarker) throw new Error(`Line ${i + 1}: loose or mixed-marker lists`);
          if (numbered && number !== listNumber + 1) throw new Error(`Line ${i + 1}: nonsequential list numbering`);
        }
        const content = (bullet ?? numbered)![2];
        if (/^\s*(?:#{1,6}(?:\s|$)|[-+*](?:\s|$)|\d+[.)](?:\s|$)|[-*_]{3,}|>)/.test(content)) throw new Error(`Line ${i + 1}: nested block content in a list`);
        blocks.push({ kind, level: 0, runs: inline(content), ...(numbered ? { start: number } : {}) });
        previousList = kind;
        listNumber = number;
        listMarker = marker;
      } else {
        if (previousList && !afterBlank) throw new Error(`Line ${i + 1}: continued lists are Source-only`);
        if (/^(?:#|\d+[.)](?:\s|$)|[-+*](?:\s|$)|[:%]|\[[^\]]+\]:|[A-Za-z][\w-]*:\s*$)/.test(line)) throw new Error(`Line ${i + 1}: unsupported block syntax`);
        paragraph.push(line);
        previousList = null;
      }
      afterBlank = false;
    }
    flush();
    return { ok: true, blocks };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Opaque HTML payloads end at explicit terminators, never at blank lines or />. */
function opaqueTerminator(line: string): RegExp | null {
  if (/^ {0,3}<!--/.test(line)) return /-->/;
  if (/^ {0,3}<!\[CDATA\[/.test(line)) return /\]\]>/;
  if (/^ {0,3}<\?/.test(line)) return /\?>/;
  const raw = /<(script|style|pre|textarea)(?=[\s/>])/i.exec(line);
  if (raw) return new RegExp('</' + raw[1] + '\\s*>', 'i');
  return null;
}

/** Segment at known block boundaries, keeping container interiors together. Offsets
 * are into the original UTF-16 string, so slicing preserves BOM and every EOL. */
export function parseMarkdown(source: string): ParseResult {
  const fatal = parseBasic(source);
  if (!fatal.ok && /Control characters/.test(fatal.reason)) return fatal;
  const lines = Array.from(source.matchAll(/[^\n]*(?:\n|$)/g))
    .filter((m) => m[0].length).map((m) => ({
      from: m.index!, to: m.index! + m[0].length,
      text: m[0].replace(/\r?\n$/, '').replace(m.index === 0 ? /^\uFEFF/ : /$^/, ''),
    }));
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i].text.trim()) { i++; continue; }
    const first = i;
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i].text);
    const front = /^(?:---|\+\+\+)\s*$/.test(lines[i].text)
      && ((i === 0 && lines.slice(i + 1).some((line) => line.text.trim() === lines[i].text.trim()))
        || lines[i].text.trim() === '+++' || /^[\w-]+\s*[:=]/.test(lines[i + 1]?.text ?? ''));
    const html = /^ {0,3}</.test(lines[i].text) || !!opaqueTerminator(lines[i].text);
    let reason = '';
    if (fence) {
      reason = 'Fenced code (read-only)';
      const close = new RegExp('^ {0,3}' + fence[1][0] + '{' + fence[1].length + ',}[ \t]*$');
      i++;
      while (i < lines.length && !close.test(lines[i].text)) i++;
      if (i < lines.length) i++;
    } else if (front) {
      reason = 'Frontmatter';
      const marker = lines[i++].text.trim();
      while (i < lines.length && lines[i].text.trim() !== marker && !(marker === '---' && lines[i].text.trim() === '...')) i++;
      if (i < lines.length) i++;
    } else if (html) {
      reason = 'Raw HTML (inert)';
      // Raw containers may contain blank lines and Markdown-looking payloads.
      const tag = (/<(script|style|pre|textarea)(?:\s|>)/i.exec(lines[i].text) ?? /^ {0,3}<([A-Za-z][\w-]*)(?:\s|>)/.exec(lines[i].text))?.[1];
      const opaque = opaqueTerminator(lines[i].text);
      if (opaque) {
        while (i < lines.length) { if (opaque.test(lines[i++].text)) break; }
      } else if ((tag && !/^(?:img|hr|br|input|meta|link|source|wbr|area|base|embed|param|track)$/i.test(tag) && !/\/\s*>\s*$/.test(lines[i].text))) {
        const close = tag ? new RegExp('</' + tag + '\\s*>', 'i') : /-->/;
        if (tag && !/^(?:script|style|pre|textarea)$/i.test(tag)) {
          let lastClose = -1;
          for (let j = i; j < lines.length; j++) if (close.test(lines[j].text)) lastClose = j;
          i = lastClose < 0 ? lines.length : lastClose + 1;
        } else while (i < lines.length) { if (close.test(lines[i++].text)) break; }
      }
      // Generic HTML uses a blank-line boundary, as do trailing inline payloads.
      while (i < lines.length && lines[i].text.trim()) i++;
    } else {
      i++;
      while (i < lines.length) {
        // A container can interrupt a paragraph without a blank line. Once seen,
        // protect the whole local section, including blank lines in its interior.
        const innerFence = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i].text);
        const innerTag = (/<(script|style|pre|textarea)(?:\s|>)/i.exec(lines[i].text) ?? /^ {0,3}<([A-Za-z][\w-]*)(?:\s|>)/.exec(lines[i].text))?.[1];
        const innerOpaque = innerFence ? null : opaqueTerminator(lines[i].text);
        if (innerFence || innerTag || innerOpaque) {
          const close = innerOpaque ?? (innerFence
            ? new RegExp('^ {0,3}' + innerFence[1][0] + '{' + innerFence[1].length + ',}[ \t]*$')
            : new RegExp('</' + innerTag + '\\s*>', 'i'));
          if (innerFence) i++;
          if (!innerFence && !innerOpaque && innerTag && !/^(?:script|style|pre|textarea)$/i.test(innerTag)) {
            let lastClose = -1;
            for (let j = i; j < lines.length; j++) if (close.test(lines[j].text)) lastClose = j;
            i = lastClose < 0 ? lines.length : lastClose + 1;
          } else while (i < lines.length) { if (close.test(lines[i++].text)) break; }
          continue;
        }
        if (lines[i].text.trim()) { i++; continue; }
        let next = i;
        while (next < lines.length && !lines[next].text.trim()) next++;
        // Blank lines don't end an indented continuation/nested list section.
        if (next < lines.length && /^\s/.test(lines[next].text)) { i = next + 1; continue; }
        break;
      }
    }
    const from = lines[first].from + (first === 0 && source.startsWith('\uFEFF') ? 1 : 0);
    const last = lines[i - 1];
    const to = last.from + last.text.length + (i - 1 === 0 && source.startsWith('\uFEFF') ? 1 : 0);
    const raw = source.slice(from, to);
    const parsed = reason ? null : parseBasic(raw);
    if (!parsed?.ok) {
      blocks.push({ kind: 'preserved', level: 0, runs: [], span: { from, to }, raw,
        reason: reason || (/^(?:-(?:[ \t]*-){2,}|\*(?:[ \t]*\*){2,}|_(?:[ \t]*_){2,})[ \t]*$/.test(raw) ? 'Horizontal rule'
          : /(^|\n)\|/.test(raw) ? 'Table syntax'
          : /^!\[/.test(raw) ? 'Image syntax (no asset loaded)'
          : /^\[/.test(raw) ? 'Link or reference syntax (inert)'
          : /^>/.test(raw) ? 'Block quote'
          : parsed && !parsed.ok ? parsed.reason : 'Unsupported Markdown') });
      continue;
    }
    let cursor = first;
    for (const block of parsed.blocks) {
      const begin = cursor;
      if (block.kind !== 'paragraph') cursor++;
      else {
        cursor++;
        while (cursor < i && !/^(?:#{1,6} |[-+*] |\d{1,9}\. )/.test(lines[cursor].text)) cursor++;
      }
      const end = lines[cursor - 1];
      block.span = { from: lines[begin].from + (begin === 0 && source.startsWith('\uFEFF') ? 1 : 0),
        to: end.from + end.text.length + (cursor - 1 === 0 && source.startsWith('\uFEFF') ? 1 : 0) };
      block.raw = source.slice(block.span.from, block.span.to);
      blocks.push(block);
    }
  }
  return { ok: true, blocks };
}

/** Apply source-span replacements, never reserialize untouched blocks or gaps.
 * Protected blocks must remain present, ordered, and byte-identical. */
export function writeMarkdown(blocks: Block[], original: string): string {
  const parsed = parseMarkdown(original);
  if (!parsed.ok) throw new Error(parsed.reason);
  const existing = parsed.blocks;
  // Callers without source spans can initialize a wholly supported document only.
  if (blocks.every((b) => !b.span) && !existing.some((b) => b.kind === 'preserved')) return writeBasic(blocks, original);
  const key = (b: Block) => `${b.span?.from}:${b.span?.to}`;
  const known = new Map(existing.map((b) => [key(b), b]));
  let last = -1;
  for (const block of blocks) {
    if (!block.span) continue;
    const old = known.get(key(block));
    if (!old || block.span.from < last) throw new Error('Stale or reordered blocks. Source is unchanged.');
    last = block.span.to;
    if (old.kind === 'preserved' && (block.kind !== 'preserved' || block.raw !== old.raw)) throw new Error('Protected sections need Source view.');
  }
  for (const old of existing.filter((b) => b.kind === 'preserved')) {
    if (!blocks.some((b) => key(b) === key(old))) throw new Error('Protected sections cannot be deleted in Visual. Use Source.');
  }
  const signature = (b: Block) => JSON.stringify([b.kind, b.level, compact(b.runs), b.start]);
  const replacements = new Map<string, string>();
  for (const old of existing) replacements.set(key(old), '');
  const { eol } = sourceStyle(original);
  let prefix = '';
  let previous: Block | undefined;
  for (const block of blocks) {
    if (block.span) {
      const old = known.get(key(block))!;
      replacements.set(key(block), signature(old) === signature(block) ? old.raw! : writeBasic([{ ...block, span: undefined }], '', old.kind === 'bullet' && block.kind === 'bullet' ? /^([-+*]) /.exec(old.raw!)?.[1] : undefined).replace(/\n/g, eol));
      previous = block;
    } else if (plainText(block.runs)) {
      const value = writeBasic([block], '').replace(/\n/g, eol);
      if (previous?.span) replacements.set(key(previous), replacements.get(key(previous))! + eol + eol + value);
      else prefix += value + eol + eol;
    }
  }
  let output = original.slice(0, original.startsWith('\uFEFF') ? 1 : 0) + prefix;
  let cursor = original.startsWith('\uFEFF') ? 1 : 0;
  for (let i = 0; i < existing.length; i++) {
    const old = existing[i];
    // Removing a supported block also removes its preceding supported-to-supported
    // separator (including one just created by Add). Never consume a gap beside
    // a protected section: its boundaries remain verbatim.
    const deleted = replacements.get(key(old)) === '';
    const gap = deleted && i > 0 && existing[i - 1].kind !== 'preserved' ? '' : original.slice(cursor, old.span!.from);
    output += gap + replacements.get(key(old));
    cursor = old.span!.to;
  }
  output += original.slice(cursor);
  // Reparse before accepting: edits may not consume a protected boundary or turn
  // an editable block into unknown syntax. Payloads and order must still match.
  const checked = parseMarkdown(output);
  const wanted = blocks.filter((b) => b.kind === 'preserved' || plainText(b.runs));
  if (!checked.ok || checked.blocks.length !== wanted.length || checked.blocks.some((b, i) =>
    b.kind === 'preserved' ? b.raw !== wanted[i].raw || wanted[i].kind !== 'preserved' : signature(b) !== signature(wanted[i]))) {
    throw new Error('This edit cannot be represented safely at this boundary. Use Source. Previous source is unchanged.');
  }
  return output;
}

export function sourceStyle(source: string): { bom: string; eol: string; trailing: boolean } {
  return { bom: source.startsWith('\uFEFF') ? '\uFEFF' : '', eol: source.includes('\r\n') ? '\r\n' : '\n', trailing: /\n$/.test(source) };
}

export function sourceText(source: string): string {
  return source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

export function editedSource(text: string, previous: string): string {
  const { bom, eol } = sourceStyle(previous);
  return bom + text.replace(/\r\n?|\n/g, eol);
}

const escape = (text: string) => text.replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g, '\\$&');
const plainText = (runs: Run[]) => runs.map((r) => r.text).join('');

function inlineSource(runs: Run[], bold: string, italic: string): string {
  return compact(runs).map(({ text, mark }) => {
    if (/[\r\n\t\u0000-\u001f\u007f\uFEFF]/.test(text)) throw new Error('Use Source for multiline text and control characters.');
    if (mark === 'plain') return escape(text);
    if (mark === 'code') {
      const used = new Set(Array.from(text.matchAll(/`+/g), (m) => m[0].length));
      let length = 1;
      while (used.has(length)) length++;
      const delimiter = '`'.repeat(length);
      const padded = /^`|`$/.test(text) || (text.startsWith(' ') && text.endsWith(' ') && /[^ ]/.test(text));
      return delimiter + (padded ? ` ${text} ` : text) + delimiter;
    }
    // Whitespace belongs outside emphasis, not in its delimiters.
    const [, before, value, after] = /^(\s*)(.*?)(\s*)$/.exec(text)!;
    if (!value) return escape(text);
    const delimiter = mark === 'bold' ? bold : italic;
    return escape(before) + delimiter + escape(value) + delimiter + escape(after);
  }).join('');
}

/** Normalize supported formatting only after a real edit. Round-trip check every write. */
function writeBasic(blocks: Block[], original: string, bulletMarker = '-'): string {
  // Empty blocks are view placeholders; they acquire source only when text is entered.
  // Do not silently discard whitespace-only text entered into a block.
  if (blocks.some((b) => plainText(b.runs) && !plainText(b.runs).trim() && b.runs.every((r) => r.mark !== 'code'))) throw new Error('Whitespace-only blocks need Source view.');
  const nonempty = blocks.filter((b) => plainText(b.runs).length);
  for (const [bold, italic] of [['**', '*'], ['**', '_'], ['__', '*'], ['__', '_']]) {
    try {
      let output = '';
      let previous: Block | undefined;
      let number = 0;
      for (const block of nonempty) {
        const sameList = previous?.kind === block.kind && (block.kind === 'bullet' || block.kind === 'numbered');
        if (output) output += sameList ? '\n' : '\n\n';
        const content = inlineSource(block.runs, bold, italic);
        switch (block.kind) {
          case 'heading': output += '#'.repeat(block.level) + ' ' + content; break;
          case 'bullet': output += bulletMarker + ' ' + content; break;
          case 'numbered':
            number = sameList ? number + 1 : (block.start ?? 1);
            output += `${number}. ${content}`;
            break;
          default: output += content;
        }
        previous = block;
      }
      const checked = parseBasic(output);
      if (!checked.ok || checked.blocks.length !== nonempty.length) continue;
      const equivalent = checked.blocks.every((b, i) => b.kind === nonempty[i].kind && b.level === nonempty[i].level
        && JSON.stringify(compact(b.runs)) === JSON.stringify(compact(nonempty[i].runs)));
      if (!equivalent) continue;
      const { bom, eol, trailing } = sourceStyle(original);
      return bom + (output + (trailing && output ? '\n' : '')).replace(/\n/g, eol);
    } catch { /* Try a different unambiguous emphasis delimiter pair. */ }
  }
  throw new Error('This edit cannot be represented reliably by basic Markdown. Use Source, or separate formatting with spaces. Your previous source is unchanged.');
}

export function formatRuns(runs: Run[], start: number, end: number, mark: Mark): Run[] {
  let offset = 0;
  const out: Run[] = [];
  for (const run of runs) {
    const left = Math.max(0, Math.min(run.text.length, start - offset));
    const right = Math.max(left, Math.min(run.text.length, end - offset));
    out.push({ text: run.text.slice(0, left), mark: run.mark });
    out.push({ text: run.text.slice(left, right), mark });
    out.push({ text: run.text.slice(right), mark: run.mark });
    offset += run.text.length;
  }
  return compact(out);
}
