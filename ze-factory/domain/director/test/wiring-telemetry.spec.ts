import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, panic, run, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { gapUsage, noSessionUsage } from '@better-effect/zf-model';
import type { Usage } from '@better-effect/zf-model';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { usageOfRun } from '../src/wiring-finish.ts';
import { launchDepsOf, sessionDepsOf } from '../src/wiring-deps.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { newMemory } from '../src/loop-context.ts';
import { rowFor } from '../src/loop-telemetry.ts';
import { serialLock } from '@better-effect/zf-model';
import type { TelemetryCell } from '@better-effect/zf-ports';
import { attemptsOf, finishDepsOf } from '../src/wiring-finish.ts';
import { jobPortsOf } from '../src/wiring-jobs.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestOverrides } from './support/context.ts';
import { memoryAttempts } from '@better-effect/zf-effects/testkit';
import { fakeTelemetry } from '../src/testkit/fake-telemetry.ts';
import type { FakeTelemetry } from '../src/testkit/fake-telemetry.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISO,
  SAMPLE_MODEL,
  SAMPLE_PRICE_DATE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
  sampleUsage,
} from '@better-effect/zf-testkit';

const COMMON_DIR = '/clone/.git';
const FOUND: Usage = Object.freeze(sampleUsage(120, 3));
const SENT = sampleRun({ promptSentAt: SAMPLE_ISO });

function contextOf(
  reader: FakeTelemetry,
  over: TestOverrides = {},
): { readonly c: WiringContext; readonly attempts: ReturnType<typeof memoryAttempts> } {
  const base = testDeps({
    state: sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] }),
    ...over,
  });
  const attempts = memoryAttempts();
  const c: WiringContext = {
    plan: base.plan,
    deps: {
      ...base.deps,
      telemetry: reader.of,
      attempts: () => attempts,
    },
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: COMMON_DIR,
  };
  return { c, attempts };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

function doneOf<A>(value: A): Op<A> {
  return async () => Promise.resolve(ok(value));
}

describe('wiring-telemetry: unit tests generated from this BDD description: Given a wiring context whose telemetry reader and attempt ledger come from the caller, When the steps, the job ports and the finish deps read telemetry, usage and attempts, Then each read goes through the reader the caller gave with the main clone, the process layout and the limits of the plan, a run that no slot holds has unknown usage and never reaches the reader, the attempt folder is the common directory plus the configured folder, and a reader that fails leaves the row no-data', () => {
  it('[ADWT-01] the readTelemetry step asks the reader of the caller for the runs and returns its cells (valid)', async () => {
    const cells = new Map<string, TelemetryCell>([[SAMPLE_AGENT, 'no-data']]);
    const reader = fakeTelemetry({ read: () => doneOf(cells) });
    const { c } = contextOf(reader);
    const runs = [{ agentId: SAMPLE_AGENT, runId: 'r1' }];
    expect(await valueOf(stepsOf(c).readTelemetry({ runs }))).toBe(cells);
    expect(reader.reads).toStrictEqual([runs]);
    expect(reader.scopes).toStrictEqual([
      {
        mainClone: c.plan.mainClone,
        layout: { folder: c.plan.config.processFolder, entry: c.plan.config.processEntry },
        limits: c.knowledge.limits,
      },
    ]);
  });

  it('[ADWT-5295-1] with a folder of the job packages in the config, the reader of the caller gets a layout that holds it (valid)', async () => {
    const reader = fakeTelemetry();
    const config = { ...sampleConfig(), jobsFolder: 'work/jobs' };
    const { c } = contextOf(reader, { plan: { config } });
    await valueOf(stepsOf(c).readTelemetry({ runs: [] }));
    expect(reader.scopes.map((scope) => scope.layout)).toStrictEqual([
      { folder: config.processFolder, entry: config.processEntry, jobs: 'work/jobs' },
    ]);
  });

  it('[ADWT-02] the job usage of a slot asks the reader for the agent, the run, the end time and the model of that slot, a slot without a record has no-slot usage without a read, and a run with no prompt has no-session usage (valid, exceptional)', async () => {
    const reader = fakeTelemetry({ usage: () => doneOf(FOUND) });
    const { c } = contextOf(reader);
    const steps = stepsOf(c);
    const ports = jobPortsOf(c, {
      session: sessionDepsOf(c, new Set<string>()),
      launch: launchDepsOf(c, sessionDepsOf(c, new Set<string>())),
      watch: steps.watchSlot,
      stand: steps.standOnBase,
    });
    expect(await valueOf(ports.usageOf({ slot: SAMPLE_SLOT, run: SENT, endedAt: 7 }))).toBe(FOUND);
    expect(await valueOf(ports.usageOf({ slot: 'stranger', run: SENT, endedAt: 7 }))).toStrictEqual(
      gapUsage('no-slot', c.plan.pricesChecked),
    );
    expect(
      await valueOf(ports.usageOf({ slot: SAMPLE_SLOT, run: sampleRun(), endedAt: 7 })),
    ).toStrictEqual(noSessionUsage(c.plan.pricesChecked));
    expect(reader.usages).toStrictEqual([
      { agentId: SAMPLE_AGENT, runId: SENT.runId, endedAt: 7, model: SAMPLE_MODEL },
    ]);
  });

  it('[ADWT-03] the finish usage of a held run asks the reader with its end time, and a run with no agent has no-slot usage without a read (valid, invalid)', async () => {
    const reader = fakeTelemetry({ usage: () => doneOf(FOUND) });
    const { c } = contextOf(reader);
    const finish = finishDepsOf(c, {
      commonDir: COMMON_DIR,
      session: sessionDepsOf(c, new Set<string>()),
    });
    const input = {
      agentId: SAMPLE_AGENT,
      harness: 'claude',
      model: SAMPLE_MODEL,
      run: SENT,
      endedAt: 5,
    };
    expect(await valueOf(finish.usageOf(input))).toBe(FOUND);
    expect(reader.usages).toStrictEqual([
      { agentId: SAMPLE_AGENT, runId: SENT.runId, endedAt: 5, model: SAMPLE_MODEL },
    ]);
    expect(await valueOf(finish.usageOf({ ...input, agentId: '' }))).toStrictEqual(
      gapUsage('no-slot', SAMPLE_PRICE_DATE),
    );
    expect(reader.usages).toHaveLength(1);
  });

  it('[ADWT-04] the attempt ledger comes from the caller with the folder under the common directory and the pid of the host (valid)', async () => {
    const reader = fakeTelemetry();
    const { c, attempts } = contextOf(reader);
    const ledger = attemptsOf(c, COMMON_DIR);
    expect(await valueOf(ledger.count(7, 'release'))).toBe(1);
    expect(await valueOf(ledger.count(7, 'release'))).toBe(2);
    expect(attempts.counts()).toStrictEqual({ '7.release': 2 });
    const seen: unknown[] = [];
    const watched: WiringContext = {
      ...c,
      deps: {
        ...c.deps,
        attempts: (scope) => {
          seen.push(scope);
          return attempts;
        },
      },
    };
    attemptsOf(watched, COMMON_DIR);
    expect(seen).toStrictEqual([
      {
        folder: path.join(COMMON_DIR, c.plan.config.attemptsFolder),
        pid: c.deps.host.pid,
      },
    ]);
  });

  it('[ADWT-05] a reader that fails is not a crash of the step and the row stays no-data (exceptional)', async () => {
    const reader = fakeTelemetry({
      read: () => async () => Promise.reject(new Error('the report tool is gone')),
    });
    const { c } = contextOf(reader);
    const clock = fakeClock({ now: 0, sleep: 'virtual' });
    const settled = await run(
      settle(stepsOf(c).readTelemetry({ runs: [{ agentId: SAMPLE_AGENT, runId: 'r1' }] })),
      {},
      { clock },
    );
    expect(settled.kind).toBe('ok');
    expect(settled.kind === 'ok' ? settled.value.kind : 'none').not.toBe('ok');
    expect(rowFor(undefined, SAMPLE_AGENT, 1)).toBe('no-data');
    expect(reader.reads).toHaveLength(1);
  });

  it('[ADWT-06] the reader scope is built again from the plan at each read, so a later read sees the limits it is given (valid)', async () => {
    const reader = fakeTelemetry();
    const { c } = contextOf(reader);
    const steps = stepsOf(c);
    await valueOf(steps.readTelemetry({ runs: [] }));
    await valueOf(steps.readTelemetry({ runs: [] }));
    expect(reader.scopes).toHaveLength(2);
    expect(reader.scopes[1]).toStrictEqual(reader.scopes[0]);
  });

  it('[ADWT-07] usageOfRun gives no-session for a run with no prompt, the reported usage when the reader has it, harness-reports-none for a plugin without tokens and no-telemetry for the rest (valid, invalid)', async () => {
    const reader = fakeTelemetry();
    const { c } = contextOf(reader);
    const input = {
      agentId: SAMPLE_AGENT,
      harness: 'claude',
      model: SAMPLE_MODEL,
      run: SENT,
      endedAt: 5,
    } as const;
    const none: WiringContext = {
      ...c,
      deps: {
        ...c.deps,
        harnesses: fakeHarnesses({}).map((plugin) =>
          plugin.id === 'opencode'
            ? { ...plugin, usage: { ...plugin.usage, tokens: 'none' } }
            : plugin,
        ),
      },
    };
    expect(await valueOf(usageOfRun(c, { ...input, run: sampleRun() }))).toStrictEqual(
      noSessionUsage(SAMPLE_PRICE_DATE),
    );
    expect(reader.usages).toHaveLength(0);
    expect(await valueOf(usageOfRun(c, input))).toStrictEqual(
      gapUsage('no-telemetry', SAMPLE_PRICE_DATE),
    );
    expect(await valueOf(usageOfRun(none, { ...input, harness: 'opencode' }))).toStrictEqual(
      gapUsage('harness-reports-none', SAMPLE_PRICE_DATE),
    );
    expect(await valueOf(usageOfRun(none, input))).toStrictEqual(
      gapUsage('no-telemetry', SAMPLE_PRICE_DATE),
    );
    const found = fakeTelemetry({ usage: () => doneOf(FOUND) });
    expect(await valueOf(usageOfRun(contextOf(found).c, input))).toBe(FOUND);
  });

  it('[ADWT-08] the job port tracePosted counts a trace with no usage as unknown and starts one late task, and counts a reported trace as known and starts only the single re-read after the late window (valid, invalid)', async () => {
    const started: string[] = [];
    const reader = fakeTelemetry();
    const { c } = contextOf(reader);
    const wired: WiringContext = {
      ...c,
      memory: { ...c.memory, start: (key) => started.push(key) },
    };
    const steps = stepsOf(wired);
    const ports = jobPortsOf(wired, {
      session: sessionDepsOf(wired, new Set<string>()),
      launch: launchDepsOf(wired, sessionDepsOf(wired, new Set<string>())),
      watch: steps.watchSlot,
      stand: steps.standOnBase,
    });
    const trace = (runID: string, usage: Usage) => ({
      slot: SAMPLE_SLOT,
      runId: runID,
      commentId: 7,
      endedAt: 5,
      usage,
      read: () => doneOf(usage),
      rebuild: () => 'TRACE',
    });
    await valueOf(
      ports.tracePosted(trace('r-unknown', gapUsage('no-telemetry', SAMPLE_PRICE_DATE))),
    );
    await valueOf(ports.tracePosted(trace('r-known', FOUND)));
    expect([...wired.memory.usageUnknown]).toStrictEqual(['r-unknown']);
    expect(started).toStrictEqual(['usage:r-unknown', 'usage-reread:r-known']);
  });
});
