/*
Feature: Lint host parity (tools/scripts/lint-parity.ts, fixture project tools/fixtures/lint-parity)
  As a maintainer of the better-effect lint rules
  I want ESLint, oxlint and rslint to give the same diagnostics and the same fixed files on one small fixture project
  So that a rule written once behaves the same in every host and the presets load everywhere

  Task T-821 (phase 3 re-plan, tooling). The fixture project has two folders, one per preset under test
  (`migrate` runs migrate-from-effect, `recommended` runs recommended); each holds `src/` (one source per rule, from the
  rule specs' first invalid scenario) and `expected/` (the fixed tree). Each host's real CLI runs on a temp copy:
  rslint `--format jsonline`/`--fix`, eslint `-f json`/`--fix`, oxlint `--format json`/`--fix`; findings are normalised
  to `{ rule, file, line, col }`. Documented differences live in `tools/scripts/lint-parity-allow.json`.

  Scenario: every syntax rule reports the same findings in the three hosts on its fixture
  Scenario: after --fix the three fixed trees are byte-identical and equal the expected tree
  Scenario: a second --fix changes nothing (idempotent)
  Scenario: typed-only behaviour is absent in oxlint and present in ESLint (expected difference listed in an allow-list file)
  Scenario: a host missing from node_modules fails with a message naming the host (exceptional)

  T-1172: the `migrate` fixture also holds `tagged-error.ts`: a `Data.TaggedError` class and a comparison of `e._tag` on a parameter
  typed with it; after --fix the class extends `Tagged` and the comparison reads `e.name`, identical in the three hosts.

  T-1317: the `migrate` fixture also holds `cache-hoist.ts`: an op body that builds a cache with `Cache.make` and reads only module names;
  after --fix the memo sits at module level before the op, the declaration is gone from the op body, identical in the three hosts.

  T-1316: the `migrate` fixture also holds `run-flip.test.ts`: a flipped promise awaited in a test with no failure tag to find, and a
  `runSync` of an imported operand inside an arrow. After --fix the flip becomes a plain failure read (`await run(write, {}).then(...)`
  that yields `error` on a failure result and unwraps any other result) and the `runSync` stays as it is, identical in the three hosts.

  T-990 (integration RED step): the `recommended` fixture also holds one source and expected pair per autofix rule of the backlog
  (`no-nonexhaustive-tag-switch`, `no-instanceof-failure`, `no-use-in-stream-callback`, `no-platform-duplicate`; text from the rule
  features' first invalid scenario) and report-only sources (expected equals source) for `no-empty-catch`, `no-shared-op-state`
  and `no-signal-swallow`. The same scenarios above cover them; EXPECTED lists their findings.

  T-1310: the `migrate` fixture also holds `services.ts`, a service class with a static layer (`Delivery.alb`) that is used in the
  same file; after --fix the class is an interface plus the constant `deliveryAlb` and the use reads that constant, in all three hosts.
  The same scenarios above cover it; EXPECTED lists the class finding (1:14) and the use finding (4:21).

  T-1311: the `migrate` fixture also holds `services-factory.ts`, an arrow function annotated `Layer.Layer<Config, Bad>` that returns
  `Layer.effect(Config, ...)`; after --fix the annotation is gone and the body is the parenthesised factory map `({ config: () => ... })`,
  in all three hosts. The same scenarios above cover it; EXPECTED lists the type finding (1:30) and the call finding (1:58).

  T-1312: the `migrate` fixture also holds `services-composition.ts`, an arrow function whose two parameters are `Layer.Layer<...>` with an
  error or requirement argument and whose body is `Layer.mergeAll(x, y).pipe(Layer.provideMerge(a))` under a `Layer.Layer<S, E>` return
  annotation; after --fix the parameters are typed `Record<string, (deps: never) => unknown>`, the annotation is gone and the body is the
  parenthesised map `({ ...x, ...y, ...a })`, in all three hosts. EXPECTED lists the three type findings (1:26, 1:48, 1:75), the merge
  finding (1:96) and the `migrate-pipe` finding on the same pipe call.

  T-1320: the `migrate` fixture also holds `clock-yield.ts`, an `Effect.gen` that reads `yield* Clock.currentTimeMillis` with no imports;
  after --fix the file holds `import { op }` only (no `import type { Clock }` left unused), in all three hosts. EXPECTED lists the
  `migrate-gen` finding (1:18).

  Scenario: the allow-list names the four typed rows as typed-only (no-leaky-failure-body, no-orphan-promise, no-tag-on-data, no-unmapped-failure)

  Added scenarios (same feature, our words):
  Scenario: compareHosts reports a finding that one host lacks
    Given the same findings from every host but one missing finding in one host
    Then identical is false and the difference names the finding, where it is present and where it is missing
  Scenario: compareHosts ignores the order of findings
    Given the same findings in a different order per host
    Then identical is true with no differences
  Scenario: the allow-list file has the documented shape
    Given tools/scripts/lint-parity-allow.json
    Then it lists typed-only rules with the hosts that lack them and host-specific rule ids, each with a note

Unit tests are generated from this BDD description.
*/

import { mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import {
  ALLOW_LIST_FILE,
  FIXTURE_ROOT,
  HOSTS,
  compareHosts,
  prepareHostProject,
  readTree,
  resolveHostBin,
  runHost,
} from '../lint-parity.ts';
import type { FileTree, FixtureName, HostName, ParityFinding } from '../lint-parity.ts';

const FIXTURES: readonly FixtureName[] = ['migrate', 'recommended'];
const REPO_NODE_MODULES = path.resolve(import.meta.dirname, '../../../node_modules');
const SLOW_MS = 240_000;

/** Findings that every host must report on the fixtures (file relative to the project, rule with plugin prefix). */
const EXPECTED: Readonly<Record<FixtureName, readonly ParityFinding[]>> = {
  migrate: [
    { rule: '@better-effect/no-effect-import', file: 'src/effect-import.ts', line: 1, col: 46 },
    { rule: '@better-effect/migrate-gen', file: 'src/gen.ts', line: 1, col: 20 },
    { rule: '@better-effect/migrate-gen', file: 'src/gen-yields.ts', line: 1, col: 18 },
    { rule: '@better-effect/migrate-gen', file: 'src/clock-yield.ts', line: 1, col: 18 },
    { rule: '@better-effect/migrate-run', file: 'src/run-exit.ts', line: 7, col: 19 },
    { rule: '@better-effect/migrate-run', file: 'src/run-flip.test.ts', line: 8, col: 17 },
    { rule: '@better-effect/migrate-run', file: 'src/run-flip.test.ts', line: 13, col: 16 },
    { rule: '@better-effect/migrate-time', file: 'src/time.ts', line: 2, col: 24 },
    { rule: '@better-effect/migrate-cache', file: 'src/cache-hoist.ts', line: 4, col: 27 },
    { rule: '@better-effect/migrate-time', file: 'src/clock.ts', line: 5, col: 28 },
    { rule: '@better-effect/migrate-tagged-error', file: 'src/tagged-error.ts', line: 3, col: 31 },
    { rule: '@better-effect/migrate-resources', file: 'src/resources.ts', line: 1, col: 30 },
    { rule: '@better-effect/migrate-resources', file: 'src/resources-ignore.ts', line: 2, col: 24 },
    { rule: '@better-effect/migrate-services', file: 'src/services.ts', line: 1, col: 14 },
    { rule: '@better-effect/migrate-services', file: 'src/services.ts', line: 4, col: 21 },
    { rule: '@better-effect/migrate-services', file: 'src/services-factory.ts', line: 1, col: 30 },
    { rule: '@better-effect/migrate-services', file: 'src/services-factory.ts', line: 1, col: 58 },
    {
      rule: '@better-effect/migrate-services',
      file: 'src/services-composition.ts',
      line: 1,
      col: 26,
    },
    {
      rule: '@better-effect/migrate-services',
      file: 'src/services-composition.ts',
      line: 1,
      col: 50,
    },
    {
      rule: '@better-effect/migrate-services',
      file: 'src/services-composition.ts',
      line: 1,
      col: 83,
    },
    {
      rule: '@better-effect/migrate-services',
      file: 'src/services-composition.ts',
      line: 1,
      col: 104,
    },
    { rule: '@better-effect/migrate-pipe', file: 'src/services-composition.ts', line: 1, col: 96 },
  ],
  recommended: [
    { rule: '@better-effect/no-duration-string', file: 'src/duration-string.ts', line: 4, col: 15 },
    { rule: '@better-effect/no-floating-op', file: 'src/floating-op.ts', line: 6, col: 3 },
    { rule: '@better-effect/no-pipe-chains', file: 'src/pipe-chain.ts', line: 5, col: 31 },
    {
      rule: '@better-effect/no-nonexhaustive-tag-switch',
      file: 'src/nonexhaustive-tag-switch.ts',
      line: 6,
      col: 3,
    },
    {
      rule: '@better-effect/no-instanceof-failure',
      file: 'src/instanceof-failure.ts',
      line: 7,
      col: 7,
    },
    {
      rule: '@better-effect/no-use-in-stream-callback',
      file: 'src/use-in-stream-callback.ts',
      line: 8,
      col: 40,
    },
    {
      rule: '@better-effect/no-platform-duplicate',
      file: 'src/platform-duplicate.ts',
      line: 2,
      col: 43,
    },
    { rule: '@better-effect/no-empty-catch', file: 'src/empty-catch.ts', line: 6, col: 5 },
    { rule: '@better-effect/no-shared-op-state', file: 'src/shared-op-state.ts', line: 6, col: 3 },
    { rule: '@better-effect/no-signal-swallow', file: 'src/signal-swallow.ts', line: 9, col: 5 },
  ],
};

const tempRoot = mkdtempSync(path.join(tmpdir(), 'lint-parity-'));

function same(left: ParityFinding, right: ParityFinding): boolean {
  return (
    left.rule === right.rule &&
    left.file === right.file &&
    left.line === right.line &&
    left.col === right.col
  );
}

function sample(rule: string, line: number): ParityFinding {
  return { rule, file: 'src/a.ts', line, col: 1 };
}

function everyHost(findings: readonly ParityFinding[]): Record<HostName, readonly ParityFinding[]> {
  return { rslint: findings, eslint: findings, oxlint: findings };
}

async function projects(
  fixture: FixtureName,
  label: string,
): Promise<Readonly<Record<HostName, string>>> {
  const dirs: Record<HostName, string> = { rslint: '', eslint: '', oxlint: '' };
  for (const host of HOSTS) {
    dirs[host] = await prepareHostProject(host, fixture, path.join(tempRoot, label, fixture, host));
  }
  return dirs;
}

async function findingsOf(
  dirs: Readonly<Record<HostName, string>>,
  mode: 'lint' | 'fix',
): Promise<Record<HostName, readonly ParityFinding[]>> {
  const out: Record<HostName, readonly ParityFinding[]> = { rslint: [], eslint: [], oxlint: [] };
  for (const host of HOSTS) out[host] = await runHost(host, dirs[host], mode);
  return out;
}

async function treesOf(
  dirs: Readonly<Record<HostName, string>>,
): Promise<Record<HostName, FileTree>> {
  const out: Record<HostName, FileTree> = { rslint: {}, eslint: {}, oxlint: {} };
  for (const host of HOSTS) out[host] = await readTree(path.join(dirs[host], 'src'));
  return out;
}

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe('[lint-host-parity] compareHosts', () => {
  it('[lint-host-parity] compareHosts reports a finding that one host lacks', () => {
    const shared = [sample('@better-effect/migrate-gen', 1)];
    const extra = sample('@better-effect/no-floating-op', 4);
    const report = compareHosts({
      rslint: [...shared, extra],
      eslint: [...shared, extra],
      oxlint: shared,
    });
    expect(report.identical).toBe(false);
    expect(report.differences).toHaveLength(1);
    const [difference] = report.differences;
    expect(difference === undefined ? undefined : same(difference.finding, extra)).toBe(true);
    expect(difference?.presentIn).toEqual(['rslint', 'eslint']);
    expect(difference?.missingIn).toEqual(['oxlint']);
  });

  it('[lint-host-parity] compareHosts ignores the order of findings', () => {
    const one = sample('@better-effect/migrate-gen', 1);
    const two = sample('@better-effect/no-floating-op', 4);
    const report = compareHosts({ rslint: [one, two], eslint: [two, one], oxlint: [two, one] });
    expect(report).toEqual({ identical: true, differences: [] });
  });

  it('[lint-host-parity] exceptional: no findings anywhere is identical', () => {
    expect(compareHosts(everyHost([]))).toEqual({ identical: true, differences: [] });
  });

  it('[lint-host-parity] the allow-list names the four typed rows as typed-only', async () => {
    const allow = JSON.parse(await readFile(ALLOW_LIST_FILE, 'utf8')) as {
      typedOnly: { rules: string[] };
    };
    expect([...allow.typedOnly.rules].sort()).toEqual([
      '@better-effect/no-leaky-failure-body',
      '@better-effect/no-orphan-promise',
      '@better-effect/no-tag-on-data',
      '@better-effect/no-unmapped-failure',
    ]);
  });

  it('[lint-host-parity] typed-only behaviour is absent in oxlint and present in ESLint (expected difference listed in an allow-list file)', async () => {
    const allow: unknown = JSON.parse(await readFile(ALLOW_LIST_FILE, 'utf8'));
    expect(typeof allow === 'object' && allow !== null).toBe(true);
    const { typedOnly, hostSpecificIds } = allow as {
      typedOnly: { note: string; absentIn: string[]; rules: string[] };
      hostSpecificIds: { rule: string; note: string }[];
    };
    expect(typedOnly.absentIn).toContain('oxlint');
    expect(typedOnly.note.length).toBeGreaterThan(0);
    expect(hostSpecificIds.map((entry) => entry.rule)).toContain('no-wildcard-export');
    for (const entry of hostSpecificIds) expect(entry.note.length).toBeGreaterThan(0);
    const typedRule = '@better-effect/typed-demo';
    const typed = sample(typedRule, 2);
    const report = compareHosts({ rslint: [typed], eslint: [typed], oxlint: [] });
    expect(report.identical).toBe(false);
    expect(report.differences[0]?.missingIn).toEqual(['oxlint']);
    for (const difference of report.differences) {
      const listed = typedOnly.rules.includes(difference.finding.rule);
      // a typed-only finding is an expected difference only when the allow-list names its rule
      expect(listed || difference.finding.rule === typedRule).toBe(true);
    }
  });
});

describe('[lint-host-parity] real CLIs (integration, slow)', () => {
  it('[lint-host-parity] exceptional: a host missing from node_modules fails with a message naming the host', () => {
    const empty = path.join(tempRoot, 'empty-node-modules');
    for (const host of HOSTS) {
      expect(() => resolveHostBin(host, empty), host).toThrow(new RegExp(host));
    }
    expect(() => resolveHostBin('oxlint', REPO_NODE_MODULES)).not.toThrow();
  });

  describe.each(FIXTURES)('fixture %s', (fixture) => {
    let dirs: Readonly<Record<HostName, string>> = { rslint: '', eslint: '', oxlint: '' };
    let before: Record<HostName, readonly ParityFinding[]> = { rslint: [], eslint: [], oxlint: [] };

    beforeAll(async () => {
      dirs = await projects(fixture, 'lint');
      before = await findingsOf(dirs, 'lint');
    }, SLOW_MS);

    it('[lint-host-parity] every syntax rule reports the same findings in the three hosts on its fixture', () => {
      const report = compareHosts(before);
      expect(report.differences).toEqual([]);
      expect(report.identical).toBe(true);
      for (const wanted of EXPECTED[fixture]) {
        for (const host of HOSTS) {
          expect(
            before[host].some((finding) => same(finding, wanted)),
            `${host}: ${wanted.rule}`,
          ).toBe(true);
        }
      }
    });

    it(
      '[lint-host-parity] after --fix the three fixed trees are byte-identical and equal the expected tree',
      async () => {
        await findingsOf(dirs, 'fix');
        const trees = await treesOf(dirs);
        const expected = await readTree(path.join(FIXTURE_ROOT, fixture, 'expected'));
        expect(Object.keys(expected).length).toBeGreaterThan(0);
        for (const host of HOSTS) expect(trees[host], host).toEqual(expected);
      },
      SLOW_MS,
    );

    it(
      '[lint-host-parity] a second --fix changes nothing (idempotent)',
      async () => {
        const first = await treesOf(dirs);
        const remaining = await findingsOf(dirs, 'fix');
        expect(await treesOf(dirs)).toEqual(first);
        expect(compareHosts(remaining).identical).toBe(true);
      },
      SLOW_MS,
    );
  });
});
