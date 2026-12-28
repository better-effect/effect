import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { Gate } from './gate-run.ts';
import type { FailedCase, SpecFailure } from './gate-spec-parse.ts';

export type RedCase = 'red' | 'load-error' | 'old-case';

export interface RedRead {
  readonly red: readonly SpecFailure[];
  readonly loadErrors: readonly string[];
  readonly loadStubs: readonly string[];
  readonly oldCases: readonly string[];
  readonly oldValues: readonly string[];
  readonly oldFaults: readonly string[];
  readonly fault: string | undefined;
}

const TEST_ID: Readonly<RegExp> = Object.freeze(/\[([A-Z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+)\]/u);
const STUB_ERROR = 'NotImplemented';
const STUB_HELPER = 'not-implemented.ts';
const SEPARATOR = ' > ';

export function caseKeyOf(title: string): string {
  const id = TEST_ID.exec(title)?.[1];
  if (id !== undefined) return `[${id}]`;
  const parts = title.split(SEPARATOR);
  return (parts.at(-1) ?? title).trim();
}

const ASSERTION_ERROR = 'AssertionError';

export function redCaseOf(
  failed: FailedCase,
  main: string,
  at: { readonly spec: SpecFailure; readonly place: Place },
): RedCase {
  if (failed.title === undefined) {
    return stubCase(failed, at.spec, at.place) ? 'red' : 'load-error';
  }
  return onMain(main, caseKeyOf(failed.title)) ? 'old-case' : 'red';
}

const QUOTES: readonly string[] = Object.freeze(["'", '"', '`']);

export function onMain(main: string, key: string): boolean {
  if (main.includes(key)) return true;
  if (key.startsWith('[')) return false;
  return QUOTES.some((quote) => main.includes(key.replaceAll(quote, `\\${quote}`)));
}

export function valueCase(failed: FailedCase): boolean {
  return failed.types.length > 0 && failed.types.every((type) => type === ASSERTION_ERROR);
}

function firstLine(failed: FailedCase): string {
  const [line = 'no message'] = (failed.messages[0] ?? '').split('\n');
  return line.slice(0, 200);
}

function touchedFile(file: string, spec: SpecFailure, place: Place): boolean {
  if (path.isAbsolute(file)) return place.touched.has(path.relative(place.root, file));
  const beside = spec.folder === undefined ? undefined : path.relative(place.root, spec.folder);
  return (
    place.touched.has(file) ||
    (beside !== undefined && place.touched.has(path.join(beside, file).split(path.sep).join('/')))
  );
}

export interface Place {
  readonly root: string;
  readonly touched: ReadonlySet<string>;
}

export function stubCase(failed: FailedCase, spec: SpecFailure, place: Place): boolean {
  if (failed.types.length === 0 || !failed.types.every((type) => type === STUB_ERROR)) return false;
  const frames = failed.files.filter(
    (file) => file !== spec.path && path.basename(file) !== STUB_HELPER,
  );
  return frames.length === 0 || frames.some((file) => touchedFile(file, spec, place));
}

export function stubFromTouched(spec: SpecFailure, place: Place): boolean {
  return spec.cases.length > 0 && spec.cases.every((failed) => stubCase(failed, spec, place));
}

export function mainTextOf(g: Gate, spec: SpecFailure): Op<string | undefined> {
  return op('gate-main-spec')(async (ctx) => {
    if (spec.repoPath === undefined) return '';
    const text = await ctx.use(attempt(g.d.git.showFile('origin/main', spec.repoPath)));
    return text.kind === 'failed' ? undefined : (text.value ?? '');
  });
}

export function oldCaseFault(key: string, repoPath: string, failed: FailedCase): string {
  const type = failed.types.length === 0 ? 'an error with no type' : failed.types.join(', ');
  return `The existing case ${key} of ${repoPath} fails with ${type}, which is no stub and no assertion. An old case may fail at RED on a stub of the plan, or on a value that a stub gives, and only then. Fix the change that breaks it.`;
}

export type Verdict =
  | { readonly kind: 'red' }
  | { readonly kind: 'load-stub' }
  | { readonly kind: 'load-error'; readonly text: string }
  | { readonly kind: 'old-stub'; readonly key: string }
  | { readonly kind: 'old-value'; readonly key: string }
  | { readonly kind: 'old-fault'; readonly text: string };

function oldVerdict(failed: FailedCase, key: string, spec: SpecFailure, place: Place): Verdict {
  if (stubCase(failed, spec, place)) return { kind: 'old-stub', key };
  if (valueCase(failed)) return { kind: 'old-value', key };
  return { kind: 'old-fault', text: oldCaseFault(key, spec.repoPath ?? spec.path, failed) };
}

export function caseVerdictOf(
  failed: FailedCase,
  main: string,
  spec: SpecFailure,
  place: Place,
): Verdict {
  const kind = redCaseOf(failed, main, { spec, place });
  if (kind === 'red') return failed.title === undefined ? { kind: 'load-stub' } : { kind: 'red' };
  if (kind === 'load-error') {
    const text = `The RED spec ${spec.repoPath ?? spec.path} does not load: ${firstLine(failed)}. A compile error or a broken import is no RED failure.`;
    return { kind: 'load-error', text };
  }
  return oldVerdict(failed, caseKeyOf(failed.title ?? ''), spec, place);
}

function judged(spec: SpecFailure, main: string, place: Place): RedRead {
  const verdicts = spec.cases.map((failed) => caseVerdictOf(failed, main, spec, place));
  const keys = (kind: 'old-stub' | 'old-value'): string[] =>
    verdicts.flatMap((one) => (one.kind === kind ? [one.key] : []));
  const texts = (kind: 'load-error' | 'old-fault'): string[] =>
    verdicts.flatMap((one) => (one.kind === kind ? [one.text] : []));
  const red =
    spec.cases.length === 0 ||
    verdicts.some((one) => ['red', 'load-stub', 'old-stub'].includes(one.kind));
  const stubbed = verdicts.some((one) => one.kind === 'load-stub');
  return {
    red: red ? [spec] : [],
    loadErrors: texts('load-error'),
    loadStubs: stubbed ? [spec.repoPath ?? spec.path] : [],
    oldCases: keys('old-stub'),
    oldValues: keys('old-value'),
    oldFaults: texts('old-fault'),
    fault: undefined,
  };
}

export function redRead(g: Gate, specs: readonly SpecFailure[], place: Place): Op<RedRead> {
  return op('gate-red-read')(async (ctx) => {
    const reads: RedRead[] = [];
    for (const spec of specs) {
      const main = await ctx.use(mainTextOf(g, spec));
      if (main === undefined) {
        const why = `the spec ${spec.repoPath ?? spec.path} cannot be read on origin/main`;
        return { ...joinReads(reads), fault: why };
      }
      reads.push(judged(spec, main, place));
    }
    return joinReads(reads);
  });
}

function joinReads(reads: readonly RedRead[]): RedRead {
  return {
    red: reads.flatMap((one) => one.red),
    loadErrors: reads.flatMap((one) => one.loadErrors),
    loadStubs: reads.flatMap((one) => one.loadStubs),
    oldCases: reads.flatMap((one) => one.oldCases),
    oldValues: reads.flatMap((one) => one.oldValues),
    oldFaults: reads.flatMap((one) => one.oldFaults),
    fault: undefined,
  };
}
