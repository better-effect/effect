import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  backOffExecutor,
  ciExecutor,
  isBackedOff,
  memoryPassStore,
  newCiBackOff,
  overflowExecutor,
} from '@better-effect/zf-gates';
import {
  DEFAULT_GATE_REUSE,
  DEFAULT_MAX_LOCAL_WAIT_SECONDS,
  attempt,
} from '@better-effect/zf-model';
import type { GateExecutorConfig } from '@better-effect/zf-model';
import type { GateExecutor } from '@better-effect/zf-ports';
import type { GateRuntime } from './finish-types.ts';
import { earlyTreesOf } from './wiring-early-gates.ts';
import { memoryGenerated } from './generate-memory.ts';
import { detachedOf } from './loop-jobs.ts';
import { keptFor } from './kept.ts';
import type { WiringContext } from './loop-context.ts';

const TOOLCHAIN: readonly string[] = Object.freeze(['node', 'pnpm']);
const VERSION_TIMEOUT_MS = 60_000;
const passesFor = Object.freeze(keptFor(memoryPassStore));
const backOffFor = Object.freeze(keptFor(newCiBackOff));

function treeOf(c: WiringContext, startSha: string, file: string): Op<string | undefined> {
  return op('wiring-runner-tree')(async (ctx) => {
    const tree = await ctx.use(attempt(c.git.revParse(`${startSha}:${file}`, c.plan.mainClone)));
    return tree.kind === 'ok' && tree.value !== undefined ? `${file}=${tree.value}` : undefined;
  });
}

function versionOf(c: WiringContext, tool: string): Op<string | undefined> {
  return op('wiring-runner-version')(async (ctx) => {
    const ran = await ctx.use(
      attempt(
        c.deps.exec({
          command: tool,
          args: ['--version'],
          cwd: c.plan.mainClone,
          timeout: VERSION_TIMEOUT_MS,
        }),
      ),
    );
    const version = ran.kind === 'ok' && ran.value.code === 0 ? ran.value.stdout.trim() : '';
    return version === '' ? undefined : `${tool}=${version}`;
  });
}

function fingerprintOf(c: WiringContext): Op<string | undefined> {
  return op('wiring-runner-fingerprint')(async (ctx) => {
    const { startSha } = c.cell.get();
    if (startSha === '' || !c.memory.cleanAtStart) return undefined;
    const lines: string[] = [];
    for (const tool of TOOLCHAIN) {
      const line = await ctx.use(versionOf(c, tool));
      if (line === undefined) return undefined;
      lines.push(line);
    }
    for (const file of c.plan.config.selfPaths) {
      const line = await ctx.use(treeOf(c, startSha, file));
      if (line === undefined) return undefined;
      lines.push(line);
    }
    return lines.length === 0 ? undefined : lines.join('\n');
  });
}

export const FINGERPRINT_MS = 3_600_000;

export function runnerOf(c: WiringContext): () => Op<string | undefined> {
  let known: { readonly value: string | undefined; readonly at: number } | undefined;
  return () =>
    op('wiring-runner')(async (ctx) => {
      const now = c.deps.clock.now();
      if (known !== undefined && now - known.at < FINGERPRINT_MS) return known.value;
      const value = await ctx.use(fingerprintOf(c));
      known = { value, at: now };
      return value;
    });
}

type ExecutorContext = Pick<WiringContext, 'git' | 'plan' | 'tracker' | 'heavy' | 'memory'> & {
  readonly deps: Pick<WiringContext['deps'], 'log'>;
};

interface BackedOff {
  readonly ci: GateExecutor;
  readonly backedOff: (now: number) => boolean;
}

function backedOffOf(c: ExecutorContext, ci: GateExecutor, minutes: number): BackedOff {
  if (minutes <= 0) return { ci, backedOff: () => false };
  const state = backOffFor(c.memory);
  return {
    ci: backOffExecutor({ ci, state, minutes, log: c.deps.log }),
    backedOff: (now) => isBackedOff(state, now),
  };
}

function overflowOf(
  c: ExecutorContext,
  config: GateExecutorConfig,
  found: BackedOff,
): GateExecutor {
  return overflowExecutor({
    ...found,
    ciGates: config.ciGates,
    alwaysCi: config.alwaysCi ?? [],
    maxLocalWaitSeconds: config.maxLocalWaitSeconds ?? DEFAULT_MAX_LOCAL_WAIT_SECONDS,
    expectedWaitMs: (gate) => c.heavy.expectedWaitMs?.({ kind: 'gate', gate }) ?? 0,
    log: c.deps.log,
  });
}

export function executorOf(c: ExecutorContext): GateExecutor | undefined {
  const config = c.plan.config.gateExecutor;
  const ci = c.tracker.ciRuns;
  if (config === undefined || config.kind === 'local' || ci === undefined) return undefined;
  const sent = ciExecutor({
    ci: config.readPriority === 'must' ? (ci.must ?? ci) : ci,
    git: c.git,
    deleteRef: (ref) => c.tracker.deleteRef(ref),
    cancelRun: ci.cancelRun,
    log: c.deps.log,
    repository: c.plan.repository,
    config,
  });
  const found = backedOffOf(c, sent, config.backOffMinutes ?? 0);
  return config.kind === 'ci' ? found.ci : overflowOf(c, config, found);
}

export function gatingOf(c: WiringContext): GateRuntime {
  const jobs = detachedOf(c.plan.config, c.deps);
  const reuse = c.plan.config.gateReuse ?? DEFAULT_GATE_REUSE;
  const executor = executorOf(c);
  const { gateLanes, lintParts } = c.plan.config;
  const earlyTrees = earlyTreesOf(c);
  return {
    queue: c.heavy,
    passes: passesFor(c.memory),
    reuse,
    ...(reuse.key === 'inputs' ? { generated: memoryGenerated() } : {}),
    runner: runnerOf(c),
    ...(jobs === undefined ? {} : { jobs }),
    ...(executor === undefined ? {} : { executor }),
    ...(gateLanes === undefined ? {} : { lanes: gateLanes }),
    ...(lintParts === undefined ? {} : { lintParts }),
    ...(earlyTrees === undefined ? {} : { earlyTrees }),
  };
}
