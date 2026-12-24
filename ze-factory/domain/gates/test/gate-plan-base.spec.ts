import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { planBaseGate } from '../src/gate-plan-base.ts';
import type { GateStep } from '../src/index.ts';
import { MAIN_SHA, setup } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const TOOL = `${SAMPLE_MAIN_CLONE}/packages/tools/plan-base-check/src/main.ts`;
const COPY = `${SAMPLE_RUN_DIR}/logs/plan-base-1.md`;
const GUIDE = `${SAMPLE_MAIN_CLONE}/ai-sdlc/common-knowledge/planning/plan-sections.md`;
const LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-plan-base.log`;
const MAIN_NOW = `The sha of origin/main is now ${MAIN_SHA}: write it in the "Base:" line.`;

function rule(code: number, stdout: string): NonNullable<Setup['rules']>[number] {
  return { match: ['node', '--conditions=@better-effect/source', TOOL], output: { code, stdout } };
}

async function check(s: Setup = {}): Promise<{ step: GateStep; made: ReturnType<typeof setup> }> {
  const made = setup(s);
  const out = await run(planBaseGate(made.deps, made.input, COPY));
  return {
    step: out.kind === 'ok' ? out.value : { kind: 'failed', cause: `planBaseGate ${out.kind}` },
    made,
  };
}

function whatOf(step: GateStep): string {
  return step.kind === 'follow-up' ? step.findings.map((found) => found.what).join('; ') : '';
}

describe('the plan-base gate: unit tests generated from this BDD description: Given a copy of the plan body in the run folder and the plan-base tool of the main clone, When the gate fetches main and runs the tool on the copy, Then a body that lists no changed file passes (GPB-01), a listed file that changed, a missing Base line and a Base that is not on main are a plan-base follow-up with the tool lines and the plan exits (GPB-02, GPB-03), a missing tool, a usage exit, a runner line or a log with no verdict line end with gate-tool-fault (GPB-05), a failed fetch is a runner fault (GPB-08), and the command is the configured planBase with the copy last, run in the main clone (GPB-09), a pass carries the sha of origin/main that it was checked at, so that the director can move a Base that is behind main with no follow-up (GPB-10), a follow-up for a changed file names the files, says that only they are measured again and gives the sha of origin/main (GPB-11), and an unread sha of origin/main changes no verdict (GPB-12)', () => {
  it('[GPB-01] a body that lists no changed file passes (valid)', async () => {
    const { step } = await check({
      rules: [
        rule(0, 'plan-base-check: no listed file changed on main since the plan base 7566a135.'),
      ],
    });
    expect(step).toStrictEqual({ kind: 'ok', main: MAIN_SHA });
  });

  it('[GPB-02] a listed file that changed on main since Base is a plan-base follow-up with the tool lines and the plan exits (invalid)', async () => {
    const { step } = await check({
      rules: [
        rule(
          1,
          [
            'plan-base-check: 1 listed file changed on main since the plan base 67508cc3.',
            'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.',
            '  .changeset/lint.md (changed in #3545)',
            'Guide: /main/ai-sdlc/common-knowledge/planning/plan-sections.md',
          ].join('\n'),
        ),
      ],
    });
    expect(step).toStrictEqual({
      kind: 'follow-up',
      gate: 'plan-base',
      findings: [
        {
          what: `plan-base-check: 1 listed file changed on main since the plan base 67508cc3. Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha. Files: .changeset/lint.md (changed in #3545). Measure only these files again: no other file that the plan lists changed on main. ${MAIN_NOW}`,
          logs: [LOG],
          exit: undefined,
        },
      ],
    });
  });

  it('[GPB-03] no Base line, or a Base that is not on origin/main, is a follow-up (invalid)', async () => {
    const none = await check({
      rules: [
        rule(
          1,
          'plan-base-check: the plan has no "Base:" line.\nFix: add a line "Base: <sha>" with the output of: git rev-parse origin/main\nGuide: g',
        ),
      ],
    });
    expect(whatOf(none.step)).toBe(
      `plan-base-check: the plan has no "Base:" line. Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main ${MAIN_NOW}`,
    );
    const unknown = await check({
      rules: [
        rule(
          1,
          'plan-base-check: "Base:" names abc123, which is not a commit on origin/main.\nFix: set "Base:" to a sha on origin/main, for example the output of: git rev-parse origin/main\nGuide: g',
        ),
      ],
    });
    expect(unknown.step).toMatchObject({ kind: 'follow-up', gate: 'plan-base' });
  });

  it('[GPB-05] a missing tool, a usage exit, a runner line, a log with no verdict line and a timeout end with gate-tool-fault (exceptional)', async () => {
    const missing = await check({ absent: [TOOL] });
    expect(missing.step).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: plan-base: the main clone has no ${TOOL}; install the main clone`,
    });
    const usage = await check({ rules: [rule(2, 'usage: plan-base-check --guide <path>')] });
    expect(usage.step).toMatchObject({ kind: 'failed' });
    expect(usage.step.kind === 'failed' ? usage.step.cause : '').toContain(
      'gate-tool-fault: plan-base: exited with 2 and printed no verdict line',
    );
    for (const line of [
      'plan-base-check: /work is not a git repository.',
      'plan-base-check: there is no origin/main ref. Fix: run git fetch origin.',
    ]) {
      const runner = await check({ rules: [rule(1, line)] });
      expect(runner.step).toStrictEqual({
        kind: 'failed',
        cause: `gate-tool-fault: plan-base: ${line}`,
      });
    }
    const silent = await check({ rules: [rule(1, 'Segmentation fault')] });
    expect(silent.step.kind === 'failed' ? silent.step.cause : '').toContain(
      'gate-tool-fault: plan-base: exited with 1 and printed no verdict line',
    );
    const passWithNoLine = await check({ rules: [rule(0, 'all fine')] });
    expect(passWithNoLine.step.kind).toBe('failed');
  });

  it('[GPB-08] a failed fetch of the main clone is a runner fault and the tool does not run (exceptional)', async () => {
    const { step, made } = await check({
      tweak: (git) => {
        git.failNext('fetch', 'fatal: no route', 'fetch-failed: no route');
        return git;
      },
    });
    expect(step).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: plan-base: git fetch: fetch-failed: no route',
    });
    expect(made.exec.calls).toHaveLength(0);
  });

  it('[GPB-09] the command is the configured planBase with the copy last, run in the main clone and not heavy (valid)', async () => {
    const { made } = await check({
      rules: [rule(0, 'plan-base-check: no listed file changed on main since the plan base 1.')],
    });
    const [call] = made.exec.calls;
    expect(call).toMatchObject({
      command: 'node',
      args: [
        '--conditions=@better-effect/source',
        TOOL,
        '--guide',
        GUIDE,
        '--cwd',
        SAMPLE_MAIN_CLONE,
        '--file',
        COPY,
      ],
      cwd: SAMPLE_MAIN_CLONE,
      heavy: false,
      logFile: LOG,
    });
    expect(made.exec.calls).toHaveLength(1);
  });

  it('[GPB-10] [regression] a Base behind main with no listed file changed passes and carries the sha of origin/main, read before the tool runs (valid)', async () => {
    const { step, made } = await check({
      rules: [
        rule(0, 'plan-base-check: no listed file changed on main since the plan base 7566a135.'),
      ],
    });
    expect(step).toStrictEqual({ kind: 'ok', main: MAIN_SHA });
    expect(
      made.git.calls.filter((call) => call.method === 'revParse').map((call) => call.args),
    ).toStrictEqual([['origin/main', SAMPLE_MAIN_CLONE]]);
  });

  it('[GPB-11] [regression] a follow-up for changed files names each file, says that only they are measured again, and gives the sha of origin/main (invalid)', async () => {
    const { step } = await check({
      rules: [
        rule(
          1,
          [
            'plan-base-check: 2 listed files changed on main since the plan base 67508cc3.',
            'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.',
            '  packages/a/src/a.ts (changed in #3545)',
            '  packages/b/src/b.ts',
            'Guide: g',
          ].join('\n'),
        ),
      ],
    });
    const what = whatOf(step);
    expect(what).toContain('Files: packages/a/src/a.ts (changed in #3545); packages/b/src/b.ts.');
    expect(what).toContain(
      'Measure only these files again: no other file that the plan lists changed on main.',
    );
    expect(what.endsWith(MAIN_NOW)).toBe(true);
  });

  it('[GPB-12] an unread sha of origin/main changes no verdict: the pass carries no sha and the follow-up has no sha sentence (exceptional)', async () => {
    const unread = (git: Parameters<NonNullable<Setup['tweak']>>[0]) => {
      git.failNext('revParse', 'fatal: bad ref');
      return git;
    };
    const passed = await check({
      tweak: unread,
      rules: [rule(0, 'plan-base-check: no listed file changed on main since the plan base 1.')],
    });
    expect(passed.step).toStrictEqual({ kind: 'ok' });
    const refused = await check({
      tweak: unread,
      rules: [rule(1, 'plan-base-check: the plan has no "Base:" line.\nFix: add it\nGuide: g')],
    });
    expect(whatOf(refused.step)).toBe('plan-base-check: the plan has no "Base:" line. Fix: add it');
  });
});
