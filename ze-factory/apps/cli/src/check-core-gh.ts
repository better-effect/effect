import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES } from '@better-effect/zf-model';
import type { CoreError, FailureClass, TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type {
  HostGap,
  SessionHost,
  SessionHostProfile,
} from '@better-effect/zf-session-host-contract';
import {
  checked,
  constant,
  firstLine,
  lateLine,
  lineOf,
  softenedLine,
  within,
} from './check-line.ts';
import type { CheckLimit, CheckLine } from './check-line.ts';

export const LOGIN_FIX = 'gh auth login';

export interface Chain<A> {
  readonly lines: readonly CheckLine[];
  readonly value: A;
}

export interface CoreDeps {
  readonly core: SessionHost;
  readonly host: Pick<SessionHostProfile, 'displayName' | 'texts'>;
}
export interface GhDeps {
  readonly tracker: Pick<IssueTrackerPort, 'login' | 'canWrite'>;
}

type HostWords = CoreDeps['host'];

function coreInstalled(core: SessionHost, host: HostWords, limit: CheckLimit): Op<CheckLine> {
  const name = `${host.displayName} installed`;
  const found = map(core.version(), (version) => lineOf('1', name, 'OK', version));
  const failed = orElse(found, (error: CoreError) =>
    constant(
      'core-missing',
      error.code === CORE_CODES.notInstalled
        ? lineOf('1', name, 'FAIL', host.texts.notInstalled, host.texts.installFix)
        : lineOf('1', name, 'FAIL', firstLine(error.message)),
    ),
  );
  return within(failed, lateLine('1', name, 'FAIL', limit), limit);
}

function coreAnswers(core: SessionHost, host: HostWords, limit: CheckLimit): Op<CheckLine> {
  const name = `${host.displayName} answers`;
  return checked(
    '2',
    name,
    map(core.answers(), (runs) =>
      runs
        ? lineOf('2', name, 'OK', 'yes')
        : lineOf('2', name, 'FAIL', `${host.displayName} does not answer`, host.texts.startFix),
    ),
    host.texts.startFix,
    limit,
  );
}

function gapText(gaps: readonly HostGap[]): string {
  return gaps.map((gap) => gap.summary).join('; ');
}

function coreContract(core: SessionHost, host: HostWords, limit: CheckLimit): Op<CheckLine> {
  const name = `${host.displayName} contract`;
  return checked(
    '2b',
    name,
    map(core.gaps(), (gaps) => {
      const text = gapText(gaps);
      return text === ''
        ? lineOf('2b', name, 'OK', 'every method and field is there')
        : lineOf('2b', name, 'FAIL', text, host.texts.decodeFix);
    }),
    host.texts.decodeFix,
    limit,
  );
}

const PASSING: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

interface GhRead {
  readonly line: CheckLine;
  readonly passing: boolean;
}

function ghRead(input: {
  readonly id: '3' | '4';
  readonly name: string;
  readonly work: Op<CheckLine, TrackerError>;
  readonly fix: string;
  readonly limit: CheckLimit;
}): Op<GhRead> {
  const { id, name, work, fix, limit } = input;
  const read = orElse(
    map(work, (line): GhRead => ({ line, passing: false })),
    (error) =>
      constant('gh-read-failed', {
        line: lineOf(id, name, 'FAIL', firstLine(error.message), fix),
        passing: PASSING.includes(error.class),
      }),
  );
  return within(read, { line: lateLine(id, name, 'FAIL', limit), passing: true }, limit);
}

function ghLogin(tracker: GhDeps['tracker'], limit: CheckLimit): Op<GhRead> {
  const name = 'gh login';
  return ghRead({
    id: '3',
    name,
    work: map(tracker.login(), (login) =>
      login.trim() === ''
        ? lineOf('3', name, 'FAIL', 'gh has no login', LOGIN_FIX)
        : lineOf('3', name, 'OK', login),
    ),
    fix: LOGIN_FIX,
    limit,
  });
}

function ghWrite(
  tracker: GhDeps['tracker'],
  login: string,
  repository: string,
  limit: CheckLimit,
): Op<GhRead> {
  const name = 'gh may write';
  const fix = `ask an owner of ${repository} for write access`;
  return ghRead({
    id: '4',
    name,
    work: map(tracker.canWrite(), (may) =>
      may
        ? lineOf('4', name, 'OK', `${login} may push to ${repository}`)
        : lineOf('4', name, 'FAIL', `${login} may not push to ${repository}`, fix),
    ),
    fix,
    limit,
  });
}

function overOutage(read: GhRead, outage: GhOutage, goesOn: string): CheckLine {
  const { line } = read;
  if (!read.passing || !outage.bridged) return line;
  if (outage.savedLogin === undefined) return { ...line, outage: true };
  return softenedLine({ ...line, detail: `${line.detail}; ${goesOn}`, fix: undefined });
}

export function coreChain(
  deps: CoreDeps,
  dryRun: boolean,
  limit: CheckLimit,
): Op<Chain<string | undefined>> {
  return op('core-chain')(async (ctx) => {
    if (dryRun) return { lines: [], value: undefined };
    const { core, host } = deps;
    const installed = await ctx.use(coreInstalled(core, host, limit));
    if (installed.level !== 'OK') return { lines: [installed], value: undefined };
    const answers = await ctx.use(coreAnswers(core, host, limit));
    const contract = await ctx.use(coreContract(core, host, limit));
    return { lines: [installed, answers, contract], value: installed.detail };
  });
}

export interface GhOutage {
  readonly bridged: boolean;
  readonly savedLogin: string | undefined;
}

export const SAVED_LOGIN_LIMIT_MS = 10_000;
const NO_BRIDGE: GhOutage = Object.freeze({ bridged: false, savedLogin: undefined });

export function ghChain(
  deps: GhDeps,
  repository: string,
  given: CheckLimit,
  outage: GhOutage = NO_BRIDGE,
): Op<Chain<string | undefined>> {
  return op('gh-chain')(async (ctx) => {
    const saved = outage.bridged ? outage.savedLogin : undefined;
    const limit =
      saved === undefined ? given : { ms: Math.min(given.ms, SAVED_LOGIN_LIMIT_MS), retries: 0 };
    const read = await ctx.use(ghLogin(deps.tracker, limit));
    const loginLine = overOutage(
      read,
      outage,
      `the start goes on with the saved login ${saved ?? ''}`,
    );
    const login = read.line.level === 'OK' ? read.line.detail : undefined;
    const value = login ?? (read.passing ? saved : undefined);
    if (value === undefined) return { lines: [loginLine], value };
    const write = await ctx.use(ghWrite(deps.tracker, value, repository, limit));
    const writeLine = overOutage(write, outage, 'the start goes on, as the last start could write');
    return { lines: [loginLine, writeLine], value };
  });
}
