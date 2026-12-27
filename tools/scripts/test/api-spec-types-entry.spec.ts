import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const ENTRY = 'packages/tools/api-spec-types/src/main.ts';
const SPAWN_TIMEOUT_MS = 60_000;

interface EntryRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const tempDirs: string[] = [];

function writeFixture(name: string, text: string): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'api-spec-types-entry-'));
  tempDirs.push(folder);
  writeFileSync(path.join(folder, name), text);
  return folder;
}

function runEntry(folder: string): EntryRun {
  const run = spawnSync(process.execPath, [ENTRY, '--specs', folder], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  return { status: run.status, stdout: run.stdout.trim(), stderr: run.stderr.trim() };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('api spec types entry', { timeout: SPAWN_TIMEOUT_MS }, () => {
  it('[APT-15] the entry file, started as a process, ends with 1 for a folder with one mistake and with 2 for a missing folder (invalid, exceptional)', () => {
    const folder = writeFixture('mismatch.typetest.ts', "export const broken: number = 'text';\n");
    const mistake = runEntry(folder);
    expect(mistake.status).toBe(1);
    expect(mistake.stderr).toMatch(/mismatch\.typetest\.ts:1:\d+ TS2322/u);
    expect(mistake.stdout).toBe('api-spec-types: 1 diagnostics in 1 files');

    const missing = path.join(folder, 'absent');
    const absent = runEntry(missing);
    expect(absent.status).toBe(2);
    expect(absent.stderr.startsWith('cannot read ')).toBe(true);
    expect(absent.stderr).toContain(missing);
    expect(absent.stdout).toBe('');
  });
});
