import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { containsAll } from '../../../../tools/scripts/test/support/matchers.ts';
import {
  BUNDLE_PATH,
  linesOf,
  workflowText,
  isContent,
  keyColumn,
  entryOf,
  stepHolding,
  gateStepLines,
  gateStepScript,
  frozenTestsJob,
} from '../../../../tools/scripts/test/support/pr-frozen.ts';

const RUNNER_GATE_DIR = '$RUNNER_TEMP/gate';

const EVENT_TYPES: readonly string[] = [
  'opened',
  'synchronize',
  'reopened',
  'edited',
  'ready_for_review',
  'converted_to_draft',
];

const EVENT_BASE_SHA = 'github.event.pull_request.base.sha';

const ENVIRONMENT_ONLY: readonly (readonly [string, string])[] = [
  ['github.event.pull_request.body', 'PR_BODY'],
  ['github.event.pull_request.draft', 'PR_DRAFT'],
  ['github.event.pull_request.base.ref', 'BASE_REF'],
];

const HEAD_REF = /^\s*ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.sha\s*\}\}\s*(?:#.*)?$/u;

const FULL_HISTORY = /^\s*fetch-depth:\s*0\s*(?:#.*)?$/u;

const TIP_ASSIGNMENT =
  /\bbase_tip="\$\(git rev-parse --verify(?: --quiet)? "refs\/remotes\/origin\/\$BASE_REF\^\{commit\}"\)"/u;

const JOB_KEY_COLUMN = 4;

const STEP_KEY_COLUMN = 8;

const JOB_ESCAPES: readonly string[] = ['if', 'needs', 'continue-on-error'];

const STEP_ESCAPES: readonly string[] = ['if', 'shell', 'continue-on-error'];

const YAML_KEY = /^\s*(?:- )?["']?(?<key>[\w-]+)["']?\s*:/u;

const ERREXIT_OFF = /\bset\s+\+(?:[a-z]*e|o\s+errexit)/u;

const TRAP = /(?:^|[;&|]\s*)\s*trap\s/mu;

const GATE_RUN_LAST = /(?:^|\n)(?:BASE_SHA="\$base_tip" )?node "[^"\n]*\/check-pr-frozen\.mjs"\n$/u;

const JOB_NAME_LINE = /^ {4}name: frozen-tests$/mu;

const STEP_ID_LINE = /^ {8}id: frozen-gate$/mu;

const GATE_RUN_LINE =
  /^(?<indent> +)(?<run>(?:BASE_SHA="\$base_tip" )?node "[^"\n]*check-pr-frozen\.mjs")$/mu;

function expandGateFolder(script: string): string {
  return script.includes(`gate="${RUNNER_GATE_DIR}"`)
    ? script.replaceAll(/\$\{gate\}|\$gate\b/gu, () => RUNNER_GATE_DIR)
    : script;
}

function listOf(lines: readonly string[], key: string): readonly string[] {
  const [head, ...nested] = entryOf(lines, new RegExp(`^\\s*${key}:`, 'u'));
  const inline = /\[(?<list>[^\]]*)\]/u.exec(head)?.groups?.['list'];
  const entries =
    inline === undefined
      ? nested.filter(isContent).map((line) => line.replace(/^\s*-/u, ''))
      : inline.split(',');
  return entries.map((entry) => entry.trim().replaceAll(/["']/gu, '')).filter(Boolean);
}

function keysAt(lines: readonly string[], column: number): readonly string[] {
  return lines
    .filter((line) => isContent(line) && keyColumn(line) === column)
    .map((line) => YAML_KEY.exec(line)?.groups?.['key'] ?? '');
}

function gateWeaknesses(text: string): readonly string[] {
  const job = keysAt(frozenTestsJob(text), JOB_KEY_COLUMN);
  const step = keysAt(gateStepLines(text), STEP_KEY_COLUMN);
  const script = gateStepScript(text);
  return [
    ...job.filter((key) => JOB_ESCAPES.includes(key)).map((key) => `job key ${key}`),
    ...step.filter((key) => STEP_ESCAPES.includes(key)).map((key) => `step key ${key}`),
    ...(ERREXIT_OFF.test(script) ? ['errexit off'] : []),
    ...(TRAP.test(script) ? ['trap'] : []),
    ...(GATE_RUN_LAST.test(script) ? [] : ['the gate run does not end the script']),
  ];
}

function weakenedWorkflows(text: string): readonly (readonly [string, string])[] {
  const onJob = (line: string): string =>
    text.replace(JOB_NAME_LINE, (name) => `${name}\n    ${line}`);
  const onStep = (line: string): string =>
    text.replace(STEP_ID_LINE, (id) => `${id}\n        ${line}`);
  const onRun = (change: (indent: string, run: string) => string): string =>
    text.replace(GATE_RUN_LINE, (_line: string, indent: string, run: string) =>
      change(indent, run),
    );
  const unfinished = 'the gate run does not end the script';
  return [
    [onJob('if: false'), 'job key if'],
    [onJob('needs: other'), 'job key needs'],
    [onJob('continue-on-error: true'), 'job key continue-on-error'],
    [onStep('if: github.event.pull_request.draft == false'), 'step key if'],
    [onStep('shell: bash {0}'), 'step key shell'],
    [onStep('continue-on-error: true'), 'step key continue-on-error'],
    [onRun((indent, run) => `${indent}${run} || true`), unfinished],
    [onRun((indent, run) => `${indent}${run}\n${indent}true`), unfinished],
    [onRun((indent, run) => `${indent}set +e\n${indent}${run}`), 'errexit off'],
    [onRun((indent, run) => `${indent}trap 'exit 0' EXIT\n${indent}${run}`), 'trap'],
  ];
}

describe('frozen-tests workflow', () => {
  it('[WF-01] the check runs on every event that can change its answer (valid)', () => {
    const events = entryOf(linesOf(workflowText()), /^on:\s*$/u);
    const pullRequest = entryOf(events, /^\s+pull_request:\s*$/u);
    expect(listOf(pullRequest, 'branches')).toStrictEqual(['main']);
    containsAll(listOf(pullRequest, 'types'), EVENT_TYPES);
  });

  it('[WF-02] pull request data reaches the gate step only through its environment (valid)', () => {
    const lines = linesOf(workflowText());
    const environment = entryOf(gateStepLines(), /^\s*(?:- )?env:\s*$/u).map((line) => line.trim());
    for (const [expression, variable] of ENVIRONMENT_ONLY) {
      const assignment = `${variable}: \${{ ${expression} }}`;
      const using = lines.filter((line) => line.includes(expression)).map((line) => line.trim());
      expect(environment).toContain(assignment);
      expect(using).toStrictEqual([assignment]);
    }
    expect(lines.filter((line) => line.includes(EVENT_BASE_SHA))).toStrictEqual([]);
    expect(gateStepScript()).not.toContain('${' + '{');
  });

  it('[WF-03] the gate and its base come from the tip of the base branch (valid)', () => {
    const script = expandGateFolder(gateStepScript()).replaceAll(/[ \t]*>[ \t]*/gu, ' > ');
    const resolved = script.search(TIP_ASSIGNMENT);
    const run = script.indexOf(
      `BASE_SHA="$base_tip" node "${RUNNER_GATE_DIR}/check-pr-frozen.mjs"`,
    );
    expect(resolved).toBeGreaterThan(-1);
    expect(run).toBeGreaterThan(resolved);
    const copy = script.indexOf(
      `git show "$base_tip:${BUNDLE_PATH}" > "${RUNNER_GATE_DIR}/${path.posix.basename(BUNDLE_PATH)}"`,
    );
    expect(copy).toBeGreaterThan(resolved);
    expect(copy).toBeLessThan(run);
  });

  it('[WF-05] the workflow is locked down and has the required check name (valid)', () => {
    const text = workflowText();
    expect(text).toMatch(/^permissions:\n +contents: read$/mu);
    expect(text).not.toMatch(/:\s*write\b/u);
    const actions = linesOf(text).filter((line) => line.includes('uses:'));
    expect(actions.length).toBeGreaterThan(0);
    for (const line of actions) {
      expect(line).toMatch(/uses:\s*\S+@[0-9a-f]{40}\s+#\s*v\d/u);
    }
    const job = frozenTestsJob();
    expect(job.map((line) => line.trimEnd())).toContain('    name: frozen-tests');
    const checkout = stepHolding(job, /uses:\s*actions\/checkout@/u);
    const inputs = entryOf(checkout, /^\s*(?:- )?with:\s*$/u);
    expect(inputs.some((line) => HEAD_REF.test(line))).toBe(true);
    expect(inputs.some((line) => FULL_HISTORY.test(line))).toBe(true);
    expect(gateStepScript()).toContain('check-pr-frozen.mjs');
  });

  it('[WF-07] [regression] the gate cannot be skipped and its failure fails the required check (valid, invalid)', () => {
    const text = workflowText();
    expect(gateWeaknesses(text)).toStrictEqual([]);
    for (const [weakened, report] of weakenedWorkflows(text)) {
      expect(weakened).not.toBe(text);
      expect(gateWeaknesses(weakened)).toStrictEqual([report]);
    }
  });
});
