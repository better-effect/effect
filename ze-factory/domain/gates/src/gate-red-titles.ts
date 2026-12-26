import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { GateFinding } from '@better-effect/zf-model';
import { toolFault } from './gate-fault.ts';
import { findingOf } from './gate-findings.ts';
import type { Failed } from './gate-red-proof.ts';
import { runOf } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';
import { pathMatcherOf } from './path-patterns.ts';

const TITLE_LIMIT = 1500;
const TITLE_SHOWN = 120;
const BEFORE = 200;
const CASE: Readonly<RegExp> = Object.freeze(
  /\(\s*(?<quote>['"`])(?<title>(?:\\[\s\S]|(?!\k<quote>)[^\\])*?)\k<quote>\s*,\s*(?:async\b|\(|\{|[A-Za-z_$][\w$]*\s*(?:=>|[,)(]))/u,
);
const CASE_ID: Readonly<RegExp> = Object.freeze(/\[([A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+)\]/u);
const NO_RUN: Readonly<RegExp> = Object.freeze(/\.(?:skip|todo|skipIf|runIf)\b[^\n]*$/u);
const NO_RUN_SUITE: Readonly<RegExp> = Object.freeze(/\bdescribe\.(?:skip|todo|skipIf|runIf)\b/u);
const DYNAMIC: Readonly<RegExp> = Object.freeze(/\$\{|\$[a-z]|%[a-z]/u);
const LEADING_TAGS: Readonly<RegExp> = Object.freeze(/^(?:\[[^\]\n]+\]\s*)+/u);
const LEDGER: Readonly<RegExp> = Object.freeze(/^(?:B|DL)-/u);
const NUMBERED: Readonly<RegExp> = Object.freeze(/^(.+)-(\d+)$/u);
const REGRESSION = '[regression]';
const HEAD = 'HEAD';
const MAIN = 'origin/main';
const SPECS = '*.spec.ts';

export interface CaseTitle {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly runs: boolean;
}

export function casesOf(text: string): readonly CaseTitle[] {
  const suiteRuns = !NO_RUN_SUITE.test(text);
  return [...text.matchAll(new RegExp(CASE, 'gu'))].flatMap((match): readonly CaseTitle[] => {
    const raw = match.groups?.['title'] ?? '';
    const id = raw.length > TITLE_LIMIT ? undefined : CASE_ID.exec(raw)?.[1];
    if (id === undefined) return [];
    const before = text.slice(Math.max(0, match.index - BEFORE), match.index);
    const title = raw.replaceAll(/\\([\s\S])/gu, '$1');
    const runs = suiteRuns && !NO_RUN.test(before);
    return [{ id, title, body: raw.replace(LEADING_TAGS, ''), runs }];
  });
}

export function retitled(found: Pick<CaseTitle, 'id' | 'title'>): string {
  const tag = `[${found.id}]`;
  const at = found.title.indexOf(tag) + tag.length;
  return `${found.title.slice(0, at)} ${REGRESSION}${found.title.slice(at)}`.slice(0, TITLE_SHOWN);
}

interface SpecCases {
  readonly file: string;
  readonly cases: readonly CaseTitle[];
}

interface Sides {
  readonly head: readonly SpecCases[];
  readonly main: readonly SpecCases[];
  readonly mainTexts: readonly string[];
}

function failedIn(found: CaseTitle, titles: readonly string[]): boolean {
  if (titles.some((title) => title.includes(found.title))) return true;
  return DYNAMIC.test(found.title) && titles.some((title) => title.includes(`[${found.id}]`));
}

function tagFinding(
  found: CaseTitle,
  file: string,
  titles: readonly string[],
): GateFinding | undefined {
  const failed = failedIn(found, titles);
  const tagged = found.title.includes(REGRESSION);
  const shown = found.title.slice(0, TITLE_SHOWN);
  if (failed && tagged) {
    return findingOf(
      `The case [${found.id}] of ${file} fails on the stubs and has ${REGRESSION} in its title: ${shown}. Remove the tag.`,
    );
  }
  if (failed || tagged) return undefined;
  return findingOf(
    `The case [${found.id}] of ${file} passes before the implementation, so its title needs ${REGRESSION}. Write the title as: ${retitled(found)}`,
  );
}

export function tagFindings(
  added: readonly SpecCases[],
  failures: readonly Failed[],
): readonly GateFinding[] {
  return added.flatMap(({ file, cases }) => {
    const own = failures.filter(([, spec]) => spec === file).map(([failure]) => failure.title);
    if (own.includes(undefined)) return [];
    const titles = own.filter((title) => title !== undefined);
    return cases.filter((one) => one.runs).flatMap((one) => tagFinding(one, file, titles) ?? []);
  });
}

function countOf(side: readonly SpecCases[], id: string): number {
  return side.flatMap(({ cases }) => cases.filter((one) => one.id === id)).length;
}

function nextOf(sides: Sides, id: string): string {
  const [, prefix = id, digits = ''] = NUMBERED.exec(id) ?? [];
  const numbers = [...sides.head, ...sides.main].flatMap(({ cases }) =>
    cases.flatMap((one) => {
      const found = NUMBERED.exec(one.id);
      return found?.[1] === prefix ? [Number(found[2])] : [];
    }),
  );
  const next = Math.max(0, ...numbers) + 1;
  return `${prefix}-${String(next).padStart(digits.length, '0')}`;
}

export function duplicateFindings(
  added: readonly SpecCases[],
  sides: Sides,
): readonly GateFinding[] {
  const seen = new Set<string>();
  return added.flatMap(({ file, cases }) =>
    cases.flatMap(({ id, title }) => {
      const now = countOf(sides.head, id);
      if (seen.has(id) || now < 2 || now <= countOf(sides.main, id)) return [];
      seen.add(id);
      const others = sides.head.flatMap((spec) =>
        spec.cases.filter((one) => one.id === id && one.title !== title).map(() => spec.file),
      );
      const where = others[0] ?? file;
      return [
        findingOf(
          `The test id [${id}] of a new case in ${file} names one more case in ${where}. One id names one case. The next free id is [${nextOf(sides, id)}].`,
        ),
      ];
    }),
  );
}

function wordOf(id: string): string {
  const prefix = LEDGER.test(id) ? undefined : NUMBERED.exec(id)?.[1];
  return prefix === undefined ? `[${id}]` : `[${prefix}-`;
}

interface Listed {
  readonly head: readonly string[];
  readonly main: readonly string[];
}

function listedWith(g: Gate, words: readonly string[]): Op<Listed | Step> {
  return op('gate-red-titles-files')(async (ctx) => {
    const patterns = words.flatMap((word) => ['-e', word]);
    const command = ['git', 'grep', '--no-color', '-l', '-F', ...patterns, HEAD, MAIN, '--', SPECS];
    const how = { heavy: false, gate: 'red-proof' };
    const ran = await ctx.use(runOf(g, 'red-titles', command, how));
    if (ran.fault !== undefined || ran.code > 1) {
      return toolFault('red-proof', 'the spec files with the new test ids cannot be listed');
    }
    const lines = ran.stdout.split(/\r?\n/u).map((line) => line.trim());
    const under = (ref: string): readonly string[] =>
      lines.flatMap((line) => (line.startsWith(`${ref}:`) ? [line.slice(ref.length + 1)] : []));
    return { head: under(HEAD), main: under(MAIN) };
  });
}

interface SpecText {
  readonly file: string;
  readonly text: string;
}

function textsOf(
  files: readonly string[],
  read: (file: string) => Op<string | undefined, Error>,
): Op<readonly SpecText[]> {
  return op('gate-red-titles-texts')(async (ctx) => {
    const found: SpecText[] = [];
    for (const file of files) {
      const got = await ctx.use(attempt(read(file)));
      if (got.kind === 'ok' && got.value !== undefined) found.push({ file, text: got.value });
    }
    return found;
  });
}

function headText(g: Gate, file: string): Op<string | undefined, Error> {
  return g.d.readText(path.join(g.i.worktree, file));
}

function mainText(g: Gate, file: string): Op<string | undefined, Error> {
  return g.d.git.showFile(MAIN, file);
}

function changedCases(g: Gate, specs: readonly string[]): Op<readonly SpecCases[]> {
  return op('gate-red-titles-changed')(async (ctx) => {
    const found: SpecCases[] = [];
    for (const file of specs) {
      const now = await ctx.use(attempt(headText(g, file)));
      const main = await ctx.use(attempt(mainText(g, file)));
      if (now.kind !== 'ok' || main.kind !== 'ok') continue;
      const old = main.value ?? '';
      const cases = casesOf(now.value ?? '').filter((one) => !old.includes(one.body));
      if (cases.length > 0) found.push({ file, cases });
    }
    return found;
  });
}

function casedOf(list: readonly SpecText[]): readonly SpecCases[] {
  return list.map(({ file, text }) => ({ file, cases: casesOf(text) }));
}

function sidesOf(g: Gate, added: readonly SpecCases[]): Op<Sides | Step> {
  return op('gate-red-titles-sides')(async (ctx) => {
    const words = added.flatMap(({ cases }) => cases.map((one) => wordOf(one.id)));
    const listed = await ctx.use(listedWith(g, [...new Set(words)]));
    if ('kind' in listed) return listed;
    const head = await ctx.use(textsOf(listed.head, (file) => headText(g, file)));
    const main = await ctx.use(textsOf(listed.main, (file) => mainText(g, file)));
    return { head: casedOf(head), main: casedOf(main), mainTexts: main.map(({ text }) => text) };
  });
}

interface TitleInput {
  readonly specs: readonly string[];
  readonly failures: readonly Failed[] | undefined;
  readonly sharedIds: readonly string[];
}

export function titleFindings(g: Gate, input: TitleInput): Op<readonly GateFinding[] | Step> {
  return op('gate-red-titles')(async (ctx) => {
    const changed = await ctx.use(changedCases(g, input.specs));
    if (changed.length === 0) return [];
    const sides = await ctx.use(sidesOf(g, changed));
    if ('kind' in sides) return sides;
    const fresh = changed.map(({ file, cases }) => ({
      file,
      cases: cases.filter((one) => !sides.mainTexts.some((text) => text.includes(one.body))),
    }));
    const shared = pathMatcherOf(input.sharedIds);
    const counted = changed.map(({ file, cases }) => ({
      file,
      cases: shared(file) ? [] : cases.filter((one) => !LEDGER.test(one.id)),
    }));
    const tags = input.failures === undefined ? [] : tagFindings(fresh, input.failures);
    return [...tags, ...duplicateFindings(counted, sides)];
  });
}
