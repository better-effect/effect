import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { env, execPath } from 'node:process';
import { afterEach, beforeEach, rs } from '@rstest/core';
import { checkApiReport } from '../../api-report.ts';
import type { ReportResult } from '../../api-report.ts';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';
import { stubEnvironment } from '@better-effect/tools-test-support/git-environment';

type Files = Readonly<Record<string, string>>;

interface Run {
  readonly status: number | null;
  readonly output: string;
}

export const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../..');

const SCRIPT = path.join(REPOSITORY_ROOT, 'tools/scripts/api-report.ts');

export const CHECK_TIMEOUT_MS = 60_000;

export const SOURCE_CONDITION = '--conditions=@better-effect/source';

export const MANIFEST = 'packages/demo/package.json';

export const DECLARATIONS = 'packages/demo/dist/index.d.ts';

export const REPORT = 'packages/demo/etc/demo.api.md';

export const ONE = '/** Returns one. */\nexport declare function one(): number;\n';

export const ADDED = '/** A value added to the report. */\nexport declare const added: string;\n';

export const DEMO_MANIFEST = JSON.stringify({
  name: '@better-effect/demo',
  publishConfig: {
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } },
  },
});

const tempDirs: string[] = [];

export function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `api-report-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

export function write(root: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

export function read(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8');
}

export function fixture(declarations: string = ONE, files: Files = {}): string {
  const root = tempDir('fixture');
  write(root, { [MANIFEST]: DEMO_MANIFEST, [DECLARATIONS]: declarations, ...files });
  return root;
}

export async function reportOf(
  root: string,
  project: string,
  mode: 'check' | 'write',
): Promise<ReportResult> {
  return valueOf(await checkApiReport(root, project, mode));
}

export async function reported(declarations: string = ONE): Promise<string> {
  const root = fixture(declarations);
  await reportOf(root, 'demo', 'write');
  return root;
}

export async function staleByAnExport(): Promise<string> {
  const root = await reported();
  appendFileSync(path.join(root, DECLARATIONS), ADDED);
  return root;
}

export function command(root: string, args: readonly string[] = ['demo'], extra: Files = {}): Run {
  const result = spawnSync(execPath, [SOURCE_CONDITION, SCRIPT, ...args], {
    cwd: root,
    env: { PATH: env['PATH'] ?? '', ...extra },
    encoding: 'utf8',
    timeout: CHECK_TIMEOUT_MS,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

export function useApiReportSandbox(): void {
  beforeEach(() => {
    const inherited = Object.keys(env).filter((name) => name.startsWith('GIT_'));
    stubEnvironment({
      ...Object.fromEntries(inherited.map((name) => [name, undefined])),
      GIT_CONFIG_GLOBAL: devNull,
      GIT_CONFIG_NOSYSTEM: '1',
    });
  });

  afterEach(() => {
    rs.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
