import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';

const ENTRY = path.resolve(import.meta.dirname, '../src/staged.ts');
const EXIT_SETUP = 2;
const temporary: string[] = [];

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[staged-entry] the pre-commit entry before the dependencies are installed', () => {
  it('[SC-18] a checkout without node_modules prints the install hint and exits with status 2', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'staged-entry-'));
    temporary.push(folder);
    const ended = spawnSync(process.execPath, ['--conditions=@better-effect/source', ENTRY], {
      cwd: folder,
      encoding: 'utf8',
    });
    expect(ended.status).toBe(EXIT_SETUP);
    expect(ended.stderr.trim()).toBe('staged-checks: node_modules is missing (run: pnpm install)');
  });
});
