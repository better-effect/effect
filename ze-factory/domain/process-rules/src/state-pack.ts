import type { WorkState } from '@better-effect/zf-model';
import { codeText, docCodesOf, MARKERS_CODE_FILE, resolveCodes, spanOf } from './doc-codes.ts';
import type { DocCode } from './doc-codes.ts';
import {
  codeFileOf,
  entryOfKey,
  knowledgeOfDoc,
  LINK_TAGS,
  parseDoc,
  pathsIn,
  PROSE,
  routesByMarker,
  rulesOfContract,
  sectionOf,
  shownBlocksOf,
} from './pack-parse.ts';
import type { DocBlock, ParsedDoc } from './pack-parse.ts';
import { chooseSwitch } from './pack-switch.ts';
import { byteLength, packBytes } from './pack-text.ts';
import type { PackPointer, PackSection, StatePack } from './pack-text.ts';

export const PACK_LIMIT = 26_000;
export const RARE_LIMIT = 18_000;
export const ORDER_DOC = 'common-knowledge/team-tools/work-order.md';
const BLOCKED_HEADING = 'The blocked cases';
const EFFECTS_HEADING = 'The effects';
const PLACEHOLDER_START = '- A body file can name an issue';
const SPAN_FILES: readonly string[] = Object.freeze([MARKERS_CODE_FILE, 'tracker.labels']);
const ORDERED_EFFECTS: readonly string[] = Object.freeze([
  'comment',
  'swap-state-label',
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
  'push',
]);
const REPLACED: readonly string[] = Object.freeze([
  ORDER_DOC,
  'common-knowledge/tracker/markers.md',
  'common-knowledge/limits.md',
  'common-knowledge/codes.md',
]);

export interface PackInput {
  readonly folder: string;
  readonly docs: ReadonlyMap<string, string>;
  readonly entry: string;
  readonly state: WorkState;
  readonly marker: string | undefined;
  readonly effects: readonly string[];
}
export type PackResult =
  | { readonly kind: 'pack'; readonly pack: StatePack }
  | { readonly kind: 'problem'; readonly problems: readonly string[] };

interface Found extends PackSection {
  readonly rules: readonly string[];
}

interface Walk {
  readonly input: PackInput;
  readonly seen: Set<string>;
  readonly rare: string[];
  readonly found: Found[];
  readonly values: Map<string, string>;
  readonly knowledge: Set<string>;
  readonly ends: Set<string>;
  readonly sources: Set<string>;
  readonly problems: Set<string>;
}

export const RULES_LABEL = 'Rules of this step:';

const LABELS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['when', 'When:'] as const),
  Object.freeze(['do', 'Do:'] as const),
  Object.freeze(['do-not', 'Do not:'] as const),
  Object.freeze(['steps', 'Steps, in order:'] as const),
  Object.freeze(['switch', 'Take the first line that is true:'] as const),
  Object.freeze(['then', 'Then:'] as const),
]);

export function leftOutNote(path: string): string {
  return `(Rules left out: \`${path}\`. Open that file and read its block \`<contract>\`.)`;
}

export function actionNote(code: DocCode): string {
  return ` (\`${code.file}:${code.key}\` is a command of the director. Read its report in \`inputs/\`, or ask with a request.)`;
}

function valueOf(walk: Walk, code: DocCode): string | undefined {
  const { folder, docs } = walk.input;
  if (code.tag === 'action') return `\`${code.file}:${code.key}\``;
  const file = codeFileOf(folder, code.file);
  const entry = entryOfKey(docs.get(file) ?? '', code.key);
  if (entry === undefined) {
    walk.problems.add(`${codeText(code)}: ${file} has no such key`);
    return undefined;
  }
  walk.sources.add(file);
  if (SPAN_FILES.includes(code.file)) return spanOf(entry) ?? entry;
  walk.values.set(code.key, entry);
  return `\`${code.key}\``;
}

function resolvedLine(walk: Walk, line: string): string {
  const [action] = docCodesOf(line).filter((code) => code.tag === 'action');
  const text = resolveCodes(line, (code) => valueOf(walk, code));
  return action === undefined ? text : `${text}${actionNote(action)}`;
}

function endsRun(input: PackInput, path: string): boolean {
  const name = path.slice(input.folder.length + 1);
  if (
    /^routes\/(?:by-state|in-(?:plan|plan-review|red|green|code-review|merge))\.md$/u.test(name)
  ) {
    return path !== input.entry;
  }
  return name.startsWith('responsibilities/merge/') && input.state !== 'merge';
}

function followable(input: PackInput, path: string): boolean {
  const name = path.slice(input.folder.length + 1);
  return (
    /(?:^|\/)(?:routes|steps|responsibilities|tasks)\//u.test(name) &&
    !/^(?:responsibilities\/work|tasks\/work-a-)/u.test(name)
  );
}

interface ShownBlock {
  readonly lines: readonly string[];
  readonly links: readonly string[];
  readonly rare: readonly string[];
}

function linksOf(input: PackInput, block: DocBlock): Omit<ShownBlock, 'lines'> {
  if (!LINK_TAGS.includes(block.tag)) return { links: [], rare: [] };
  const main = block.lines.filter((line) => line.startsWith('- Otherwise'));
  if (block.tag !== 'switch' || main.length === 0) {
    return { links: pathsIn(block.lines, input.folder), rare: [] };
  }
  return { links: pathsIn(main, input.folder), rare: pathsIn(block.lines, input.folder) };
}

function shownBlock(walk: Walk, doc: ParsedDoc, block: DocBlock, path: string): ShownBlock {
  const { folder, marker } = walk.input;
  const plain = block.lines.filter((line) => line.trim() !== '');
  if (block.tag !== 'switch' || !routesByMarker(doc)) {
    return { lines: plain, ...linksOf(walk.input, block) };
  }
  const choice = chooseSwitch(plain, marker);
  const left =
    choice.left === 0
      ? []
      : [
          `(Lines for another newest marker left out: ${String(choice.left)}. They are in \`${path}\`.)`,
        ];
  return { lines: [...choice.shown, ...left], links: pathsIn(choice.followed, folder), rare: [] };
}

function labelOf(block: DocBlock): readonly string[] {
  return block.tag === PROSE
    ? []
    : [LABELS.find(([tag]) => tag === block.tag)?.[1] ?? `${block.tag}:`];
}

function visit(walk: Walk, path: string): void {
  const { input, seen } = walk;
  if (seen.has(path)) return;
  seen.add(path);
  const text = input.docs.get(path);
  if (text === undefined) {
    walk.problems.add(`${path}: the file is missing`);
    return;
  }
  walk.sources.add(path);
  const doc = parseDoc(text);
  const blocks = shownBlocksOf(doc).map((block) => ({
    label: labelOf(block),
    ...shownBlock(walk, doc, block, path),
  }));
  walk.found.push({
    path,
    lines: blocks.flatMap((block) => [
      ...block.label,
      ...block.lines.map((line) => resolvedLine(walk, line)),
    ]),
    rules: rulesOfContract(doc).map((line) => resolvedLine(walk, line)),
  });
  for (const known of knowledgeOfDoc(doc, input.folder)) walk.knowledge.add(known);
  walk.rare.push(...blocks.flatMap((block) => block.rare));
  for (const link of blocks.flatMap((block) => block.links)) follow(walk, link);
}

function follow(walk: Walk, link: string): void {
  if (endsRun(walk.input, link)) walk.ends.add(link);
  else if (followable(walk.input, link)) visit(walk, link);
}

function pointerOf(input: PackInput, path: string): PackPointer | undefined {
  const text = input.docs.get(path);
  return text === undefined ? undefined : { path, bytes: byteLength(text) };
}

function namesAllowed(line: string, effects: readonly string[]): boolean {
  const head = line.slice(0, Math.max(line.indexOf(':'), 0));
  const kinds = [...head.matchAll(/`([a-z-]+)`/gu)].map((match) => match[1] ?? '');
  return kinds.some((kind) => effects.includes(kind) && !ORDERED_EFFECTS.includes(kind));
}

function orderRows(walk: Walk): readonly string[] {
  const { folder, docs, effects } = walk.input;
  const path = `${folder}/${ORDER_DOC}`;
  const text = docs.get(path);
  if (text === undefined) {
    walk.problems.add(`${path}: the file is missing`);
    return [];
  }
  walk.sources.add(path);
  const kinds = sectionOf(text, EFFECTS_HEADING).filter(
    (line) =>
      namesAllowed(line, effects) ||
      (line.startsWith(PLACEHOLDER_START) && effects.includes('file-issue')),
  );
  return [...sectionOf(text, BLOCKED_HEADING), ...kinds].map((line) => resolvedLine(walk, line));
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;
const FNV_HEX = 16;

/* The digest only tells that a source file changed, so it is a plain FNV-1a hash of 64 bits and
   no secret. It uses no builtin of Node, because the factory board bundles this package for the
   browser. */
function digestOf(text: string): string {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(text)) {
    hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & FNV_MASK;
  }
  return hash.toString(FNV_HEX).padStart(FNV_HEX, '0');
}

function unread(walk: Walk, sections: readonly PackSection[]): readonly PackPointer[] {
  const { input } = walk;
  const shown = sections.map((section) => section.path);
  const replaced = REPLACED.map((name) => `${input.folder}/${name}`);
  return [...walk.knowledge]
    .filter((path) => !shown.includes(path) && !replaced.includes(path))
    .flatMap((path) => pointerOf(input, path) ?? []);
}

function withRules(found: Found, copied: boolean): PackSection {
  const { path, lines, rules } = found;
  if (rules.length === 0) return { path, lines };
  const tail = copied ? [RULES_LABEL, ...rules] : [leftOutNote(path)];
  return { path, lines: [...lines, ...tail] };
}

export function statePackOf(input: PackInput, limit: number = PACK_LIMIT): PackResult {
  const walk: Walk = {
    input,
    seen: new Set(),
    rare: [],
    found: [],
    values: new Map(),
    knowledge: new Set(),
    ends: new Set(),
    sources: new Set(),
    problems: new Set(),
  };
  visit(walk, input.entry);
  const main = walk.found.length;
  for (const path of walk.rare) follow(walk, path);
  const rows = orderRows(walk);
  if (walk.problems.size > 0) return { kind: 'problem', problems: [...walk.problems] };
  const knowledge = unread(walk, walk.found);
  const values = [...walk.values].map(
    ([key, text]) =>
      `- \`${key}\`: ${resolveCodes(text, (code) => `\`${code.file}:${code.key}\``)}`,
  );
  const packed = (count: number, copied: ReadonlySet<string> = new Set()): StatePack => {
    const cut = walk.found.slice(count).map((section) => section.path);
    return {
      sections: walk.found.slice(0, count).map((found) => withRules(found, copied.has(found.path))),
      values,
      rows,
      knowledge,
      later: cut.flatMap((path) => pointerOf(input, path) ?? []),
      ends: [...walk.ends],
      sources: [...walk.sources]
        .filter((path) => !cut.includes(path))
        .map((path) => ({ path, digest: digestOf(input.docs.get(path) ?? '') })),
    };
  };
  let count = walk.found.length;
  const fits = (): boolean =>
    packBytes(packed(count)) <= (count > main ? Math.min(limit, RARE_LIMIT) : limit);
  while (count > 0 && !fits()) count -= 1;
  const copied = new Set<string>();
  for (const { path } of walk.found.slice(0, count)) {
    const more = new Set([...copied, path]);
    if (packBytes(packed(count, more)) <= limit) copied.add(path);
  }
  return { kind: 'pack', pack: packed(count, copied) };
}
