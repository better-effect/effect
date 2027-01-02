import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { OXFMT_CONFIG, checkGeneratedPaths, main, writeOxfmtBlock } from '../generated-paths.ts';
import { parseGeneratedPatterns, renderIgnoreBlock } from '../generated-paths-attributes.ts';
import {
  stepsOf,
  targetsOfStep,
  workflow,
} from '../../../packages/tools/repo-checks/test/support/ci-workflow-test-support.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';

type Files = Readonly<Record<string, string | null>>;

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const EXPORTS = 'docs/migration/exports/**';
const REPORT = 'packages/*/etc/*.api.md';
const LOCK = '/pnpm-lock.yaml';
const KIT_SOURCE = '/packages/kit/src/**';
const PRESETS = 'presets/**';
const SPEC_GATE = 'spec:tools/scripts/test/render-export-migration.spec.ts';
const GENERATED = 'linguist-generated=true';
const EXPORTS_LINE = `${EXPORTS} ${GENERATED} generator=nx:export-migration gate=${SPEC_GATE}`;
const REPORT_LINE = `${REPORT} ${GENERATED} generator=nx:api-report-write gate=check:api-report`;
const LOCK_LINE = `${LOCK} ${GENERATED} generator=tool:pnpm gate=ci:frozen-lockfile`;
const PRESETS_LINE = `${PRESETS} ${GENERATED} generator=script:package.json:gen:presets gate=${SPEC_GATE}`;
const HAND_WRITTEN: readonly string[] = ['docs/specs/**', 'ai-plans/**'];
const BLOCK: readonly string[] = [EXPORTS, REPORT, LOCK, PRESETS];
const REAL_PATTERNS: readonly string[] = [
  EXPORTS,
  'docs/rules/lint-rules.md',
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
  'docs/site/nav/*.json',
];
const SAMPLE_PATHS: readonly string[] = [
  'docs/migration/exports/core.md',
  'pnpm-lock.yaml',
  'packages/core/test/__snapshots__/a.snap',
  'packages/kit/src/core.ts',
  '.oxlintrc.json',
  'packages/core/etc/core.api.md',
  'tools/tsconfig.lib.json',
  'packages/core/tsconfig.lib.json',
  'packages/cache/docs/memo.md',
  'docs/agent-guide/llms-migration.txt',
  'docs/site/nav/guide.json',
];
const temporary: string[] = [];
const captured = useConsoleCapture();

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const oxfmt = (patterns: readonly string[]): string =>
  json({ $schema: './schema.json', printWidth: 100, ignorePatterns: patterns });

const BASE: Files = {
  '.gitattributes': lines(EXPORTS_LINE, REPORT_LINE, LOCK_LINE, PRESETS_LINE),
  '.oxfmtrc.json': oxfmt([...BLOCK, ...HAND_WRITTEN]),
  '.jscpd.json': json({ ignore: ['**/test/**'] }),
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
    targets: { 'export-migration': {}, 'api-report-write': {}, 'generated-paths': {} },
  }),
  '.github/workflows/ci.yml': lines(
    '      - name: Repository gates (pnpm nx run-many -t generated-paths)',
    '        run: pnpm install --frozen-lockfile',
  ),
  '.github/actions/setup/action.yml': lines(
    '      - name: Nx workspace is in sync (pnpm nx sync:check)',
    '        run: pnpm nx sync:check',
  ),
  'tools/scripts/test/render-export-migration.spec.ts': '',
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
    const text = await findings(attributesOf(`${EXPORTS} ${GENERATED} gate=${SPEC_GATE}`));
    expect(text).toContain('.gitattributes:1');
    expect(text).toContain(EXPORTS);
    expect(text).toContain('generator');
    for (const form of ['nx:', 'script:', 'tool:']) expect(text).toContain(form);
  });

  it('[GP-05] a pattern with no gate is reported with the allowed forms (invalid)', async () => {
    const text = await findings(
      attributesOf(`${EXPORTS} ${GENERATED} generator=nx:export-migration`),
    );
    expect(text).toContain('.gitattributes:1');
    expect(text).toContain(EXPORTS);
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
        attributesOf(`${EXPORTS} ${GENERATED} generator=${reference} gate=${SPEC_GATE}`),
      );
      expect(text, reference).toContain(EXPORTS);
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
        ...attributesOf(`${EXPORTS} ${GENERATED} generator=nx:export-migration gate=${reference}`),
      });
      expect(text, reference).toContain(EXPORTS);
      expect(text, reference).toContain(reference);
    }
    const fromAction = await findings(
      attributesOf(`${EXPORTS} ${GENERATED} generator=nx:export-migration gate=ci:sync:check`),
    );
    expect(fromAction).not.toContain('ci:sync:check');
  });

  it('[GP-18] [regression] a ci gate with an empty fragment does not resolve (invalid)', async () => {
    const line = EXPORTS_LINE.replace(SPEC_GATE, 'ci:');
    const root = scene(attributesOf(line, REPORT_LINE, LOCK_LINE, PRESETS_LINE));
    expect(await checkGeneratedPaths(root)).toEqual([
      `.gitattributes:1: ${EXPORTS}: gate ci: does not resolve`,
    ]);
  });

  it('[GP-19] [regression] a spec gate that names a directory does not resolve (invalid)', async () => {
    const line = EXPORTS_LINE.replace(SPEC_GATE, 'spec:tools/scripts/test');
    const root = scene(attributesOf(line, REPORT_LINE, LOCK_LINE, PRESETS_LINE));
    expect(await checkGeneratedPaths(root)).toEqual([
      `.gitattributes:1: ${EXPORTS}: gate spec:tools/scripts/test does not resolve`,
    ]);
  });

  it('[GP-20] [regression] a spec gate that links to a file outside the repository does not resolve (invalid)', async () => {
    const line = EXPORTS_LINE.replace(SPEC_GATE, 'spec:tools/link.md');
    const root = scene(attributesOf(line, REPORT_LINE, LOCK_LINE, PRESETS_LINE));
    const outside = scene();
    symlinkSync(path.join(outside, 'package.json'), path.join(root, 'tools/link.md'));
    expect(await checkGeneratedPaths(root)).toEqual([
      `.gitattributes:1: ${EXPORTS}: gate spec:tools/link.md does not resolve`,
    ]);
  });

  it('[GP-21] [regression] a spec gate that links to a file inside the repository resolves (valid)', async () => {
    const line = EXPORTS_LINE.replace(SPEC_GATE, 'spec:tools/link.md');
    const root = scene(attributesOf(line, REPORT_LINE, LOCK_LINE, PRESETS_LINE));
    symlinkSync(path.join(root, 'package.json'), path.join(root, 'tools/link.md'));
    expect(await checkGeneratedPaths(root)).toEqual([]);
  });

  it('[GP-08] a reference with an unknown form lists the known forms (invalid)', async () => {
    const text = await findings(
      attributesOf(`${EXPORTS} ${GENERATED} generator=make:docs gate=${SPEC_GATE}`),
    );
    expect(text).toContain('make:docs');
    for (const form of ['nx:', 'script:', 'tool:']) expect(text).toContain(form);
  });

  it('[GP-09] a block that is stale, missing or out of order is reported with its entries (invalid)', async () => {
    const stale = await findings({
      [OXFMT_CONFIG]: oxfmt([EXPORTS, LOCK, PRESETS, ...HAND_WRITTEN]),
    });
    expect(stale).toContain(OXFMT_CONFIG);
    expect(stale).toContain(REPORT);
    expect(stale).toContain('add');
    const late = await findings({ [OXFMT_CONFIG]: oxfmt([...HAND_WRITTEN, ...BLOCK]) });
    expect(late).toContain(OXFMT_CONFIG);
    expect(late).toContain('order');
    const swapped = await findings({
      [OXFMT_CONFIG]: oxfmt([REPORT, EXPORTS, LOCK, PRESETS, ...HAND_WRITTEN]),
    });
    expect(swapped).toContain(OXFMT_CONFIG);
    expect(swapped).toContain('order');
  });

  it('[GP-10] a hand-written entry that equals a generated pattern is reported as a second list (invalid)', async () => {
    const text = await findings({ [OXFMT_CONFIG]: oxfmt([...BLOCK, ...HAND_WRITTEN, EXPORTS]) });
    expect(text).toContain(EXPORTS);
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
        EXPORTS_LINE,
        REPORT_LINE,
        LOCK_LINE,
        PRESETS_LINE,
        `src/generated/** ${GENERATED} generator=nx:export-migration gate=${SPEC_GATE}`,
      ),
      [OXFMT_CONFIG]: oxfmt([...BLOCK, 'src/generated/**', ...HAND_WRITTEN]),
      '.jscpd.json': json({ ignore: ['src/generated/**'] }),
    });
    expect(backed).toBe('');
    const pending = await findings({
      '.oxlintrc.json': json({ ignorePatterns: ['**/*.generated.ts'] }),
    });
    expect(pending).toContain('.oxlintrc.json');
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
    expect(await main([], scene(attributesOf(`${EXPORTS} ${GENERATED}`)))).toBe(1);
    expect(captured.lines.join('\n')).toContain(EXPORTS);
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
      ...attributesOf(EXPORTS_LINE, REPORT_LINE, LOCK_LINE, PRESETS_LINE, line),
      [OXFMT_CONFIG]: oxfmt([...BLOCK, project, ...HAND_WRITTEN]),
      'package.json': manifest(devDependencies),
    });
    expect(await findings(overrides({ '@rstest/core': '0.12.6', nx: '24.0.6' }))).toBe('');
    const missing = await findings(overrides({ '@rstest/core': '0.12.6' }));
    expect(missing).toContain(project);
    expect(missing).toContain('tool:nx');
  });

  it('[GP-18] the local preflight action repository-gates lists generated-paths and nothing else new', () => {
    const guide = textOf(REPO_ROOT, 'ai-sdlc/repository/setup/build.md');
    const match = /^- `repository-gates`: `pnpm nx run-many -t ([\w,-]+) -p tools`[^\n]*$/m.exec(
      guide,
    );
    expect(match).not.toBeNull();
    const line = match?.[0] ?? '';
    const list = match?.[1] ?? '';
    expect(list.split(',')).toContain('generated-paths');
    expect(list.split(',')).toEqual([
      'format-check',
      'boundaries',
      'clean-room',
      'changed-lint',
      'pr-size',
      'generated-paths',
    ]);
    expect(line).not.toContain('--skip-nx-cache');
  });
});
