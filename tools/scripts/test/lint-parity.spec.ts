import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { run as runOp, unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import {
  ALLOW_LIST_FILE,
  HOSTS,
  LintParityError,
  applyAllowList,
  compareHosts,
  prepareHostProject,
  readTree,
  resolveHostBin,
  runHost,
} from '../../../packages/tools/lint-parity/src/index.ts';
import type {
  AllowList,
  FileTree,
  FixtureName,
  HostName,
  ParityFinding,
  ParityPlaces,
} from '../../../packages/tools/lint-parity/src/index.ts';
import { parseJson } from '@better-effect/tools-io/script-io';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';

const FIXTURES: readonly FixtureName[] = ['migrate', 'recommended'];
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const REPO_NODE_MODULES = path.join(REPO_ROOT, 'node_modules');
const FIXTURE_ROOT = path.join(REPO_ROOT, 'tools/fixtures/lint-parity');
const PLACES: ParityPlaces = {
  nodeModules: REPO_NODE_MODULES,
  manifest: path.join(REPO_ROOT, 'package.json'),
  lintEntry: path.join(REPO_ROOT, 'packages/lint/src/index.ts'),
  oxlintPresets: path.join(REPO_ROOT, 'packages/lint/presets/oxlint'),
};
const SLOW_MS = 240_000;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');

const isHosts = (value: unknown): value is readonly HostName[] =>
  isStrings(value) && value.every((item) => HOSTS.some((host) => host === item));

const isFinding = (value: unknown): value is ParityFinding =>
  isRecord(value) &&
  typeof value['rule'] === 'string' &&
  typeof value['file'] === 'string' &&
  typeof value['line'] === 'number' &&
  typeof value['col'] === 'number';

async function listedFindingsOf(text: string, file: string): Promise<readonly ParityFinding[]> {
  const parsed = valueOf(await parseJson(text, file));
  if (!Array.isArray(parsed) || !parsed.every(isFinding)) {
    return unreachable(`${file} is not a list of findings`);
  }
  return parsed;
}

const isIdEntry = (value: unknown): value is { readonly rule: string; readonly note: string } =>
  isRecord(value) && typeof value['rule'] === 'string' && typeof value['note'] === 'string';

async function allowListOf(text: string): Promise<AllowList> {
  const parsed = valueOf(await parseJson(text, ALLOW_LIST_FILE));
  const typedOnly = isRecord(parsed) ? parsed['typedOnly'] : undefined;
  const ids = isRecord(parsed) ? parsed['hostSpecificIds'] : undefined;
  if (
    !isRecord(typedOnly) ||
    typeof typedOnly['note'] !== 'string' ||
    !isHosts(typedOnly['absentIn']) ||
    !isStrings(typedOnly['rules']) ||
    !Array.isArray(ids) ||
    !ids.every(isIdEntry)
  ) {
    return unreachable(`${ALLOW_LIST_FILE} has an unexpected shape`);
  }
  return {
    typedOnly: {
      note: typedOnly['note'],
      absentIn: typedOnly['absentIn'],
      rules: typedOnly['rules'],
    },
    hostSpecificIds: ids,
  };
}

async function loadExpected(fixture: FixtureName): Promise<readonly ParityFinding[]> {
  const dir = path.join(FIXTURE_ROOT, fixture, 'findings');
  const names = (await readdir(dir)).filter((name) => name.endsWith('.json')).toSorted();
  const lists = await Promise.all(
    names.map(async (name) => listedFindingsOf(await readFile(path.join(dir, name), 'utf8'), name)),
  );
  return lists.flat();
}

const EXPECTED: Readonly<Record<FixtureName, readonly ParityFinding[]>> = {
  migrate: await loadExpected('migrate'),
  recommended: await loadExpected('recommended'),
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
    dirs[host] = valueOf(
      valueOf(
        await runOp(
          prepareHostProject(
            host,
            fixture,
            path.join(tempRoot, label, fixture, host),
            FIXTURE_ROOT,
            PLACES,
          ),
        ),
      ),
    );
  }
  return dirs;
}

async function findingsOf(
  dirs: Readonly<Record<HostName, string>>,
  mode: 'lint' | 'fix',
): Promise<Record<HostName, readonly ParityFinding[]>> {
  const out: Record<HostName, readonly ParityFinding[]> = {
    rslint: [],
    eslint: [],
    oxlint: [],
  };
  for (const host of HOSTS)
    out[host] = valueOf(valueOf(await runOp(runHost(host, dirs[host], mode, REPO_NODE_MODULES))));
  return out;
}

async function treesOf(
  dirs: Readonly<Record<HostName, string>>,
): Promise<Record<HostName, FileTree>> {
  const out: Record<HostName, FileTree> = {
    rslint: {},
    eslint: {},
    oxlint: {},
  };
  for (const host of HOSTS)
    out[host] = valueOf(valueOf(await runOp(readTree(path.join(dirs[host], 'src')))));
  return out;
}

function folderWith(label: string, files: Readonly<Record<string, string>>): string {
  const root = path.join(tempRoot, label);
  mkdirSync(root, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

function failureOf<A>(result: Result<A, LintParityError>): LintParityError | undefined {
  return result.kind === 'failure' ? result.error : undefined;
}

function expectParityFailure<A>(result: Result<A, LintParityError>, text: string): void {
  expect(failureOf(result)).toBeInstanceOf(LintParityError);
  expect(failureOf(result)?.name).toBe('LintParityError');
  expect(messageOf(result)).toContain(text);
}

const TYPED_RULE = '@better-effect/typed-demo';

function allowing(absentIn: readonly HostName[]): AllowList {
  return {
    typedOnly: { note: 'typed rules need a type checker', absentIn, rules: [TYPED_RULE] },
    hostSpecificIds: [],
  };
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
    expect(difference?.presentIn).toStrictEqual(['rslint', 'eslint']);
    expect(difference?.missingIn).toStrictEqual(['oxlint']);
  });

  it('[lint-host-parity] compareHosts ignores the order of findings', () => {
    const one = sample('@better-effect/migrate-gen', 1);
    const two = sample('@better-effect/no-floating-op', 4);
    const report = compareHosts({
      rslint: [one, two],
      eslint: [two, one],
      oxlint: [two, one],
    });
    expect(report).toStrictEqual({ identical: true, differences: [] });
  });

  it('[lint-host-parity] exceptional: no findings anywhere is identical', () => {
    expect(compareHosts(everyHost([]))).toStrictEqual({
      identical: true,
      differences: [],
    });
  });

  it('[lint-host-parity] the allow-list names the four typed rows as typed-only', async () => {
    const allow = await allowListOf(await readFile(ALLOW_LIST_FILE, 'utf8'));
    expect([...allow.typedOnly.rules].toSorted()).toStrictEqual([
      '@better-effect/no-leaky-failure-body',
      '@better-effect/no-orphan-promise',
      '@better-effect/no-tag-on-data',
      '@better-effect/no-unmapped-failure',
    ]);
  });

  it('[lint-host-parity] typed-only behaviour is absent in oxlint and present in ESLint (expected difference listed in an allow-list file)', async () => {
    const { typedOnly, hostSpecificIds } = await allowListOf(
      await readFile(ALLOW_LIST_FILE, 'utf8'),
    );
    expect(typedOnly.absentIn).toContain('oxlint');
    expect(typedOnly.note.length).toBeGreaterThan(0);
    expect(hostSpecificIds).toStrictEqual([]);
    const typedRule = '@better-effect/typed-demo';
    const typed = sample(typedRule, 2);
    const report = compareHosts({
      rslint: [typed],
      eslint: [typed],
      oxlint: [],
    });
    expect(report.identical).toBe(false);
    expect(report.differences[0]?.missingIn).toStrictEqual(['oxlint']);
    for (const difference of report.differences) {
      const listed = typedOnly.rules.includes(difference.finding.rule);
      expect(listed || difference.finding.rule === typedRule).toBe(true);
    }
  });
});

describe('[lint-host-parity] gate values', () => {
  it('[LPR-01] resolveHostBin returns the path of an installed host (valid)', () => {
    const root = folderWith('installed-hosts', { '.bin/oxlint': '' });
    expect(valueOf(resolveHostBin('oxlint', root))).toBe(path.join(root, '.bin', 'oxlint'));
  });

  it('[LPR-02] runHost fails with a typed error when the host prints no JSON (invalid)', async () => {
    const empty = folderWith('empty-project', {});
    expectParityFailure(
      valueOf(await runOp(runHost('eslint', empty, 'lint', REPO_NODE_MODULES))),
      'eslint output',
    );
  });

  it('[LPR-03] prepareHostProject fails when the fixture root holds no src for the fixture (exceptional)', async () => {
    const bare = folderWith('bare-fixture-root', { 'migrate/expected/a.ts': 'export {};\n' });
    const dest = path.join(tempRoot, 'bare-dest');
    const prepared = valueOf(
      await runOp(prepareHostProject('eslint', 'migrate', dest, bare, PLACES)),
    );
    expect(failureOf(prepared)).toBeInstanceOf(LintParityError);
    expect(failureOf(prepared)?.name).toBe('LintParityError');
  });

  it('[LPR-04] readTree keys the files of nested folders by their / path (valid)', async () => {
    const root = folderWith('nested-tree', { 'a.ts': 'one', 'inner/deep/b.ts': 'two' });
    expect(valueOf(valueOf(await runOp(readTree(root))))).toStrictEqual({
      'a.ts': 'one',
      'inner/deep/b.ts': 'two',
    });
  });

  it('[LPR-05] applyAllowList drops a typed-only rule that only an absent host misses (valid)', () => {
    const typed = sample(TYPED_RULE, 2);
    const report = compareHosts({ rslint: [typed], eslint: [typed], oxlint: [] });
    expect(applyAllowList(report, allowing(['oxlint']))).toStrictEqual({
      identical: true,
      differences: [],
    });
  });

  it('[LPR-06] applyAllowList keeps a difference of a rule that is not listed (invalid)', () => {
    const other = sample('@better-effect/no-floating-op', 3);
    const report = compareHosts({ rslint: [other], eslint: [other], oxlint: [] });
    const kept = applyAllowList(report, allowing(['oxlint']));
    expect(kept.identical).toBe(false);
    expect(kept.differences).toStrictEqual(report.differences);
  });

  it('[LPR-07] applyAllowList keeps a typed-only rule that a host outside the list misses (exceptional)', () => {
    const typed = sample(TYPED_RULE, 2);
    const report = compareHosts({ rslint: [typed], eslint: [], oxlint: [typed] });
    const kept = applyAllowList(report, allowing(['oxlint']));
    expect(kept.identical).toBe(false);
    expect(kept.differences[0]?.missingIn).toStrictEqual(['eslint']);
  });

  it('[LPR-08] readTree of a missing folder is a failure value (exceptional)', async () => {
    expectParityFailure(
      valueOf(await runOp(readTree(path.join(tempRoot, 'absent-folder')))),
      'ENOENT',
    );
  });
});

describe('[lint-host-parity] real CLIs (integration, slow)', () => {
  it('[lint-host-parity] exceptional: a host missing from node_modules fails with a message naming the host', () => {
    const empty = path.join(tempRoot, 'empty-node-modules');
    for (const host of HOSTS) {
      const message = messageOf(resolveHostBin(host, empty));
      expect(message, host).toMatch(new RegExp(host));
      expect(message, host).toContain(path.join(empty, '.bin', host));
      expect(message, host).toContain('run pnpm install');
    }
    expect(resolveHostBin('oxlint', REPO_NODE_MODULES).kind).toBe('ok');
  });

  describe.each(FIXTURES)('fixture %s', (fixture) => {
    let dirs: Readonly<Record<HostName, string>> = {
      rslint: '',
      eslint: '',
      oxlint: '',
    };
    let before: Record<HostName, readonly ParityFinding[]> = {
      rslint: [],
      eslint: [],
      oxlint: [],
    };

    beforeAll(async () => {
      dirs = await projects(fixture, 'lint');
      before = await findingsOf(dirs, 'lint');
    }, SLOW_MS);

    it('[lint-host-parity] every syntax rule reports the same findings in the three hosts on its fixture', () => {
      const report = compareHosts(before);
      expect(report.differences).toStrictEqual([]);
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
        const expected = valueOf(
          valueOf(await runOp(readTree(path.join(FIXTURE_ROOT, fixture, 'expected')))),
        );
        expect(Object.keys(expected).length).toBeGreaterThan(0);
        for (const host of HOSTS) expect(trees[host], host).toStrictEqual(expected);
      },
      SLOW_MS,
    );

    it(
      '[lint-host-parity] a second --fix changes nothing (idempotent)',
      async () => {
        const first = await treesOf(dirs);
        const remaining = await findingsOf(dirs, 'fix');
        expect(await treesOf(dirs)).toStrictEqual(first);
        expect(compareHosts(remaining).identical).toBe(true);
      },
      SLOW_MS,
    );
  });
});
