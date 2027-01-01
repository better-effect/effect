import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import { mirrorsTag } from '../lint-api/mirrors-tag.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import {
  CHECK_TIMEOUT_MS,
  EMPTY_TAG,
  INDEX_FILE,
  PACKAGE,
  TAGGED,
  check,
  demoRoot,
  first,
  lines,
  mirrored,
  mirroredKv,
  namesOf,
  places,
  probe,
} from './support/lint-api-mirrors-tag.ts';
import { reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

const STANDARD_TARGET = '@standard-schema/spec';

describe('lint:api/mirrors-tag', () => {
  afterEach(removeFixtureRoots);

  it(
    '[MT-01] a tag with a target makes a mirrored export and no finding (valid)',
    () => {
      const root = demoRoot(TAGGED, 'export interface Kv { set(key: string): void }');
      expect(check(root, mirrorsTag)).toStrictEqual([]);
      expect(mirrored(root)).toStrictEqual([mirroredKv('.')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-02] a tag without a target is a finding that carries its binding (invalid)',
    () => {
      const root = demoRoot(EMPTY_TAG, 'export interface Kv { set(key: string): void }');
      const findings = check(root, mirrorsTag);
      const { message } = first(findings);
      expect(findings).toStrictEqual([
        {
          rule: 'mirrors-tag',
          packageName: PACKAGE,
          subpath: '.',
          exportName: 'Kv',
          file: INDEX_FILE,
          line: 2,
          name: 'Kv',
          message,
        },
      ]);
      expect(message).toContain('@mirrors <package or host>');
      expect(message).toContain('PC-107');
      const prefix = `${INDEX_FILE}:2: lint:api/mirrors-tag Kv:`;
      expect(formatFinding(first(findings)).slice(0, prefix.length)).toBe(prefix);
      expect(mirrored(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-03] a member, punctuation, a class, a following tag, a bare at sign and a lone scope name no target (invalid)',
    () => {
      const root = demoRoot(
        'export interface Message {',
        `  ${EMPTY_TAG}`,
        '  retry(): void;',
        '}',
        '/** @mirrors - */',
        'export type Alias = string;',
        EMPTY_TAG,
        'export class Pool {}',
        '/** @mirrors @deprecated use New instead */',
        'export interface Old { a(): void }',
        '/** @mirrors @ */',
        'export interface Bare { a(): void }',
        '/** @mirrors @scope */',
        'export interface Half { a(): void }',
      );
      expect(places(check(root, mirrorsTag))).toStrictEqual(
        [
          ['Message.retry', 3],
          ['Alias', 6],
          ['Pool', 8],
          ['Old', 10],
          ['Bare', 12],
          ['Half', 14],
        ].map(([name, line]) => ({ rule: 'mirrors-tag', name, line })),
      );
      expect(mirrored(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-04] a whole scoped package and a plain name are targets (valid)',
    () => {
      const root = demoRoot(
        '/** @mirrors @standard-schema/spec */ export interface Standard { readonly vendor: string }',
        '/** @mirrors Workers queue messages */ export type Message = { retry(): void };',
      );
      expect(check(root, mirrorsTag)).toStrictEqual([]);
      expect(mirrored(root).map(({ target }) => target)).toStrictEqual([
        STANDARD_TARGET,
        'Workers',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-05] a mention of the tag is no tag (valid)',
    () => {
      const root = demoRoot(
        '/** The `@mirrors` tag marks host shapes; @mirrorsX is no tag. */',
        'export interface Doc { a(): void }',
        '/** Mail \\@mirrors */',
        'export interface Other { a(): void }',
        '// @mirrors keyv',
        'export interface Line { a(): void }',
      );
      expect(check(root, mirrorsTag)).toStrictEqual([]);
      expect(mirrored(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-08] the tag reaches the export through a re-export (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': lines(
              "export type { Kv } from './kv.ts';",
              'export interface Local {',
              '  set(): void;',
              '}',
            ),
            'src/kv.ts': lines(TAGGED, 'export interface Kv {', '  set(key: string): void;', '}'),
          },
        },
      });
      const reported = probe(
        { name: 'Local.set', line: 3 },
        { name: 'Kv.set', line: 3, file: 'packages/demo/src/kv.ts' },
      );
      expect(namesOf(check(root, reported))).toStrictEqual(['Local.set']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-10] declarations we did not write are not read (exceptional)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
            'node_modules/fake-host/index.d.ts': lines(
              `${EMPTY_TAG} export interface Host { a(): void }`,
            ),
            'src/index.ts': lines(
              "export type { Host } from 'fake-host';",
              'export interface Own { b(): void }',
            ),
          },
        },
      });
      const report = reportOk(root, [mirrorsTag], SOURCES);
      expect(report.signatures.map(({ name }) => name)).toContain('Own.b');
      expect(report.findings).toStrictEqual([]);
      expect(mirrored(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-11] the repository passes, and the Standard Schema mirrors are tagged (valid)',
    () => {
      expect(check(REPO_ROOT, mirrorsTag).map(formatFinding)).toStrictEqual([]);
      const standard = mirrored(REPO_ROOT)
        .filter(({ target }) => target === STANDARD_TARGET)
        .map(({ packageName, subpath, name }) => `${packageName} ${subpath} ${name}`);
      const names = [
        'StandardIssue',
        'StandardJSONSchema',
        'StandardJSONSchemaOptions',
        'StandardPathSegment',
        'StandardResult',
        'StandardSchema',
      ];
      expect(standard.toSorted()).toStrictEqual([
        ...names.map((name) => `@better-effect/kit ./schema ${name}`),
        ...names.map((name) => `@better-effect/schema . ${name}`),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[MT-12] the rule is registered with the runner (valid)', () => {
    expect(API_RULES).toContain(mirrorsTag);
    expect(mirrorsTag.id).toBe('mirrors-tag');
  });
});
