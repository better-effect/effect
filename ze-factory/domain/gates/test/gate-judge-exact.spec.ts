import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_FROZEN_PATHS,
  DEFAULT_PLAN_BASE,
  DEFAULT_PREFLIGHT,
} from '@better-effect/zf-model';
import { RED_REPOSITORY_COMMAND } from '../src/gate-ci-names.ts';
import type { GateCommands, GateResult } from '../src/gate-types.ts';
import { gate, whyOf } from './support/gate-bench.ts';
import {
  GRAPH,
  GRAPH_FILE,
  ROOT,
  RSTEST_BIN,
  assertion,
  reportOf,
  rerunRule,
  stubError,
} from './support/gate-logs.ts';

const SOURCE_LINE =
  'packages/lint/src/kit/ast.ts:4:1 local/no-comments This doc comment is not on an export';
const SPEC_LINE = 'packages/lint/test/ast.spec.ts:9:1 local/no-param Rename it';
const SYNC = [
  '09:08:43 [vite] Re-optimizing dependencies because vite config has changed',
  '09:08:43 [content] Syncing content',
  '09:08:43 [types] Generated 405ms',
  'website/src/content.config.ts:12:3 [WARN] A collection has no entries',
];
const SPEC = 'tools/test/a.spec.ts';
const INSIDE = 'test/a.spec.ts';
const GONE = 'tools/test/gone.spec.ts';
const BASE = ['node', RSTEST_BIN, 'run', '--reporter=md', '--passWithNoTests=false'];

function commandsOf(exact: boolean): GateCommands {
  return {
    redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
    cleanRoom: ['node', 'clean-room', '{mainClone}'],
    cacheFolder: '.nx/cache',
    preflight: DEFAULT_PREFLIGHT,
    planBase: DEFAULT_PLAN_BASE,
    frozenPaths: DEFAULT_FROZEN_PATHS,
    exactJudge: exact,
  };
}

function lintLog(lines: readonly string[], count: number): string {
  return [
    ' NX   Running targets format-check, changed-lint for project tools and 1 task it depends on:',
    '> nx run website:sync',
    '> astro sync',
    ...SYNC,
    '> nx run tools:changed-lint',
    '> node changed-lint.ts --base origin/main',
    ...lines,
    `changed-lint: 14 files, ${String(count)} findings`,
    'Warning: command "node changed-lint.ts" exited with non-zero status code',
    ' NX   Running targets format-check, changed-lint for project tools failed',
    'Failed tasks:',
    '- tools:changed-lint',
  ].join('\n');
}

async function repository(exact: boolean, stdout: string): Promise<GateResult> {
  const { result } = await gate({
    input: {
      state: 'red',
      localGates: ['clean-tree', 'has-commits', 'red-repository'],
      commands: commandsOf(exact),
    },
    rules: [{ match: [...RED_REPOSITORY_COMMAND], output: { code: 1, stdout } }],
  });
  return result;
}

interface Proof {
  readonly exact: boolean;
  readonly rule: NonNullable<Parameters<typeof gate>[0]>['rules'];
  readonly diff: string;
  readonly main?: string;
  readonly present?: readonly string[];
}

async function proof(input: Proof): Promise<{ result: GateResult; specs: readonly string[] }> {
  const { exact, rule, diff, main, present = [SPEC] } = input;
  const { result, s } = await gate({
    input: {
      state: 'red',
      expectedRedFailures: true,
      localGates: ['clean-tree', 'has-commits', 'red-proof'],
      commands: commandsOf(exact),
    },
    rules: rule ?? [],
    files: { [GRAPH_FILE]: GRAPH },
    present: present.map((file) => `${ROOT}/${file}`),
    git: { diff, ...(main === undefined ? {} : { files: { [`origin/main:${SPEC}`]: main } }) },
  });
  const specs = s.exec.calls
    .filter((call) => call.args[0] === RSTEST_BIN)
    .flatMap((call) => call.args.filter((word) => word.endsWith('.spec.ts')));
  return { result, specs };
}

describe('the exact judge of RED: unit tests generated from this BDD description: Given the config key gateJudge.exact, When red-repository reads a log in which another task printed clock times, Then only the lines of changed-lint count as findings, so a finding that GREEN repairs passes with its note (GJE-01), a finding in a spec stops RED (GJE-02), and a lint that lost a line stays a fault of the runner (GJE-03), and when red-proof runs, Then an old case that fails on a stub of its own project is an expected failure (GJE-04), a stub outside the change is still a finding (GJE-05), a spec that the change deletes is not run (GJE-06), a change that only deletes specs has no RED spec (GJE-07), and with the key off each judge reads as before', () => {
  it('[GJE-01] [regression] a clock time and a file line of another task are no findings, so a finding for GREEN is a note, and with the key off the file line makes it a fault (valid)', async () => {
    const stdout = lintLog([SOURCE_LINE], 1);
    const exact = await repository(true, stdout);
    expect(exact.kind === 'pass' ? exact.notes.join(' ') : exact).toContain('GREEN repairs them');
    const before = await repository(false, stdout);
    expect(before.kind === 'failed' ? before.cause : '').toContain(
      'gate-tool-fault: red-repository',
    );
  });

  it('[GJE-02] a finding in a spec stops RED and is the only line that the model gets (invalid)', async () => {
    const result = await repository(true, lintLog([SOURCE_LINE, SPEC_LINE], 2));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-repository' });
    expect(whyOf(result)).toContain(SPEC_LINE);
    expect(whyOf(result)).not.toContain('[vite]');
  });

  it('[GJE-03] a changed-lint that names fewer findings than it counted, and one that has no section, stay faults of the runner (exceptional)', async () => {
    const headless = lintLog([], 0).replace('> nx run tools:changed-lint\n', '');
    for (const stdout of [lintLog([SOURCE_LINE], 5), headless]) {
      expect(await repository(true, stdout)).toMatchObject({ kind: 'failed' });
    }
  });

  it('[GJE-04] an old case that fails on a stub whose frame is relative to the project is an expected failure, and with the key off it is a finding (valid)', async () => {
    const stdout = reportOf([stubError(INSIDE, '[OLD-01] an old case', 'src/a.ts')]);
    const input = {
      rule: [{ match: BASE, output: { code: 1, stdout } }],
      diff: `${SPEC}\ntools/src/a.ts\n`,
      main: "it('[OLD-01] an old case', () => {});",
    };
    expect((await proof({ ...input, exact: true })).result.kind).toBe('pass');
    const before = await proof({ ...input, exact: false });
    expect(whyOf(before.result)).toContain('which is no stub and no assertion');
  });

  it('[GJE-05] an old case that fails on a stub in a file that the change did not touch is still a finding (invalid)', async () => {
    const stdout = reportOf([stubError(INSIDE, '[OLD-01] an old case', 'src/other.ts')]);
    const { result } = await proof({
      exact: true,
      rule: [{ match: BASE, output: { code: 1, stdout } }],
      diff: `${SPEC}\ntools/src/a.ts\n`,
      main: "it('[OLD-01] an old case', () => {});",
    });
    expect(whyOf(result)).toContain('which is no stub and no assertion');
  });

  it('[GJE-06] a spec that the change deletes is not run, and with the key off it is run (valid)', async () => {
    const input = { rule: [rerunRule([INSIDE], 'fail')], diff: `${SPEC}\n${GONE}\n` };
    const exact = await proof({ ...input, exact: true });
    expect(exact.result.kind).toBe('pass');
    expect(exact.specs).toStrictEqual([INSIDE]);
    expect((await proof({ ...input, exact: false })).specs).toContain('test/gone.spec.ts');
  });

  it('[GJE-07] a change whose only specs are deleted has no RED spec (exceptional)', async () => {
    const stdout = reportOf([assertion(INSIDE)]);
    const { result, specs } = await proof({
      exact: true,
      rule: [{ match: BASE, output: { code: 1, stdout } }],
      diff: `${GONE}\n`,
      present: [],
    });
    expect(specs).toStrictEqual([]);
    expect(whyOf(result)).toContain('the RED commits change no spec file');
  });
});
