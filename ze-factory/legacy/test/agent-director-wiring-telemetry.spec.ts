import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { fakeClock, ok, panic, run, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { Usage } from '../agent-director/src/documents.ts';
import { launchDepsOf, sessionDepsOf } from '../agent-director/src/wiring-deps.ts';
import type { WiringContext } from '../agent-director/src/loop-context.ts';
import { newMemory } from '../agent-director/src/loop-context.ts';
import { rowFor } from '../agent-director/src/loop-telemetry.ts';
import { serialLock } from '../agent-director/src/serial-lock.ts';
import type { TelemetryCell } from '../agent-director/src/telemetry-types.ts';
import { attemptsOf, finishDepsOf } from '../agent-director/src/wiring-finish.ts';
import { jobPortsOf } from '../agent-director/src/wiring-jobs.ts';
import { stepsOf } from '../agent-director/src/wiring.ts';
import { testDeps } from './support/agent-director/context.ts';
import type { TestOverrides } from './support/agent-director/context.ts';
import { memoryAttempts } from './support/agent-director/effects-bench.ts';
import { fakeTelemetry } from './support/agent-director/fake-telemetry.ts';
import type { FakeTelemetry } from './support/agent-director/fake-telemetry.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_SLOT,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from './support/agent-director/fixtures.ts';

const COMMON_DIR = '/clone/.git';
const FOUND: Usage = Object.freeze({ tokens: 120, cost: 3 });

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

  it('[ADWT-02] the job usage of a slot asks the reader for the agent and the run of that slot, and a slot without a record for itself and no run (valid, exceptional)', async () => {
    const reader = fakeTelemetry({ usage: () => doneOf(FOUND) });
    const { c } = contextOf(reader);
    const steps = stepsOf(c);
    const ports = jobPortsOf(c, {
      session: sessionDepsOf(c, new Set<string>()),
      launch: launchDepsOf(c, sessionDepsOf(c, new Set<string>())),
      watch: steps.watchSlot,
      stand: steps.standOnBase,
    });
    expect(await valueOf(ports.usageOf(SAMPLE_SLOT, 0))).toBe(FOUND);
    expect(await valueOf(ports.usageOf('stranger', 0))).toBe(FOUND);
    expect(reader.usages).toStrictEqual([
      { agentId: SAMPLE_AGENT, runId: sampleRun().runId },
      { agentId: 'stranger', runId: '' },
    ]);
  });

  it('[ADWT-03] the finish usage of a held run asks the reader, and a run that no slot holds has unknown usage without a read (valid, invalid)', async () => {
    const reader = fakeTelemetry({ usage: () => doneOf(FOUND) });
    const { c } = contextOf(reader);
    const finish = finishDepsOf(c, { commonDir: COMMON_DIR });
    expect(await valueOf(finish.usageOf(sampleRun()))).toBe(FOUND);
    expect(reader.usages).toStrictEqual([{ agentId: SAMPLE_AGENT, runId: sampleRun().runId }]);
    expect(await valueOf(finish.usageOf(sampleRun({ runId: 'unheld' })))).toStrictEqual({
      tokens: 'unknown',
      cost: 'unknown',
    });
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
});
