import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fakeClock } from '@better-effect/kernel';
import { afterAll, describe, expect, it } from '@rstest/core';
import { series } from '../src/bench/stats.ts';
import type { CodemodResult } from '../src/codemod.ts';
import type { HarnessResult } from '../src/harness.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  CODEMOD_OK,
  FILES,
  MARKER,
  PINNED,
  REAL_PORTS,
  cleanupPlaces,
  expectNoLeak,
  optionsFor,
  pathOf,
  place,
  readReportDir,
  rootOf,
  runIn,
  stubs,
} from './support/upgrade-portable.ts';
import type { Place, StubChoices } from './support/upgrade-portable.ts';

afterAll(cleanupPlaces);

describe('the root of the project in report.json', () => {
  it('[portable-report] a project at the git root records "."', async () => {
    const where = await place('root');
    expect(rootOf(await runIn(where))).toBe('.');
  });

  it('[portable-report] a project nested in a git repository records its path from the git root', async () => {
    const where = await place('nested');
    const written = await runIn(where);
    expect(rootOf(written)).toBe('lambda/router');
    expectNoLeak(written, where);
  });

  it('[portable-report] a project outside any git repository records "."', async () => {
    const where = await place('none');
    const written = await runIn(where);
    expect(rootOf(written)).toBe('.');
    expectNoLeak(written, where);
  });

  it('[portable-report] a custom report directory is relative too', async () => {
    const where = await place('root');
    const written = await runIn(where, { reportDir: 'out/rep' });
    expect(rootOf(written)).toBe('.');
    expectNoLeak(written, where);
  });
});

describe('what the written files may quote', () => {
  it('[portable-report] no written file holds the absolute project path or the marker', async () => {
    const where = await place('root');
    const written = await runIn(
      where,
      {},
      {
        findings: [
          `tsc: ${where.project}/src/index.ts(1,1): TS2307 cannot find ${where.base}/shared/x.ts, cache ${homedir()}/.cache/x`,
        ],
      },
    );
    expectNoLeak(written, where);
    const findings = pathOf(JSON.parse(written['report.json']), 'check', 'findings');
    const first: unknown = Array.isArray(findings) ? findings[0] : undefined;
    const reported = pathOf(first, 'message');
    const message = typeof reported === 'string' ? reported : '';
    expect(message).toContain('tsc: src/index.ts(1,1): TS2307 cannot find ../shared/x.ts');
    expect(message).toContain('cache ~/.cache/x');
  });

  it('[portable-report] a formatter failure that names a report file is noted without the path', async () => {
    const dir = '/home/jane-doe-home/proj';
    const w = fakeWorld({
      files: {
        ...Object.fromEntries(
          Object.entries(FILES).map(([name, text]) => [`${dir}/${name}`, text]),
        ),
        [`${dir}/node_modules/.bin/oxfmt`]: '',
      },
      exec: (call) =>
        call.command.endsWith('oxfmt')
          ? { code: 2, stdout: '', stderr: `cannot parse ${dir}/be-migration/report.json` }
          : { code: 0, stdout: '', stderr: '' },
    });
    await valueOfOp(upgrade({ ...optionsFor(dir), stages: stubs() }, w.ports, PINNED));
    const record = w.files.get(`${dir}/be-migration/upgrade.json`) ?? '';
    expect(record).toContain('cannot parse be-migration/report.json');
    expect(record).not.toContain(dir);
    expect(record).not.toContain(MARKER);
  });

  it('[portable-report] a sibling directory that only starts like the project name is not taken for the project', async () => {
    const where = await place('root');
    const written = await runIn(where, {}, { findings: [`see ${where.project}-other/file.ts`] });
    expect(written['report.json']).toContain('see ../proj-other/file.ts');
    expectNoLeak(written, where);
  });

  it('[portable-report] a failing stage keeps its message with the path made relative', async () => {
    const where = await place('root');
    const code = await valueOfOp(
      upgrade(
        {
          ...optionsFor(where.project),
          stages: stubs({ generateError: `cannot write ${where.project}/airlocks/x.ts` }),
        },
        REAL_PORTS,
        PINNED,
      ),
    );
    const record = await readFile(join(where.project, 'be-migration', 'upgrade.json'), 'utf8');
    expect(code).toBe(7);
    expect(record).toContain('cannot write airlocks/x.ts');
    expect(record).not.toContain(where.project);
    expect(record).not.toContain(MARKER);
  });

  it('[portable-report] [regression] report.md quotes no machine path in the default and in a custom report directory', async () => {
    for (const reportDir of ['be-migration', 'out/rep']) {
      const where = await place('root');
      const reason = `see ${where.project}/scripts/x.sh`;
      const base = stubs();
      const stages: Partial<UpgradeStages> = {
        ...base,
        applyDependencies: async (_project, plan) =>
          Promise.resolve({
            changes: plan.changes,
            installCode: undefined,
            installOutput: '',
            exitCode: 0,
            tooling: [
              { kind: 'script-left', file: 'package.json', name: 'build', before: 'tsc', reason },
            ],
          }),
      };
      await valueOfOp(
        upgrade({ ...optionsFor(where.project, { reportDir }), stages }, REAL_PORTS, PINNED),
      );
      const written = await readReportDir(where.project, reportDir);
      expectNoLeak(written, where);
      expect(written['report.md']).toContain('see scripts/x.sh');
    }
  });
});

describe('the time of a run', () => {
  it('[CP-5] the start and the end of the report are the time of the context clock', async () => {
    const where = await place('root');
    const now = Date.parse('2026-12-12T10:20:30.000Z');
    await valueOfOp(
      upgrade({ ...optionsFor(where.project), stages: stubs() }, REAL_PORTS, {
        clock: fakeClock({ now }),
      }),
    );
    const written = await readReportDir(where.project);
    const report: unknown = JSON.parse(written['report.json']);
    expect(pathOf(report, 'startedAt')).toBe(new Date(now).toISOString());
    expect(pathOf(report, 'finishedAt')).toBe(new Date(now).toISOString());
  });

  it('[CP-6] without a context the report holds the host time taken during the call', async () => {
    const where = await place('root');
    const before = Date.now();
    await valueOfOp(upgrade({ ...optionsFor(where.project), stages: stubs() }, REAL_PORTS));
    const after = Date.now();
    const written = await readReportDir(where.project);
    const report: unknown = JSON.parse(written['report.json']);
    for (const key of ['startedAt', 'finishedAt']) {
      const stamp = pathOf(report, key);
      expect(typeof stamp).toBe('string');
      const time = Date.parse(String(stamp));
      expect(time).toBeGreaterThanOrEqual(before);
      expect(time).toBeLessThanOrEqual(after);
    }
  });
});

describe('--deps-from and the config hash', () => {
  it('[portable-report] an absolute --deps-from directory is not written and hashes like the relative one', async () => {
    const absolute = await place('root');
    const relative = await place('root');
    const first = await runIn(absolute, { depsFrom: join(absolute.project, 'vendor') });
    const second = await runIn(relative, { depsFrom: 'vendor' });
    expectNoLeak(first, absolute);
    expectNoLeak(second, relative);
    expect(first['report.json']).toBe(second['report.json']);
  });

  it('[UCH-01] [regression] POSIX and Windows project paths give the same config hash @DL-341', async () => {
    const hashes: string[] = [];
    for (const cwd of [FAKE_DIR, 'C:\\Users\\jane\\proj']) {
      const world = fakeProject(cwd);
      const code = await valueOfOp(
        upgrade({ ...optionsFor(cwd), stages: stubs() }, world.ports, PINNED),
      );
      expect(code).toBe(0);

      const report: unknown = JSON.parse(
        world.files.get(join(cwd, 'be-migration', 'report.json')) ?? '{}',
      );
      const hash = pathOf(report, 'configHash');
      expect(typeof hash).toBe('string');
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      hashes.push(typeof hash === 'string' ? hash : '');
    }
    expect(hashes[1]).toBe(hashes[0]);
  });
});

describe('the same text on every machine and on every run', () => {
  it('[portable-report] the same project in two differently named parent directories gives the same files', async () => {
    const one = await place('nested', MARKER);
    const two = await place('nested', 'john-roe-laptop');
    const message = (where: Place): string => `at ${where.project}/src/a.ts and ${where.base}/s.ts`;
    const first = await runIn(one, {}, { findings: [message(one)] });
    const second = await runIn(two, {}, { findings: [message(two)] });
    expect(first).toStrictEqual(second);
  });

  it('[portable-report] [regression] a second run writes the same text', async () => {
    const where = await place('nested');
    await writeFile(join(where.project, '.gitignore'), 'be-check.jsonl\n');
    await writeFile(
      join(where.project, 'src/policies.ts'),
      'export const network = {} as const;\n',
    );
    const choices: StubChoices = { findings: [`bad ${where.project}/src/index.ts`] };
    const first = await runIn(where, {}, choices);
    const second = await runIn(where, {}, choices);
    expect(second).toStrictEqual(first);
    expectNoLeak(first, where);
  });
});

const FAKE_DIR = '/home/jane-doe-home/proj';

function fakeProject(cwd = FAKE_DIR): FakeWorld {
  return fakeWorld({
    files: Object.fromEntries(Object.entries(FILES).map(([name, text]) => [join(cwd, name), text])),
  });
}

function harnessQuoting(before: { path: string }, after: { path: string }): HarnessResult {
  const run = {
    runner: 'rstest' as const,
    runs: 1,
    cases: [],
    flaky: [],
    total: 0,
    passed: 0,
    failed: 0,
  };
  const typecheck = {
    checkTime: series([1], 'ms'),
    totalTime: series([1], 'ms'),
    memoryKb: 1,
    types: 1,
    instantiations: 1,
    files: 1,
    typeErrors: false,
  };
  const failing = (path: string): HarnessResult['runtime']['before'] => [
    { entry: 'lambda', proxy: true, failure: `${path}/dist/lambda.js threw` },
  ];
  return {
    machine: {
      node: 'v24.0.0',
      v8: '1',
      platform: 'linux',
      arch: 'x64',
      cpuModel: 'fake',
      cpuCount: 1,
      totalMemoryBytes: 1,
      gitBefore: 'abc1234',
      gitAfter: 'abc1234',
    },
    tests: {
      before: run,
      after: run,
      comparison: { equal: true, differences: [], flaky: [], exitCode: 0 },
    },
    entries: {},
    bundle: { before: {}, after: {} },
    typecheck: { before: typecheck, after: typecheck },
    runtime: { before: failing(before.path), after: failing(after.path) },
    gateMisses: [],
    exitCode: 0,
  };
}

describe('what the stages and the harness see', () => {
  it('[portable-report] the harness quotes of the before and after worktree paths are not written', async () => {
    const w = fakeProject();
    const seen: string[] = [];
    const harness: UpgradeStages['harness'] = async (before, after) => {
      seen.push(before.path, after.path);
      return Promise.resolve(harnessQuoting(before, after));
    };
    await valueOfOp(
      upgrade(
        { ...optionsFor(FAKE_DIR, { bench: true }), stages: stubs({ harness }) },
        w.ports,
        PINNED,
      ),
    );
    const written = [
      `${FAKE_DIR}/be-migration/report.json`,
      `${FAKE_DIR}/be-migration/upgrade.json`,
    ]
      .map((path) => w.files.get(path) ?? '')
      .join('\n');
    expect(seen[0]).toContain('be-before-');
    expect(seen[1]).toBe(FAKE_DIR);
    expect(written).toContain('dist/lambda.js threw');
    expect(written).not.toContain('be-before-');
    expect(written).not.toContain(FAKE_DIR);
    expect(written).not.toContain(MARKER);
  });

  it('[portable-report] the stages still get the absolute project root', async () => {
    const w = fakeProject();
    const cwds: string[] = [];
    await valueOfOp(upgrade({ ...optionsFor(FAKE_DIR), stages: stubs({ cwds }) }, w.ports, PINNED));
    expect(cwds).toStrictEqual([FAKE_DIR]);
  });

  it('[portable-report] the site rows and the mapping hash do not change', async () => {
    const w = fakeProject();
    const codemod: CodemodResult = {
      ...CODEMOD_OK,
      applied: [
        {
          rule: 'migrate-run',
          messageID: 'direct',
          file: 'src/index.ts',
          line: 2,
          column: 20,
          key: 'Effect.runPromise',
          message: 'run it; see `run`',
        },
      ],
    };
    await valueOfOp(
      upgrade({ ...optionsFor(FAKE_DIR), stages: stubs({ codemod }) }, w.ports, PINNED),
    );
    const report: unknown = JSON.parse(w.files.get(`${FAKE_DIR}/be-migration/report.json`) ?? '{}');
    const hash = pathOf(report, 'tool', 'mappingsHash');
    expect(typeof hash === 'string' ? hash : '').toMatch(/^[0-9a-f]{8,}$/);
    expect(pathOf(report, 'project', 'root')).toBe('.');
    const files = pathOf(report, 'files');
    const sites: readonly unknown[] = Array.isArray(files)
      ? files.flatMap((file: unknown): readonly unknown[] => {
          const own = pathOf(file, 'sites');
          return Array.isArray(own) ? own : [];
        })
      : [];
    const site = sites[0];
    expect(pathOf(site, 'row', 'id')).toBe('Effect.runPromise');
    expect(pathOf(site, 'line')).toBe(2);
    expect(pathOf(site, 'outcome')).not.toBe('fallback');
  });
});
