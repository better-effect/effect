import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_GATE_REUSE, GATE_REUSE_UNITS, attempt } from '@better-effect/zf-model';
import type { Command, GateReuseConfig } from '@better-effect/zf-model';
import path from 'node:path';
import {
  MAIN_TIP_GATES,
  MODULES_FILE,
  configHashOf,
  foundPass,
  modulesHashOf,
  passConfigOf,
  passedEarlierLine,
  sameKey,
} from './gate-pass.ts';
import type { GatePass, PassKey } from './gate-pass.ts';
import { findingOf } from './gate-findings.ts';
import { indexedTree, inputsDigest } from './gate-inputs.ts';
import type { Gate } from './gate-run.ts';
import type { GateName } from './gate-parse.ts';
import type { Step } from './gate-types.ts';

const REFERENCE_FLAG = '--upstream';
const NO_REFERENCE = '';

function referenceHeadOf(g: Gate): Op<string | undefined> {
  return op('gate-cache-reference')(async (ctx) => {
    const { mainClone, commands } = g.i;
    const at = commands.cleanRoom.indexOf(REFERENCE_FLAG);
    const named = at < 0 ? undefined : commands.cleanRoom[at + 1];
    if (named === undefined) return NO_REFERENCE;
    const folder = path.resolve(g.i.worktree, named.replaceAll('{mainClone}', mainClone));
    const head = await ctx.use(attempt(g.d.git.head(folder)));
    return head.kind === 'ok' ? head.value : undefined;
  });
}

export interface Cached {
  readonly step: Step;
  readonly note: string | undefined;
  readonly key?: PassKey;
  readonly repeated?: true;
}

interface Unit {
  readonly gate: GateName;
  readonly part?: { readonly name: string; readonly command: Command };
}

function reuseOf(g: Gate): GateReuseConfig {
  return g.d.reuse ?? DEFAULT_GATE_REUSE;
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

function configOf(g: Gate, unit: Unit): Op<string | undefined> {
  return op('gate-cache-config')(async (ctx) => {
    const { gate, part } = unit;
    if (part !== undefined) return configHashOf(part.command, { part: part.name });
    if (gate !== 'clean-room') return passConfigOf(gate, g.i);
    const { mainClone, runID } = g.i;
    const clone = await ctx.use(attempt(g.d.git.head(mainClone)));
    const status = await ctx.use(attempt(g.d.git.status(mainClone)));
    const upstream = await ctx.use(referenceHeadOf(g));
    if (upstream === undefined) return undefined;
    if (clone.kind === 'failed' || status.kind === 'failed' || status.value.length > 0) {
      return undefined;
    }
    return passConfigOf(gate, {
      ...g.i,
      cleanRoom: { clone: clone.value, upstream, runID },
    });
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

function contentOf(g: Gate, unit: Unit): Op<{ readonly content?: string } | undefined> {
  return op('gate-cache-content')(async (ctx) => {
    const { key, ignores } = reuseOf(g);
    const name = unit.part?.name ?? unit.gate;
    if (key !== 'inputs' || !GATE_REUSE_UNITS.includes(name)) return {};
    const entries = await ctx.use(indexedTree(g.d.git, g.i.worktree));
    const digest = entries === undefined ? undefined : inputsDigest(entries, ignores[name] ?? []);
    return digest === undefined ? undefined : { content: `inputs:${digest}` };
  });
}

function keyOf(g: Gate, unit: Unit, head: string): Op<PassKey | undefined> {
  return op('gate-cache-key')(async (ctx) => {
    const { runner } = g.d;
    if (runner === undefined || reuseOf(g).key === 'off') return undefined;
    const config = await ctx.use(configOf(g, unit));
    if (config === undefined) return undefined;
    const base = await ctx.use(keyBaseOf(g, unit.gate));
    if (base === undefined) return undefined;
    const modules = await ctx.use(modulesOf(g));
    if (modules === undefined) return undefined;
    const content = await ctx.use(contentOf(g, unit));
    if (content === undefined) return undefined;
    return { gate: unit.gate, config, head, base, modules, runner, ...content };
  });
}

function reused(g: Gate, unit: Unit, found: GatePass): Cached {
  const part = unit.part?.name;
  g.d.log.event({
    slot: g.i.slot,
    event: 'gate-pass-reused',
    detail: {
      issue: g.i.issue,
      gate: found.gate,
      ...(part === undefined ? {} : { part }),
      head: found.head,
      base: found.base,
      passedAt: found.passedAt,
    },
  });
  const { notes } = found;
  return {
    step: { kind: 'ok', ...(notes === undefined ? {} : { notes }) },
    note: passedEarlierLine(found, part),
  };
}

function remember(g: Gate, unit: Unit, input: { key: PassKey; ran: Step }): Op<void> {
  return op('gate-cache-remember')(async (ctx) => {
    const { key, ran } = input;
    if (ran.kind !== 'ok' || ran.unjudged === true || g.i.stopped()) return;
    if ((await ctx.use(headOf(g))) !== key.head) return;
    const after = await ctx.use(keyOf(g, unit, key.head));
    if (after === undefined || !sameKey(after, key)) return;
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

function earlyFound(g: Gate, unit: Unit, key: PassKey): Op<Cached | undefined> {
  return op('gate-early-pass')(async (ctx) => {
    if (g.d.early === undefined) return undefined;
    const commit = await ctx.use(attempt(g.d.git.commitFacts(g.i.worktree, key.head)));
    if (commit.kind !== 'ok') return undefined;
    const found = await ctx.use(g.d.early.passOf(key, commit.value));
    if (found === undefined) return undefined;
    g.d.log.event({
      slot: g.i.slot,
      runId: g.i.runID,
      event: 'gate-pass-early',
      detail: {
        issue: g.i.issue,
        gate: found.gate,
        tree: commit.value.tree,
        head: key.head,
        snapshot: found.head,
        passedAt: found.passedAt,
      },
    });
    const { notes } = found;
    const step: Step = { kind: 'ok', ...(notes === undefined ? {} : { notes }) };
    await ctx.use(remember(g, unit, { key, ran: step }));
    return { step, note: `${found.gate}: passed on the same files before the commit` };
  });
}

function sameFailure(g: Gate, key: PassKey): Op<Step | undefined> {
  return op('gate-failure-same-inputs')(async (ctx) => {
    if (key.content === undefined) return undefined;
    const stored = await ctx.use(g.d.passes.lastFailure(g.i.runID));
    if (stored?.key === undefined || !sameKey(stored.key, key)) return undefined;
    if (stored.confirmed !== true) return undefined;
    g.d.log.event({
      slot: g.i.slot,
      event: 'gate-failure-repeated',
      detail: { issue: g.i.issue, gate: key.gate, head: key.head },
    });
    const what = `The same result after a failed gate: change a file that this gate reads, or end blocked. No file that the gate ${key.gate} reads changed since it failed again at ${stored.at}, so it did not run again.`;
    return {
      kind: 'follow-up',
      gate: key.gate,
      findings: [findingOf(what), ...stored.findings],
      ...(stored.tasks === undefined ? {} : { tasks: stored.tasks }),
    };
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
    const unit: Unit = { gate: name };
    const key = await ctx.use(keyOf(g, unit, head));
    if (key === undefined) {
      g.d.began?.(name, undefined);
      return { step: await ctx.use(noted(g, name, head, step)), note: undefined };
    }
    const found = foundPass(await ctx.use(g.d.passes.read()), key);
    if (found !== undefined) return reused(g, unit, found);
    const early = await ctx.use(earlyFound(g, unit, key));
    if (early !== undefined) return early;
    const failed = await ctx.use(sameFailure(g, key));
    if (failed !== undefined) return { step: failed, note: undefined, key, repeated: true };
    g.d.began?.(name, key);
    const ran = await ctx.use(noted(g, name, head, step));
    await ctx.use(remember(g, unit, { key, ran }));
    return { step: ran, note: undefined, key };
  });
}

export function cachedPart(
  g: Gate,
  gate: GateName,
  part: NonNullable<Unit['part']>,
  step: Op<Step>,
): Op<Cached> {
  return op('gate-cached-part')(async (ctx) => {
    const unit: Unit = { gate, part };
    const head = reuseOf(g).key === 'inputs' ? await ctx.use(headOf(g)) : undefined;
    const key = head === undefined ? undefined : await ctx.use(keyOf(g, unit, head));
    if (key === undefined) return { step: await ctx.use(step), note: undefined };
    const found = foundPass(await ctx.use(g.d.passes.read()), key);
    if (found !== undefined) return reused(g, unit, found);
    const ran = await ctx.use(step);
    await ctx.use(remember(g, unit, { key, ran }));
    return { step: ran, note: undefined, key };
  });
}
