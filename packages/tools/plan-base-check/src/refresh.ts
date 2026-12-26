import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isString } from '@better-effect/kernel/guards';
import { changedLine, changesOf } from './changes.ts';
import type { Change, Changes } from './changes.ts';
import { shiftOf } from './drift.ts';
import { ANCHOR, anchorsOf, BASE_LINE, readBase } from './plan.ts';
import {
  changedPaths,
  changingPullRequest,
  hasMain,
  isCommit,
  isOnMain,
  mainSha,
} from './repository.ts';
import { looseLineOf, measuredLineOf, planLinesOf, quotedLineOf } from './unsafe.ts';
import type { PlanLine } from './unsafe.ts';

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

const NOTE_START = 'The runner moved this plan from';
const NOTE: Readonly<RegExp> = Object.freeze(
  /^The runner moved this plan from ([0-9a-f]{7,40}) to ([0-9a-f]{40})\./,
);
const PATCHED: Readonly<RegExp> = Object.freeze(
  /^(?:diff --git a\/(\S+) b\/(\S+)|--- a\/(\S+)|\+\+\+ b\/(\S+))/,
);
const ATTEMPTS = 3;
const BROKEN_PROOF = 'the proof patch of the plan no longer applies';
const NAMED_LINE = 'the plan names a line of it, and it is generated';

function patchedFiles(patch: string): ReadonlySet<string> {
  const found = patch.split('\n').flatMap((line) => PATCHED.exec(line)?.slice(1) ?? []);
  return new Set(found.filter((file) => isString(file)));
}

function brokenOf(proof: Proof | undefined, changed: readonly string[]): readonly string[] {
  if (proof === undefined || proof.applies) return [];
  const patched = patchedFiles(proof.patch);
  return changed.filter((path) => patched.has(path));
}

type Shifts = ReadonlyMap<string, number>;

function keyOf(path: string, first: number, last: number): string {
  return `${path}:${String(first)}-${String(last)}`;
}

function shiftsOf(held: readonly Change[]): Shifts {
  return new Map(
    held.flatMap(({ path, anchors, hunks }) =>
      anchors.flatMap(({ first, last }) => {
        const shift = shiftOf(first, hunks);
        return shift === 0 ? [] : [[keyOf(path, first, last), shift] as const];
      }),
    ),
  );
}

function movedLine(line: string, shifts: Shifts): string {
  return line.replaceAll(
    new RegExp(ANCHOR, 'g'),
    (whole: string, name: string, from: string, to?: string) => {
      const first = Number(from);
      const last = Math.max(first, Number(to ?? from));
      const shift = shifts.get(keyOf(name, first, last));
      if (shift === undefined) return whole;
      const start = `${name}:${String(first + shift)}`;
      return to === undefined ? start : `${start}-${String(Number(to) + shift)}`;
    },
  );
}

function measuredOn(note: string, base: string): string {
  const old = NOTE.exec(note);
  return old?.[2]?.startsWith(base) === true ? (old[1] ?? base) : base;
}

function noteOf(from: string, main: string): string {
  return `${NOTE_START} ${from} to ${main}. It wrote the \`Base:\` line and each moved line number. The measurements of the plan ran on ${from}, or on the commit that they name.`;
}

export function refreshedBody(text: string, span: Span, held: readonly Change[]): string {
  const { base, main } = span;
  const end = text.includes('\r\n') ? '\r' : '';
  const shifts = shiftsOf(held);
  const lines = planLinesOf(text);
  const baseAt = lines.findIndex((line) => BASE_LINE.test(line.text));
  const noteAt = lines.findIndex((line) => !line.fenced && NOTE.test(line.text));
  const note = `${noteOf(measuredOn(lines[noteAt]?.text ?? '', base), main)}${end}`;
  return lines
    .flatMap((line, at) => {
      if (at === noteAt) return [note];
      if (at !== baseAt) return [line.fenced ? line.text : movedLine(line.text, shifts)];
      const moved = line.text.replace(base, main);
      return noteAt === -1 ? [moved, end, note, end] : [moved];
    })
    .join('\n');
}

interface Judged {
  readonly real: readonly { readonly path: string; readonly line: string }[];
  readonly held: readonly Change[];
}

function reasonOf(
  ask: RefreshAsk,
  lines: readonly PlanLine[],
  held: readonly Change[],
  path: string,
): string | undefined {
  const { proof, text } = ask;
  if (proof?.applies === false && patchedFiles(proof.patch).has(path)) return BROKEN_PROOF;
  const own = held.filter((change) => change.path === path);
  if (own.length === 0 && anchorsOf(text, path).length > 0) return NAMED_LINE;
  const shifts = shiftsOf(own);
  return (
    measuredLineOf(lines, path) ??
    looseLineOf(lines, path) ??
    quotedLineOf(lines, (line) => movedLine(line, shifts) !== line)
  );
}

function judged(ask: RefreshAsk, found: Changes, shown: ReadonlyMap<string, string>): Judged {
  const { proof, text } = ask;
  const patched = patchedFiles(proof?.applies === true ? proof.patch : '');
  const isCarried = ({ path, drift }: Change): boolean =>
    drift.kind === 'text-changed' && patched.has(path) && anchorsOf(text, path).length === 0;
  const carried = found.failing.filter((change) => isCarried(change));
  const held = [...found.held, ...carried];
  const lines = planLinesOf(text);
  const real = found.named.flatMap((path) => {
    const failing = found.failing.some((change) => change.path === path);
    if (failing && !carried.some((change) => change.path === path)) {
      return [{ path, line: shown.get(path) ?? path }];
    }
    const why = reasonOf(ask, lines, held, path);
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
    const listed = changesOf({ cwd, text, base, changed: changed.value });
    const broken = brokenOf(ask.proof, changed.value);
    const found = { ...listed, named: [...new Set([...listed.named, ...broken])] };
    if (found.named.length === 0) return { case: 'none', ...span };
    const shown = await ctx.use(shownOf(cwd, base, found.failing));
    const { real, held } = judged(ask, found, shown);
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
        ...carried.map(({ path }) => `note: ${path} changed, and the proof patch still applies.`),
      ],
      body: refreshedBody(text, { base, main }, held),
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
