import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { evaluate, prIdentity } from '../pr-size.ts';
import type { PrSizeEnvironment } from '../pr-size.ts';
import { containsAll } from '@better-effect/tools-test-support/matchers';
import { SIZE_EXCEPTIONS } from '../size-exceptions.ts';
import type { SizeException } from '../size-exceptions.ts';
import {
  FAILURE,
  QUEUE_PR,
  REPO_ROOT,
  SAMPLE_EXCEPTION,
  WARNING,
  added,
  expectFailure,
  removeTempDirs,
  run,
} from './support/pr-size.ts';
import type { Outcome } from './support/pr-size.ts';

const REPOSITORY = 'better-effect/effect';

function problemsOf(list: readonly SizeException[]): readonly string[] {
  const pairs = list.map((entry) => `${entry.repository}#${String(entry.pr)}`);
  const positive = (value: number): boolean => Number.isInteger(value) && value > 0;
  return list.flatMap((entry, index) => {
    const checks: readonly (readonly [boolean, string])[] = [
      [/^[\w.-]+\/[\w.-]+$/u.test(entry.repository), 'repository'],
      [positive(entry.pr), 'pr'],
      [positive(entry.issue), 'issue'],
      [entry.limit > 2000, 'limit'],
      [/^DL-\d+$/u.test(entry.decision), 'decision'],
      [entry.reason.trim() !== '', 'reason'],
      [pairs.indexOf(pairs[index] ?? '') === index, 'duplicate'],
    ];
    return checks.filter(([holds]) => !holds).map(([, name]) => name);
  });
}

function readRepoFile(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

interface WorkflowStep {
  readonly run: string;
  readonly env: readonly string[];
}

function ownEntry(block: readonly string[], key: string): readonly string[] | undefined {
  const depth = indentOf(block[0] ?? '') + 2;
  const own = block.map((line, index) => (index === 0 ? line.replace('- ', '  ') : line));
  const start = own.findIndex(
    (line) => indentOf(line) === depth && line.trim().startsWith(`${key}:`),
  );
  if (start === -1) return undefined;
  const rest = own.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== '' && indentOf(line) <= depth);
  return [own[start] ?? '', ...(end === -1 ? rest : rest.slice(0, end))];
}

function directLines(entry: readonly string[] | undefined): readonly string[] {
  const children = (entry ?? []).slice(1).filter((line) => line.trim() !== '');
  const depth = Math.min(...children.map(indentOf));
  return children.filter((line) => indentOf(line) === depth).map((line) => line.trim());
}

function runOf(entry: readonly string[] | undefined): string {
  const head = (entry?.[0] ?? '').trim().replace(/^run:\s*/u, '');
  return /^[|>]/u.test(head) ? directLines(entry).join('\n') : head;
}

function stepOf(workflow: string, name: string): WorkflowStep {
  const all = workflow.split('\n');
  const start = all.findIndex((line) => line.trim().startsWith(`- name: ${name}`));
  if (start === -1) return { run: '', env: [] };
  const depth = indentOf(all[start] ?? '');
  const rest = all.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() !== '' && indentOf(line) <= depth);
  const block = [all[start] ?? '', ...(end === -1 ? rest : rest.slice(0, end))];
  return { run: runOf(ownEntry(block, 'run')), env: directLines(ownEntry(block, 'env')) };
}

const WORKFLOW_STEP_THAT_HIDES_VARIABLES = [
  '    steps:',
  '      - name: Full gate (pnpm check)',
  '        run: |',
  '          echo PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
  '        env:',
  '          NOTE: |',
  '            PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
  '            PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}',
  '      - name: Other',
  '        env:',
  '          PR_NUMBER: ${{ github.event.pull_request.number }}',
].join('\n');

afterEach(removeTempDirs);

describe('[pr-size] exceptions', () => {
  it('[PS-08] an exception raises the limit of its own pull request and names its decision', () => {
    const input = { repository: 'owner/repo', pr: QUEUE_PR, exceptions: [SAMPLE_EXCEPTION] };

    const within = evaluate({ ...input, added: 2001 });
    const atLimit = evaluate({ ...input, added: 3000 });
    const above = evaluate({ ...input, added: 3001 });

    expect(within.code).toBe(0);
    expect(within.lines).toContainEqual(expect.stringMatching(/DL-999.*4321|4321.*DL-999/u));
    expect(atLimit.code).toBe(0);
    expect(above.code).toBe(1);
    expect(above.lines.join('\n')).toContain(`3001 ${FAILURE} 3000;`);
  });

  it('[PS-09] only the repository and pull request number of the event reach an exception', () => {
    const repo = added(2001);
    const approved = { GITHUB_REPOSITORY: REPOSITORY, PR_NUMBER: '938' };

    const granted = run(repo, approved);
    expect(granted.output).toContain('DL-218');
    expect(granted.status, granted.output).toBe(0);

    expectFailure(run(repo, { ...approved, PR_NUMBER: '939' }), 2001);
    expectFailure(run(repo, { ...approved, GITHUB_REPOSITORY: 'other/effect' }), 2001);
    const textOnly = run(repo, {
      GITHUB_REPOSITORY: REPOSITORY,
      PR_BODY: 'Closes #740',
      GITHUB_HEAD_REF: 'issue-740',
    });
    expect(textOnly.output).toContain('pr-size: no PR identity (');
    expectFailure(textOnly, 2001);
  });

  it('[PS-11] the shipped exception list is well formed and holds the two approved entries', () => {
    const broken: readonly (readonly SizeException[])[] = [
      [{ ...SAMPLE_EXCEPTION, repository: 'effect' }],
      [{ ...SAMPLE_EXCEPTION, pr: 0 }],
      [{ ...SAMPLE_EXCEPTION, issue: 1.5 }],
      [{ ...SAMPLE_EXCEPTION, limit: 2000 }],
      [{ ...SAMPLE_EXCEPTION, decision: 'Q135' }],
      [{ ...SAMPLE_EXCEPTION, reason: ' ' }],
      [SAMPLE_EXCEPTION, SAMPLE_EXCEPTION],
    ];

    expect(problemsOf([SAMPLE_EXCEPTION])).toEqual([]);
    expect(broken.map((list) => problemsOf(list).length)).toEqual(broken.map(() => 1));
    expect(problemsOf(SIZE_EXCEPTIONS)).toEqual([]);
    containsAll(
      SIZE_EXCEPTIONS.map(({ repository, pr, issue }) => ({ repository, pr, issue })),
      [
        { repository: REPOSITORY, pr: 938, issue: 740 },
        { repository: REPOSITORY, pr: 866, issue: 743 },
      ],
    );
  });

  for (const [name, count, prefix, text] of [
    ['a warning', 1001, '::warning::', WARNING],
    ['a failure', 2001, '::error::', FAILURE],
  ] as const) {
    it(`[PS-10] in GitHub Actions ${name} is also an annotation`, () => {
      const repo = added(count);
      const annotated = (outcome: Outcome): readonly string[] =>
        outcome.stdout.split('\n').filter((line) => line.startsWith(prefix) && line.includes(text));

      expect(annotated(run(repo, { GITHUB_ACTIONS: 'true' }))).toHaveLength(1);
      const local = run(repo);
      expect(local.stdout).toContain(text);
      expect(local.stdout).not.toContain('::');
    });
  }
});

describe('[pr-size] pull request identity', () => {
  const queueRef = (base: string, sha: string): string =>
    `refs/heads/gh-readonly-queue/${base}/pr-938-${sha}`;

  const identified: readonly (readonly [string, PrSizeEnvironment, boolean])[] = [
    ['the pull request number', { PR_NUMBER: '938' }, false],
    ['a queue ref', { PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(40)) }, true],
    ['a slashed base', { PR_SIZE_QUEUE_REF: queueRef('release/1', 'b'.repeat(64)) }, true],
  ];

  for (const [name, env, queue] of identified) {
    it(`[PS-19] ${name} gives the identity`, () => {
      expect(prIdentity(env)).toEqual({ pr: 938, queue, note: undefined });
    });
  }

  const unidentified: readonly (readonly [string, PrSizeEnvironment])[] = [
    ['a leading zero', { PR_NUMBER: '0938' }],
    ['a negative number', { PR_NUMBER: '-1' }],
    ['a word', { PR_NUMBER: 'abc' }],
    ['a short queue sha', { PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(39)) }],
    ['an issue branch', { PR_SIZE_QUEUE_REF: 'refs/heads/issue-938' }],
    ['both variables', { PR_NUMBER: '938', PR_SIZE_QUEUE_REF: queueRef('main', 'a'.repeat(40)) }],
    ['neither variable', {}],
  ];

  for (const [name, env] of unidentified) {
    it(`[PS-19] ${name} gives no identity and says why`, () => {
      const identity = prIdentity(env);

      expect(identity.pr).toBeUndefined();
      expect(identity.note).toEqual(expect.stringMatching(/\S/u));
    });
  }
});

describe('[pr-size] wiring', () => {
  it('[PS-12] the gate is an uncached tools target in the gate list and gets the PR number', () => {
    const project = readRepoFile('tools/project.json');
    const target = /"pr-size": \{(?<body>(?:[^{}]|\{[^{}]*\})*)\}/u.exec(project)?.groups?.['body'];
    const check = /"check": "(?<script>[^"]*)"/u.exec(readRepoFile('package.json'));
    const targets = /run-many -t (?<list>[\w,:-]+)/u.exec(check?.groups?.['script'] ?? '');

    expect(target).toContain('"cache": false');
    expect(target).toContain('"executor": "nx:run-commands"');
    expect(target).toContain(
      '"command": "node --conditions=@better-effect/source tools/scripts/pr-size.ts"',
    );
    expect(targets?.groups?.['list']?.split(',')).toContain('pr-size');
    expect(stepOf(readRepoFile('.github/workflows/ci.yml'), 'Repository gates').env).toContain(
      'PR_NUMBER: ${{ github.event.pull_request.number }}',
    );
  });

  it('[PS-21] the CI workflow passes the merge-group base and queue ref to the repository gates', () => {
    const step = stepOf(readRepoFile('.github/workflows/ci.yml'), 'Repository gates');

    expect(step.run).toContain('-t format-check,');
    expect(step.run).toContain(',pr-size,');
    expect(step.run).toContain('-p tools');
    containsAll(step.env, [
      'PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
      'PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}',
    ]);
  });

  it('[PS-12] [PS-21] [regression] a variable that sits in another value or in another step is not an env entry of the step', () => {
    const step = stepOf(WORKFLOW_STEP_THAT_HIDES_VARIABLES, 'Full gate (pnpm check)');

    expect(step.env).toEqual(['NOTE: |']);
    expect(step.env).not.toContain('PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}');
    expect(stepOf(WORKFLOW_STEP_THAT_HIDES_VARIABLES, 'Repository gates').env).toEqual([]);
    expect(stepOf(WORKFLOW_STEP_THAT_HIDES_VARIABLES, 'Other').env).toEqual([
      'PR_NUMBER: ${{ github.event.pull_request.number }}',
    ]);
  });
});
