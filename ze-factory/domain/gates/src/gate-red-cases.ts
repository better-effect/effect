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
  readonly oldCases: readonly string[];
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

export function redCaseOf(failed: FailedCase, main: string): RedCase {
  if (failed.title === undefined) return 'load-error';
  return main.includes(caseKeyOf(failed.title)) ? 'old-case' : 'red';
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

interface Place {
  readonly root: string;
  readonly touched: ReadonlySet<string>;
}

function stubCase(failed: FailedCase, spec: SpecFailure, place: Place): boolean {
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

function judged(spec: SpecFailure, main: string): RedRead {
  const loadErrors: string[] = [];
  const oldCases: string[] = [];
  let red = spec.cases.length === 0;
  for (const failed of spec.cases) {
    const kind = redCaseOf(failed, main);
    if (kind === 'red') red = true;
    if (kind === 'load-error') {
      loadErrors.push(
        `The RED spec ${spec.repoPath ?? spec.path} does not load: ${firstLine(failed)}. A compile error or a broken import is no RED failure.`,
      );
    }
    if (kind === 'old-case' && failed.title !== undefined) oldCases.push(caseKeyOf(failed.title));
  }
  return { red: red ? [spec] : [], loadErrors, oldCases, fault: undefined };
}

export function redRead(g: Gate, specs: readonly SpecFailure[]): Op<RedRead> {
  return op('gate-red-read')(async (ctx) => {
    const red: SpecFailure[] = [];
    const loadErrors: string[] = [];
    const oldCases: string[] = [];
    for (const spec of specs) {
      const main = await ctx.use(mainTextOf(g, spec));
      if (main === undefined) {
        const why = `the spec ${spec.repoPath ?? spec.path} cannot be read on origin/main`;
        return { red, loadErrors, oldCases, fault: why };
      }
      const one = judged(spec, main);
      red.push(...one.red);
      loadErrors.push(...one.loadErrors);
      oldCases.push(...one.oldCases);
    }
    return { red, loadErrors, oldCases, fault: undefined };
  });
}
