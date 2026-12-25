import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import path from 'node:path';
import {
  MAIN_TIP_GATES,
  MODULES_FILE,
  foundPass,
  modulesHashOf,
  passConfigOf,
  passedEarlierLine,
} from './gate-pass.ts';
import type { GatePass, PassKey } from './gate-pass.ts';
import type { Gate } from './gate-run.ts';
import type { GateName } from './gate-parse.ts';
import type { Step } from './gate-types.ts';

export interface Cached {
  readonly step: Step;
  readonly note: string | undefined;
}

export function baseOf(g: Gate): Op<string | undefined> {
  return op('gate-cache-base')(async (ctx) => {
    const base = await ctx.use(attempt(g.d.git.revParse('origin/main', g.i.worktree)));
    const status = await ctx.use(attempt(g.d.git.status(g.i.worktree)));
    return base.kind === 'ok' && status.kind === 'ok' && status.value.length === 0
      ? base.value
      : undefined;
  });
}

function keyBaseOf(g: Gate, name: GateName): Op<string | undefined> {
  return op('gate-cache-key-base')(async (ctx) => {
    const tip = await ctx.use(baseOf(g));
    if (tip === undefined || MAIN_TIP_GATES.includes(name)) return tip;
    const fork = await ctx.use(attempt(g.d.git.mergeBase(g.i.worktree, 'origin/main')));
    return fork.kind === 'ok' ? fork.value : undefined;
  });
}

function configOf(g: Gate, name: GateName): Op<string | undefined> {
  return op('gate-cache-config')(async (ctx) => {
    if (name !== 'clean-room') return passConfigOf(name, g.i);
    const { mainClone, runID } = g.i;
    const clone = await ctx.use(attempt(g.d.git.head(mainClone)));
    const status = await ctx.use(attempt(g.d.git.status(mainClone)));
    if (clone.kind === 'failed' || status.kind === 'failed' || status.value.length > 0) {
      return undefined;
    }
    return passConfigOf(name, { ...g.i, cleanRoom: { clone: clone.value, runID } });
  });
}

function modulesOf(g: Gate): Op<string | undefined> {
  return op('gate-cache-modules')(async (ctx) => {
    const text = await ctx.use(attempt(g.d.readText(path.join(g.i.worktree, MODULES_FILE))));
    return text.kind === 'ok' && text.value !== undefined ? modulesHashOf(text.value) : undefined;
  });
}

function headOf(g: Gate): Op<string | undefined> {
  return op('gate-cache-head')(async (ctx) => {
    const head = await ctx.use(attempt(g.d.git.head(g.i.worktree)));
    return head.kind === 'ok' ? head.value : undefined;
  });
}

function reused(g: Gate, found: GatePass): Cached {
  g.d.log.event({
    slot: g.i.slot,
    event: 'gate-pass-reused',
    detail: {
      issue: g.i.issue,
      gate: found.gate,
      head: found.head,
      base: found.base,
      passedAt: found.passedAt,
    },
  });
  const { notes } = found;
  return {
    step: { kind: 'ok', ...(notes === undefined ? {} : { notes }) },
    note: passedEarlierLine(found),
  };
}

function remember(g: Gate, key: PassKey, ran: Step): Op<void> {
  return op('gate-cache-remember')(async (ctx) => {
    if (ran.kind !== 'ok' || ran.unjudged === true || g.i.stopped()) return;
    const [base, head] = [await ctx.use(keyBaseOf(g, key.gate)), await ctx.use(headOf(g))];
    if (base !== key.base || head !== key.head) return;
    if ((await ctx.use(configOf(g, key.gate))) !== key.config) return;
    if ((await ctx.use(modulesOf(g))) !== key.modules) return;
    const now = g.d.now();
    await ctx.use(
      g.d.passes.save(
        {
          ...key,
          passedAt: now,
          issue: g.i.issue,
          runId: g.i.runID,
          ...(ran.notes === undefined ? {} : { notes: ran.notes }),
        },
        now,
      ),
    );
  });
}

function noted(g: Gate, name: GateName, head: string, step: Op<Step>): Op<Step> {
  return op('gate-noted')(async (ctx) => {
    const startedAt = g.d.now();
    const ran = await ctx.use(step);
    const { slot, issue, round, runID } = g.i;
    g.d.log.event({
      slot,
      runId: runID,
      event: 'gate-ran',
      detail: { issue, gate: name, head, round, result: ran.kind, ms: g.d.now() - startedAt },
    });
    return ran;
  });
}

export function cachedStep(g: Gate, name: GateName, head: string, step: Op<Step>): Op<Cached> {
  return op('gate-cached-step')(async (ctx) => {
    const { runner } = g.d;
    const config = runner === undefined ? undefined : await ctx.use(configOf(g, name));
    const base =
      config === undefined || runner === undefined ? undefined : await ctx.use(keyBaseOf(g, name));
    const modules = base === undefined ? undefined : await ctx.use(modulesOf(g));
    if (
      config === undefined ||
      runner === undefined ||
      base === undefined ||
      modules === undefined
    ) {
      return { step: await ctx.use(noted(g, name, head, step)), note: undefined };
    }
    const key: PassKey = { gate: name, config, head, base, modules, runner };
    const found = foundPass(await ctx.use(g.d.passes.read()), key);
    if (found !== undefined) return reused(g, found);
    const ran = await ctx.use(noted(g, name, head, step));
    await ctx.use(remember(g, key, ran));
    return { step: ran, note: undefined };
  });
}
