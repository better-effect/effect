import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { DEFAULT_BASE_REF, EXIT, tried } from '@better-effect/zf-model';
import type { EventName, JSONValue } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { parseFlags } from './flags.ts';

export const FAST_FAIL_LIMIT = 3;
export const GOOD_LIVED_MS = 1_800_000;
export const RESUME_GOOD_MS = 600_000;
export const FAST_LIVED_MS = 600_000;
export const FAST_UPDATE_MS = 60_000;

export type HealGit = Pick<
  GitPort,
  'fetch' | 'status' | 'head' | 'revParse' | 'merge' | 'checkoutDetached'
>;

export interface HealTarget {
  readonly git: HealGit;
  readonly mainClone: string;
}

export interface BeforeStart {
  readonly restart: number;
  readonly last: ChildEnd | undefined;
}

export type HealEvent = (name: EventName, detail: Readonly<Record<string, JSONValue>>) => void;

export interface HealInput {
  readonly open: () => Op<HealTarget | undefined>;
  readonly baseRef: string;
  readonly event: HealEvent;
  readonly say: (line: string) => void;
  readonly install?: (mainClone: string) => Op<string | undefined>;
  readonly state?: HealState;
  readonly onBad?: (sha: string | undefined) => void;
  readonly failLimit?: number;
  readonly goodMs?: number;
  readonly fastMs?: number;
}

export interface HealState {
  startHead: string | undefined;
  lastGood: string | undefined;
  failHead: string | undefined;
  fails: number;
  badTip: string | undefined;
  installed: string | undefined;
}

const ORIGIN_PREFIX = 'origin/';

export function baseRefOf(args: readonly string[]): string {
  const parsed = parseFlags(args);
  return parsed.kind === 'ok' ? parsed.value.baseRef : DEFAULT_BASE_REF;
}

export function branchOfBase(baseRef: string): string | undefined {
  return baseRef.startsWith(ORIGIN_PREFIX) && baseRef.length > ORIGIN_PREFIX.length
    ? baseRef.slice(ORIGIN_PREFIX.length)
    : undefined;
}

const GITHUB_URL: Readonly<RegExp> = Object.freeze(
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/u,
);

export function repositoryOfOrigin(url: string): string | undefined {
  return GITHUB_URL.exec(url.trim())?.[1];
}

function goodMsOf(last: ChildEnd, limits: Required<Limits>): number {
  return last.code === EXIT.resume ? Math.min(RESUME_GOOD_MS, limits.goodMs) : limits.goodMs;
}

function isFast(last: ChildEnd, limits: Required<Limits>): boolean {
  if (last.code === EXIT.resume || last.code === EXIT.outage) return false;
  const limit = last.code === EXIT.selfUpdate ? FAST_UPDATE_MS : limits.fastMs;
  return last.livedMs < Math.min(limit, limits.fastMs);
}

function account(state: HealState, last: ChildEnd, limits: Required<Limits>): void {
  if (last.code === EXIT.outage) return;
  if (last.livedMs >= goodMsOf(last, limits) && state.startHead !== undefined) {
    state.lastGood = state.startHead;
    state.fails = 0;
    state.failHead = undefined;
    return;
  }
  if (!isFast(last, limits)) {
    state.fails = 0;
    state.failHead = undefined;
    return;
  }
  state.fails = state.failHead === state.startHead ? state.fails + 1 : 1;
  state.failHead = state.startHead;
}

interface Limits {
  readonly failLimit?: number;
  readonly goodMs?: number;
  readonly fastMs?: number;
}

function limitsOf(input: Limits): Required<Limits> {
  return {
    failLimit: input.failLimit ?? FAST_FAIL_LIMIT,
    goodMs: input.goodMs ?? GOOD_LIVED_MS,
    fastMs: input.fastMs ?? FAST_LIVED_MS,
  };
}

function headOf(target: HealTarget): Op<string | undefined> {
  return op('heal-head')(async (ctx) => {
    const head = await ctx.use(tried(target.git.head(target.mainClone)));
    return head.ok ? head.value : undefined;
  });
}

function fetchedOf(input: HealInput, target: HealTarget): Op<void> {
  return op('heal-fetched')(async (ctx) => {
    const branch = branchOfBase(input.baseRef);
    if (branch === undefined) return;
    const fetched = await ctx.use(tried(target.git.fetch(branch)));
    if (!fetched.ok)
      input.event('supervisor-heal-fetch-failed', { message: fetched.error.message });
  });
}

function movedOf(
  input: HealInput,
  target: HealTarget,
  state: HealState,
  heads: { readonly head: string; readonly tip: string },
): Op<void> {
  return op('heal-moved')(async (ctx) => {
    const merged = await ctx.use(
      tried(target.git.merge(target.mainClone, input.baseRef, 'ff-only')),
    );
    if (merged.ok && merged.value === 'merged') {
      state.badTip = undefined;
      input.event('supervisor-heal-moved', { from: heads.head, to: heads.tip });
      return;
    }
    input.event('supervisor-heal-not-moved', {
      ...heads,
      reason: merged.ok ? merged.value : merged.error.message,
    });
  });
}

function freshenOf(input: HealInput, target: HealTarget, state: HealState): Op<string | undefined> {
  return op('heal-freshen')(async (ctx) => {
    await ctx.use(fetchedOf(input, target));
    const tipRead = await ctx.use(tried(target.git.revParse(input.baseRef)));
    const tip = tipRead.ok ? tipRead.value : undefined;
    const head = await ctx.use(headOf(target));
    if (tip === undefined || head === undefined || tip === head || tip === state.badTip) return tip;
    await ctx.use(movedOf(input, target, state, { head, tip }));
    return tip;
  });
}

function fallbackOf(
  input: HealInput,
  target: HealTarget,
  state: HealState,
  tip: string | undefined,
): Op<void> {
  return op('heal-fallback')(async (ctx) => {
    const head = await ctx.use(headOf(target));
    const limit = limitsOf(input).failLimit;
    if (head === undefined || state.failHead !== head || state.fails < limit) return;
    const good = state.lastGood;
    if (good === undefined || good === head) {
      if (state.fails === limit)
        input.event('supervisor-no-good-head', { head, fails: state.fails });
      return;
    }
    const moved = await ctx.use(tried(target.git.checkoutDetached(target.mainClone, good)));
    if (!moved.ok) {
      input.event('supervisor-fallback-failed', { to: good, message: moved.error.message });
      return;
    }
    state.badTip = tip ?? head;
    state.fails = 0;
    state.failHead = undefined;
    input.event('supervisor-fallback', { from: head, to: good, fails: limit });
    input.say(
      `contribute: ${String(limit)} fast failures on ${head.slice(0, 12)}; the main clone goes back to ${good.slice(0, 12)} until the base ref moves`,
    );
  });
}

function installOf(input: HealInput, target: HealTarget, state: HealState): Op<void> {
  return op('heal-install')(async (ctx) => {
    const head = await ctx.use(headOf(target));
    if (input.install === undefined || head === undefined || head === state.installed) return;
    state.installed = head;
    const failed = await ctx.use(input.install(target.mainClone));
    input.event('supervisor-heal-installed', { head, failed: failed ?? null });
  });
}

function mendOf(input: HealInput, target: HealTarget, state: HealState): Op<void> {
  return op('heal-mend')(async (ctx) => {
    const status = await ctx.use(tried(target.git.status(target.mainClone)));
    if (!status.ok || status.value.length > 0) {
      input.event('supervisor-heal-skipped', { reason: status.ok ? 'dirty' : 'status' });
      return;
    }
    const tip = await ctx.use(freshenOf(input, target, state));
    await ctx.use(fallbackOf(input, target, state, tip));
    await ctx.use(installOf(input, target, state));
  });
}

export function newHealState(): HealState {
  return {
    startHead: undefined,
    lastGood: undefined,
    failHead: undefined,
    fails: 0,
    badTip: undefined,
    installed: undefined,
  };
}

export function healer(input: HealInput): (info: BeforeStart) => Op<void> {
  const state = input.state ?? newHealState();
  const limits = limitsOf(input);
  return (info) =>
    op('supervisor-heal')(async (ctx) => {
      const target = await ctx.use(input.open());
      if (target === undefined) return;
      if (info.last !== undefined) {
        account(state, info.last, limits);
        if (isFast(info.last, limits)) await ctx.use(mendOf(input, target, state));
      }
      input.onBad?.(state.badTip);
      state.startHead = await ctx.use(headOf(target));
    });
}
