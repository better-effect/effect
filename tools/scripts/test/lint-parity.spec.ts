import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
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

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');

const isFinding = (value: unknown): value is ParityFinding =>
  isRecord(value) &&
  typeof value['rule'] === 'string' &&
  typeof value['file'] === 'string' &&
  typeof value['line'] === 'number' &&
  typeof value['col'] === 'number';

function listedFindingsOf(text: string, file: string): readonly ParityFinding[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed) || !parsed.every(isFinding)) {
    return unreachable(`${file} is not a list of findings`);
  }
  return parsed;
}

interface AllowList {
  readonly typedOnly: {
    readonly note: string;
    readonly absentIn: readonly string[];
    readonly rules: readonly string[];
  };
  readonly hostSpecificIds: readonly { readonly rule: string; readonly note: string }[];
}

const isIdEntry = (value: unknown): value is { readonly rule: string; readonly note: string } =>
  isRecord(value) && typeof value['rule'] === 'string' && typeof value['note'] === 'string';

function allowListOf(text: string): AllowList {
  const parsed: unknown = JSON.parse(text);
  const typedOnly = isRecord(parsed) ? parsed['typedOnly'] : undefined;
  const ids = isRecord(parsed) ? parsed['hostSpecificIds'] : undefined;
  if (
    !isRecord(typedOnly) ||
    typeof typedOnly['note'] !== 'string' ||
    !isStrings(typedOnly['absentIn']) ||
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

function loadExpected(fixture: FixtureName): readonly ParityFinding[] {
  const dir = path.join(FIXTURE_ROOT, fixture, 'findings');
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .toSorted()
    .flatMap((name) => listedFindingsOf(readFileSync(path.join(dir, name), 'utf8'), name));
}

const EXPECTED: Readonly<Record<FixtureName, readonly ParityFinding[]>> = {
  migrate: loadExpected('migrate'),
  recommended: loadExpected('recommended'),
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
  const out: Record<HostName, readonly ParityFinding[]> = {
    rslint: [],
    eslint: [],
    oxlint: [],
  };
  for (const host of HOSTS) out[host] = await runHost(host, dirs[host], mode);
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
    const allow = allowListOf(await readFile(ALLOW_LIST_FILE, 'utf8'));
    expect([...allow.typedOnly.rules].toSorted()).toStrictEqual([
      '@better-effect/no-leaky-failure-body',
      '@better-effect/no-orphan-promise',
      '@better-effect/no-tag-on-data',
      '@better-effect/no-unmapped-failure',
    ]);
  });

  it('[lint-host-parity] typed-only behaviour is absent in oxlint and present in ESLint (expected difference listed in an allow-list file)', async () => {
    const { typedOnly, hostSpecificIds } = allowListOf(await readFile(ALLOW_LIST_FILE, 'utf8'));
    expect(typedOnly.absentIn).toContain('oxlint');
    expect(typedOnly.note.length).toBeGreaterThan(0);
    expect(hostSpecificIds.map((entry) => entry.rule)).toContain('no-wildcard-export');
    for (const entry of hostSpecificIds) expect(entry.note.length).toBeGreaterThan(0);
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

describe('[lint-host-parity] real CLIs (integration, slow)', () => {
  it('[lint-host-parity] exceptional: a host missing from node_modules fails with a message naming the host', () => {
    const empty = path.join(tempRoot, 'empty-node-modules');
    for (const host of HOSTS) {
      expect(() => resolveHostBin(host, empty), host).toThrow(new RegExp(host));
    }
    expect(() => resolveHostBin('oxlint', REPO_NODE_MODULES)).not.toThrow();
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
        const expected = await readTree(path.join(FIXTURE_ROOT, fixture, 'expected'));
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
