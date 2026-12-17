import { panic } from '@better-effect/core';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { demoRoot, removeRoots, roots } from '../../../../cli/test/support/dist-scan-demo.ts';
import type { Run } from '../../../../cli/test/support/dist-scan-demo.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const GATE_FROM_ROOT = 'packages/cli/scripts/dist-scan-gate.ts';
const RUN_TIMEOUT_MS = 30_000;
const CASE_TIMEOUT_MS = 75_000;
const AWAIT_SOURCE = 'await Promise.resolve();\nexport {};\n';
const QUIET_LOADER = '--disable-warning=ExperimentalWarning';
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const COLOR_VARIABLES: readonly string[] = ['FORCE_COLOR', 'NO_COLOR'];

function runGateAt(gate: string, root: string, args: readonly string[]): Run {
  const kept = Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.includes(name));
  const run = spawnSync(process.execPath, [SOURCE_CONDITION, QUIET_LOADER, gate, ...args], {
    cwd: root,
    env: Object.fromEntries(kept),
    encoding: 'utf8',
    timeout: RUN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  if (run.error !== undefined) panic(run.error);
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

afterEach(removeRoots);

describe('dist-scan-gate', () => {
  it(
    '[DG-11] [regression] the runner works when started through a linked repository (valid)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': AWAIT_SOURCE } });
      const folder = mkdtempSync(path.join(tmpdir(), 'dist-scan-gate-link-'));
      roots.push(folder);
      symlinkSync(REPO_ROOT, path.join(folder, 'repo'), 'dir');

      const real = runGateAt(path.join(REPO_ROOT, GATE_FROM_ROOT), root, ['demo']);
      const linked = runGateAt(path.join(folder, 'repo', GATE_FROM_ROOT), root, ['demo']);

      expect(linked).toStrictEqual(real);
      expect(real.status).toBe(1);
      expect(real.stdout).toBe('dist scan demo: 1 findings\n');
      const found = real.stderr
        .split('\n')
        .filter((line) => line.startsWith('packages/demo/dist/index.js:1: be/no-top-level-await:'));
      expect(found).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );
});
