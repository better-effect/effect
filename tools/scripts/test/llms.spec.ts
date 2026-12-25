import { afterEach, describe, expect, it } from '@rstest/core';
import { settleSync } from '@better-effect/kernel';
import { ManifestError, buildManifest, renderLlms } from '../llms.ts';
import type { ApiManifest } from '../llms.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

const SUMMARY =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';
const VERSION_CLASH =
  'published packages have different versions: @better-effect/alpha 0.1.0, @better-effect/beta 0.2.0; one release has one version (Q93.2)';
const BAD_VERSIONS: readonly (readonly [string, string | undefined, string])[] = [
  ['without a version', undefined, 'none'],
  ['at ""', '', '""'],
  ['at "1.0"', '1.0', '"1.0"'],
  ['at "00.1.0"', '00.1.0', '"00.1.0"'],
  ['at "0.1.0-alpha.03"', '0.1.0-alpha.03', '"0.1.0-alpha.03"'],
];

const MAIN_DECLARATIONS: readonly string[] = [
  'export class Late extends Error {}',
  "export type { Example } from './errors.ts';",
  '/** Runs it. Then more. */\nexport function retry(): number {\n  return 1;\n}',
  '/** Tries. */\nexport const RETRY_TIMES = 3;',
  "export const DEFAULTS = { times: 3, label: 'x' } as const;",
  'export const handler: () => number = retry;',
  'export interface Options {\n  readonly times: number;\n}',
  "export type Mode = 'a' | 'b';",
];

const EXAMPLE: ApiManifest = {
  format: 1,
  release: '0.1.0',
  packages: [
    {
      name: '@better-effect/alpha',
      version: '0.1.0',
      description: 'Alpha tools.',
      entries: [
        { subpath: '.', exports: [{ name: 'retry', kind: 'function', summary: 'Runs it.' }] },
        { subpath: './extra', exports: [{ name: 'Extra', kind: 'class', summary: '' }] },
      ],
    },
    {
      name: '@better-effect/beta',
      version: '0.1.0',
      description: '',
      entries: [{ subpath: '.', exports: [{ name: 'Mode', kind: 'type', summary: '' }] }],
    },
  ],
};

const EXAMPLE_TEXT = `# better-effect

> ${SUMMARY} Release 0.1.0.

Every package is published under \`@better-effect/*\` and shares one version. \`api-manifest.json\` next to this file lists every export as JSON, with the value of each constant.

**@better-effect/alpha**: Alpha tools.

- \`retry\` (function): Runs it.
- \`Extra\` (class, from \`@better-effect/alpha/extra\`)

**@better-effect/beta**

- \`Mode\` (type)

## Optional

- [Migrating from Effect](llms-migration.txt): the upgrade and check commands, their exit codes and the migrate-from-effect rules
`;

function versioned(source: string, version: string | undefined): FixturePackage {
  return { files: { 'src/index.ts': source }, fields: version === undefined ? {} : { version } };
}

const ONE = 'export function one(): number {\n  return 1;\n}\n';

function alphaAt(version: string | undefined): string {
  return createFixtureRoot({ alpha: versioned(ONE, version) });
}

function clashRoot(): string {
  return createFixtureRoot({ alpha: versioned(ONE, '0.1.0'), beta: versioned(ONE, '0.2.0') });
}

function mainRoot(declarations: readonly string[] = MAIN_DECLARATIONS): string {
  return createFixtureRoot({
    alpha: {
      files: {
        'src/index.ts': `${declarations.join('\n')}\n`,
        'src/errors.ts': 'export class Example extends Error {}\n',
      },
      fields: { version: '0.1.0', description: 'Alpha tools.' },
    },
  });
}

function errorOf(run: () => unknown): unknown {
  const settled = settleSync(run);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

describe('llms manifest', () => {
  afterEach(removeFixtureRoots);

  it('[LL-01] the manifest lists every export of a package with its kind, summary and value (valid) [DL-126] [CC-15]', () => {
    expect(buildManifest(mainRoot())).toStrictEqual({
      format: 1,
      release: '0.1.0',
      packages: [
        {
          name: '@better-effect/alpha',
          version: '0.1.0',
          description: 'Alpha tools.',
          entries: [
            {
              subpath: '.',
              exports: [
                {
                  name: 'DEFAULTS',
                  kind: 'constant',
                  summary: '',
                  value: '{"times":3,"label":"x"}',
                },
                { name: 'Example', kind: 'type', summary: '' },
                { name: 'Late', kind: 'class', summary: '' },
                { name: 'Mode', kind: 'type', summary: '' },
                { name: 'Options', kind: 'interface', summary: '' },
                { name: 'RETRY_TIMES', kind: 'constant', summary: 'Tries.', value: '3' },
                { name: 'handler', kind: 'constant', summary: '', computed: true },
                { name: 'retry', kind: 'function', summary: 'Runs it.' },
              ],
            },
          ],
        },
      ],
    });
  });

  it('[LL-02] packages are sorted by name, private ones are left out and each entry has its own exports (valid)', () => {
    const root = createFixtureRoot({
      gamma: {
        files: { 'src/index.ts': ONE },
        manifest: {
          name: '@better-effect/gamma',
          private: true,
          exports: { '.': './src/index.ts' },
        },
      },
      beta: versioned(ONE, '0.1.0'),
      alpha: {
        files: { 'src/index.ts': ONE, 'src/extra.ts': 'export const TWO = 2;\n' },
        exports: {
          '.': './src/index.ts',
          './extra': './src/extra.ts',
          './package.json': './package.json',
        },
        fields: { version: '0.1.0' },
      },
    });
    const listed = buildManifest(root).packages;
    expect(listed.map((found) => found.name)).toEqual([
      '@better-effect/alpha',
      '@better-effect/beta',
    ]);
    expect(
      listed[0]?.entries.map((entry) => [entry.subpath, entry.exports.map((item) => item.name)]),
    ).toEqual([
      ['.', ['one']],
      ['./extra', ['TWO']],
    ]);
  });

  it('[LL-03] one release has one valid version (valid and invalid): a prerelease', () => {
    expect(buildManifest(alphaAt('0.1.0-alpha.3')).release).toBe('0.1.0-alpha.3');
  });

  for (const [label, version, found] of BAD_VERSIONS) {
    it(`[LL-03] one release has one valid version (valid and invalid): alpha ${label}`, () => {
      const root = alphaAt(version);
      const thrown = errorOf(() => buildManifest(root));
      expect(thrown).toBeInstanceOf(ManifestError);
      expect(thrown).toMatchObject({
        name: 'ManifestError',
        message: `@better-effect/alpha: package.json has no valid release version (found ${found}); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3`,
      });
    });
  }

  it('[LL-03] one release has one valid version (valid and invalid): two versions', () => {
    const root = clashRoot();
    const thrown = errorOf(() => buildManifest(root));
    expect(thrown).toBeInstanceOf(ManifestError);
    expect(thrown).toMatchObject({ message: VERSION_CLASH });
  });

  it('[LL-04] llms.txt lists every package and export with no heading in its body (valid)', () => {
    expect(renderLlms(EXAMPLE)).toBe(EXAMPLE_TEXT);
  });

  it('[LL-05] the output is the same for every run and for any order of declarations (valid) [PC-049]', () => {
    const root = mainRoot();
    const manifests = [
      buildManifest(root),
      buildManifest(root),
      buildManifest(mainRoot(MAIN_DECLARATIONS.toReversed())),
    ];
    const [first] = manifests.map((manifest) => JSON.stringify(manifest, null, 2));
    const [text] = manifests.map((manifest) => renderLlms(manifest));
    for (const manifest of manifests) {
      expect(JSON.stringify(manifest, null, 2)).toBe(first);
      expect(renderLlms(manifest)).toBe(text);
    }
  });

  it('[LL-14] [regression] a package whose name only starts with kernel stays listed (valid)', () => {
    const root = createFixtureRoot({
      alpha: versioned(ONE, '0.1.0'),
      'kernel-tools': versioned(ONE, '0.1.0'),
    });
    expect(buildManifest(root).packages.map((found) => found.name)).toEqual([
      '@better-effect/alpha',
      '@better-effect/kernel-tools',
    ]);
  });
});
