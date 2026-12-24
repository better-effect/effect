import type { LogPlace } from '../../src/gate-spec-parse.ts';

export const ROOT = '/work/wt';
export const RED_SPEC = 'scripts/test/bench-core-judge.spec.ts';
export const RED_REPO = 'tools/scripts/test/bench-core-judge.spec.ts';
export const OUTSIDE_SPEC = 'scripts/test/check-red-scope-plan.spec.ts';
export const OUTSIDE_REPO = 'tools/scripts/test/check-red-scope-plan.spec.ts';
export const E2E_SPEC = 'test/check-fix-agent-publish-isolated-checkout.e2e.spec.ts';
export const GRAPH_FILE = `${ROOT}/.nx/workspace-data/project-graph.json`;
export const GRAPH = JSON.stringify({
  nodes: {
    tools: { data: { root: 'tools' } },
    cli: { data: { root: 'packages/cli' } },
    cache: { data: { root: 'packages/cache' } },
    kernel: { data: { root: 'packages/kernel' } },
  },
});

export const PLACE: LogPlace = {
  root: ROOT,
  projectRoots: new Map([
    ['tools', 'tools'],
    ['cli', 'packages/cli'],
    ['cache', 'packages/cache'],
    ['kernel', 'packages/kernel'],
  ]),
  fullLogs: new Map(),
};

const STUB_MESSAGE = 'not implemented (RED placeholder)';
const TIMEOUT_MESSAGE = 'test timed out in 60000ms (no expect assertions completed)';
const FENCE = '```';

export interface Failure {
  readonly spec: string;
  readonly title: string;
  readonly message: string;
  readonly type?: string;
  readonly frame?: string;
}

export function stub(spec = RED_SPEC, title = '[BB-01] passes a ratio'): Failure {
  return { spec, title, message: STUB_MESSAGE };
}

export function stubError(
  spec: string,
  title: string,
  frame: string,
  type = 'NotImplemented',
): Failure {
  return { spec, title, message: STUB_MESSAGE, type, frame };
}

export function stubAtLoad(spec: string, frame: string): Failure {
  return { spec, title: '', message: STUB_MESSAGE, type: 'NotImplemented', frame };
}

export function loadError(spec: string): Failure {
  return { spec, title: '', message: 'Cannot find module ./missing.ts' };
}

export function timeout(spec = OUTSIDE_SPEC, title = '[RSG-01] the case (valid)'): Failure {
  return { spec, title, message: TIMEOUT_MESSAGE };
}

export function assertion(spec: string, title = '[X-01] the case'): Failure {
  return { spec, title, message: 'expected 1 to be 2', type: 'AssertionError' };
}

function idOf(at: number): string {
  return `F${String(at).padStart(2, '0')}`;
}

function detail(failure: Failure, at: number): string {
  const head = failure.title === '' ? failure.spec : `${failure.spec} :: ${failure.title}`;
  return [
    `### [${idOf(at)}] ${head}`,
    '',
    'repro:',
    '',
    `${FENCE}bash`,
    `pnpm exec rstest '${failure.spec}'`,
    FENCE,
    '',
    'details:',
    '',
    `${FENCE}json`,
    '{',
    `  "testPath": "${failure.spec}",`,
    '  "project": "rstest",',
    `  "fullName": "${failure.title}",`,
    '  "status": "fail",',
    '  "errors": [',
    '    {',
    `      "type": "${failure.type ?? 'Error'}",`,
    `      "message": "${failure.message}",`,
    ...(failure.frame === undefined
      ? []
      : [
          '      "topFrame": {',
          `        "file": "${failure.frame}",`,
          '        "line": 3',
          '      },',
        ]),
    '      "stackFrames": []',
    '    }',
    '  ],',
    '  "candidateFiles": [',
    '    {',
    `      "path": "${failure.spec}",`,
    '      "line": 77',
    '    }',
    '  ]',
    '}',
    FENCE,
    '',
  ].join('\n');
}

function listed(failure: Failure, at: number): string {
  return [
    `- [${idOf(at)}] ${failure.spec} :: ${failure.title}`,
    '  - type: Error',
    `  - message: ${failure.message}`,
    `  - repro: pnpm exec rstest '${failure.spec}'`,
  ].join('\n');
}

export interface ReportOptions {
  readonly cwd?: string;
  readonly failedTests?: number;
  readonly failedFiles?: number;
  readonly details?: number;
  readonly unhandled?: boolean;
}

export function reportOf(failures: readonly Failure[], options: ReportOptions = {}): string {
  const { cwd = `${ROOT}/tools`, failedFiles = 1, unhandled = false } = options;
  const failedTests = options.failedTests ?? failures.length;
  const details = options.details ?? failures.length;
  const truncated = details < failures.length;
  return [
    '---',
    'tool: "@rstest/core@0.12.6"',
    `runtime: {"node":"v26.4.0","platform":"darwin","cwd":"${cwd}"}`,
    '---',
    '',
    '# Rstest Test Execution Report',
    '',
    '## Summary',
    '',
    `${FENCE}json`,
    JSON.stringify({ status: 'fail', counts: { failedFiles, failedTests } }, null, 2),
    FENCE,
    '',
    '## Failures',
    '',
    ...(truncated
      ? [
          `Truncated failures: showing full details for first ${String(details)} of ${String(failures.length)} failures.`,
          '',
          '### Failure List',
          '',
          ...failures.map((failure, at) => listed(failure, at + 1)),
          '',
          `### Failure Details (first ${String(details)})`,
          '',
        ]
      : []),
    ...failures.slice(0, details).map((failure, at) => detail(failure, at + 1)),
    ...(unhandled
      ? [
          '## Unhandled Errors',
          '',
          '### Unhandled Error 1',
          '',
          `${FENCE}json`,
          '{ "name": "Error", "message": "boom" }',
          FENCE,
        ]
      : []),
    'Warning: command "rstest run" exited with non-zero status code',
  ].join('\n');
}

export function taskLog(task: string, output: string): string {
  return [`> nx run ${task}`, '', '> rstest run', '', output, ''].join('\n');
}

export function failedTasksFooter(
  tasks: readonly string[],
  notRun: readonly string[] = [],
): string {
  return [
    '',
    '',
    ' NX   Running targets lint, typecheck, test, e2e, build for 36 projects failed',
    '',
    ...(notRun.length === 0
      ? []
      : [
          'Tasks not run because their dependencies failed, --nx-bail=true, or their batch ended before reaching them:',
          '',
          ...notRun.map((task) => `- ${task}`),
          '',
        ]),
    'Failed tasks:',
    '',
    ...tasks.map((task) => `- ${task}`),
    '',
    'Output of 147 successful tasks were not shown. Run with --verbose or --output-style=static to see it.',
  ].join('\n');
}

export const PASSED_LINES = [
  '✔  nx run kernel:typecheck  [local cache]',
  '✔  nx run core:lint',
].join('\n');

export const CUT_OFF_TAIL = [
  '  "candidateFiles": [',
  '    {',
  `      "path": "${E2E_SPEC}",`,
  '      "line": 18',
  '    }',
  '  ]',
  '}',
  '```',
  '',
  'Warning: command "rstest run --config rstest.e2e.config.ts" exited with non-zero status code',
  failedTasksFooter(['cli:test', 'cli:e2e']),
].join('\n');

export const DEFAULT_REPORTER_FAILURE = [
  ' ✗ test/pick-categories.spec.ts (17)',
  '  ✗ pick categories > [PKC-01] prints the four plan review categories of an item (10ms)',
  ' FAIL  test/pick-categories.spec.ts > pick categories > [PKC-01] prints the four plan review categories of an item',
].join('\n');

export const AFFECTED_FILE = `${ROOT}/.nx/preflight-logs/affected.log`;

export function slowLog(spec = 'test/slow.spec.ts'): string {
  return taskLog('tools:test', reportOf([timeout(spec)])) + failedTasksFooter(['tools:test']);
}

export const RSTEST_BIN = '/work/effect/node_modules/@rstest/core/bin/rstest.js';

export function passReportOf(paths: readonly string[], tests = paths.length): string {
  return [
    '---',
    'tool: "@rstest/core@0.12.6"',
    `runtime: {"node":"v26.4.0","platform":"darwin","cwd":"${ROOT}/tools"}`,
    '---',
    '',
    '# Rstest Test Execution Report',
    '',
    '## Summary',
    '',
    `${FENCE}json`,
    JSON.stringify(
      {
        status: 'pass',
        counts: {
          testFiles: paths.length,
          failedFiles: 0,
          tests,
          failedTests: 0,
          passedTests: tests,
        },
      },
      null,
      2,
    ),
    FENCE,
    '',
    '## Tests',
    '',
    '### Passed',
    '',
    ...paths.map((path) => `- ${path} :: describe > [X-01] a case (valid)`),
    '',
    '### Skipped',
    '',
    'None.',
    '',
    '## Failures',
    '',
    'No test failures reported.',
  ].join('\n');
}

export function rerunRule(
  paths: readonly string[],
  how: 'pass' | 'fail' | 'empty' = 'pass',
): {
  readonly match: readonly string[];
  readonly output: { readonly code: number; readonly stdout: string };
} {
  const outputs = {
    pass: { code: 0, stdout: passReportOf(paths) },
    fail: { code: 1, stdout: reportOf(paths.map((path) => assertion(path))) },
    empty: { code: 0, stdout: passReportOf([], 0) },
  };
  return { match: ['node', RSTEST_BIN], output: outputs[how] };
}
