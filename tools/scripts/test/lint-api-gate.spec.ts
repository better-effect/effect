import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { useIsolatedGit } from '@better-effect/tools-test-support/git-environment';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '../lint-api-gate.ts';
import { removeFixtureRoots } from '@better-effect/tools-test-support/lint-api-root';
import { CHECK_TIMEOUT_MS, INDEX_FILE, demoRoot } from './support/lint-api-mirrors-tag.ts';

const BASE = ['--base', 'HEAD'];

useIsolatedGit();

function git(root: string, args: readonly string[]): void {
  const done = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(done.status).toBe(0);
}

function committedRoot(): string {
  const root = demoRoot("export declare enum Mode { Fast = 'fast' }");
  git(root, ['init', '-q']);
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'base']);
  return root;
}

function gate(root: string): { readonly code: number; readonly output: string } {
  const lines: string[] = [];
  for (const method of ['log', 'warn', 'error'] as const) {
    rs.spyOn(console, method).mockImplementation((...values: unknown[]) => {
      lines.push(values.join(' '));
    });
  }
  const code = main(BASE, root);
  rs.restoreAllMocks();
  return { code, output: lines.join('\n') };
}

describe('lint:api gate: touched against untouched files', () => {
  afterEach(() => {
    rs.restoreAllMocks();
    removeFixtureRoots();
  });

  it(
    '[TG-03] a finding in a file that no change touches is a warning and the exit code is 0 (valid)',
    () => {
      const result = gate(committedRoot());

      expect(result.output).toContain(`warning: ${INDEX_FILE}`);
      expect(result.output).toContain('no-enum');
      expect(result.output).toMatch(/lint:api: [1-9]\d* warnings in untouched files, 0 findings/u);
      expect(result.code).toBe(0);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TG-04] the same finding in a file that a change touches fails with exit code 1 (invalid)',
    () => {
      const root = committedRoot();
      appendFileSync(path.join(root, INDEX_FILE), 'export declare const touched: number;\n');
      const result = gate(root);

      expect(result.output).not.toContain(`warning: ${INDEX_FILE}`);
      expect(result.output).toContain(`${INDEX_FILE}:1`);
      expect(result.output).toMatch(/lint:api: 0 warnings in untouched files, [1-9]\d* findings/u);
      expect(result.code).toBe(1);
    },
    CHECK_TIMEOUT_MS,
  );
});
