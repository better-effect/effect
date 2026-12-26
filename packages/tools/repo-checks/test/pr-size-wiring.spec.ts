import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { fixtureGit, isolatedGitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import { containsAll } from '@better-effect/tools-test-support/matchers';
import { REPOSITORY_ROOT } from '../src/index.ts';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'pr-size-wiring-'));
  tempDirs.push(dir);
  return dir;
}

function readRepoFile(relative: string): string {
  return readFileSync(path.join(REPOSITORY_ROOT, relative), 'utf8');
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

describe('[pr-size] wiring', () => {
  it('[PS-12] the gate is an uncached tools target in the gate list and gets the PR number', () => {
    const project = readRepoFile('tools/project.json');
    const target = /"pr-size": \{(?<body>(?:[^{}]|\{[^{}]*\})*)\}/u.exec(project)?.groups?.['body'];
    const check = /"check": "(?<script>[^"]*)"/u.exec(readRepoFile('package.json'));
    const targets = /run-many -t (?<list>[\w,:-]+)/u.exec(check?.groups?.['script'] ?? '');

    expect(target).toContain('"cache": false');
    expect(target).toContain('"executor": "nx:run-commands"');
    expect(target).toContain(
      '"command": "node packages/tools/pr-size/src/main.ts --guide ai-sdlc/responsibilities/plan/split-a-large-issue.md"',
    );
    expect(target).toContain('"dependsOn": [{ "projects": ["core"], "target": "build" }]');
    expect(targets?.groups?.['list']?.split(',')).toContain('pr-size');
    expect(stepOf(readRepoFile('.github/workflows/ci.yml'), 'Repository gates').env).toContain(
      'PR_NUMBER: ${{ github.event.pull_request.number }}',
    );
  });

  it('[PS-14] [regression] the repository declares its generated paths in .gitattributes alone', async () => {
    const attributes = readRepoFile('.gitattributes')
      .split('\n')
      .filter((line) => line.includes('linguist-generated'));
    const answers = fixtureGit(
      REPOSITORY_ROOT,
      [
        'check-attr',
        'linguist-generated',
        '--',
        'docs/migration/exports/core.md',
        'pnpm-lock.yaml',
        'packages/tools/pr-size/src/pr-size.ts',
      ],
      isolatedGitEnvironment(tempDir()),
    );
    const exported = Object.keys(await import('@better-effect/tools-pr-size/pr-size'));

    expect(attributes.length).toBeGreaterThan(0);
    expect(attributes.filter((line) => !/\slinguist-generated=true(?:\s|$)/u.test(line))).toEqual(
      [],
    );
    expect(answers.trim().split('\n')).toEqual([
      'docs/migration/exports/core.md: linguist-generated: true',
      'pnpm-lock.yaml: linguist-generated: true',
      'packages/tools/pr-size/src/pr-size.ts: linguist-generated: unspecified',
    ]);
    expect(exported.filter((name) => name.includes('GENERATED_PATHS'))).toEqual([]);
  });

  it('[PS-21] [regression] the CI workflow passes the merge-group base and queue ref to the repository gates', () => {
    const step = stepOf(readRepoFile('.github/workflows/ci.yml'), 'Repository gates');

    expect(step.run).toContain('-t format-check,');
    expect(step.run).toContain(',pr-size,');
    expect(step.run).toContain('-p tools');
    containsAll(step.env, [
      'PR_SIZE_BASE: ${{ github.event.merge_group.base_sha }}',
      'PR_SIZE_QUEUE_REF: ${{ github.event.merge_group.head_ref }}',
    ]);
  });

  it('[PS-33] [regression] the CI workflow gives the repository gates the token that the label read of the gate needs', () => {
    expect(stepOf(readRepoFile('.github/workflows/ci.yml'), 'Repository gates').env).toContain(
      'GH_TOKEN: ${{ github.token }}',
    );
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
