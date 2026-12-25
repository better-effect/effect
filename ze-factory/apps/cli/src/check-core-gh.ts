import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES } from '@better-effect/zf-model';
import type { CoreError } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import type {
  HostGap,
  SessionHost,
  SessionHostProfile,
} from '@better-effect/zf-session-host-contract';
import { checked, constant, firstLine, lateLine, lineOf, within } from './check-line.ts';
import { pastRateLimit } from './check-rate-limit.ts';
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

function ghLogin(tracker: GhDeps['tracker'], limit: CheckLimit): Op<CheckLine> {
  const name = 'gh login';
  return pastRateLimit(
    { id: '3', name, fix: LOGIN_FIX, limit },
    map(tracker.login(), (login) =>
      login.trim() === ''
        ? lineOf('3', name, 'FAIL', 'gh has no login', LOGIN_FIX)
        : lineOf('3', name, 'OK', login),
    ),
  );
}

function ghWrite(
  tracker: GhDeps['tracker'],
  login: string,
  repository: string,
  limit: CheckLimit,
): Op<CheckLine> {
  const name = 'gh may write';
  const fix = `ask an owner of ${repository} for write access`;
  return pastRateLimit(
    { id: '4', name, fix, limit },
    map(tracker.canWrite(), (may) =>
      may
        ? lineOf('4', name, 'OK', `${login} may push to ${repository}`)
        : lineOf('4', name, 'FAIL', `${login} may not push to ${repository}`, fix),
    ),
  );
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

export function ghChain(
  deps: GhDeps,
  repository: string,
  limit: CheckLimit,
): Op<Chain<string | undefined>> {
  return op('gh-chain')(async (ctx) => {
    const loginLine = await ctx.use(ghLogin(deps.tracker, limit));
    if (loginLine.level !== 'OK') return { lines: [loginLine], value: undefined };
    const write = await ctx.use(ghWrite(deps.tracker, loginLine.detail, repository, limit));
    return { lines: [loginLine, write], value: loginLine.detail };
  });
}
