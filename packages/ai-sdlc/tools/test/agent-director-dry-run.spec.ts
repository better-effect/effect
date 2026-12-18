import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { PickError } from '../pick/src/index.ts';
import type { GhFailure } from '../pick/src/index.ts';
import { DRY_RUN_HEAD, runDryRun } from '../agent-director/src/dry-run.ts';
import type { DirectorEnd, LoopDeps } from '../agent-director/src/loop-context.ts';
import type { BoardSource } from '../agent-director/src/candidates.ts';
import type { StartPlan } from '../agent-director/src/model.ts';
import { candidateRig, redIssue } from './support/agent-director/candidate-rig.ts';
import { testDeps } from './support/agent-director/context.ts';
import type { TestDeps } from './support/agent-director/context.ts';
import {
  sampleAnswer,
  sampleConfig,
  sampleFlags,
  samplePlan,
  SAMPLE_MAIN_CLONE,
  SAMPLE_MODEL,
} from './support/agent-director/fixtures.ts';
import { realTables } from './support/agent-director/real-tables.ts';
import { quietSteps } from './support/agent-director/quiet-steps.ts';

const CONFIG = sampleConfig();
const TEXTS: Readonly<Record<string, string>> = Object.freeze({
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]:
    '- `wip-plan`: 15. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: realTables()[0] ?? '',
  [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: realTables()[1] ?? '',
});

async function dry(
  source: BoardSource | undefined,
  patch: Partial<StartPlan> = {},
  texts: Readonly<Record<string, string>> = TEXTS,
): Promise<{ readonly parts: TestDeps; readonly end: DirectorEnd | undefined }> {
  const parts = testDeps({ steps: quietSteps(), texts });
  const deps: LoopDeps = source === undefined ? parts.deps : { ...parts.deps, board: () => source };
  const plan = { ...parts.plan, flags: sampleFlags({ dryRun: true }), ...patch };
  const result = await run(runDryRun(plan, deps), {}, { clock: parts.clock });
  return { parts, end: result.kind === 'ok' ? result.value : undefined };
}

describe('dry-run: unit tests generated from this BDD description: Given a board and a plan with a dry run flag, When the dry run runs, Then it names the pick of each slot, writes nothing, starts no session and ends with 0; a board or knowledge that cannot be read ends with 1', () => {
  it('[ADDR-01] a free slot names the item it would take and nothing is written', async () => {
    const rig = candidateRig({ issues: [redIssue(7)] });
    const { parts, end } = await dry(rig.ports.source);
    expect(end?.exit).toBe(0);
    expect(end?.lines[0]).toBe(DRY_RUN_HEAD);
    expect(end?.lines.join('\n')).toContain('mbp-worker-1 would take #7 (red) item 7');
    expect(end?.lines.join('\n')).toContain(`on ${SAMPLE_MODEL}`);
    expect(parts.files.written).toHaveLength(0);
    expect(parts.tracker.calls).toStrictEqual([]);
    expect(parts.herdr.calls).toStrictEqual([]);
  });

  it('[ADDR-02] two slots take two different items', async () => {
    const rig = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
    const answer = sampleAnswer({
      lines: [{ harness: 'claude', model: SAMPLE_MODEL, workers: 2 }],
    });
    const { end } = await dry(rig.ports.source, { answer });
    const text = end?.lines.join('\n') ?? '';
    expect(text).toContain('mbp-worker-1 would take #7');
    expect(text).toContain('mbp-worker-2 would take #8');
  });

  it('[ADDR-03] a board with no item says that the slot has nothing to take', async () => {
    const rig = candidateRig({ issues: [], numbers: [] });
    const { end } = await dry(rig.ports.source);
    expect(end?.exit).toBe(0);
    expect(end?.lines.join('\n')).toContain('mbp-worker-1 has nothing to take');
  });

  it('[ADDR-04] --only skips an item that is not listed', async () => {
    const rig = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
    const flags = sampleFlags({ dryRun: true, only: [8] });
    const { end } = await dry(rig.ports.source, { flags });
    expect(end?.lines.join('\n')).toContain('would take #8');
    expect(end?.lines.join('\n')).not.toContain('would take #7');
  });

  it('[ADDR-05] --first puts the named item before the others', async () => {
    const rig = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
    const flags = sampleFlags({ dryRun: true, first: [8] });
    const { end } = await dry(rig.ports.source, { flags });
    expect(end?.lines.join('\n')).toContain('would take #8');
  });

  it('[ADDR-06] a board that cannot be read ends with exit 1 and no pick line', async () => {
    const source: BoardSource = {
      board: () =>
        op<{ errors: GhFailure }>('failing-board')(async (ctx) => {
          await Promise.resolve();
          return ctx.fail(new PickError({ message: 'gh down' }));
        }),
    };
    const { parts, end } = await dry(source);
    expect(end?.exit).toBe(1);
    expect(end?.lines.join('\n')).toContain('the board cannot be read');
    expect(parts.files.written).toHaveLength(0);
  });

  it('[ADDR-07] a process file that is missing ends with exit 1 and names the problem', async () => {
    const rig = candidateRig({ issues: [redIssue(7)] });
    const { end } = await dry(rig.ports.source, {}, {});
    expect(end?.exit).toBe(1);
    expect(end?.lines.join('\n')).toContain('the process knowledge cannot be read');
  });

  it('[ADDR-08] --max-items limits the slots that are asked', async () => {
    const rig = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
    const answer = sampleAnswer({
      lines: [{ harness: 'claude', model: SAMPLE_MODEL, workers: 2 }],
    });
    const flags = sampleFlags({ dryRun: true, maxItems: 1 });
    const { end } = await dry(rig.ports.source, { answer, flags });
    expect(end?.lines.filter((line) => line.includes('would take'))).toHaveLength(1);
  });

  it('[ADDR-09] the plan stays a plan: samplePlan has no dry-run flag by default', () => {
    expect(samplePlan().flags.dryRun).toBe(false);
  });
});
