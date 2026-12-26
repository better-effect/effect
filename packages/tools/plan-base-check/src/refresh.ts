import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import { changedLine, changesOf } from './changes.ts';
import type { Change, Changes } from './changes.ts';
import { shiftOf } from './drift.ts';
import { BASE_LINE, anchorsOf, readBase } from './plan.ts';
import { planLinesOf } from './plan-lines.ts';
import type { PlanLine } from './plan-lines.ts';
import { NOTE_START, OLD_BASE, referencesOf, rewritten } from './references.ts';
import type { Reference, References } from './references.ts';
import {
  changedPaths,
  changingPullRequest,
  hasMain,
  isCommit,
  isOnMain,
  mainSha,
  trackedOnMain,
} from './repository.ts';

export interface Proof {
  readonly patch: string;
  readonly applies: boolean;
}

export interface RefreshAsk {
  readonly cwd: string;
  readonly text: string;
  readonly proof: Proof | undefined;
}

interface Span {
  readonly base: string;
  readonly main: string;
}

export type Refresh =
  | ({ readonly case: 'none' } & Span)
  | ({
      readonly case: 'mechanical';
      readonly notes: readonly string[];
      readonly body: string;
    } & Span)
  | ({
      readonly case: 'real';
      readonly files: readonly string[];
      readonly details: readonly string[];
    } & Span)
  | { readonly case: 'unread'; readonly why: string };

const NOTE: Readonly<RegExp> = Object.freeze(
  /^The tool of the runner moved the base of this plan from ([0-9a-f]{7,40}) to ([0-9a-f]{40})\./,
);
const PATCHED: Readonly<RegExp> = Object.freeze(
  /^(?:diff --git a\/(\S+) b\/(\S+)|--- a\/(\S+)|\+\+\+ b\/(\S+))/,
);
const ATTEMPTS = 3;
const BROKEN_PROOF = 'the proof patch of the plan no longer applies';
const NAMED_LINE = 'the plan names a line of it that no tool can compare';

function patchedFiles(patch: string): ReadonlySet<string> {
  const found = patch.split('\n').flatMap((line) => PATCHED.exec(line)?.slice(1) ?? []);
  return new Set(found.filter((file) => isString(file)));
}

function brokenOf(proof: Proof | undefined, changed: readonly string[]): readonly string[] {
  if (proof === undefined || proof.applies) return [];
  const patched = patchedFiles(proof.patch);
  return changed.filter((path) => patched.has(path));
}

type Shift = (reference: Reference) => number;

function shifterOf(held: readonly Change[]): Shift {
  const hunks = new Map(held.map((change) => [change.path, change.hunks]));
  return ({ path, first }) => shiftOf(first, hunks.get(path) ?? []);
}

function measuredOn(note: string, base: string): string {
  const old = NOTE.exec(note);
  return old?.[2]?.startsWith(base) === true ? (old[1] ?? base) : base;
}

function noteOf(from: string, main: string): string {
  return `${NOTE_START} ${from} to ${main}. It wrote the \`Base:\` line and the line numbers of each file that moved. The measurements of the plan ran on ${from}, or on the commit that they name.`;
}

interface BaseLine {
  readonly line: string;
  readonly old: readonly string[];
}

function movedBase(line: string, base: string, main: string): BaseLine {
  const head = BASE_LINE.exec(line)?.[0] ?? '';
  const rest = line.slice(head.length);
  const closed = head.replace(base, main);
  if (rest.trim() === '' || rest.trim() === '**') return { line: `${closed}${rest}`, old: [] };
  const end = line.endsWith('\r') ? '\r' : '';
  return { line: `${closed}${end}`, old: [`${OLD_BASE} ${base}${rest}`] };
}

function placeOfNote(lines: readonly PlanLine[], baseAt: number): number {
  if (lines[baseAt]?.fenced !== true) return baseAt + 1;
  const after = lines.findIndex((line, at) => at > baseAt && !line.fenced);
  return after === -1 ? lines.length : after;
}

export function refreshedBody(
  text: string,
  span: Span,
  references: readonly Reference[],
  shiftOfReference: Shift,
): string {
  const { base, main } = span;
  const end = text.includes('\r\n') ? '\r' : '';
  const lines = planLinesOf(text);
  const baseAt = lines.findIndex((line) => BASE_LINE.test(line.text));
  const noteAt = lines.findIndex((line) => !line.fenced && NOTE.test(line.text));
  const note = `${noteOf(measuredOn(lines[noteAt]?.text ?? '', base), main)}${end}`;
  const moved = rewritten(text, references, (each, range) => {
    return `${each.name}:${range(shiftOfReference(each))}${each.column}`;
  });
  const { line, old } = movedBase(moved[baseAt] ?? '', base, main);
  const own = noteAt === -1 ? [end, note, end] : [];
  const kept = old.length > 0 && noteAt !== -1 ? [end, ...old] : old;
  const next = moved.map((each, at) => {
    if (at === baseAt) return line;
    return at === noteAt ? note : each;
  });
  const place = placeOfNote(lines, baseAt);
  return [...next.slice(0, place), ...own, ...kept, ...next.slice(place)].join('\n');
}

interface Judged {
  readonly real: readonly { readonly path: string; readonly line: string }[];
  readonly held: readonly Change[];
}

function reasonOf(ask: Judging, held: readonly Change[], path: string): string | undefined {
  const { proof, text, references } = ask;
  if (proof?.applies === false && patchedFiles(proof.patch).has(path)) return BROKEN_PROOF;
  const why = references.problems.get(path);
  if (why !== undefined) return why;
  const isHeld = held.some((change) => change.path === path);
  return !isHeld && anchorsOf(text, path).length > 0 ? NAMED_LINE : undefined;
}

interface Judging extends RefreshAsk {
  readonly references: References;
}

function judged(ask: Judging, found: Changes, shown: ReadonlyMap<string, string>): Judged {
  const { proof, text } = ask;
  const patched = patchedFiles(proof?.applies === true ? proof.patch : '');
  const isCarried = ({ path, drift }: Change): boolean =>
    drift.kind === 'text-changed' && patched.has(path) && anchorsOf(text, path).length === 0;
  const carried = found.failing.filter((change) => isCarried(change));
  const held = [...found.held, ...carried];
  const real = found.named.flatMap((path) => {
    const failing = found.failing.some((change) => change.path === path);
    if (failing && !carried.some((change) => change.path === path)) {
      return [{ path, line: shown.get(path) ?? path }];
    }
    const why = reasonOf(ask, held, path);
    return why === undefined ? [] : [{ path, line: `${path} (${why})` }];
  });
  return { real, held };
}

function shownOf(
  cwd: string,
  base: string,
  failing: readonly Change[],
): Op<ReadonlyMap<string, string>> {
  return op('shown-changes')(async (ctx) => {
    const shown = new Map<string, string>();
    for (const change of failing) {
      const pull = await ctx.use(changingPullRequest(cwd, base, change.path));
      shown.set(change.path, changedLine(change, pull).trim());
    }
    return shown;
  });
}

function unread(why: string): Refresh {
  return { case: 'unread', why };
}

function compared(ask: RefreshAsk, span: Span): Op<Refresh> {
  return op('compared-plan')(async (ctx) => {
    const { cwd, text } = ask;
    const { base, main } = span;
    const changed = await ctx.use(settle(changedPaths(cwd, base)));
    if (changed.kind === 'failure') return unread(changed.error.message);
    if (changed.kind !== 'ok') return panic(causeOf(changed));
    const references = referencesOf(text, trackedOnMain(cwd), changed.value);
    const full = rewritten(text, references.movable, (each, range) => {
      return `${each.path}:${range(0).replace(each.dash, '-')}`;
    }).join('\n');
    const numbered = references.movable.map(({ path }) => path);
    const listed = changesOf({ cwd, text: full, base, changed: changed.value, numbered });
    const broken = brokenOf(ask.proof, changed.value);
    const others = [...references.problems.keys(), ...broken];
    const found = { ...listed, named: [...new Set([...listed.named, ...others])] };
    if (found.named.length === 0) return { case: 'none', ...span };
    const shown = await ctx.use(shownOf(cwd, base, found.failing));
    const { real, held } = judged({ ...ask, text: full, references }, found, shown);
    if (real.length > 0) {
      return {
        case: 'real',
        ...span,
        files: real.map(({ path }) => path),
        details: real.map(({ line }) => line),
      };
    }
    const carried = held.filter((change) => !found.held.includes(change));
    return {
      case: 'mechanical',
      ...span,
      notes: [
        ...found.notes,
        ...carried.map(
          ({ path }) =>
            `note: ${path} changed, the plan names no line of it, and the proof patch still applies.`,
        ),
      ],
      body: refreshedBody(text, { base, main }, references.movable, shifterOf(held)),
    };
  });
}

function once(ask: RefreshAsk): Op<Refresh> {
  return op('refresh-once')(async (ctx) => {
    const { cwd, text } = ask;
    if (!(await ctx.use(hasMain(cwd)))) return unread('there is no origin/main ref');
    const base = readBase(text);
    if (base === undefined) return unread('the plan has no "Base:" line');
    if (!(await ctx.use(isCommit(cwd, base))) || !(await ctx.use(isOnMain(cwd, base)))) {
      return unread(`"Base:" names ${base}, which is not a commit on origin/main`);
    }
    const main = await ctx.use(settle(mainSha(cwd)));
    if (main.kind === 'failure') return unread(main.error.message);
    if (main.kind !== 'ok') return panic(causeOf(main));
    return ctx.use(compared(ask, { base, main: main.value }));
  });
}

export function planRefresh(ask: RefreshAsk): Op<Refresh> {
  return op('plan-refresh')(async (ctx) => {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const refresh = await ctx.use(once(ask));
      if (refresh.case === 'unread') return refresh;
      const now = await ctx.use(settle(mainSha(ask.cwd)));
      if (now.kind === 'ok' && now.value === refresh.main) return refresh;
    }
    return unread('origin/main moved during each check');
  });
}
