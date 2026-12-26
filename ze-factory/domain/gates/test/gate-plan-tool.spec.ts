import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { planToolGate } from '../src/gate-plan-tool.ts';
import type { GateStep, PlanToolName } from '../src/index.ts';
import { setup } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const TOOLS = `${SAMPLE_MAIN_CLONE}/packages/tools`;
const SHAPE = `${TOOLS}/plan-shape/src/main.ts`;
const READERS = `${TOOLS}/plan-readers/src/main.ts`;
const COPY = `${SAMPLE_RUN_DIR}/logs/plan-task-1.md`;

function rule(tool: string, code: number, stdout: string): NonNullable<Setup['rules']>[number] {
  return { match: ['node', '--conditions=@better-effect/source', tool], output: { code, stdout } };
}

async function check(
  name: PlanToolName,
  s: Setup,
): Promise<{ readonly step: GateStep; readonly args: readonly string[] }> {
  const made = setup(s);
  const out = await run(
    planToolGate(made.deps, made.input, {
      name,
      copy: COPY,
      ...(name === 'plan-importers' ? { root: '/tree' } : {}),
    }),
  );
  return {
    step: out.kind === 'ok' ? out.value : { kind: 'failed', cause: `planToolGate ${out.kind}` },
    args: made.exec.calls.at(-1)?.args ?? [],
  };
}

describe('unit tests generated from this BDD description: Given a copy of a plan and a plan tool of the main clone, When the director runs the tool, Then the verdict lines of the tool pass or refuse the plan, and a tool with no verdict is a tool fault', () => {
  it('[GPT-01] a complete plan passes, and the copy is the last word of the command (valid)', async () => {
    const pass = 'plan-shape: the plan is complete (2 file blocks, 3 criteria).';
    const shape = await check('plan-tests', { rules: [rule(SHAPE, 0, pass)] });
    expect(shape.step).toStrictEqual({ kind: 'ok' });
    expect(shape.args.slice(-4)).toStrictEqual(['--require', 'tests', '--file', COPY]);
    const every = 'plan-readers: the plan lists every importer of a changed name.';
    const readers = await check('plan-importers', { rules: [rule(READERS, 0, every)] });
    expect(readers.step).toStrictEqual({ kind: 'ok' });
    expect(readers.args.slice(-6)).toStrictEqual([
      '--report',
      'importers',
      '--plan',
      COPY,
      '--root',
      '/tree',
    ]);
  });

  it('[GPT-02] each problem of the tool is one finding with its fix and with no guide line (invalid)', async () => {
    const output = [
      'plan-shape: the criterion 2 has no planned test.',
      'Fix: name it.',
      'Guide: g',
      'plan-shape: line 4 holds a template placeholder: "x".',
      'Fix: replace it.',
      'Guide: g',
    ].join('\n');
    const { step } = await check('plan-shape', { rules: [rule(SHAPE, 1, output)] });
    const logs = [`${SAMPLE_RUN_DIR}/logs/gate-1-plan-shape.log`];
    expect(step).toStrictEqual({
      kind: 'follow-up',
      gate: 'plan-tasks',
      findings: [
        {
          what: 'plan-shape: the criterion 2 has no planned test.\nFix: name it.',
          logs,
          exit: undefined,
        },
        {
          what: 'plan-shape: line 4 holds a template placeholder: "x".\nFix: replace it.',
          logs,
          exit: undefined,
        },
      ],
    });
  });

  it('[GPT-03] a missing tool, a usage exit, an unread plan and a pass code with no verdict are tool faults (exceptional)', async () => {
    const cases: readonly Setup[] = [
      { absent: [SHAPE] },
      { rules: [rule(SHAPE, 2, 'usage: plan-shape --guide <path>')] },
      { rules: [rule(SHAPE, 1, 'plan-shape: cannot read /x: gone.')] },
      { rules: [rule(SHAPE, 0, '')] },
    ];
    for (const s of cases) {
      const { step } = await check('plan-files', s);
      expect(step.kind === 'failed' ? step.cause : step.kind).toContain(
        'gate-tool-fault: plan-tasks: ',
      );
    }
  });
});
