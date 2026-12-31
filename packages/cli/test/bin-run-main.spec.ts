import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { REPORT_DIR } from '../src/report-model.ts';
import { PIPELINE_TEST_TIMEOUT_MS } from './support/project.ts';

const MAIN_PATH = resolve(import.meta.dirname, '../src/main.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const COLOR_VARIABLES: ReadonlySet<string> = new Set(['FORCE_COLOR', 'NO_COLOR']);

function withoutColorVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !COLOR_VARIABLES.has(name)));
}

function runRejectingCheck(env: NodeJS.ProcessEnv): { status: number | null; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), 'run-main-bin-'));
  try {
    mkdirSync(join(dir, REPORT_DIR, 'report.md'), { recursive: true });
    const child = spawnSync(process.execPath, [SOURCE_CONDITION, MAIN_PATH, 'check'], {
      encoding: 'utf8',
      cwd: dir,
      env: withoutColorVariables(env),
    });
    return { status: child.status, stderr: child.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the cli bin entry starts through runMain', () => {
  it('[RMN-22] main.ts imports runMain from the core package and calls it', () => {
    const text = readFileSync(MAIN_PATH, 'utf8');
    expect(text).toMatch(/import \{[^}]*\brunMain\b[^}]*\} from '@better-effect\/core'/u);
    expect(text).toMatch(/\brunMain\(/u);
  });

  it(
    '[RMN-23] [regression] a command that rejects prints one internal error line and exits with 7',
    () => {
      const child = runRejectingCheck(process.env);
      expect(child.status).toBe(ExitCode.INTERNAL);
      expect(child.stderr).toMatch(/^better-effect check: internal error:/u);
      expect(child.stderr.match(/better-effect check: internal error:/gu)).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RMN-24] a runner with NO_COLOR and FORCE_COLOR set adds no line before the internal error line',
    () => {
      const child = runRejectingCheck({ ...process.env, FORCE_COLOR: 'true', NO_COLOR: '1' });
      expect(child.status).toBe(ExitCode.INTERNAL);
      expect(child.stderr).toMatch(/^better-effect check: internal error:/u);
      expect(child.stderr.match(/better-effect check: internal error:/gu)).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
