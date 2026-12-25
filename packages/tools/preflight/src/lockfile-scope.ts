const IMPORTERS = 'importers:';
const DOCUMENT_MARK = '---';
const IMPORTER_INDENT = 2;
const SECTION_INDENT = 4;
const ENTRY_INDENT = 6;
const LINK_PREFIX = 'version: link:';
const EMPTY_IMPORTER = '{}';

interface Importer {
  readonly externals: string;
}

interface ParsedLock {
  readonly outside: string;
  readonly importers: ReadonlyMap<string, Importer>;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function isTopLevel(line: string): boolean {
  return line !== '' && indentOf(line) === 0;
}

function entryBlocks(lines: readonly string[]): readonly (readonly string[])[] | undefined {
  const blocks: string[][] = [];
  for (const line of lines) {
    const indent = indentOf(line);
    if (indent === ENTRY_INDENT) blocks.push([line]);
    else if (indent > ENTRY_INDENT) blocks.at(-1)?.push(line);
    else return undefined;
  }
  return blocks.every((block) => block.length > 0) ? blocks : undefined;
}

function isLink(block: readonly string[]): boolean {
  return block.some((line) => line.trim().startsWith(LINK_PREFIX));
}

function externalsOf(body: readonly string[]): string | undefined {
  const kept: string[] = [];
  let section: string | undefined;
  let entries: string[] = [];
  const flush = (): boolean => {
    if (section === undefined) return true;
    const blocks = entryBlocks(entries);
    if (blocks === undefined) return false;
    const external = blocks.filter((block) => !isLink(block));
    if (external.length > 0) kept.push(section, ...external.flat());
    entries = [];
    return true;
  };
  for (const line of body) {
    const indent = indentOf(line);
    if (indent === SECTION_INDENT) {
      if (!flush()) return undefined;
      const open = line.trimEnd().endsWith(':');
      section = open ? line : undefined;
      if (!open) kept.push(line);
    } else if (indent > SECTION_INDENT && section !== undefined) {
      entries.push(line);
    } else {
      return undefined;
    }
  }
  return flush() ? kept.join('\n') : undefined;
}

function importerHeader(line: string): string | undefined {
  if (indentOf(line) !== IMPORTER_INDENT) return undefined;
  const text = line.trim();
  if (text.endsWith(`: ${EMPTY_IMPORTER}`)) return text.slice(0, -`: ${EMPTY_IMPORTER}`.length);
  return text.endsWith(':') ? text.slice(0, -1) : undefined;
}

function importersOf(block: readonly string[]): ReadonlyMap<string, Importer> | undefined {
  const found = new Map<string, Importer>();
  let name: string | undefined;
  let body: string[] = [];
  const close = (): boolean => {
    if (name === undefined) return true;
    const externals = externalsOf(body);
    if (externals === undefined) return false;
    found.set(name, { externals });
    return true;
  };
  for (const line of block.filter((text) => !isBlank(text))) {
    const header = importerHeader(line);
    if (header !== undefined) {
      if (!close()) return undefined;
      name = header;
      body = [];
    } else if (name === undefined) {
      return undefined;
    } else {
      body.push(line);
    }
  }
  return close() ? found : undefined;
}

interface Scan {
  readonly outside: string[];
  readonly importers: Map<string, Importer>;
  inImporters: boolean;
  block: string[];
  seen: boolean;
  document: number;
}

function closeBlock(scan: Scan): boolean {
  if (!scan.inImporters) return true;
  const parsed = importersOf(scan.block);
  if (parsed === undefined) return false;
  for (const [name, importer] of parsed) {
    scan.importers.set(`${scan.document.toString()}:${name}`, importer);
  }
  scan.block = [];
  return true;
}

function takeLine(scan: Scan, line: string): boolean {
  const top = isTopLevel(line) || line === DOCUMENT_MARK;
  if (top && !closeBlock(scan)) return false;
  if (line === DOCUMENT_MARK) scan.document += 1;
  if (top) scan.inImporters = line === IMPORTERS;
  if (top && line === IMPORTERS) scan.seen = true;
  if (scan.inImporters && !top) scan.block.push(line);
  else scan.outside.push(line);
  return true;
}

function parseLock(text: string): ParsedLock | undefined {
  if (text.includes('\t')) return undefined;
  const scan: Scan = {
    outside: [],
    importers: new Map(),
    inImporters: false,
    block: [],
    seen: false,
    document: 0,
  };
  for (const line of text.split('\n')) {
    if (!takeLine(scan, line)) return undefined;
  }
  if (!closeBlock(scan) || !scan.seen) return undefined;
  return { outside: scan.outside.join('\n'), importers: scan.importers };
}

export function onlyWorkspaceLinksMoved(base: string, head: string): boolean {
  const before = parseLock(base);
  const after = parseLock(head);
  if (before === undefined || after === undefined) return false;
  if (before.outside !== after.outside) return false;
  return [...after.importers].every(([name, importer]) => {
    const old = before.importers.get(name);
    return old === undefined || old.externals === importer.externals;
  });
}
