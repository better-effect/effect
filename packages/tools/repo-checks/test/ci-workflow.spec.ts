import { describe, expect, it } from '@rstest/core';
import {
  GATE_COMMANDS,
  SYNC_COMMAND,
  TOOLS_COMMAND,
  checkScript,
  gateScript,
  jobsOf,
  ownKeys,
  readRepoFile,
  sampleJob,
  sampleStep,
  setupAction,
  setupSteps,
  setupStepsOf,
  stepsOf,
  targetsOfStep,
  under,
  valueOf,
  workflow,
  yamlLines,
} from './support/ci-workflow-test-support.ts';
import type { Step } from './support/ci-workflow-test-support.ts';

const PROJECT_FILE = 'tools/project.json';

const CHANGED_LINT = 'changed-lint';

const CHANGED_LINT_COMMAND =
  'node --conditions=@better-effect/source tools/scripts/changed-lint.ts --base origin/main';

const CHECK_TARGETS = /\bnx run-many -t ([\w,:-]+)/;

const VOCABULARY_STEP = '      - name: Vocabulary check';

const KNOWN_ACTIONS: readonly string[] = [
  './.github/actions/setup',
  'actions/cache',
  'actions/checkout',
  'actions/setup-node',
  'denoland/setup-deno',
  'oven-sh/setup-bun',
];

const whenAffected = (project: string, command: string): string =>
  [
    '|',
    'affected="$(pnpm nx show projects --affected --base=origin/main --json)"',
    `if grep -q '"${project}"' <<< "$affected"; then`,
    `${command} --output-style=static`,
    'fi',
  ].join('\n');

const TEST_SCRIPTS: readonly string[] = [
  'pnpm nx affected -t test --exclude=cli,tools,tools-repo-checks --base=origin/main --output-style=static',
  whenAffected('cli', 'pnpm nx run cli:test'),
  whenAffected('tools', 'pnpm nx run-many -t "$TARGETS" -p tools'),
  'pnpm nx run tools-repo-checks:test --output-style=static',
];

const TOOLS_TARGETS: readonly string[] = [
  'no-stubs',
  'vocabulary',
  'lint-api',
  'docs-samples',
  'doc-samples',
  'docs-ci',
  'red-scope',
];

const OTHER_SCRIPTS: readonly string[] = [
  'pnpm nx run tools:queue-verdict',
  'pnpm nx affected -t lint,typecheck,build,size,dist-scan,api-report --base=origin/main --output-style=static',
  whenAffected('cli', 'pnpm nx run cli:e2e'),
  `${TOOLS_COMMAND} --output-style=static`,
  ...TOOLS_TARGETS.map((name) => `pnpm nx run-many -t ${name} -p tools --output-style=static`),
  'pnpm nx run tools:runtime-smoke --output-style=static',
  [
    '|',
    'echo "$NEEDS"',
    'if [ "${{ contains(needs.*.result, \'failure\') }}" = "true" ] || [ "${{ contains(needs.*.result, \'cancelled\') }}" = "true" ]; then',
    'echo "A job failed or was cancelled."',
    'exit 1',
    'fi',
    'echo "$NEEDS" | jq -e \'all(.[]; .result == "success")\' > /dev/null',
  ].join('\n'),
  'npm install --global "$(node -p "require(\'./package.json\').packageManager")"',
  'pnpm install --frozen-lockfile',
  [
    '>-',
    'git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src &&',
    'git -C ai-plans/upstream/effect-src checkout <commit>',
  ].join('\n'),
  SYNC_COMMAND,
  'pnpm nx run-many -t build -p lint',
];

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

function scriptOf(step: Step): string {
  const commit = /\b[0-9a-f]{40}\b/g;
  const lines = [valueOf(step.lines, 'run'), ...under(step.lines, 'run')];
  return lines
    .map((line) => line.trim())
    .join('\n')
    .replaceAll(commit, '<commit>');
}

function unlistedScripts(steps: readonly Step[]): readonly string[] {
  return steps
    .filter((step) => !KNOWN_ACTIONS.includes(step.uses.split('@')[0] ?? ''))
    .map(scriptOf)
    .filter((script) => !OTHER_SCRIPTS.includes(script));
}

function lostLines(owner: readonly string[], steps: readonly Step[]): readonly string[] {
  const lines = under(owner, 'steps');
  const read = steps.flatMap((step) => step.lines);
  const lost = [valueOf(owner, 'steps'), ...lines.slice(0, lines.length - read.length)];
  return lost.map((line) => line.trim()).filter((line) => line !== '');
}

function unreadSteps(text: string): readonly string[] {
  const jobs = jobsOf(text);
  const names = ownKeys(jobs);
  return names.flatMap((job) => {
    const others = names.filter((other) => other !== job);
    const steps = stepsOf(text, others);
    if (steps.length === 0) return [job];
    return lostLines(under(jobs, job), steps).map((line) => `${job}: ${line}`);
  });
}

function lostSetupLines(text: string): readonly string[] {
  return lostLines(under(yamlLines(text), 'runs'), setupStepsOf(text));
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
    const text = workflow();
    const steps = [...stepsOf(text), ...setupSteps()];
    expect(unlistedScripts(steps)).toStrictEqual(TEST_SCRIPTS);
    expect(unreadSteps(text)).toStrictEqual([]);
    expect(lostSetupLines(setupAction())).toStrictEqual([]);
    const scripts = steps.map(scriptOf);
    expect(OTHER_SCRIPTS.filter((script) => !scripts.includes(script))).toStrictEqual([]);
  });

  it('[CI-13] [regression] one more step with any unlisted script is reported', () => {
    const forms = [
      ['pnpm nx run tools:test'],
      ['pnpm test'],
      ['pnpm run check'],
      ['npm test'],
      ['bash scripts/test.sh'],
      ['pnpm nx run tools:te""st'],
      ['pnpm run "te""st"'],
      ["pnpm run 'ch''eck'"],
      ['pnpm nx run tools:te\\', 'st'],
      ['pnpm nx run --args="5\\" wide', 'b" tools:test'],
      ['pnpm nx run >"5\\" wide', 'b.log" tools:test'],
      ['pnpm run >"5\\" wide', 'b.log" check'],
      ['pnpm run >"nx (1).log" check'],
      ['pnpm nx run >"log -p" tools:test'],
      ['pnpm nx run >"log --exclude" tools:test'],
      ['pnpm run >"log --dir" check'],
      ['pnpm run >"log --filter" test'],
      ['pnpm run "/^test|^check/"'],
      ['pnpm run "/^te(st)/"'],
      ['pnpm run "/^che(ck)/"'],
      ['pnpm nx run-many -t "test-@(docs|release)" -p tools'],
    ];
    const text = workflow();
    const reported = forms.map((lines) => {
      const step = [...sampleStep('Extra', lines), VOCABULARY_STEP].join('\n');
      return unlistedScripts(stepsOf(text.replace(VOCABULARY_STEP, () => step)));
    });
    const expected = forms.map((lines) => [...TEST_SCRIPTS, ['|', ...lines].join('\n')]);
    expect(reported).toStrictEqual(expected);
  });

  it('[CI-14] [regression] a test step in another YAML shape is reported', () => {
    const shapes = [
      { step: ['      - run: pnpm test'], script: 'pnpm test' },
      { step: ['      - { run: pnpm test }'], script: '' },
      { step: ["      - 'run': pnpm test"], script: '' },
      { step: ['      -', '        run: pnpm test'], script: '' },
      {
        step: ['      - uses: some/retry@v1', '        with:', '          command: pnpm test'],
        script: '',
      },
      {
        step: ['      - run: pnpm install --frozen-lockfile', '          && pnpm test'],
        script: 'pnpm install --frozen-lockfile\n&& pnpm test',
      },
      {
        step: ['      - run: pnpm nx run tools-repo-checks:test --output-style=static'],
        script: 'pnpm nx run tools-repo-checks:test --output-style=static',
      },
    ];
    const text = workflow();
    const reported = shapes.map(({ step }) => {
      const added = [...step, VOCABULARY_STEP].join('\n');
      return unlistedScripts(stepsOf(text.replace(VOCABULARY_STEP, () => added)));
    });
    expect(reported).toStrictEqual(shapes.map(({ script }) => [...TEST_SCRIPTS, script]));
    const edited = text.replace('run: pnpm nx run-many -t vocabulary', '$&,test');
    expect(unlistedScripts(stepsOf(edited))).toStrictEqual([
      ...TEST_SCRIPTS,
      'pnpm nx run-many -t vocabulary,test -p tools --output-style=static',
    ]);
    const setup = setupStepsOf(`${setupAction()}\n    - run: pnpm test\n`);
    expect(unlistedScripts(setup)).toStrictEqual(['pnpm test']);
  });

  it('[CI-15] [regression] a step that the reader drops is reported', () => {
    const text = workflow();
    const lost = ['      -', '        run: pnpm nx run tools:test'];
    const mixed = [
      '    steps:',
      '      -',
      '        uses: ./.github/actions/setup',
      ...lost,
      '      - run: pnpm nx run tools:runtime-smoke --output-style=static',
    ];
    const bodies = [
      {
        lines: mixed,
        unread: [
          'extra: -',
          'extra: uses: ./.github/actions/setup',
          'extra: -',
          'extra: run: pnpm nx run tools:test',
        ],
      },
      { lines: ['    uses: ./.github/workflows/tests.yml'], unread: ['extra'] },
      { lines: ['    steps: [{ run: pnpm test }]'], unread: ['extra'] },
    ];
    const reported = bodies.map(({ lines }) =>
      unreadSteps([text, '  extra:', ...lines].join('\n')),
    );
    expect(reported).toStrictEqual(bodies.map(({ unread }) => unread));
    const leads = [lost, [...lost, ...lost], ['      -\t{ run: pnpm test }']];
    const starts = leads.map((lines) => {
      const head = ['    steps:', ...lines, ''].join('\n');
      return unreadSteps(text.replace('    steps:\n', () => head));
    });
    expect(starts).toStrictEqual(
      leads.map((lines) => lines.map((line) => `verdict: ${line.trim()}`)),
    );
    const step = ['    -', '      run: pnpm install --frozen-lockfile && pnpm test'];
    const setupHead = ['  steps:', ...step, ''].join('\n');
    const setup = setupAction().replace('  steps:\n', () => setupHead);
    expect(lostSetupLines(setup)).toStrictEqual(step.map((line) => line.trim()));
  });
});
