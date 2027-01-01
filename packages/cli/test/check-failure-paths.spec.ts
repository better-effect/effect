import { op, run } from '@better-effect/core';
import type { ValueOf } from '@better-effect/core';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import { PROBE_SUFFIX } from '../src/check/airlocks.ts';
import type { FileEdit, FixContext, FixGenerator } from '../src/check/fix.ts';
import { checkDuplicates } from '../src/check/jscpd.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Exec, ExecResult, Fs, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  failingWritePorts,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');
const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
const AIRLOCK_SOURCE = [
  "export type HttpError = { readonly kind: 'timeout' };",
  'export const classify = (cause: unknown): HttpError | { readonly kind: "other" } =>',
  "  cause instanceof Error ? { kind: 'timeout' } : { kind: 'other' };",
  '',
].join('\n');
const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');
const SOURCE = 'export const value = 1;\n';
const NO_DUPLICATES = { strict: false, json: false, duplicates: false } as const;
const INTERNAL = 'better-effect check: internal error: ';
const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
const FAKE_JSCPD_ENTRY = 'run-jscpd.js';

afterAll(cleanupProjects);

function withFs(overrides: Partial<Fs>): Ports {
  return { ...realPorts, fs: { ...nodeFs, ...overrides } };
}

function withExec(runCommand: Exec['run']): Ports {
  return { ...realPorts, exec: { run: runCommand } };
}

function fault(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

function reportWriter(text: string, seen: string[] = []): Exec['run'] {
  return async (command, args) => {
    seen.push(command, ...args);
    const flag = args.indexOf('--output');
    const output = args[flag + 1] ?? '';
    await mkdir(output, { recursive: true });
    await writeFile(join(output, 'jscpd-report.json'), text);
    return OK;
  };
}

function laterFails(path: string, fails: (call: number) => boolean, error: Error): Ports {
  const calls = new Map<string, number>();
  return withFs({
    realpath: async (target) => {
      const count = (calls.get(target) ?? 0) + 1;
      calls.set(target, count);
      return target.endsWith(path) && fails(count)
        ? Promise.reject(error)
        : (nodeFs.realpath?.(target) ?? Promise.resolve(target));
    },
  });
}

function stamp(id: string, file: string): FixGenerator {
  return {
    id,
    generate: async ({ read }: FixContext): Promise<readonly FileEdit[]> => [
      { file, text: `${(await read(file)) ?? ''}// stamped\n` },
    ],
  };
}

async function fixRun(
  ports: Ports,
  generators: readonly FixGenerator[],
  files: Readonly<Record<string, string>> = {
    'package.json': PACKAGE,
    'src/a.ts': DURATION_SOURCE,
  },
): Promise<ValueOf<ReturnType<typeof runCheckCommand>>> {
  const dir = await makeProject(files);
  const quiet: Ports = { ...ports, exec: { run: async () => Promise.resolve(OK) } };
  return valueOfOp(
    runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quiet, { generators }),
  );
}

describe('cli/check-failure-paths', () => {
  it(
    '[regression] a probe file that cannot be removed does not hide the airlock finding',
    async () => {
      const dir = await makeProject({
        'src/a.ts': CLEAN_SOURCE,
        'package.json': PACKAGE,
        'airlocks/http.ts': AIRLOCK_SOURCE,
      });
      const probe = `airlocks/http${PROBE_SUFFIX}`;
      const tsc: Exec['run'] = async () =>
        Promise.resolve({
          code: 2,
          stdout: `${probe}(3,1): error TS2322: Type is not assignable to type 'HttpError'.\n`,
          stderr: '',
        });
      const ports: Ports = {
        ...realPorts,
        exec: { run: tsc },
        fs: { ...nodeFs, remove: async () => Promise.reject(new Error('busy')) },
      };

      const result = await valueOfOp(check(await projectInfo(dir), NO_DUPLICATES, ports));

      expect(result.findings.map((entry) => [entry.rule, entry.file])).toContainEqual([
        'CK-06',
        'airlocks/http.ts',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[regression] a report folder that cannot be removed does not fail a finished scan', async () => {
    const dir = await makeProject({ 'src/a.ts': SOURCE, 'src/b.ts': SOURCE });
    const report = JSON.stringify({ duplicates: [] });
    const ports: Ports = {
      ...withExec(reportWriter(report)),
      fs: { ...nodeFs, remove: async () => Promise.reject(new Error('busy')) },
    };

    const outcome = await valueOfOp(checkDuplicates(await projectInfo(dir), ports));

    expect(outcome).toStrictEqual({ duplicates: [], unavailable: [] });
  });

  it('[regression] a report that is not JSON is one warning that says so', async () => {
    const dir = await makeProject({ 'src/a.ts': SOURCE, 'src/b.ts': SOURCE });

    const outcome = await valueOfOp(
      checkDuplicates(await projectInfo(dir), withExec(reportWriter('{ not json'))),
    );

    expect(outcome.duplicates).toStrictEqual([]);
    expect(outcome.unavailable).toHaveLength(1);
    expect(outcome.unavailable[0]?.message).toBe(
      'The duplicate-code scan did not run (the jscpd report is not valid JSON). Install jscpd in the project (pnpm add -D jscpd) to enable it.',
    );
  });

  it('[regression] the detector of the project is started with the running node', async () => {
    const dir = await makeProject({
      'src/a.ts': SOURCE,
      'node_modules/jscpd/package.json': JSON.stringify({ name: 'jscpd', version: '0.0.0' }),
      [`node_modules/jscpd/${FAKE_JSCPD_ENTRY}`]: '',
    });
    const seen: string[] = [];

    await valueOfOp(checkDuplicates(await projectInfo(dir), withExec(reportWriter('{}', seen))));

    expect(seen.slice(0, 2)).toStrictEqual([
      process.execPath,
      await realpath(join(dir, 'node_modules', 'jscpd', FAKE_JSCPD_ENTRY)),
    ]);
  });

  it(
    '[regression] a target that cannot be inspected for a reason other than a missing file stops the fix',
    async () => {
      const ports = laterFails('a.ts', (call) => call === 1, fault('EACCES', 'no access'));

      const outcome = await fixRun(ports, [stamp('stamp', 'src/a.ts')]);

      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines).toStrictEqual([`${INTERNAL}no access`]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[regression] a target that vanishes before the write is reported as changed, not as a failure',
    async () => {
      const ports = laterFails('a.ts', (call) => call >= 2, fault('ENOTDIR', 'not a folder'));

      const outcome = await fixRun(ports, [stamp('stamp', 'src/a.ts')]);

      expect(outcome.lines.join('\n')).toContain(
        'changed after the fixes were computed; no files changed',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[regression] a target that cannot be inspected before the write for another reason stops the fix',
    async () => {
      const ports = laterFails('a.ts', (call) => call >= 2, fault('EACCES', 'no access now'));

      const outcome = await fixRun(ports, [stamp('stamp', 'src/a.ts')]);

      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines).toStrictEqual([`${INTERNAL}no access now`]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[regression] a failed write keeps the reason of the disk in the message',
    async () => {
      const ports = failingWritePorts((path) => path.endsWith('src/a.ts'));

      const outcome = await fixRun(ports, []);

      expect(outcome.exitCode).toBe(7);
      expect(outcome.lines).toHaveLength(1);
      expect(outcome.lines[0]).toMatch(
        /^better-effect check: internal error: could not write src\/a\.ts: rename failed: .*src\/a\.ts$/,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CF-1210-4] [regression] a file whose first read failed is read again on the next request',
    async () => {
      let activeTarget: string | undefined;
      let firstStatus: string | undefined;
      let retryText: string | undefined;
      let reads = 0;
      const ports = withFs({
        readText: async (path) => {
          if (path !== activeTarget) return nodeFs.readText(path);
          reads += 1;
          return reads === 1 ? Promise.reject(new Error('flaky')) : nodeFs.readText(path);
        },
      });
      const generator: FixGenerator = {
        id: 'again',
        generate: async ({ cwd, read }) => {
          activeTarget = join(cwd, 'src', 'b.ts');
          const first = await run(op('firstRead')(async () => read('src/b.ts')));
          firstStatus = first.kind;
          retryText = await read('src/b.ts');
          activeTarget = undefined;
          return [{ file: 'src/b.ts', text: `${retryText ?? ''}// again\n` }];
        },
      };

      const outcome = await fixRun(ports, [generator], {
        'package.json': PACKAGE,
        'src/b.ts': SOURCE,
      });

      expect(firstStatus).toBe('defect');
      expect(reads).toBe(2);
      expect(retryText).toBe(SOURCE);
      expect(outcome.lines).toContain('fixed: src/b.ts (again)');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
