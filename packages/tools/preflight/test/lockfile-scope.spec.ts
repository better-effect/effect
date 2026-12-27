import { describe, expect, it } from '@rstest/core';
import { onlyWorkspaceLinksMoved } from '../src/lockfile-scope.ts';

const ENV_DOCUMENT = `---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies: {}
    packageManagerDependencies:
      pnpm:
        specifier: 12.6.0
        version: 12.6.0

packages:

  '@pnpm/exe@12.6.0':
    resolution: {integrity: sha512-aaa}
`;

const TAIL = `
packages:

  foo@1.0.0:
    resolution: {integrity: sha512-foo1}

  tinybench@2.9.0:
    resolution: {integrity: sha512-tb}

snapshots:

  foo@1.0.0: {}

  tinybench@2.9.0: {}
`;

function lockOf(parts: {
  readonly importers: string;
  readonly catalogs?: string;
  readonly tail?: string;
}): string {
  return `${ENV_DOCUMENT}---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true

catalogs:
  default:
${parts.catalogs ?? '    foo:\n      specifier: 1.0.0\n      version: 1.0.0'}

importers:

${parts.importers}
${parts.tail ?? TAIL}`;
}

const ROOT = `  .:
    devDependencies:
      foo:
        specifier: 'catalog:'
        version: 1.0.0
`;

const CORE = `
  packages/core:
    devDependencies:
      foo:
        specifier: 'catalog:'
        version: 1.0.0
`;

const BASE = lockOf({ importers: `${ROOT}${CORE}` });

describe('lockfile scope: unit tests generated from this BDD description: Given the text of pnpm-lock.yaml at the base and now, When the preflight decides if the affected tasks may be read from the changed files, Then only a lockfile whose resolved packages, snapshots, catalogs, settings and the external entries of the importers that exist in both are the same, and that differs only by workspace links and by importers that were added or removed, counts as no moved external version, and any other change, any text that cannot be read and any other doubt counts as moved', () => {
  it('[LS-01] the same lockfile moved no external version (valid)', () => {
    expect(onlyWorkspaceLinksMoved(BASE, BASE)).toBe(true);
  });

  it('[LS-02] a workspace link added to the root and to a package moves no external version (valid)', () => {
    const head = lockOf({
      importers: `${ROOT.replace(
        '  .:\n    devDependencies:\n',
        "  .:\n    devDependencies:\n      '@better-effect/lint-api':\n        specifier: workspace:*\n        version: link:packages/tools/lint-api\n",
      )}${CORE.replace(
        '    devDependencies:\n',
        "    devDependencies:\n      '@better-effect/other':\n        specifier: workspace:*\n        version: link:../other\n",
      )}\n  packages/tools/lint-api: {}\n`,
    });
    expect(onlyWorkspaceLinksMoved(BASE, head)).toBe(true);
  });

  it('[LS-03] a new package whose external entries are resolved in the unchanged packages moves no external version (valid)', () => {
    const head = lockOf({
      importers: `${ROOT}${CORE}\n  packages/tools/new:\n    dependencies:\n      foo:\n        specifier: 'catalog:'\n        version: 1.0.0\n`,
    });
    expect(onlyWorkspaceLinksMoved(BASE, head)).toBe(true);
  });

  it('[LS-04] a removed package whose entries are still resolved moves no external version (valid)', () => {
    expect(onlyWorkspaceLinksMoved(BASE, lockOf({ importers: ROOT }))).toBe(true);
  });

  it('[LS-05] a new package with a new external version adds a package to the lockfile, so a version moved (invalid)', () => {
    const head = lockOf({
      importers: `${ROOT}${CORE}\n  packages/tools/bench-core:\n    dependencies:\n      tinybench:\n        specifier: 'catalog:'\n        version: 2.9.0\n`,
      tail: TAIL.replace(
        '  tinybench@2.9.0:\n    resolution: {integrity: sha512-tb}',
        '  tinybench@2.9.0:\n    resolution: {integrity: sha512-tb}\n\n  tinybench@3.0.0:\n    resolution: {integrity: sha512-tb3}',
      ),
    });
    expect(onlyWorkspaceLinksMoved(BASE, head)).toBe(false);
  });

  it('[LS-06] a catalog line that moved, with the importers the same, counts as moved (invalid)', () => {
    const head = lockOf({
      importers: `${ROOT}${CORE}`,
      catalogs: '    foo:\n      specifier: 1.0.1\n      version: 1.0.1',
    });
    expect(onlyWorkspaceLinksMoved(BASE, head)).toBe(false);
  });

  it('[LS-07] a package that exists in both and moved to another version that the lockfile already holds counts as moved (invalid)', () => {
    const moved = lockOf({
      importers: `${ROOT}${CORE.replace('version: 1.0.0', 'version: 2.9.0').replace('foo:', 'tinybench:')}`,
    });
    expect(onlyWorkspaceLinksMoved(BASE, moved)).toBe(false);
    const sameName = lockOf({
      importers: `${ROOT}${CORE.replace('version: 1.0.0', 'version: 1.1.0')}`,
    });
    expect(onlyWorkspaceLinksMoved(BASE, sameName)).toBe(false);
  });

  it('[LS-08] a changed setting, a changed resolution and a changed pnpm entry of the first document count as moved (invalid)', () => {
    expect(
      onlyWorkspaceLinksMoved(
        BASE,
        BASE.replace('autoInstallPeers: true', 'autoInstallPeers: false'),
      ),
    ).toBe(false);
    expect(onlyWorkspaceLinksMoved(BASE, BASE.replace('sha512-foo1', 'sha512-foo2'))).toBe(false);
    expect(onlyWorkspaceLinksMoved(BASE, BASE.replace('version: 12.6.0', 'version: 12.7.0'))).toBe(
      false,
    );
  });

  it('[LS-09] an empty text, a text with no importers and a text with a tab or an odd indent count as moved (exceptional)', () => {
    expect(onlyWorkspaceLinksMoved('', BASE)).toBe(false);
    expect(onlyWorkspaceLinksMoved(BASE, '')).toBe(false);
    expect(onlyWorkspaceLinksMoved('lockfileVersion: 9\n', 'lockfileVersion: 9\n')).toBe(false);
    expect(
      onlyWorkspaceLinksMoved(BASE, BASE.replace('    devDependencies:', '\tdevDependencies:')),
    ).toBe(false);
    expect(onlyWorkspaceLinksMoved(BASE, `${BASE}\n   odd: 1\n`)).toBe(false);
  });

  it('[LS-10] a dependency that turned from an external entry into a workspace link in a package that exists in both counts as moved (invalid)', () => {
    const head = lockOf({
      importers: `${ROOT}${CORE.replace("specifier: 'catalog:'\n        version: 1.0.0", 'specifier: workspace:*\n        version: link:../foo')}`,
    });
    expect(onlyWorkspaceLinksMoved(BASE, head)).toBe(false);
  });
});
