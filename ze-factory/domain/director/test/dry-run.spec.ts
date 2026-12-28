import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { PICK_LIMIT, PickError } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { DRY_RUN_HEAD, runDryRun } from '../src/dry-run.ts';
import type { DirectorEnd, LoopDeps } from '../src/loop-context.ts';
import type { BoardSource } from '@better-effect/zf-claims';
import type { StartPlan } from '@better-effect/zf-model';
import { candidateRig, comment, redIssue } from '@better-effect/zf-claims/testkit';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';
import {
  sampleAnswer,
  sampleConfig,
  sampleFlags,
  samplePlan,
  SAMPLE_MAIN_CLONE,
  SAMPLE_MODEL,
  realTables,
  sampleVendorPolicy,
} from '@better-effect/zf-testkit';
import { quietSteps } from './support/quiet-steps.ts';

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
    expect(parts.core.calls).toStrictEqual([]);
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

  it('[ADDR-20] with one open PR left below the limit of the config the second slot has nothing to take (invalid)', async () => {
    const rig = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
    const answer = sampleAnswer({
      lines: [{ harness: 'claude', model: SAMPLE_MODEL, workers: 2 }],
    });
    const config = sampleConfig({ flow: { maxOpenPrs: 1, softOpenPrs: 0, planBuffer: 0 } });
    const { end } = await dry(rig.ports.source, { answer, config });
    const text = end?.lines.join('\n') ?? '';
    expect(text).toContain('mbp-worker-1 would take #7');
    expect(text).toContain('mbp-worker-2 has nothing to take');
  });

  it('[ADDR-21] with flow.startedFirst a stopped P3 plan is named before a fresh P1 plan, and without the key after it (valid, invalid)', async () => {
    const rig = candidateRig({
      issues: [
        redIssue(7, ['stage:plan', 'priority:P1']),
        redIssue(8, ['stage:plan', 'priority:P3']),
      ],
      numbers: [7, 8],
      comments: { 8: [comment(1, '2026-12-17T09:00:00Z', 'RELEASED stage=plan reason=stopped')] },
    });
    const flow = { maxOpenPrs: 0, softOpenPrs: 0, planBuffer: 0 };
    const on = sampleConfig({ flow: { ...flow, startedFirst: true } });
    const started = await dry(rig.ports.source, { config: on });
    expect(started.end?.lines.join('\n')).toContain('would take #8 (plan)');
    const old = await dry(rig.ports.source, { config: sampleConfig({ flow }) });
    expect(old.end?.lines.join('\n')).toContain('would take #7 (plan)');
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

  it('[ADDR-10] --states skips an item whose state is not listed, and a state that is listed is taken (invalid)', async () => {
    const rig = candidateRig({ issues: [redIssue(7), redIssue(8)], numbers: [7, 8] });
    const none = await dry(rig.ports.source, {
      flags: sampleFlags({ dryRun: true, states: ['plan'] }),
    });
    expect(none.end?.lines.join('\n')).toContain('mbp-worker-1 has nothing to take');
    expect(none.end?.lines.join('\n')).not.toContain('would take');
    const red = await dry(rig.ports.source, {
      flags: sampleFlags({ dryRun: true, states: ['red'] }),
    });
    expect(red.end?.lines.join('\n')).toContain('would take #7 (red)');
  });

  it('[ADDR-13] an item in plan review is named once with its whole state, not once for each review category (valid)', async () => {
    const rig = candidateRig({ issues: [redIssue(7, ['stage:plan-review'])] });
    const { end } = await dry(rig.ports.source);
    const text = end?.lines.join('\n') ?? '';
    expect(text).toContain('mbp-worker-1 would take #7 (plan-review) item 7');
    expect(text).not.toContain('plan-review:');
  });

  it('[ADDR-14] a plan of the vendor of the slot goes to it only when the models file names that vendor as a same-vendor reviewer (valid, invalid)', async () => {
    const rig = candidateRig({
      issues: [redIssue(7, ['stage:plan-review'])],
      comments: {
        7: [comment(1, '2026-12-18T09:00:00Z', 'PLAN READY round=1 planner=other model=claude-1')],
      },
    });
    const closed = await dry(rig.ports.source);
    expect(closed.end?.lines.join('\n')).toContain('mbp-worker-1 has nothing to take');
    const vendorPolicy = { ...sampleVendorPolicy(), sameVendorReviewers: ['claude'] };
    const open = await dry(rig.ports.source, { vendorPolicy });
    expect(open.end?.lines.join('\n')).toContain('would take #7 (plan-review)');
  });

  it('[ADDR-15] more slots than one page of the pick each name their own item (valid)', async () => {
    const numbers = Array.from({ length: PICK_LIMIT + 2 }, (_, index) => index + 1);
    const rig = candidateRig({ issues: numbers.map((number) => redIssue(number)), numbers });
    const answer = sampleAnswer({
      lines: [{ harness: 'claude', model: SAMPLE_MODEL, workers: numbers.length }],
    });
    const { end } = await dry(rig.ports.source, { answer });
    expect(end?.lines.filter((line) => line.includes('would take'))).toHaveLength(numbers.length);
  });

  it('[ADDR-11] a decide line goes to a slot whose model is not listed in decide.excludedModels, and the slot of a listed model has nothing to take (valid, invalid)', async () => {
    const rig = candidateRig({
      issues: [
        {
          ...redIssue(7, ['kind:decision', 'stage:decide']),
          body: 'The question.\nAsker-vendor: gpt',
        },
      ],
    });
    const open = await dry(rig.ports.source);
    expect(open.end?.lines.join('\n')).toContain('would take #7 (decide)');
    const config = sampleConfig({
      decide: { excludedModels: [SAMPLE_MODEL], questionsToQuorum: false },
    });
    const closed = await dry(rig.ports.source, { config });
    expect(closed.end?.lines.join('\n')).toContain('mbp-worker-1 has nothing to take');
    expect(closed.end?.lines.join('\n')).not.toContain('would take');
  });

  it('[ADDR-12] a listed model still takes a line in another state in a dry run (exceptional)', async () => {
    const rig = candidateRig({ issues: [redIssue(7)] });
    const config = sampleConfig({
      decide: { excludedModels: [SAMPLE_MODEL], questionsToQuorum: false },
    });
    const { end } = await dry(rig.ports.source, { config });
    expect(end?.lines.join('\n')).toContain('would take #7 (red)');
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

  it('[ADLP-91] the dry run reads the board with the trusted logins of the plan config (valid)', async () => {
    const rig = candidateRig({ issues: [redIssue(7)] });
    const parts = testDeps({ steps: quietSteps(), texts: TEXTS });
    const seen: (readonly string[])[] = [];
    const deps: LoopDeps = {
      ...parts.deps,
      board: (_repository, trustedLogins) => {
        seen.push(trustedLogins);
        return rig.ports.source;
      },
    };
    const plan = {
      ...parts.plan,
      flags: sampleFlags({ dryRun: true }),
      config: sampleConfig({ trustedLogins: ['octo-bot'] }),
    };
    const result = await run(runDryRun(plan, deps), {}, { clock: parts.clock });
    expect(result.kind).toBe('ok');
    expect(seen).toStrictEqual([['octo-bot']]);
  });
});
