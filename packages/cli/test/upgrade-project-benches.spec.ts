import { op, unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { ProjectBenches } from '../src/bench/project-benches.ts';
import { series } from '../src/bench/stats.ts';
import type { Worktree } from '../src/bench/types.ts';
import { runHarness } from '../src/harness.ts';
import type { HarnessMeasures, HarnessResult } from '../src/harness.ts';
import { main, reportLines } from '../src/main.ts';
import type { ExecResult, Io } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { ExecCall, FakeWorld } from './support/fake-ports.ts';
import { harnessResult } from './support/harness-result.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formatterWorld,
  inSrc,
} from './support/upgrade-format.ts';

const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'aaa1111' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'bbb2222' };
const PARSE_ID = 'src/parse.bench.ts > parse';
const SECTION = '## Project benches';

function task(id: string, latency: number) {
  return { id, series: series([latency, latency, latency, latency, latency], 'ms') };
}

const COMPARED = {
  id: PARSE_ID,
  before: task(PARSE_ID, 2),
  after: task(PARSE_ID, 1),
  ratio: 0.5,
};

const BENCHES: ProjectBenches = { comparisons: [COMPARED], failures: [] };

const MEASURES: Partial<HarnessMeasures> = {
  runTests: () =>
    op('fake-run-tests')(async () =>
      Promise.resolve({
        runner: 'rstest' as const,
        runs: 1,
        cases: [],
        flaky: [],
        total: 0,
        passed: 0,
        failed: 0,
      }),
    ),
  readEntries: () => op('fake-read-entries')(async () => Promise.resolve({})),
  measureBundles: () => op('fake-measure-bundles')(async () => Promise.resolve({})),
  measureTypecheck: async () => Promise.resolve(harnessResult(0).typecheck.before),
};

function measured(call: ExecCall): ExecResult {
  const latency = call.args.at(-1) === AFTER.path ? '1' : '2';
  return {
    code: 0,
    stdout: `better-effect-bench:[{"name":"parse","latency":${latency}}]\n`,
    stderr: '',
  };
}

async function harnessOver(
  files: Readonly<Record<string, string>>,
  exec: (call: ExecCall) => ExecResult = measured,
): Promise<HarnessResult> {
  const world = fakeWorld({ files, exec });
  return valueOfOp(runHarness(BEFORE, AFTER, { runs: 1, measures: MEASURES }, world.ports));
}

async function upgradeWith(harness: HarnessResult): Promise<{ code: number; world: FakeWorld }> {
  const world = formatterWorld([], []);
  const base = fakeStages(
    [],
    { findings: 0 },
    { codemodChanged: ['src/index.ts'], generated: [], install: INSTALLED },
  );
  const stages = { ...base, harness: async () => Promise.resolve(harness) };
  const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, world.ports));
  return { code, world };
}

function textOf(world: FakeWorld, file: string): string {
  return world.files.get(inSrc(`be-migration/${file}`)) ?? unreachable(`${file} was not written`);
}

function benchesOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, 'benches') : undefined;
}

function report(harness: Readonly<Record<string, unknown>>): string {
  const byOutcome = { exact: 1, inferred: 2, defaulted: 3, fallback: 4 };
  return JSON.stringify({ summary: { byOutcome }, harness });
}

describe('upgrade with project benches', () => {
  it('[HB-06] runHarness returns the benches when a bench file exists', async () => {
    const result = await harnessOver({
      '/tmp/before/src/parse.bench.ts': '',
      '/work/app/src/parse.bench.ts': '',
    });

    expect(result.benches).toStrictEqual(BENCHES);
  });

  it('[HB-312-3][regression] runHarness has no benches key when no bench file exists', async () => {
    const result = await harnessOver({ '/work/app/src/index.ts': '' });

    expect(Object.keys(result)).not.toContain('benches');
  });

  it('[HB-312-14] runHarness keeps exit code 0 when a bench is not measured on one side', async () => {
    const result = await harnessOver(
      { '/tmp/before/src/parse.bench.ts': '', '/work/app/src/parse.bench.ts': '' },
      (call) =>
        call.args.at(-1) === AFTER.path
          ? { code: 1, stdout: '', stderr: 'TypeError: boom\n' }
          : measured(call),
    );

    expect({ failures: result.benches?.failures, exitCode: result.exitCode }).toStrictEqual({
      failures: [{ path: 'src/parse.bench.ts', side: 'after', reason: 'exit 1: TypeError: boom' }],
      exitCode: 0,
    });
  });

  it('[HB-312-15] upgrade prints the benches line in the terminal summary', async () => {
    const world = formatterWorld([], []);
    world.files.set(inSrc('be-migration/report.json'), report({ benches: BENCHES }));
    world.git.clean = false;
    const out: string[] = [];
    const io: Io = {
      ...world.ports,
      cwd: FAKE_BASE.cwd,
      out: (text) => void out.push(text),
      err: () => {},
    };

    const code = await valueOfOp(main(['upgrade'], io));

    expect(code).toBe(6);
    expect(out.join('').split('\n')).toStrictEqual([
      'better-effect upgrade: exit code 6',
      'sites: exact 1 · inferred 2 · defaulted 3 · fallback 4',
      'benches: 1 compared, 0 not measured',
      'report: be-migration/report.md',
      '',
    ]);
  });

  it('[HB-07] upgrade writes the section to report.md and the data to harness.json and exits 0', async () => {
    const { code, world } = await upgradeWith({ ...harnessResult(0), benches: BENCHES });
    const markdown = textOf(world, 'report.md');

    expect(code).toBe(0);
    expect(benchesOf(JSON.parse(textOf(world, 'harness.json')))).toStrictEqual(BENCHES);
    expect(markdown.split('\n').filter((line) => line.startsWith(`- ${PARSE_ID}`))).toStrictEqual([
      '- src/parse.bench.ts > parse: before 2.000 ms (cv 0.0%), after 1.000 ms (cv 0.0%), ratio 0.50',
    ]);
    expect(markdown.split('\n').filter((line) => line === SECTION)).toStrictEqual([SECTION]);
  });

  it('[HB-312-4][regression] upgrade writes no section without benches and exits 0', async () => {
    const { code, world } = await upgradeWith(harnessResult(0));

    expect(code).toBe(0);
    expect(textOf(world, 'report.md').split('\n')).not.toContain(SECTION);
  });

  it('[HB-08] the summary has the sites line and the benches line, and only the first without benches', () => {
    const benches: ProjectBenches = {
      comparisons: [COMPARED, { id: 'b', before: task('b', 2) }],
      failures: [
        { path: 'a', side: 'before', reason: 'x' },
        { path: 'b', side: 'after', reason: 'y' },
      ],
    };
    const sites = 'sites: exact 1 · inferred 2 · defaulted 3 · fallback 4';

    expect(reportLines(report({ benches }))).toStrictEqual([
      sites,
      'benches: 1 compared, 2 not measured',
    ]);
    expect(reportLines(report({}))).toStrictEqual([sites]);
    expect(reportLines('null')).toStrictEqual(['sites: no report was written']);
  });
});
