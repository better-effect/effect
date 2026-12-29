import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkRecipePins, main } from '../src/docs-ci-pins.ts';

const IMPORTER = 'box/recipes';
const EMPTY_LOCK = 'lockfileVersion: 9.0\nimporters: {}\n';
const STALE_SPECIFIER_LINE =
  'zod in dependencies is "1.2.3", but pnpm-lock.yaml has specifier "^1.2.3" and version "1.2.3"; run pnpm install';

const manifestText = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ name: '@better-effect/recipes', private: true, ...fields });

const lockText = (entries: string): string =>
  `lockfileVersion: '9.0'\nimporters:\n  ${IMPORTER}:\n${entries}`;

const dependencyEntry = (name: string, specifier: string, version = specifier): string =>
  `      ${name}:\n        specifier: ${specifier}\n        version: ${version}\n`;

const importerEntry = (specifier: string): string =>
  `    dependencies:\n${dependencyEntry('zod', specifier, '1.2.3')}`;

const importersText = (importers: Readonly<Record<string, string>>): string => {
  const blocks = Object.entries(importers).map(([key, entries]) => `  ${key}:\n${entries}`);
  return `lockfileVersion: '9.0'\nimporters:\n${blocks.join('')}`;
};

describe('docs CI recipe dependency pins', () => {
  it('[DOCI-03] [regression] acceptance DC-03: exact pins match both lockfile fields and ranges or stale lock data name the package and kind', () => {
    const manifest = manifestText({
      dependencies: { zod: '1.2.3' },
      devDependencies: { ai: '2.3.4' },
      optionalDependencies: { helper: '3.4.5' },
    });
    const lock = lockText(
      `    dependencies:\n${dependencyEntry('zod', '1.2.3')}` +
        `    devDependencies:\n${dependencyEntry('ai', '2.3.4')}` +
        `    optionalDependencies:\n${dependencyEntry('helper', '3.4.5')}`,
    );
    expect(checkRecipePins(manifest, lock, IMPORTER)).toStrictEqual([]);

    for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
      const withPin = (specifier: string) => manifestText({ [kind]: { zod: specifier } });
      const withLock = (specifier: string, version = specifier) =>
        lockText(`    ${kind}:\n${dependencyEntry('zod', specifier, version)}`);

      for (const specifier of ['^1.2.3', '~1.2.3', '>=1', 'latest', 'catalog:stable']) {
        expect(checkRecipePins(withPin(specifier), withLock(specifier), IMPORTER)).toStrictEqual([
          `zod is "${specifier}" in ${kind}; pin an exact version`,
        ]);
      }

      expect(
        checkRecipePins(withPin('1.2.3'), withLock('^1.2.3', '1.2.3'), IMPORTER),
      ).toStrictEqual([
        `zod in ${kind} is "1.2.3", but pnpm-lock.yaml has specifier "^1.2.3" and version "1.2.3"; run pnpm install`,
      ]);

      expect(checkRecipePins(withPin('1.2.3'), withLock('1.2.3', '1.2.4'), IMPORTER)).toStrictEqual(
        [
          `zod in ${kind} is "1.2.3", but pnpm-lock.yaml has specifier "1.2.3" and version "1.2.4"; run pnpm install`,
        ],
      );
    }

    const scoped = manifestText({ dependencies: { '@scope/name': '1.2.3' } });
    const scopedLock = (version: string) =>
      lockText(`    dependencies:\n${dependencyEntry("'@scope/name'", '1.2.3', version)}`);
    expect(checkRecipePins(scoped, scopedLock('1.2.3'), IMPORTER)).toStrictEqual([]);
    expect(checkRecipePins(scoped, scopedLock('1.2.4'), IMPORTER)).toStrictEqual([
      '@scope/name in dependencies is "1.2.3", but pnpm-lock.yaml has specifier "1.2.3" and version "1.2.4"; run pnpm install',
    ]);
  });

  it('[DOCI-3620-1] [regression] an exact pin with no lock entry names the package and each of the three dependency kinds', () => {
    for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
      expect(
        checkRecipePins(
          manifestText({ [kind]: { zod: '1.2.3' } }),
          lockText(`    ${kind}: {}\n`),
          IMPORTER,
        ),
      ).toStrictEqual([`zod in ${kind} is missing in pnpm-lock.yaml; run pnpm install`]);
    }
  });

  it('[DOCI-04] acceptance DC-04: an empty recipe manifest passes without a lockfile dependency entry', () => {
    expect(checkRecipePins(manifestText({}), EMPTY_LOCK, IMPORTER)).toStrictEqual([]);
  });

  it('[DOCI-05] [regression] acceptance DC-05: invalid manifest text gives a problem without throwing and main returns its status', () => {
    expect(() => checkRecipePins('{', EMPTY_LOCK, IMPORTER)).not.toThrow();
    expect(checkRecipePins('{', EMPTY_LOCK, IMPORTER).length).toBeGreaterThan(0);

    const root = mkdtempSync(path.join(tmpdir(), 'docs-ci-pins-'));
    const manifestFile = path.join(root, IMPORTER, 'package.json');
    const lockFile = path.join(root, 'pnpm-lock.yaml');
    const lines: string[] = [];
    const log = (line: string): void => {
      lines.push(line);
    };
    try {
      mkdirSync(path.dirname(manifestFile), { recursive: true });
      writeFileSync(manifestFile, manifestText({ dependencies: { zod: '1.2.3' } }));
      writeFileSync(
        lockFile,
        lockText(`    dependencies:\n${dependencyEntry('zod', '^1.2.3', '1.2.3')}`),
      );
      expect(main([IMPORTER], root, log)).toBe(1);
      expect(lines).toStrictEqual([`${IMPORTER}/package.json: ${STALE_SPECIFIER_LINE}`]);

      lines.splice(0);
      writeFileSync(manifestFile, manifestText({}));
      writeFileSync(lockFile, EMPTY_LOCK);
      expect(main([IMPORTER], root, log)).toBe(0);
      expect(lines).toStrictEqual([]);

      expect(main([], root, log)).toBe(2);
      expect(lines).toStrictEqual(['usage: docs-ci-pins <recipes folder>']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('[DOCI-14] [regression] acceptance DC-14: required and optional peer dependencies follow exact pin and lockfile rules', () => {
    const requiredPeer = manifestText({ peerDependencies: { zod: '4.1.0' } });
    expect(
      checkRecipePins(
        requiredPeer,
        lockText(`    dependencies:\n${dependencyEntry('zod', '4.1.0')}`),
        IMPORTER,
      ),
    ).toStrictEqual([]);

    expect(
      checkRecipePins(
        requiredPeer,
        lockText(`    dependencies:\n${dependencyEntry('zod', '^4.1.0', '4.1.0')}`),
        IMPORTER,
      ),
    ).toStrictEqual([
      'zod in peerDependencies is "4.1.0", but pnpm-lock.yaml has specifier "^4.1.0" and version "4.1.0"; run pnpm install',
    ]);

    expect(
      checkRecipePins(
        requiredPeer,
        lockText(`    dependencies:\n${dependencyEntry('zod', '4.1.0', '4.1.1')}`),
        IMPORTER,
      ),
    ).toStrictEqual([
      'zod in peerDependencies is "4.1.0", but pnpm-lock.yaml has specifier "4.1.0" and version "4.1.1"; run pnpm install',
    ]);

    expect(
      checkRecipePins(requiredPeer, lockText('    dependencies: {}\n'), IMPORTER),
    ).toStrictEqual(['zod in peerDependencies is missing in pnpm-lock.yaml; run pnpm install']);

    expect(
      checkRecipePins(
        manifestText({ peerDependencies: { zod: '^4.1.0' } }),
        lockText(`    dependencies:\n${dependencyEntry('zod', '^4.1.0')}`),
        IMPORTER,
      ),
    ).toStrictEqual(['zod is "^4.1.0" in peerDependencies; pin an exact version']);

    expect(
      checkRecipePins(
        manifestText({
          peerDependencies: { zod: '^4.1.0' },
          peerDependenciesMeta: { zod: { optional: true } },
        }),
        lockText('    dependencies: {}\n'),
        IMPORTER,
      ),
    ).toStrictEqual(['zod is "^4.1.0" in peerDependencies; pin an exact version']);

    const optionalPeer = manifestText({
      peerDependencies: { zod: '4.1.0' },
      peerDependenciesMeta: { zod: { optional: true } },
    });
    expect(
      checkRecipePins(optionalPeer, lockText('    dependencies: {}\n'), IMPORTER),
    ).toStrictEqual([]);
  });

  it('[DOCI-3620-2] [regression] a peer suffix on the resolved version is no part of the version that the pin must equal', () => {
    const requiredPeer = manifestText({ peerDependencies: { zod: '4.1.0' } });
    const suffixedLock = (version: string) =>
      lockText(`    dependencies:\n${dependencyEntry('zod', '4.1.0', version)}`);
    expect(checkRecipePins(requiredPeer, suffixedLock('4.1.0(zod@4.1.0)'), IMPORTER)).toStrictEqual(
      [],
    );
    expect(checkRecipePins(requiredPeer, suffixedLock('4.1.1(zod@4.1.0)'), IMPORTER)).toStrictEqual(
      [
        'zod in peerDependencies is "4.1.0", but pnpm-lock.yaml has specifier "4.1.0" and version "4.1.1"; run pnpm install',
      ],
    );
  });

  it('[DOCI-15] [regression] acceptance DC-15: internal workspace links skip lock comparison while external links and ranged internal packages fail', () => {
    const internalLinks = manifestText({
      dependencies: { '@better-effect/core': 'workspace:*' },
      devDependencies: { '@better-effect/cache': 'workspace:^' },
    });
    expect(
      checkRecipePins(
        internalLinks,
        lockText(
          `    dependencies:\n${dependencyEntry('@better-effect/core', 'workspace:*', 'link:../core')}`,
        ),
        IMPORTER,
      ),
    ).toStrictEqual([]);
    expect(
      checkRecipePins(internalLinks, lockText('    dependencies: {}\n'), IMPORTER),
    ).toStrictEqual([]);

    for (const [name, version] of [
      ['zod', 'workspace:*'],
      ['@better-effect/core', '^1.0.0'],
    ] as const) {
      expect(
        checkRecipePins(
          manifestText({ dependencies: { [name]: version } }),
          lockText(`    dependencies:\n${dependencyEntry(name, version)}`),
          IMPORTER,
        ),
      ).toStrictEqual([`${name} is "${version}" in dependencies; pin an exact version`]);
    }
  });

  it('[DOCI-18] [regression] acceptance DC-18: the lockfile importer comes from the caller', () => {
    const manifest = manifestText({ dependencies: { zod: '1.2.3' } });
    const lock = [
      lockText(`    dependencies:\n${dependencyEntry('zod', '1.2.3')}`),
      `  box/other:\n    dependencies:\n${dependencyEntry('zod', '^1.2.3', '1.2.3')}`,
    ].join('');
    expect(checkRecipePins(manifest, lock, IMPORTER)).toStrictEqual([]);

    expect(checkRecipePins(manifest, lock, 'box/other')).toStrictEqual([STALE_SPECIFIER_LINE]);

    expect(checkRecipePins(manifest, lock, 'box/none')).toStrictEqual([
      'zod in dependencies is missing in pnpm-lock.yaml; run pnpm install',
    ]);

    const root = mkdtempSync(path.join(tmpdir(), 'docs-ci-pins-'));
    const recipesFolder = path.join(root, IMPORTER);
    const boxLockFile = path.join(root, 'box', 'pnpm-lock.yaml');
    const localLockFile = path.join(recipesFolder, 'pnpm-lock.yaml');
    const exact = importerEntry('1.2.3');
    const stale = importerEntry('^1.2.3');
    const lines: string[] = [];
    const log = (line: string): void => {
      lines.push(line);
    };
    try {
      mkdirSync(recipesFolder, { recursive: true });
      writeFileSync(path.join(recipesFolder, 'package.json'), manifest);
      writeFileSync(path.join(root, 'pnpm-lock.yaml'), importersText({ [IMPORTER]: stale }));
      writeFileSync(boxLockFile, importersText({ other: stale, recipes: exact }));
      expect(main([IMPORTER], root, log)).toBe(0);
      expect(lines).toStrictEqual([]);

      writeFileSync(localLockFile, importersText({ '.': stale }));
      expect(main([IMPORTER], root, log)).toBe(1);
      expect(lines).toStrictEqual([`${IMPORTER}/package.json: ${STALE_SPECIFIER_LINE}`]);

      lines.splice(0);
      writeFileSync(localLockFile, importersText({ '.': exact }));
      expect(main([IMPORTER], root, log)).toBe(0);
      expect(lines).toStrictEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
