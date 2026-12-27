import { parsePlan } from '@better-effect/tools-plan-readers';
import type { Plan } from '@better-effect/tools-plan-readers';
import { unfenced, wordsInCode } from './measures.ts';

export interface PointFacts {
  readonly generated: ReadonlySet<string>;
  readonly issue: number | undefined;
  readonly allowed: readonly string[] | undefined;
  readonly locked: ReadonlySet<string>;
  readonly ownPackages: ReadonlySet<string>;
}

interface Block {
  readonly paths: readonly string[];
  readonly lines: readonly string[];
}

const BLOCK_HEADING: Readonly<RegExp> = Object.freeze(/^#{3,6}\s/);
const ANY_HEADING: Readonly<RegExp> = Object.freeze(/^#{1,6}\s/);
const WHO_RED: Readonly<RegExp> = Object.freeze(/\b[Ww]ho\b\W+(?:the\s+)?RED\b/);
const RED_LIST: Readonly<RegExp> = Object.freeze(/<!--\s*red-files\b([\s\S]*?)-->/);
const RED_SCOPE: readonly Readonly<RegExp>[] = Object.freeze([
  /(?:^|\/)(?:fixtures|fixture|__snapshots__|test|lint-fixtures)\//,
  /\.spec\.ts$/,
  /^(?:[^/]+\/){2,3}src\/.+\.ts$/,
  /^[^/]+\/scripts\/[^/]+\.ts$/,
  /^\.changeset\/[^/]+\.md$/,
]);
const GUARDED_FOLDER = '.github/';
const ISSUE_LINE: Readonly<RegExp> = Object.freeze(/^# #(\d+)\b/);
const LOCK_KEY: Readonly<RegExp> = Object.freeze(/^ {2}'?((?:@[^@/\s]+\/)?[^@\s':]+)@([^\s:'(]+)/);
const PACKAGE: Readonly<RegExp> = Object.freeze(
  /^((?:@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*)@([~^]?)(\d+(?:\.\d+)*(?:-[\w.]+)?)$/,
);
const EXACT: Readonly<RegExp> = Object.freeze(/^\d+\.\d+\.\d+/);
const RUNTIMES: readonly string[] = Object.freeze(['node', 'npm', 'pnpm']);
const SECTIONS: readonly string[] = Object.freeze([
  'Readers',
  'Hostile input',
  'Unconverted files',
]);

function blocksOf(text: string, tracked: ReadonlySet<string>): readonly Block[] {
  const blocks: { paths: readonly string[]; lines: string[] }[] = [];
  let open = false;
  for (const line of unfenced(text)) {
    if (BLOCK_HEADING.test(line)) {
      const { listed } = parsePlan(`## How\n${line}`, tracked);
      if (listed.length > 0) blocks.push({ paths: listed, lines: [] });
      open = listed.length > 0 || open;
    } else if (ANY_HEADING.test(line)) open = false;
    else if (open) blocks.at(-1)?.lines.push(line);
  }
  return blocks;
}

export function redFilesOf(text: string, plan: Plan): readonly string[] {
  const listed = new Set(plan.listed);
  const red = blocksOf(text, listed)
    .filter(({ lines }) => lines.some((line) => WHO_RED.test(line)))
    .flatMap(({ paths }) => paths);
  return [...new Set(red)].filter((file) => listed.has(file));
}

function namedForRed(text: string): ReadonlySet<string> {
  const block = RED_LIST.exec(text)?.[1] ?? '';
  return new Set(block.split(/\r?\n/).map((line) => line.replace(/^\s*[-*]\s+/, '').trim()));
}

function redScopeLines(text: string, plan: Plan, facts: PointFacts): readonly string[] {
  const named = namedForRed(text);
  return redFilesOf(text, plan)
    .filter((file) => !named.has(file) && !facts.generated.has(file))
    .filter((file) => !RED_SCOPE.some((pattern) => pattern.test(file)))
    .map((file) => `${file} is a RED file outside the RED scope: the red-files block must name it`);
}

function guardedLines(plan: Plan, facts: PointFacts): readonly string[] {
  const { allowed, issue } = facts;
  if (allowed === undefined || issue === undefined) return [];
  return plan.listed
    .filter((file) => file.startsWith(GUARDED_FOLDER) && !allowed.includes(file))
    .map(
      (file) =>
        `the runner commits no change of ${file} for #${String(issue)}: commitAllow has no entry, and only the owner adds one`,
    );
}

function lockKeyOf(word: string): readonly string[] {
  const [, name = '', range = '', version = ''] = PACKAGE.exec(word) ?? [];
  if (name === '' || RUNTIMES.includes(name)) return [];
  return [range === '' && EXACT.test(version) ? `${name}@${version}` : name];
}

function packageLines(text: string, { locked, ownPackages }: PointFacts): readonly string[] {
  if (locked.size === 0) return [];
  return unfenced(text)
    .flatMap((line) => wordsInCode(line))
    .filter((word) => !ownPackages.has(word.replace(/(?<=.)@.*$/, '')))
    .flatMap((word) => lockKeyOf(word))
    .filter((key) => !locked.has(key))
    .map(
      (key) => `pnpm-lock.yaml on main has no ${key}: the runner refuses a new external dependency`,
    );
}

function sectionLines(text: string, plan: Plan): readonly string[] {
  if (plan.listed.length === 0) return [];
  const lines = unfenced(text);
  const missing = SECTIONS.filter((name) => {
    const form = new RegExp(`^\\W*(?:\\d+\\W+)?${name}\\b`, 'i');
    return !lines.some((line) => form.test(line));
  });
  return missing.length === 0
    ? []
    : [
        `no line for ${missing.join(', ')}: write the section, or its name and \`none\` with the reason`,
      ];
}

export function issueOf(text: string): number | undefined {
  const found = ISSUE_LINE.exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
}

export function lockedPackages(lock: string): ReadonlySet<string> {
  return new Set(
    lock.split('\n').flatMap((line) => {
      const [, name, version] = LOCK_KEY.exec(line) ?? [];
      return name === undefined || version === undefined ? [] : [name, `${name}@${version}`];
    }),
  );
}

export function pointLines(text: string, plan: Plan, facts: PointFacts): readonly string[] {
  return [
    ...new Set([
      ...redScopeLines(text, plan, facts),
      ...guardedLines(plan, facts),
      ...packageLines(text, facts),
      ...sectionLines(text, plan),
    ]),
  ];
}
