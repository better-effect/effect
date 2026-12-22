import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkRecipePins, main } from '../docs-ci-pins.ts';

const manifestText = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ name: '@better-effect/recipes', private: true, ...fields });

const lockText = (entries: string): string =>
  `lockfileVersion: '9.0'\nimporters:\n  packages/recipes:\n${entries}`;

const dependencyEntry = (name: string, specifier: string, version = specifier): string =>
  `      ${name}:\n        specifier: ${specifier}\n        version: ${version}\n`;

describe('docs CI recipe dependency pins', () => {
  it('[DOCI-03] acceptance DC-03: exact pins match both lockfile fields and ranges or stale lock data name the package and kind', () => {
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
    expect(checkRecipePins(manifest, lock)).toStrictEqual([]);

    for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
      const withPin = (specifier: string) => manifestText({ [kind]: { zod: specifier } });
      const withLock = (specifier: string, version = specifier) =>
        lockText(`    ${kind}:\n${dependencyEntry('zod', specifier, version)}`);

      for (const specifier of ['^1.2.3', '~1.2.3', '>=1', 'latest', 'catalog:stable']) {
        const rangedPin = checkRecipePins(withPin(specifier), withLock(specifier)).join('\n');
        expect(rangedPin).toContain('zod');
        expect(rangedPin).toContain(kind);
      }

      const staleSpecifier = checkRecipePins(withPin('1.2.3'), withLock('^1.2.3', '1.2.3')).join(
        '\n',
      );
      expect(staleSpecifier).toContain('zod');
      expect(staleSpecifier).toContain(kind);

      const staleVersion = checkRecipePins(withPin('1.2.3'), withLock('1.2.3', '1.2.4')).join('\n');
      expect(staleVersion).toContain('zod');
      expect(staleVersion).toContain(kind);
    }

    const missingEntry = checkRecipePins(
      manifestText({ dependencies: { zod: '1.2.3' } }),
      lockText('    dependencies: {}\n'),
    );
    expect(missingEntry.join('\n')).toContain('zod');
  });

  it('[DOCI-04] acceptance DC-04: an empty recipe manifest passes without a lockfile dependency entry', () => {
    expect(
      checkRecipePins(manifestText({}), 'lockfileVersion: 9.0\nimporters: {}\n'),
    ).toStrictEqual([]);
  });

  it('[DOCI-05] acceptance DC-05: invalid manifest text gives a problem without throwing and main returns its status', () => {
    expect(() => checkRecipePins('{', 'lockfileVersion: 9.0\nimporters: {}\n')).not.toThrow();
    expect(checkRecipePins('{', 'lockfileVersion: 9.0\nimporters: {}\n').length).toBeGreaterThan(0);

    const root = mkdtempSync(path.join(tmpdir(), 'docs-ci-pins-'));
    try {
      writeFileSync(
        path.join(root, 'package.json'),
        manifestText({ dependencies: { zod: '1.2.3' } }),
      );
      writeFileSync(
        path.join(root, 'pnpm-lock.yaml'),
        lockText(`    dependencies:\n${dependencyEntry('zod', '^1.2.3', '1.2.3')}`),
      );
      expect(main([], root)).toBe(1);

      writeFileSync(path.join(root, 'package.json'), manifestText({}));
      writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\nimporters: {}\n');
      expect(main([], root)).toBe(0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('[DOCI-14] acceptance DC-14: required and optional peer dependencies follow exact pin and lockfile rules', () => {
    const requiredPeer = manifestText({ peerDependencies: { zod: '4.1.0' } });
    expect(
      checkRecipePins(
        requiredPeer,
        lockText(`    dependencies:\n${dependencyEntry('zod', '4.1.0')}`),
      ),
    ).toStrictEqual([]);

    const staleRequiredPeerSpecifier = checkRecipePins(
      requiredPeer,
      lockText(`    dependencies:\n${dependencyEntry('zod', '^4.1.0', '4.1.0')}`),
    ).join('\n');
    expect(staleRequiredPeerSpecifier).toContain('zod');
    expect(staleRequiredPeerSpecifier).toContain('peerDependencies');

    const staleRequiredPeerVersion = checkRecipePins(
      requiredPeer,
      lockText(`    dependencies:\n${dependencyEntry('zod', '4.1.0', '4.1.1')}`),
    ).join('\n');
    expect(staleRequiredPeerVersion).toContain('zod');
    expect(staleRequiredPeerVersion).toContain('peerDependencies');

    for (const [manifest, lock] of [
      [manifestText({ peerDependencies: { zod: '4.1.0' } }), lockText('    dependencies: {}\n')],
      [
        manifestText({
          peerDependencies: { zod: '^4.1.0' },
          peerDependenciesMeta: { zod: { optional: true } },
        }),
        lockText('    dependencies: {}\n'),
      ],
    ] as const) {
      const problems = checkRecipePins(manifest, lock).join('\n');
      expect(problems).toContain('zod');
      expect(problems).toContain('peerDependencies');
    }

    const rangedRequiredPeer = checkRecipePins(
      manifestText({ peerDependencies: { zod: '^4.1.0' } }),
      lockText(`    dependencies:\n${dependencyEntry('zod', '^4.1.0', '4.1.0')}`),
    ).join('\n');
    expect(rangedRequiredPeer).toContain('zod');
    expect(rangedRequiredPeer).toContain('peerDependencies');
    expect(rangedRequiredPeer).not.toContain('missing');

    const optionalPeer = manifestText({
      peerDependencies: { zod: '4.1.0' },
      peerDependenciesMeta: { zod: { optional: true } },
    });
    expect(checkRecipePins(optionalPeer, lockText('    dependencies: {}\n'))).toStrictEqual([]);
  });

  it('[DOCI-15] acceptance DC-15: internal workspace links skip lock comparison while external links and ranged internal packages fail', () => {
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
      ),
    ).toStrictEqual([]);
    expect(checkRecipePins(internalLinks, lockText('    dependencies: {}\n'))).toStrictEqual([]);

    for (const [name, version] of [
      ['zod', 'workspace:*'],
      ['@better-effect/core', '^1.0.0'],
    ] as const) {
      const problems = checkRecipePins(
        manifestText({ dependencies: { [name]: version } }),
        lockText(`    dependencies:\n${dependencyEntry(name, version)}`),
      ).join('\n');
      expect(problems).toContain(name);
      expect(problems).toContain('dependencies');
    }
  });
});
