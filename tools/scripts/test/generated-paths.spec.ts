import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  OXFMT_CONFIG,
  PENDING_BACKING,
  checkGeneratedPaths,
  main,
  writeOxfmtBlock,
} from '../generated-paths.ts';
import { parseGeneratedPatterns, renderIgnoreBlock } from '../generated-paths-attributes.ts';
import {
  stepsOf,
  targetsOfStep,
  workflow,
} from '../../../packages/tools/repo-checks/test/support/ci-workflow-test-support.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';

type Files = Readonly<Record<string, string | null>>;

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const API_MAP = 'docs/api-map/**';
const REPORT = 'packages/*/etc/*.api.md';
const LOCK = '/pnpm-lock.yaml';
const KIT_SOURCE = '/packages/kit/src/**';
const PRESETS = 'presets/**';
const SPEC_GATE = 'spec:tools/scripts/test/api-map-check.spec.ts';
const GENERATED = 'linguist-generated=true';
const API_MAP_LINE = `${API_MAP} ${GENERATED} generator=nx:api-map gate=${SPEC_GATE}`;
const REPORT_LINE = `${REPORT} ${GENERATED} generator=nx:api-report-write gate=check:api-report`;
const LOCK_LINE = `${LOCK} ${GENERATED} generator=tool:pnpm gate=ci:frozen-lockfile`;
const PRESETS_LINE = `${PRESETS} ${GENERATED} generator=script:package.json:gen:presets gate=${SPEC_GATE}`;
const HAND_WRITTEN: readonly string[] = ['docs/specs/**', 'ai-plans/**'];
const BLOCK: readonly string[] = [API_MAP, REPORT, LOCK, PRESETS];
const REAL_PATTERNS: readonly string[] = [
  API_MAP,
  'docs/migration/exports/**',
  'tools/gates/**',
  LOCK,
  '**/__snapshots__/**',
  KIT_SOURCE,
  '.oxlintrc.json',
  'packages/lint/src/catalogue/generated.ts',
  REPORT,
  '/tools/tsconfig.lib.json',
  '/packages/*/tsconfig.lib.json',
  'packages/*/docs/*.md',
  'docs/agent-guide/llms-migration.txt',
];
const SAMPLE_PATHS: readonly string[] = [
  'docs/api-map/core.md',
  'docs/migration/exports/core.md',
  'tools/gates/check-pr-frozen.mjs',
  'pnpm-lock.yaml',
  'packages/core/test/__snapshots__/a.snap',
  'packages/kit/src/core.ts',
  '.oxlintrc.json',
  'packages/core/etc/core.api.md',
  'tools/tsconfig.lib.json',
  'packages/core/tsconfig.lib.json',
  'packages/cache/docs/memo.md',
  'docs/agent-guide/llms-migration.txt',
];
const temporary: string[] = [];
const captured = useConsoleCapture();

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const oxfmt = (patterns: readonly string[]): string =>
  json({ $schema: './schema.json', printWidth: 100, ignorePatterns: patterns });

const BASE: Files = {
  '.gitattributes': lines(API_MAP_LINE, REPORT_LINE, LOCK_LINE, PRESETS_LINE),
  '.oxfmtrc.json': oxfmt([...BLOCK, ...HAND_WRITTEN]),
  '.jscpd.json': json({ ignore: ['**/test/**', ...PENDING_BACKING.map(({ entry }) => entry)] }),
  '.oxlintrc.json': json({ ignorePatterns: ['**/dist/**'] }),
  'package.json': json({
    packageManager: 'pnpm@12.6.0',
    scripts: {
      check: 'nx run-many -t format-check,generated-paths,api-report',
      'gen:presets': 'node gen.ts',
    },
    devDependencies: { '@rstest/core': '0.12.6' },
  }),
  'nx.json': json({ targetDefaults: { 'api-report': {} } }),
  'tools/project.json': json({
    targets: { 'api-map': {}, 'api-report-write': {}, 'generated-paths': {} },
  }),
  '.github/workflows/ci.yml': lines(
    '      - name: Repository gates (pnpm nx run-many -t generated-paths)',
    '        run: pnpm install --frozen-lockfile',
  ),
  '.github/actions/setup/action.yml': lines(
    '      - name: Nx workspace is in sync (pnpm nx sync:check)',
    '        run: pnpm nx sync:check',
  ),
  'tools/scripts/test/api-map-check.spec.ts': '',
};

function put(root: string, relative: string, content: string): void {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function scene(overrides: Files = {}): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'generated-paths-')));
  temporary.push(root);
  for (const [relative, content] of Object.entries({ ...BASE, ...overrides })) {
    if (content !== null) put(root, relative, content);
  }
  return root;
}

const attributesOf = (...rows: readonly string[]): Files => ({ '.gitattributes': lines(...rows) });

async function findings(overrides: Files): Promise<string> {
  return (await checkGeneratedPaths(scene(overrides))).join('\n');
}

function textOf(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8');
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('generated-paths', () => {
  it('[GP-01] only lines that set linguist-generated are read, with their generator and gate', () => {
    const records = parseGeneratedPatterns(
      lines(
        '# generated files',
        '',
        'a/** linguist-generated',
        `b/** ${GENERATED} generator=nx:x gate=spec:y`,
        'c/** -linguist-generated',
        'd/** linguist-generated=false',
        'e/** text=auto',
        `f/** text=auto ${GENERATED} generator=tool:pnpm gate=check:t eol=lf`,
      ),
    );
    expect(records).toEqual([
      { pattern: 'a/**', line: 3, generator: undefined, gate: undefined, problem: undefined },
      { pattern: 'b/**', line: 4, generator: 'nx:x', gate: 'spec:y', problem: undefined },
      { pattern: 'f/**', line: 8, generator: 'tool:pnpm', gate: 'check:t', problem: undefined },
    ]);
  });

  it('[GP-02] a quoted pattern, a macro line and a line with no pattern are reported (invalid)', () => {
    const records = parseGeneratedPatterns(
      lines(
        '"a b/**" linguist-generated',
        '[attr]made linguist-generated',
        'linguist-generated=true',
      ),
    );
    expect(records.map(({ line }) => line)).toEqual([1, 2, 3]);
    for (const record of records) expect(typeof record.problem).toBe('string');
  });

  it('[GP-03] a repository where every pattern is backed and the block is fresh has no finding (valid)', async () => {
    expect(await checkGeneratedPaths(scene())).toEqual([]);
  });

  it('[GP-04] a pattern with no generator is reported with the allowed forms (invalid)', async () => {
    const text = await findings(attributesOf(`${API_MAP} ${GENERATED} gate=${SPEC_GATE}`));
    expect(text).toContain('.gitattributes:1');
    expect(text).toContain(API_MAP);
    expect(text).toContain('generator');
    for (const form of ['nx:', 'script:', 'tool:']) expect(text).toContain(form);
  });

  it('[GP-05] a pattern with no gate is reported with the allowed forms (invalid)', async () => {
    const text = await findings(attributesOf(`${API_MAP} ${GENERATED} generator=nx:api-map`));
    expect(text).toContain('.gitattributes:1');
    expect(text).toContain(API_MAP);
    expect(text).toContain('gate');
    for (const form of ['spec:', 'ci:', 'check:']) expect(text).toContain(form);
  });

  it('[GP-06] a generator that does not resolve is reported by its reference (invalid)', async () => {
    const references = [
      'nx:no-such-target',
      'script:package.json:no-such-script',
      'script:missing/package.json:gen:presets',
      'tool:no-such-tool',
    ];
    for (const reference of references) {
      const text = await findings(
        attributesOf(`${API_MAP} ${GENERATED} generator=${reference} gate=${SPEC_GATE}`),
      );
      expect(text, reference).toContain(API_MAP);
      expect(text, reference).toContain(reference);
    }
  });

  it('[GP-07] a gate that does not resolve is reported by its reference (invalid)', async () => {
    const references = [
      'spec:tools/scripts/test/missing.spec.ts',
      'ci:no-such-fragment',
      'check:not-in-script',
      'check:generated-paths-ghost',
    ];
    const check = 'nx run-many -t format-check,generated-paths,api-report,generated-paths-ghost';
    const overrides: Files = {
      'package.json': json({
        packageManager: 'pnpm@12.6.0',
        scripts: { check, 'gen:presets': 'node gen.ts' },
        devDependencies: { '@rstest/core': '0.12.6' },
      }),
    };
    for (const reference of references) {
      const text = await findings({
        ...overrides,
        ...attributesOf(`${API_MAP} ${GENERATED} generator=nx:api-map gate=${reference}`),
      });
      expect(text, reference).toContain(API_MAP);
      expect(text, reference).toContain(reference);
    }
    const fromAction = await findings(
      attributesOf(`${API_MAP} ${GENERATED} generator=nx:api-map gate=ci:sync:check`),
    );
    expect(fromAction).not.toContain('ci:sync:check');
  });

  it('[GP-08] a reference with an unknown form lists the known forms (invalid)', async () => {
    const text = await findings(
      attributesOf(`${API_MAP} ${GENERATED} generator=make:docs gate=${SPEC_GATE}`),
    );
    expect(text).toContain('make:docs');
    for (const form of ['nx:', 'script:', 'tool:']) expect(text).toContain(form);
  });

  it('[GP-09] a block that is stale, missing or out of order is reported with its entries (invalid)', async () => {
    const stale = await findings({
      [OXFMT_CONFIG]: oxfmt([API_MAP, LOCK, PRESETS, ...HAND_WRITTEN]),
    });
    expect(stale).toContain(OXFMT_CONFIG);
    expect(stale).toContain(REPORT);
    expect(stale).toContain('add');
    const late = await findings({ [OXFMT_CONFIG]: oxfmt([...HAND_WRITTEN, ...BLOCK]) });
    expect(late).toContain(OXFMT_CONFIG);
    expect(late).toContain('order');
    const swapped = await findings({
      [OXFMT_CONFIG]: oxfmt([REPORT, API_MAP, LOCK, PRESETS, ...HAND_WRITTEN]),
    });
    expect(swapped).toContain(OXFMT_CONFIG);
    expect(swapped).toContain('order');
  });

  it('[GP-10] a hand-written entry that equals a generated pattern is reported as a second list (invalid)', async () => {
    const text = await findings({ [OXFMT_CONFIG]: oxfmt([...BLOCK, ...HAND_WRITTEN, API_MAP]) });
    expect(text).toContain(API_MAP);
    expect(text).toContain(OXFMT_CONFIG);
    expect(text).toContain('second list');
  });

  it('[GP-11] the writer puts the block first, keeps every other key and is idempotent (exceptional)', async () => {
    const stale = json({
      $schema: './schema.json',
      printWidth: 100,
      singleQuote: true,
      ignorePatterns: [...HAND_WRITTEN, 'old/**'],
    });
    const root = scene({ [OXFMT_CONFIG]: stale });
    await writeOxfmtBlock(root);
    const first = textOf(root, OXFMT_CONFIG);
    expect(first).toBe(
      json({
        $schema: './schema.json',
        printWidth: 100,
        singleQuote: true,
        ignorePatterns: [...BLOCK, ...HAND_WRITTEN, 'old/**'],
      }),
    );
    await writeOxfmtBlock(root);
    expect(textOf(root, OXFMT_CONFIG)).toBe(first);
    expect(await checkGeneratedPaths(root)).toEqual([]);
    expect(renderIgnoreBlock(parseGeneratedPatterns(textOf(root, '.gitattributes')))).toEqual(
      BLOCK,
    );
  });

  it('[GP-12] an entry of another tool config that mentions generated needs a backing (invalid)', async () => {
    const unbacked = await findings({
      '.jscpd.json': json({ ignore: ['**/test/**', 'src/generated/**'] }),
    });
    expect(unbacked).toContain('.jscpd.json');
    expect(unbacked).toContain('src/generated/**');
    const backed = await findings({
      ...attributesOf(
        API_MAP_LINE,
        REPORT_LINE,
        LOCK_LINE,
        PRESETS_LINE,
        `src/generated/** ${GENERATED} generator=nx:api-map gate=${SPEC_GATE}`,
      ),
      [OXFMT_CONFIG]: oxfmt([...BLOCK, 'src/generated/**', ...HAND_WRITTEN]),
      '.jscpd.json': json({
        ignore: ['src/generated/**', ...PENDING_BACKING.map(({ entry }) => entry)],
      }),
    });
    expect(backed).toBe('');
    const pending = await findings({
      '.oxlintrc.json': json({ ignorePatterns: PENDING_BACKING.map(({ entry }) => entry) }),
    });
    expect(pending).toContain('.oxlintrc.json');
  });

  it('[GP-13] a pending backing row that is stale or now backed is reported (invalid)', async () => {
    const [row] = PENDING_BACKING;
    expect(row).toBeDefined();
    const entry = row?.entry ?? '';
    const gone = await findings({ '.jscpd.json': json({ ignore: ['**/test/**'] }) });
    expect(gone).toContain(entry);
    expect(gone).toContain(String(row?.issue));
    const backed = await findings({
      ...attributesOf(
        API_MAP_LINE,
        REPORT_LINE,
        LOCK_LINE,
        PRESETS_LINE,
        `${entry} ${GENERATED} generator=nx:api-map gate=${SPEC_GATE}`,
      ),
      [OXFMT_CONFIG]: oxfmt([...BLOCK, entry, ...HAND_WRITTEN]),
    });
    expect(backed).toContain(entry);
    expect(backed).toContain(String(row?.issue));
  });

  it('[GP-14] the real repository has no finding and every real pattern keeps its generated mark', async () => {
    expect(await checkGeneratedPaths(REPO_ROOT)).toEqual([]);
    const records = parseGeneratedPatterns(textOf(REPO_ROOT, '.gitattributes'));
    expect(records.map(({ pattern }) => pattern).toSorted()).toEqual([...REAL_PATTERNS].toSorted());
    for (const record of records) {
      expect(record.problem, record.pattern).toBeUndefined();
      expect(typeof record.generator, record.pattern).toBe('string');
      expect(typeof record.gate, record.pattern).toBe('string');
    }
    const attributes = spawnSync(
      'git',
      ['check-attr', 'linguist-generated', '--', ...SAMPLE_PATHS],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      },
    );
    const marked = attributes.stdout
      .split('\n')
      .filter((row) => /: linguist-generated: (?:set|true)$/.test(row));
    expect(marked).toHaveLength(SAMPLE_PATHS.length);
  });

  it('[GP-15] the check script and the CI gate step list generated-paths', () => {
    const manifest: unknown = JSON.parse(textOf(REPO_ROOT, 'package.json'));
    const scripts =
      typeof manifest === 'object' && manifest !== null && 'scripts' in manifest
        ? manifest.scripts
        : {};
    const check =
      typeof scripts === 'object' && scripts !== null && 'check' in scripts
        ? String(scripts.check)
        : '';
    expect(check.split(/[\s,]+/)).toContain('generated-paths');
    const gates = stepsOf(workflow()).filter((step) => step.name.startsWith('Repository gates'));
    expect(gates).toHaveLength(1);
    expect(gates.flatMap((step) => targetsOfStep(step))).toContain('generated-paths');
  });

  it('[GP-16] main exits 0 when clean, 1 with findings and 2 when it cannot read its input', async () => {
    expect(await main([], scene())).toBe(0);
    captured.lines.splice(0);
    expect(await main([], scene(attributesOf(`${API_MAP} ${GENERATED}`)))).toBe(1);
    expect(captured.lines.join('\n')).toContain(API_MAP);
    for (const bad of [
      [['--nope'], scene()],
      [[], scene({ '.gitattributes': null })],
      [[], scene({ [OXFMT_CONFIG]: '{ not json' })],
    ] as const) {
      captured.lines.splice(0);
      expect(await main(bad[0], bad[1])).toBe(2);
      expect(captured.lines.join('\n')).not.toBe('');
    }
    const stale = scene({ [OXFMT_CONFIG]: oxfmt(HAND_WRITTEN) });
    expect(await main(['--write'], stale)).toBe(0);
    expect(await main([], stale)).toBe(0);
  });

  it('[GP-17] the generator form tool:nx resolves when nx is a devDependency and is reported when it is not (valid, invalid)', async () => {
    const project = '/tools/tsconfig.lib.json';
    const line = `${project} ${GENERATED} generator=tool:nx gate=${SPEC_GATE}`;
    const manifest = (devDependencies: Readonly<Record<string, string>>): string =>
      json({
        packageManager: 'pnpm@12.6.0',
        scripts: {
          check: 'nx run-many -t format-check,generated-paths,api-report',
          'gen:presets': 'node gen.ts',
        },
        devDependencies,
      });
    const overrides = (devDependencies: Readonly<Record<string, string>>): Files => ({
      ...attributesOf(API_MAP_LINE, REPORT_LINE, LOCK_LINE, PRESETS_LINE, line),
      [OXFMT_CONFIG]: oxfmt([...BLOCK, project, ...HAND_WRITTEN]),
      'package.json': manifest(devDependencies),
    });
    expect(await findings(overrides({ '@rstest/core': '0.12.6', nx: '24.0.6' }))).toBe('');
    const missing = await findings(overrides({ '@rstest/core': '0.12.6' }));
    expect(missing).toContain(project);
    expect(missing).toContain('tool:nx');
  });
});
