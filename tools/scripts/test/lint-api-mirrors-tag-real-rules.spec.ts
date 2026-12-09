import { casing, syncTwinNaming } from '@better-effect/tools-lint-api';
import type { ApiFinding } from '@better-effect/tools-lint-api';
import { afterEach, describe, expect, it } from '@rstest/core';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import {
  CHECK_TIMEOUT_MS,
  INDEX_FILE,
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
            '../../packages/tools/lint-api/lint-api-casing-allow.json': JSON.stringify([
              {
                file: INDEX_FILE,
                name: 'OwnHttp',
                reason: 'fixture reason',
                expires: '9999-12-31',
              },
            ]),
          },
        },
      });
      const findings = check(root, casing);
      expect(findings.map(bindingOf)).toStrictEqual([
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
        'breaks platform casing: write baseURL (initialisms in capitals, except at the start of a camelCase name; PC-063)',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-19] an allow-list finding belongs to no export and is never exempt (exceptional)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              '/** @mirrors node:http */',
              'export interface HostHttp {',
              '  readonly baseUrl: string;',
              '}',
            ),
            '../../packages/tools/lint-api/lint-api-casing-allow.json': JSON.stringify([
              {
                file: INDEX_FILE,
                name: 'Gone',
                reason: 'fixture reason',
                expires: '9999-12-31',
              },
            ]),
          },
        },
      });
      expect(check(root, casing)).toStrictEqual([
        {
          rule: 'casing',
          packageName: '',
          subpath: '',
          exportName: '',
          file: 'packages/tools/lint-api/lint-api-casing-allow.json',
          line: 1,
          name: 'Gone',
          message:
            'no public name in packages/demo/src/index.ts needs this exception: remove it (DL-152)',
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});
