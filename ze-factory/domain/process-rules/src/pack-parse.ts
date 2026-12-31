import { docCodesOf } from './doc-codes.ts';

export interface DocBlock {
  readonly tag: string;
  readonly lines: readonly string[];
}
export interface ParsedDoc {
  readonly title: string;
  readonly blocks: readonly DocBlock[];
}

export const PROSE = 'prose';
export const LINK_TAGS: readonly string[] = Object.freeze(['steps', 'switch', 'then']);
const CONTRACT = 'contract';
const HIDDEN_TAGS: readonly string[] = Object.freeze(['knowledge', 'setup', CONTRACT]);
const RULE_FIELDS: readonly string[] = Object.freeze([
  'invariants',
  'on-failure',
  'done-when',
  'judgment',
]);
const MARKER_TITLE = 'by the newest marker';

export function parseDoc(text: string): ParsedDoc {
  const blocks: { tag: string; lines: string[] }[] = [];
  let title = '';
  let current = { tag: PROSE, lines: new Array<string>() };
  const flush = (): void => {
    if (current.lines.some((line) => line.trim() !== '')) blocks.push(current);
  };
  for (const line of text.split(/\r?\n/u)) {
    const tag = /^<(\/?)([a-z-]+)>$/u.exec(line);
    if (tag !== null) {
      flush();
      current = { tag: tag[1] === '/' ? PROSE : (tag[2] ?? PROSE), lines: [] };
    } else if (title === '' && line.startsWith('# ')) {
      title = line.slice(2).trim();
    } else {
      current.lines.push(line);
    }
  }
  flush();
  return { title, blocks };
}

export function shownBlocksOf(doc: ParsedDoc): readonly DocBlock[] {
  return doc.blocks.filter((block) => !HIDDEN_TAGS.includes(block.tag));
}

export function rulesOfContract(doc: ParsedDoc): readonly string[] {
  let kept = false;
  return doc.blocks
    .filter((block) => block.tag === CONTRACT)
    .flatMap((block) => block.lines)
    .filter((line) => {
      const field = /^- ([a-z-]+):/u.exec(line)?.[1];
      if (field !== undefined) kept = RULE_FIELDS.includes(field);
      return kept && line.trim() !== '';
    });
}

export function pathsIn(lines: readonly string[], folder: string): readonly string[] {
  const found = lines.flatMap((line) =>
    [...line.matchAll(/`([a-z0-9][\w./-]*\.md)`/gu)].map((match) => match[1] ?? ''),
  );
  return [...new Set(found.filter((path) => path.startsWith(`${folder}/`)))];
}

export function knowledgeOfDoc(doc: ParsedDoc, folder: string): readonly string[] {
  return doc.blocks
    .filter((block) => block.tag === 'knowledge')
    .flatMap((block) => pathsIn(block.lines, folder));
}

export function codeFileOf(folder: string, file: string): string {
  return `${folder}/common-knowledge/${file.replaceAll('.', '/')}.md`;
}

export function factFilesOf(text: string, folder: string): readonly string[] {
  const files = docCodesOf(text)
    .filter((code) => code.tag === 'fact')
    .map((code) => codeFileOf(folder, code.file));
  return [...new Set(files)];
}

export function entryOfKey(text: string, key: string): string | undefined {
  const start = `- \`${key}\`: `;
  return text
    .split(/\r?\n/u)
    .find((line) => line.startsWith(start))
    ?.slice(start.length);
}

export function sectionOf(text: string, heading: string): readonly string[] {
  const lines = text.split(/\r?\n/u);
  const at = lines.indexOf(`## ${heading}`);
  if (at === -1) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).filter((line) => line.trim() !== '');
}

export function routesByMarker(doc: ParsedDoc): boolean {
  return doc.title.endsWith(MARKER_TITLE);
}
