import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { ExportInfo, SpecEntry } from '../api-map.ts';
import { buildReport, generate, main, parseTracking, renderPackage, SPEC_MAP } from '../api-map.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

let root = '';
const capture = useConsoleCapture();
const write = (file: string, content: string): string => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
};
const SPECS = 'docs/specs/api-sources';

function workspace(tracking?: string): void {
  write(
    `${SPECS}/alpha.d.ts`,
    'export declare function run(): void;\nexport type Mode = "a";\nexport declare const gone: number;\n',
  );
  write(`${SPECS}/beta.d.ts`, 'export interface Cfg {}\n');
  write(
    'packages/alpha/package.json',
    JSON.stringify({ name: '@x/alpha', exports: { '.': './src/index.ts' } }),
  );
  write(
    'packages/alpha/src/index.ts',
    'export function run(): void {}\nexport const Mode = 1;\nexport const added = 2;\n',
  );
  write('packages/other/package.json', JSON.stringify({ name: '@x/other', exports: {} }));
  if (tracking !== undefined) {
    write('docs/api-map/tracking.json', tracking);
  }
}
const beta = { key: 'beta', spec: 'beta.d.ts' };
const map = [{ key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: '.' }, beta];

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const row = (key: string, target: string, introduces: string[], outcome = 'inferred') => ({
  key,
  target,
  replacement: `uses ${introduces.join(' ')}`,
  introduces,
  outcome,
  confidence: 'high',
  fix: 'auto',
  group: 'MG-01',
  anchor: 'retry',
  deviations: ['DV-01'],
  decisions: ['D-01'],
});
const migration = {
  upgrade: [
    row('Effect.run', '@x/alpha', ['run']),
    row('Effect.ghost', '@x/alpha', ['ghost'], 'defaulted'),
    row('Duration.millis', 'platform', [], 'exact'),
  ],
  adopt: { rules: [] },
  docs: [],
  links: new Map(),
};

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const REPOSITORY_TIMEOUT_MS = 60_000;

describe('part of another spec', () => {
  const info = (name: string): ExportInfo => ({ name, kinds: ['const'], file: 'x.ts', line: 1 });
  const part: SpecEntry = {
    key: 'alpha-part',
    spec: 'alpha-part.d.ts',
    pkg: '@x/alpha',
    subpath: '.',
    partOf: 'alpha',
  };
  const whole: SpecEntry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: '.' };

  function partWorkspace(content = 'export declare function run(): void;\n'): void {
    workspace();
    write(`${SPECS}/alpha-part.d.ts`, content);
  }

  const failureOf = async (entries: readonly SpecEntry[]): Promise<string> =>
    messageOf(await generate(root, entries));

  const totalRow = (readme: string): string =>
    readme.split('\n').find((line) => line.startsWith('| **total**')) ?? 'no total row';

  it('[AM-16] SPEC_MAP maps core-types to the core root as part of core, and no entry uses ./types (valid)', () => {
    expect(SPEC_MAP.filter((e) => e.subpath === './types')).toStrictEqual([]);
    expect(SPEC_MAP.find((e) => e.key === 'core-types')).toStrictEqual({
      key: 'core-types',
      spec: 'core-types.d.ts',
      pkg: '@better-effect/core',
      subpath: '.',
      partOf: 'core',
    });
  });

  it('[AM-16] a part lists built and missing names and no extras (valid)', () => {
    const report = buildReport(
      part,
      [info('c'), info('b'), info('a')],
      [info('z'), info('c'), info('a'), info('d')],
      {},
    );
    expect(report.rows.map((r) => `${r.status}:${r.name}`)).toStrictEqual([
      'missing:b',
      'built:a',
      'built:c',
    ]);
  });

  it('[AM-16] the page of a part names the whole spec and has no upgrade section (edge)', () => {
    workspace();
    const report = buildReport(part, [info('run')], [info('run')], {});
    const page = renderPackage(report, root, migration);
    expect(page).toContain(
      'Main: `@x/alpha` `.` (part of [alpha](alpha.md), which counts the names this spec does not list).\n',
    );
    expect(page).not.toContain('Upgrade from Effect');
  });

  it('[AM-16] the README marks the part and leaves it out of the total (valid)', async () => {
    workspace();
    const rootless: SpecEntry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha' };
    const without = valueOf(await generate(root, [rootless, beta])).get('README.md') ?? '';
    write(
      `${SPECS}/alpha-part.d.ts`,
      'export declare function run(): void;\nexport declare const gone: number;\n',
    );
    const readme = valueOf(await generate(root, [rootless, beta, part])).get('README.md') ?? '';
    expect(readme).toContain(
      '| [alpha-part](alpha-part.md) | `@x/alpha` `.` | part of alpha | 1 | 1 | 0 | 0 |',
    );
    expect(totalRow(without)).toBe('| **total** | | | 2 | 2 | 0 | 1 |');
    expect(totalRow(readme)).toBe(totalRow(without));
    expect(readme).toMatch(/^- part of\b/m);
  });

  it(
    '[AM-16] on the repository, core-types is compared with the core root and nothing promises ./types (valid)',
    async () => {
      const out = valueOf(await generate(REPO_ROOT, SPEC_MAP));
      const page = out.get('core-types.md') ?? '';
      expect(page).toContain(
        'Main: `@better-effect/core` `.` (part of [core](core.md), which counts the names this spec does not list).\n',
      );
      expect(page).toMatch(/^Built [1-9]\d*, missing \d+, extra 0\.$/m);
      expect(
        [...out].filter(([, text]) => text.includes('./types')).map(([name]) => name),
      ).toStrictEqual([]);
      expect(page).not.toContain('subpath planned');
    },
    REPOSITORY_TIMEOUT_MS,
  );

  it('[AM-16] the repository tracking has no core-types section and no #469 link (valid)', async () => {
    const tracking = valueOf(
      await parseTracking(readFileSync(path.join(REPO_ROOT, 'docs/api-map/tracking.json'), 'utf8')),
    );
    expect(Object.keys(tracking)).toContain('core');
    expect(Object.keys(tracking)).not.toContain('core-types');
    const linked = Object.entries(tracking).flatMap(([key, entries]) =>
      Object.entries(entries)
        .filter(([, value]) => value.issues?.includes(469) === true)
        .map(([name]) => `${key}: ${name}`),
    );
    expect(linked).toStrictEqual([]);
  });

  it('[AM-17] a part of itself is an error (invalid)', async () => {
    partWorkspace();
    expect(await failureOf([...map, { ...part, partOf: 'alpha-part' }])).toBe(
      'spec "alpha-part" is part of itself; set partOf to the key of the spec that covers the whole entry',
    );
  });

  it('[AM-17] a part whose own key two entries share is an error (invalid)', async () => {
    partWorkspace();
    expect(await failureOf([whole, beta, { ...part, key: 'beta' }])).toBe(
      'spec "beta" is part of "alpha", but 2 spec entries share the key "beta"; give every entry its own key',
    );
  });

  it('[AM-17] a part of a key that two entries share is an error (invalid)', async () => {
    partWorkspace();
    write(`${SPECS}/alpha-empty.d.ts`, 'export {};\n');
    expect(await failureOf([...map, { ...whole, spec: 'alpha-empty.d.ts' }, part])).toBe(
      'spec "alpha-part" is part of "alpha", a key that 2 spec entries share; give every entry its own key',
    );
  });

  const strangers: readonly (readonly [string, SpecEntry])[] = [
    ['an unknown spec', { ...part, partOf: 'nope' }],
    ['a spec of another package', { ...part, pkg: '@x/other' }],
    ['a spec of another subpath', { ...part, subpath: './extra' }],
    [
      'a package entry while it names no package',
      { key: 'alpha-part', spec: 'alpha-part.d.ts', subpath: '.', partOf: 'alpha' },
    ],
  ];
  it.each(strangers)(
    '[AM-17] a part of %s is not a part of the same package entry (invalid)',
    async (_what, stranger) => {
      partWorkspace();
      expect(await failureOf([...map, stranger])).toBe(
        `spec "alpha-part" is part of "${stranger.partOf ?? ''}", which is not a spec entry of the same package entry`,
      );
    },
  );

  it('[AM-17] a part of a part is an error that names the whole spec (invalid)', async () => {
    partWorkspace();
    write(`${SPECS}/alpha-sub.d.ts`, 'export declare function run(): void;\n');
    const sub = { ...part, key: 'alpha-sub', spec: 'alpha-sub.d.ts', partOf: 'alpha-part' };
    expect(await failureOf([...map, part, sub])).toBe(
      'spec "alpha-sub" is part of "alpha-part", which is itself part of "alpha"; set partOf to "alpha"',
    );
  });

  it('[AM-17] of two broken parts the one with the earlier key is named (invalid)', async () => {
    workspace();
    const itself = (key: string): SpecEntry => {
      write(`${SPECS}/${key}.d.ts`, 'export {};\n');
      return { key, spec: `${key}.d.ts`, pkg: '@x/alpha', subpath: '.', partOf: key };
    };
    expect(await failureOf([...map, itself('zeta'), itself('delta')])).toBe(
      'spec "delta" is part of itself; set partOf to the key of the spec that covers the whole entry',
    );
  });

  it('[AM-17] a part that lists a name the whole spec does not list is an error (exceptional)', async () => {
    partWorkspace('export declare function run(): void;\nexport declare const onlyHere: number;\n');
    expect(await failureOf([...map, part])).toBe(
      'spec "alpha-part" lists onlyHere, which spec "alpha" does not list; add it to alpha.d.ts or remove partOf',
    );
  });

  it('[AM-17] main prints the relation error, exits 2 and writes nothing (exceptional)', async () => {
    for (const { spec } of SPEC_MAP) {
      write(`${SPECS}/${spec}`, 'export {};\n');
    }
    write(`${SPECS}/core-types.d.ts`, 'export declare const onlyTypes: number;\n');
    expect(await main([], root)).toBe(2);
    expect(capture.errors).toStrictEqual([
      'spec "core-types" lists onlyTypes, which spec "core" does not list; add it to core.d.ts or remove partOf',
    ]);
    expect(existsSync(path.join(root, 'docs/api-map'))).toBe(false);
  });
});
