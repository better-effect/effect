import { appendFileSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { env } from 'node:process';
import { describe, expect, it, rs } from '@rstest/core';
import {
  ADDED,
  CHECK_TIMEOUT_MS,
  DECLARATIONS,
  REPORT,
  command,
  read,
  reportOf,
  reported,
  staleByAnExport,
  tempDir,
  useApiReportSandbox,
} from './support/api-report-fixtures.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const SHIM_EXIT = 128;

const EXECUTABLE = 0o755;

const ONE_SPACE = "/** Phrase. */\nexport declare const phrase: 'two spaces';\n";

const TWO_SPACES = "/** Phrase. */\nexport declare const phrase: 'two  spaces';\n";

const ADDED_LINES: readonly string[] = ['+// @public', '+export const added: string;'];

const PHRASE_LINES: readonly string[] = [
  "-export const phrase: 'two spaces';",
  "+export const phrase: 'two  spaces';",
];

function changedLines(diff: readonly string[]): readonly string[] {
  return diff.filter((line) => /^(?!\+\+\+|---)[+-]./.test(line));
}

function toCrlf(root: string): void {
  writeTree(root, { [REPORT]: read(root, REPORT).replaceAll('\n', '\r\n') });
}

function failingGitPath(): string {
  const bin = tempDir('bin');
  writeTree(bin, {
    git: `#!/bin/sh\necho 'fatal: refused by the test' >&2\nexit ${String(SHIM_EXIT)}\n`,
  });
  chmodSync(path.join(bin, 'git'), EXECUTABLE);
  return `${bin}${path.delimiter}${env['PATH'] ?? ''}`;
}

useApiReportSandbox();

describe('api-report: exact comparison', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-12] a changed space inside a literal type is a change (invalid, then valid)', async () => {
    const root = await reported(ONE_SPACE);
    writeTree(root, { [DECLARATIONS]: TWO_SPACES });
    const result = await reportOf(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(changedLines(result.diff)).toStrictEqual(PHRASE_LINES);
    expect(command(root).status).toBe(1);
    expect((await reportOf(root, 'demo', 'write')).status).toBe('written');
    expect((await reportOf(root, 'demo', 'check')).status).toBe('unchanged');
  });

  it('[AR-13] a CRLF checkout of an unchanged report is not drift (valid)', async () => {
    const root = await reported();
    toCrlf(root);
    const crlf = read(root, REPORT);
    expect((await reportOf(root, 'demo', 'check')).status).toBe('unchanged');
    expect(command(root).status).toBe(0);
    expect((await reportOf(root, 'demo', 'write')).status).toBe('unchanged');
    expect(read(root, REPORT)).toBe(crlf);
  });

  it('[AR-13] a CRLF report with a new export shows only the real changes, under any git setting (invalid)', async () => {
    const root = await reported();
    toCrlf(root);
    appendFileSync(path.join(root, DECLARATIONS), ADDED);
    const result = await reportOf(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(changedLines(result.diff)).toStrictEqual(ADDED_LINES);
    writeTree(root, { gitconfig: '[diff]\n\texternal = true\n[core]\n\tautocrlf = true\n' });
    const run = command(root, ['demo'], {
      GIT_EXTERNAL_DIFF: 'true',
      GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
    });
    for (const line of ADDED_LINES) {
      expect(run.output).toContain(line);
    }
    expect(run.status).toBe(1);
  });

  it('[AR-13] a CRLF report still sees a changed space inside a literal type (invalid)', async () => {
    const root = await reported(ONE_SPACE);
    toCrlf(root);
    writeTree(root, { [DECLARATIONS]: TWO_SPACES });
    expect((await reportOf(root, 'demo', 'check')).status).toBe('changed');
  });

  it('[AR-13] the diff stays readable when git treats reports as binary (invalid)', async () => {
    const root = await reported(ONE_SPACE);
    writeTree(root, { [DECLARATIONS]: TWO_SPACES, attributes: '*.api.md -diff\n' });
    writeTree(root, { gitconfig: `[core]\n\tattributesFile = ${path.join(root, 'attributes')}\n` });
    const run = command(root, ['demo'], { GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig') });
    for (const line of PHRASE_LINES) {
      expect(run.output).toContain(line);
    }
    expect(run.status).toBe(1);
  });

  it('[AR-13] a git failure during the diff fails the check and shows its error (exceptional)', async () => {
    const root = await staleByAnExport();
    const failing = failingGitPath();
    const run = command(root, ['demo'], { PATH: failing });
    expect(run.output).toContain('fatal: refused by the test');
    expect(run.status).toBe(1);
    rs.stubEnv('PATH', failing);
    expect((await reportOf(root, 'demo', 'check')).status).toBe('failed');
  });
});
