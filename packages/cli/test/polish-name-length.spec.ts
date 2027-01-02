import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import type { CheckOptions } from '../src/check.ts';
import { batchOf } from '../src/polish.ts';
import type { FileChange, PolishGit, PolishHarness } from '../src/polish.ts';
import type { CheckFinding, CheckPreset, CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';
import {
  FAKE_BASE,
  INSTALLED,
  fakeStages,
  formatterWorld,
  withFindings,
} from './support/upgrade-format.ts';

const POLISH: readonly CheckPreset[] = ['migrate-from-effect', 'polish'];
const UPGRADE: readonly CheckPreset[] = ['migrate-from-effect'];
const OTHER_PRESETS: readonly (readonly CheckPreset[])[] = [
  UPGRADE,
  ['strict'],
  ['migrate-from-effect', 'strict'],
];
const MANIFEST = JSON.stringify({ name: 'fixture' });
const WIDE_TSCONFIG = FIXTURE_TSCONFIG.replace('"src"', '"src","test","tests","__tests__"');
const NAME_FIX =
  'Fix: Give the name a whole word that says its role, as in `scope(async (group) => ...)` in place of `scope(async (s) => ...)`.';

const SCOPE_SOURCE = [
  "import { scope } from '@better-effect/core';",
  'export const signalOf = async () => scope(async (s) => s.signal);',
  '',
].join('\n');

const ASSERTED_SOURCE = [
  'declare function expect(value: number): { toBe: (expected: number) => void };',
  'const r = 1;',
  'expect(r).toBe(1);',
  'export {};',
  '',
].join('\n');

const TEST_FILES: readonly string[] = [
  'src/names.spec.ts',
  'src/names.test.ts',
  'src/__tests__/names.ts',
  '__tests__/names.ts',
  'test/names.ts',
  'tests/names.ts',
];

const tooShort = (name: string): string =>
  `Identifier name '${name}' is too short (< 2). ${NAME_FIX}`;

async function checked(
  files: Readonly<Record<string, string>>,
  presets: readonly CheckPreset[],
): Promise<CheckResult> {
  const dir = await makeProject({ ...files, 'package.json': MANIFEST });
  const options: CheckOptions = { strict: false, json: false, duplicates: false, presets };
  return valueOfOp(check(await projectInfo(dir), options, realPorts));
}

const shortNames = (result: CheckResult): readonly CheckFinding[] =>
  result.findings.filter((found) => found.rule === 'id-length');

interface Remaining {
  short: number;
  readonly other: number;
}

function polishRun(remaining: Remaining, version: () => Promise<string>) {
  const seen: (readonly CheckPreset[] | undefined)[] = [];
  let pending: readonly FileChange[] = [];
  const harness: PolishHarness = {
    name: 'codex',
    promptFile: 'prompt.md',
    promptHash: 'hash',
    version,
    fix: async () => {
      remaining.short = 0;
      pending = [{ file: 'src/index.ts', before: 'old', after: 'new' }];
      return Promise.resolve();
    },
  };
  const git: PolishGit = {
    head: async () => Promise.resolve('abc1234'),
    changes: async () => Promise.resolve(pending),
    commit: async () => {
      pending = [];
      return Promise.resolve('sha');
    },
    discard: async () => Promise.resolve(),
  };
  const stages = {
    ...fakeStages([], { findings: 0 }, { codemodChanged: [], generated: [], install: INSTALLED }),
    init: async () =>
      Promise.resolve({ detections: [], airlocks: [], changedFiles: [], lines: [] }),
    check: async (_project: unknown, options: CheckOptions) => {
      seen.push(options.presets);
      const short = options.presets?.includes('polish') === true ? remaining.short : 0;
      return Promise.resolve(withFindings(remaining.other + short));
    },
  };
  const run = async () =>
    valueOfOp(
      upgrade({ ...FAKE_BASE, stages, polish: { harness, git } }, formatterWorld([], []).ports),
    );
  return { seen, run };
}

afterAll(cleanupProjects);

describe('the polish preset reports short names', () => {
  it(
    '[PNL-01] a one-letter scope parameter gives one finding that asks for a whole word',
    async () => {
      const result = await checked({ 'src/names.ts': SCOPE_SOURCE }, POLISH);
      expect(shortNames(result)).toStrictEqual([
        { rule: 'id-length', file: 'src/names.ts', line: 2, message: tooShort('s') },
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PNL-02] [regression] listed names and property names are not reported',
    async () => {
      const source = [
        'export const sum = (ms: number, op: number, deps: number, db: number) => ms + op + deps + db;',
        'export const point = { x: 1, y: 2 };',
        '',
      ].join('\n');
      expect(shortNames(await checked({ 'src/names.ts': source }, POLISH))).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PNL-03] [regression] the other presets do not report a one-letter name',
    async () => {
      for (const presets of OTHER_PRESETS) {
        const result = await checked({ 'src/names.ts': SCOPE_SOURCE }, presets);
        expect(shortNames(result), presets.join()).toStrictEqual([]);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[PNL-04] short names share one batch of ten lines with another finding',
    async () => {
      const source = Array.from(
        { length: 12 },
        (_, index) => `export const twice${String(index)} = (n: number): number => n * 2;\n`,
      ).join('');
      const short = shortNames(await checked({ 'src/names.ts': source }, POLISH));
      expect(short.map((found) => found.line)).toStrictEqual(
        Array.from({ length: 12 }, (_, index) => index + 1),
      );
      const other: CheckFinding = { rule: 'CK-01', file: 'src/early.ts', line: 7, message: 'left' };
      const batch = batchOf({ ...withFindings(0), findings: [...short, other] });
      expect(batch.total).toBe(13);
      expect(batch.text.split('\n')).toStrictEqual([
        'src/early.ts:7: CK-01: left',
        ...Array.from(
          { length: 9 },
          (_, index) => `src/names.ts:${String(index + 1)}: id-length: ${tooShort('n')}`,
        ),
        '10 of 13 findings shown, 3 left. Fix these, commit, run again.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[PNL-05] upgrade with a harness checks with both presets each time', async () => {
    const { seen, run } = polishRun({ short: 1, other: 0 }, async () => Promise.resolve('1'));
    expect(await run()).toBe(0);
    expect(seen.length).toBeGreaterThanOrEqual(3);
    for (const presets of seen) expect(presets).toStrictEqual(POLISH);
  });

  it(
    '[PNL-06] a short name in a test file is not reported, in a source file it is',
    async () => {
      const sources = ['src/contest/names.ts', 'src/names.ts'];
      const files = Object.fromEntries(
        [...TEST_FILES, ...sources].map((file) => [file, ASSERTED_SOURCE]),
      );
      const result = await checked({ ...files, 'tsconfig.json': WIDE_TSCONFIG }, POLISH);
      const uncovered = result.warnings.filter((warning) =>
        warning.message.startsWith('Not covered by the tsconfig'),
      );
      expect(uncovered).toStrictEqual([]);
      const places = shortNames(result).map((found) => `${found.file}:${String(found.line)}`);
      expect(places.toSorted()).toStrictEqual(sources.map((file) => `${file}:2`));
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[PNL-07] a harness that cannot start leaves the check without short names', async () => {
    const { seen, run } = polishRun({ short: 1, other: 0 }, async () =>
      Promise.reject(new Error('not logged in')),
    );
    expect(await run()).toBe(0);
    expect(seen).toStrictEqual([POLISH, UPGRADE]);
  });

  it('[PNL-08] a harness that cannot start keeps the exit code of the other findings', async () => {
    const { seen, run } = polishRun({ short: 1, other: 2 }, async () =>
      Promise.reject(new Error('not logged in')),
    );
    expect(await run()).toBe(1);
    expect(seen).toStrictEqual([POLISH, UPGRADE]);
  });
});
