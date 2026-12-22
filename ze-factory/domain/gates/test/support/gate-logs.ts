export const RED_SPEC = 'scripts/test/bench-core-judge.spec.ts';
export const OUTSIDE_SPEC = 'scripts/test/check-red-scope-plan.spec.ts';
export const WORKER_SPEC = 'test/report-speed.spec.ts';
export const E2E_SPEC = 'test/check-fix-agent-publish-isolated-checkout.e2e.spec.ts';

const STUB_MESSAGE = 'not implemented (RED placeholder)';
const TIMEOUT_MESSAGE = 'test timed out in 60000ms (no expect assertions completed)';

export function reportBlock(spec: string, title: string, message: string, at = 1): string {
  return [
    `### [F${String(at).padStart(2, '0')}] ${spec} :: ${title}`,
    '',
    'repro:',
    '',
    '```bash',
    `pnpm exec rstest '${spec}' --testNamePattern '${title}'`,
    '```',
    '',
    'details:',
    '',
    '```json',
    '{',
    `  "testPath": "${spec}",`,
    '  "project": "rstest",',
    `  "fullName": "${title}",`,
    '  "status": "fail",',
    '  "errors": [',
    '    {',
    '      "type": "Error",',
    `      "message": "${message}",`,
    '      "stackFrames": []',
    '    }',
    '  ],',
    '  "candidateFiles": [',
    '    {',
    `      "path": "${spec}",`,
    '      "line": 77',
    '    }',
    '  ]',
    '}',
    '```',
    '',
  ].join('\n');
}

export function reportOf(blocks: readonly string[]): string {
  return [
    '---',
    'tool: "@rstest/core@0.12.6"',
    '---',
    '',
    '# Rstest Test Execution Report',
    '',
    '## Summary',
    '',
    '```json',
    '{ "status": "fail" }',
    '```',
    '',
    '## Failures',
    '',
    ...blocks,
    'Warning: command "rstest run" exited with non-zero status code',
  ].join('\n');
}

export function stubFailure(spec = RED_SPEC, at = 1): string {
  return reportBlock(spec, '[BB-01] passes a ratio at or below its limit', STUB_MESSAGE, at);
}

export function timeoutFailure(spec = OUTSIDE_SPEC, at = 1): string {
  return reportBlock(
    spec,
    '[RSG-01] the #2170 case: a listed JSON file passes (valid)',
    TIMEOUT_MESSAGE,
    at,
  );
}

export function taskLog(task: string, output: string): string {
  return [`> nx run ${task}`, '', '> rstest run', '', output, ''].join('\n');
}

export function failedTasksFooter(tasks: readonly string[]): string {
  return [
    '',
    '',
    ' NX   Running targets lint, typecheck, test, e2e, build for 36 projects failed',
    '',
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
  'codeFrame (error 1):',
  '',
  '```text',
  "18 |   it('[CO-01] two runs with the same clock time make checkouts in different folders', async () => {",
  '   |     ^',
  '```',
  '',
  'Warning: command "rstest run --config rstest.e2e.config.ts" exited with non-zero status code',
  '',
  '',
  ' NX   Running targets lint, typecheck, test, e2e, build, dist-scan, api-report for 4 projects and 27 tasks they depend on failed',
  '',
  'Failed tasks:',
  '',
  '- cli:test',
  '- cli:e2e',
  '',
  'Output of 40 successful tasks were not shown. Run with --verbose or --output-style=static to see it.',
].join('\n');

export const DEFAULT_REPORTER_FAILURE = [
  ' ✗ test/pick-categories.spec.ts (17)',
  '  ✗ pick categories > [PKC-01] prints the four plan review categories of an item (10ms)',
  ' FAIL  test/pick-categories.spec.ts > pick categories > [PKC-01] prints the four plan review categories of an item',
].join('\n');

export const WORKER_TIMEOUT_TAIL = [
  `Worker did not start within 30s ${WORKER_SPEC}`,
  failedTasksFooter(['tools-worker-report:test']),
].join('\n');
