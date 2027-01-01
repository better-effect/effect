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
import type { Step } from './support/ci-workflow-test-support.ts';

const PROJECT_FILE = 'tools/project.json';

const CHANGED_LINT = 'changed-lint';

const CHANGED_LINT_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/changed-lint.ts --base origin/main';

const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;

const TEST_COMMANDS: readonly string[] = [
  'pnpm nx affected -t test --exclude=cli,tools,tools-repo-checks --base=origin/main',
  'pnpm nx run cli:test',
  'pnpm nx run-many -t "$TARGETS" -p tools',
  'pnpm nx run tools-repo-checks:test',
];

const NX = /(?:^|\/)nx(?:@.+|\.js)?$/;

const PNPM = /(?:^|\/)pnpm(?:@.+)?$/;

const NX_NAMES = /^(?:-p|--projects?|--exclude)$/;

const PNPM_NAMES = /^(?:-C|--dir|-F|--filter|--filter-prod)$/;

const TEST_TARGET = /^(?:t|test(?:-[\w-]+)?)$/;

const UNRESOLVED = /[!$*?[{]/;

const TEST_SCRIPT = /^(?:check|t|test|tst)$|^\/.*\/$|[$*?{]/;

const EMPTY_VALUE = /""|''|=(?=\s)/g;

const WORD_BREAK = /[\s=<>;&|()]+/;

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

function valuesOf(words: readonly string[], names: RegExp): readonly string[] {
  return words.filter((word, index) => word.includes('$') || !names.test(words[index - 1] ?? ''));
}

function isTestTarget(word: string): boolean {
  if (UNRESOLVED.test(word)) return true;
  const targets = word.split(',').map((item) => item.split(':')[1] ?? item);
  return targets.some((target) => TEST_TARGET.test(target));
}

function wordsOf(line: string): readonly string[] {
  return line
    .replaceAll(EMPTY_VALUE, ' - ')
    .replaceAll('`', ' $ ')
    .replaceAll(/["'\\]/g, '')
    .split(WORD_BREAK);
}

function runsTest(line: string): boolean {
  const words = wordsOf(line);
  return words.some((word, index) => {
    const rest = words.slice(index + 1);
    if (NX.test(word)) return valuesOf(rest, NX_NAMES).some(isTestTarget);
    if (!PNPM.test(word)) return false;
    const end = rest.findIndex((value) => NX.test(value));
    const before = end === -1 ? rest : rest.slice(0, end);
    return valuesOf(before, PNPM_NAMES).some((value) => TEST_SCRIPT.test(value));
  });
}

function linesOf(script: string): readonly string[] {
  const joined = script.replaceAll(/"[^"]*"|'[^']*'/g, (text) => text.replaceAll('\n', ' '));
  return joined.split('\n');
}

function testCommandsOf(steps: readonly Step[]): readonly string[] {
  return steps
    .flatMap((step) => linesOf(step.run))
    .map((line) => line.trim().replace(/ --output-style=[\w-]+$/, ''))
    .filter(runsTest);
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

  it('[CI-12] [regression] only the four known steps run a test target', () => {
    const steps = [...stepsOf(workflow()), ...setupSteps()];
    expect(testCommandsOf(steps)).toStrictEqual(TEST_COMMANDS);
  });

  it('[CI-13] [regression] one more step that runs a test target is reported', () => {
    const next = '      - name: Vocabulary check';
    const extra = 'pnpm nx run-many -t lint,test -p tools';
    const step = [...sampleStep('Extra', [extra]), next].join('\n');
    const steps = stepsOf(workflow().replace(next, step));
    expect(testCommandsOf(steps)).toStrictEqual([...TEST_COMMANDS, extra]);
  });

  it('[CI-14] [regression] only test invocations add a command to the four known ones', () => {
    const runs = [
      'pnpm nx run tools:test',
      'pnpm nx run tools:test-docs',
      'pnpm nx test cli',
      'pnpm nx run --verbose tools:test:ci',
      'npx nx affected --targets=build,test',
      'pnpm nx run-many -t lint test -p tools',
      'pnpm nx run-many -t "lint, test" -p tools',
      'echo "pnpm nx run tools:test"',
      'pnpm nx run-many -t ${{ matrix.targets }} -p tools',
      'pnpm nx run-many -t lint -t test -p tools',
      'pnpm nx run-many -t test -t lint -p tools',
      'pnpm nx run-many --targets=lint --targets=test -p tools',
      'pnpm nx affected -t lint --target=test --base=origin/main',
      'pnpm nx affected -t=test',
      'pnpm nx run "tools:test"',
      'pnpm nx run tools:"$TARGET"',
      'pnpm nx run "$TASK"',
      'pnpm nx run tools:test>results.log',
      'pnpm nx run tools:test|tee results.log',
      'pnpm nx show projects | pnpm nx run tools:test',
      'pnpm nx show projects && pnpm nx run tools:test',
      'pnpm nx run tools:test\r',
      'pnpm test',
      'pnpm run test',
      'pnpm run check',
      'pnpm -w test',
      'pnpm nx run tools:test || echo failed',
      'pnpm --dir "." run check',
      'pnpm run --silent test',
      'pnpm -C "some folder" run test',
      'pnpm --dir="some folder" run check',
      'pnpm nx run --output-style=static tools:test',
      'pnpm nx run --configuration=ci tools:test',
      'pnpm nx run -c ci tools:test',
      'pnpm nx --output-style=static run tools:test',
      'out="$(pnpm nx run tools:test)"',
      'pnpm nx t cli',
      'pnpm nx run cli:t',
      'pnpm t',
      'pnpm tst',
      'pnpm run "$SCRIPT"',
      'pnpm exec nx run tools:test',
      'node_modules/.bin/nx run tools:test',
      'pnpm nx --project cli test',
      'pnpm nx run-many -t "test*" -p tools',
      'out=`pnpm nx run tools:test`',
      'pnpm nx run tools:$(node pick.js)',
      'pnpm nx run-many -p "$(node pick.js)" -t test',
      'pnpm nx run --args="a|b" tools:test',
      'pnpm nx run 2>&1 tools:test',
      'pnpm nx run tools:test&>results.log',
      'pnpm nx run tools:test&>>results.log',
      'pnpm nx run-many -p tools -t test&>results.log',
      'pnpm nx affected -t lint,test&>>results.log',
      'pnpm test&>results.log',
      'pnpm run check&>>results.log',
      'pnpm nx run tools:test&>results.log && pnpm nx run cli:build',
      'pnpm nx run "tools:test"&>"results.log"',
      'pnpm nx run >"nx (1).log" tools:test',
      'pnpm nx run >"pnpm|output.log" tools:test',
      'pnpm nx run --args="nx|build" tools:test',
      'pnpm nx run tools:test &> results.log',
      'pnpm nx run tools:test &>> results.log',
      'pnpm nx run tools:test>>results.log',
      'pnpm nx run tools:test>&results.log',
      'pnpm nx run tools:test 2>&1',
      'pnpm nx run &>results.log tools:test',
      'pnpm nx run >"output (1).log" tools:test',
      'pnpm nx run >"output|log" tools:test',
      'pnpm nx run tools:test |& tee results.log',
      'pnpm nx run tools:test & wait',
      'pnpm nx run --exclude="" tools:test',
      'pnpm nx run tools:`node pick.js`',
      'pnpm nx run-many -t "t[e]st" -p tools',
      'pnpm run "/^test/"',
    ];
    const others = [
      '',
      'pnpm nx run test:build',
      'pnpm nx run-many -t build -p test',
      'pnpm nx run-many -t tested-reuse,typecheck -p tools',
      'pnpm nx run-many -t lint -t build -p test',
      'pnpm nx affected -t build --exclude=test',
      'pnpm nx run cli:e2e',
      'pnpm nx show projects --type=lib',
      'pnpm install',
      'pnpm --dir test run build',
      'pnpm --filter test build',
      'pnpm nx run-many -t build --projects test',
      'pnpm nx run --output-style=static tools:build',
      'out="$(pnpm nx show projects --affected --json)"',
      'pnpm nx run tools:build&>results.log',
      'pnpm nx run tools:build&>>results.log',
      'pnpm nx run >"nx (1).log" tools:build',
    ];
    const text = workflow();
    const next = '      - name: Vocabulary check';
    const added = (...lines: readonly string[]): readonly string[] => {
      const step = [...sampleStep('Extra', lines), next].join('\n');
      return testCommandsOf(stepsOf(text.replace(next, () => step))).slice(TEST_COMMANDS.length);
    };
    expect(runs.filter((line) => added(line).length !== 1)).toStrictEqual([]);
    expect(others.filter((line) => added(line).length !== 0)).toStrictEqual([]);
    const both = 'pnpm test; pnpm nx run tools:test';
    expect(added(both, both)).toStrictEqual([both, both]);
    expect(added('pnpm nx run --args="a', 'b" tools:test')).toStrictEqual([
      'pnpm nx run --args="a b" tools:test',
    ]);
    expect(added('pnpm nx run --args="it\'s', 'b" tools:test')).toStrictEqual([
      'pnpm nx run --args="it\'s b" tools:test',
    ]);
    expect(added('pnpm nx run --args=\'5" wide', "b' tools:test")).toStrictEqual([
      "pnpm nx run --args='5\" wide b' tools:test",
    ]);
    expect(added('echo "it\'s"', 'pnpm nx run --args="a', 'b" tools:test')).toStrictEqual([
      'pnpm nx run --args="a b" tools:test',
    ]);
  });
});
