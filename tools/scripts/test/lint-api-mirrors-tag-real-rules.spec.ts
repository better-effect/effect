import { afterEach, describe, expect, it } from '@rstest/core';
import type { ApiFinding } from '../lint-api-types.ts';
import { casing } from '../lint-api/casing.ts';
import { syncTwinNaming } from '../lint-api/sync-twin-naming.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import {
  CHECK_TIMEOUT_MS,
  PACKAGE,
  check,
  demoRoot,
  lines,
} from './support/lint-api-mirrors-tag.ts';

describe('lint:api/mirrors-tag', () => {
  afterEach(removeFixtureRoots);

  const bindingOf = ({ rule, name, line, packageName, subpath, exportName }: ApiFinding) => ({
    rule,
    name,
    line,
    packageName,
    subpath,
    exportName,
  });

  it(
    '[MT-17] a real sync-twin-naming finding copies its binding, and the tagged twin is exempt (valid and invalid)',
    () => {
      const root = demoRoot(
        '/** @mirrors node:fs */',
        'export interface HostFs {',
        '  readSync(): void;',
        '}',
        'export interface OwnFs {',
        '  readSync(): void;',
        '}',
      );
      const findings = check(root, syncTwinNaming);
      expect(findings.map(bindingOf)).toStrictEqual([
        {
          rule: 'sync-twin-naming',
          name: 'OwnFs.readSync',
          line: 6,
          packageName: PACKAGE,
          subpath: '.',
          exportName: 'OwnFs',
        },
      ]);
      expect(findings.map(({ message }) => message)).toStrictEqual([
        'ends in "Sync": a twin that returns at once is named with the try prefix (tryRead), and there is no blocking twin (PC-031)',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-18] a real casing finding copies its binding, and the tagged twin is exempt (valid and invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              '/** @mirrors node:http */',
              'export interface HostHttp {',
              '  readonly baseUrl: string;',
              '}',
              'export interface OwnHttp {',
              '  readonly baseUrl: string;',
              '}',
            ),
          },
        },
      });
      const findings = check(root, casing);
      expect(findings.map(bindingOf)).toStrictEqual([
        {
          rule: 'casing',
          name: 'OwnHttp',
          line: 5,
          packageName: PACKAGE,
          subpath: '.',
          exportName: 'OwnHttp',
        },
        {
          rule: 'casing',
          name: 'OwnHttp.baseUrl',
          line: 6,
          packageName: PACKAGE,
          subpath: '.',
          exportName: 'OwnHttp',
        },
      ]);
      expect(findings.map(({ message }) => message)).toStrictEqual([
        'breaks platform casing: write OwnHTTP (initialisms in capitals, except at the start of a camelCase name; PC-063)',
        'breaks platform casing: write baseURL (initialisms in capitals, except at the start of a camelCase name; PC-063)',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  const kvRoot = (shape: string, own: string, extra: string): string =>
    createFixtureRoot({
      demo: {
        files: {
          'src/shape.ts': lines(shape),
          'src/index.ts': lines("import type { HostShape } from './shape.ts';", own),
          'src/extra.ts': lines("import type { HostShape } from './shape.ts';", extra),
        },
        exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
      },
    });

  const kvSites = (root: string) =>
    check(root, syncTwinNaming).map(({ name, file, line, subpath, exportName }) => ({
      name,
      file,
      line,
      subpath,
      exportName,
    }));

  const SHAPE = 'export interface HostShape { readSync(): void }';
  const OWN = 'export type Kv = HostShape;';
  const TAGGED_OWN = `/** @mirrors node:fs */ ${OWN}`;
  const siteAt = (name: string, subpath: string) => ({
    name,
    file: 'packages/demo/src/shape.ts',
    line: 1,
    subpath,
    exportName: 'Kv',
  });

  it(
    '[MT-19] [regression] an untagged entry keeps its finding when a tagged entry shares the member (invalid)',
    () => {
      const root = kvRoot(SHAPE, TAGGED_OWN, OWN);
      expect(kvSites(root)).toStrictEqual([siteAt('Kv.readSync', './extra')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-20] two untagged entries that share the member give one finding at the first entry (invalid)',
    () => {
      const root = kvRoot(SHAPE, OWN, OWN);
      expect(kvSites(root)).toStrictEqual([siteAt('Kv.readSync', '.')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-21] [regression] two tagged entries that share the member stay exempt (valid)',
    () => {
      const root = kvRoot(SHAPE, TAGGED_OWN, TAGGED_OWN);
      expect(kvSites(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-22] [regression] an entry whose type argument makes the member wait is found behind one that passes (invalid)',
    () => {
      const root = kvRoot(
        'export interface HostShape<T> { tryRead(): T }',
        'export type Kv = HostShape<boolean>;',
        'export type Kv = HostShape<Promise<boolean>>;',
      );
      expect(kvSites(root)).toStrictEqual([siteAt('Kv.tryRead', './extra')]);
    },
    CHECK_TIMEOUT_MS,
  );
});
