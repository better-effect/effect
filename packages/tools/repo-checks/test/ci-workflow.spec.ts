import { describe, expect, it } from '@rstest/core';
import {
  GATE_COMMANDS,
  TOOLS_COMMAND,
  checkScript,
  gateScript,
  readRepoFile,
  sampleJob,
  sampleStep,
  setupSteps,
  stepsOf,
  targetsOfStep,
  workflow,
  yamlLines,
} from './support/ci-workflow-test-support.ts';

const PROJECT_FILE = 'tools/project.json';

const CHANGED_LINT = 'changed-lint';

const CHANGED_LINT_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/changed-lint.ts --base origin/main';

const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;

function targetsIn(text: string): readonly string[] {
  return [...new Set(stepsOf(text).flatMap(targetsOfStep))].toSorted();
}

function toolTarget(name: string): unknown {
  const project: unknown = JSON.parse(readRepoFile(PROJECT_FILE));
  return Reflect.get(Object(Reflect.get(Object(project), 'targets')), name);
}

function checkTargets(): readonly string[] {
  return CHECK_TARGETS.exec(checkScript())?.[1]?.split(',') ?? [];
}

function missingTargets(targets: readonly string[], workflowText: string): readonly string[] {
  const covered = targetsIn(workflowText);
  return targets.filter((target) => !covered.includes(target));
}

describe('[ci-workflow] CI workflow runs the pnpm check gates', () => {
  it('[CI-01] the workflow token can only read', () => {
    const text = workflow();
    expect(text).toMatch(/^\s*permissions:\s*\{?\s*contents:\s*read\b/m);
    expect(yamlLines(text).filter((line) => /:\s*write/.test(line))).toStrictEqual([]);
  });

  it('[CI-02] the workflow runs the same gate targets as pnpm check', () => {
    const text = workflow();
    expect(targetsIn(text)).toStrictEqual([...checkTargets()].toSorted());
    const steps = [...stepsOf(text), ...setupSteps()];
    const owners = GATE_COMMANDS.map((command) =>
      steps.findIndex((step) => gateScript(step) === command),
    );
    expect(owners).not.toContain(-1);
    expect(new Set(owners).size).toBe(GATE_COMMANDS.length);
    expect(owners.map((owner) => steps[owner]?.name ?? '')).not.toContain('');
  });

  it('[CI-03] a gate dropped from the workflow is reported', () => {
    const dropped = workflow().replaceAll('banned-words', '');
    expect(missingTargets(checkTargets(), dropped)).toStrictEqual(['banned-words']);

    const toolsTargets = ['banned-words', 'clean-room'];
    const real = sampleJob([sampleStep('tools', [`${TOOLS_COMMAND} --output-style=static`])]);
    expect(missingTargets(toolsTargets, real)).toStrictEqual([]);
    const idle = [
      sampleJob([sampleStep('quoted', [`echo "${TOOLS_COMMAND}"`])]),
      sampleJob([sampleStep('here-document', ['cat <<TEXT', TOOLS_COMMAND, 'TEXT'])]),
      sampleJob([sampleStep('ignored', [`${TOOLS_COMMAND} || true`])]),
      sampleJob([sampleStep('skipped', [TOOLS_COMMAND], ['if: false'])]),
      sampleJob([sampleStep('tolerated', [TOOLS_COMMAND], ['continue-on-error: true'])]),
      sampleJob([sampleStep('skipped job', [TOOLS_COMMAND])], ['if: false']),
    ];
    expect(idle.map(targetsIn)).toStrictEqual(idle.map(() => []));
  });

  it('[CI-04] pnpm check runs banned-words', () => {
    expect(checkTargets()).toContain('banned-words');
  });

  it('[CI-10] pnpm check runs changed-lint and the tools target compares with origin/main', () => {
    expect(checkTargets()).toContain(CHANGED_LINT);
    expect(toolTarget(CHANGED_LINT)).toMatchObject({
      cache: false,
      options: { command: CHANGED_LINT_COMMAND },
    });
  });

  it('[CI-12] [regression] a repeated test target in another step remains visible', () => {
    const text = workflow();
    const next = '      - name: Vocabulary check';
    const extra = 'pnpm nx run-many -t lint,test -p tools';
    const step = [...sampleStep('Extra test step', [extra]), next].join('\n');
    expect(targetsIn(text.replace(next, step))).toStrictEqual(
      [...targetsIn(text), 'test'].toSorted(),
    );
  });
});
