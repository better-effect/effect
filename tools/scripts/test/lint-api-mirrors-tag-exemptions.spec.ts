import {
  formatFinding,
  mirrorsTag,
  publicEntries,
  readPublicApi,
} from '@better-effect/tools-lint-api';
import type { ApiFinding } from '@better-effect/tools-lint-api';
import { afterEach, describe, expect, it } from '@rstest/core';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';
import { containing } from './support/lint-api-spec-helpers.ts';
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
import type { ProbeEntry } from './support/lint-api-mirrors-tag.ts';

const OTHER_PACKAGE = '@better-effect/other';

const kvAndPlain = (tag: string): string =>
  demoRoot(
    tag,
    'export interface Kv {',
    '  set(key: string): void;',
    '}',
    'export interface Plain {',
    '  set(key: string): void;',
    '}',
  );

const KV_PROBE = probe(
  { name: 'Kv', line: 2 },
  { name: 'Kv.set', line: 3 },
  { name: 'Plain.set', line: 6 },
);

const ofRule = (findings: readonly ApiFinding[], rule: string): readonly ApiFinding[] =>
  findings.filter((finding) => finding.rule === rule);

interface EntryRow {
  readonly title: string;
  readonly extra: readonly string[];
  readonly neighbours: Readonly<Record<string, string>>;
  readonly reported: readonly ProbeEntry[];
  readonly left: readonly Pick<ApiFinding, 'packageName' | 'name' | 'subpath'>[];
  readonly entries: readonly string[];
}

const ENTRY_ROWS: readonly EntryRow[] = [
  {
    title: 'different types under one name',
    extra: ['export interface Kv {', '  get(): string;', '}'],
    neighbours: {},
    reported: [
      { name: 'Kv.set', line: 3 },
      { name: 'Kv.get', line: 2, file: 'packages/demo/src/extra.ts', subpath: './extra' },
    ],
    left: [{ packageName: PACKAGE, name: 'Kv.get', subpath: './extra' }],
    entries: ['.'],
  },
  {
    title: 'one type at two entries',
    extra: ["export type { Kv } from './index.ts';"],
    neighbours: {},
    reported: [
      { name: 'Kv.set', line: 3 },
      { name: 'Kv.set', line: 3, subpath: './extra' },
    ],
    left: [],
    entries: ['.', './extra'],
  },
  {
    title: 'one name and entry in two packages',
    extra: ['export type Extra = string;'],
    neighbours: { other: lines('export interface Kv {', '  set(key: string): void;', '}') },
    reported: [
      { name: 'Kv.set', line: 3 },
      { name: 'Kv.set', line: 2, file: 'packages/other/src/index.ts', packageName: OTHER_PACKAGE },
    ],
    left: [{ packageName: OTHER_PACKAGE, name: 'Kv.set', subpath: '.' }],
    entries: ['.'],
  },
];

describe('lint:api/mirrors-tag', () => {
  afterEach(removeFixtureRoots);

  it(
    '[MT-06] only the findings of the tagged type are dropped (valid and invalid)',
    () => {
      expect(namesOf(check(kvAndPlain(TAGGED), KV_PROBE))).toEqual(['Plain.set']);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each([EMPTY_TAG, '/** @mirrors @deprecated use New instead */', '/** @mirrors @ */'])(
    '[MT-07] a tag without a whole target exempts nothing (invalid): %s',
    (tag) => {
      const findings = check(kvAndPlain(tag), KV_PROBE, mirrorsTag);
      expect(namesOf(ofRule(findings, 'probe'))).toEqual(['Kv', 'Kv.set', 'Plain.set']);
      expect(namesOf(ofRule(findings, 'mirrors-tag'))).toEqual(['Kv']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-09] the findings of mirrors-tag itself are never dropped (exceptional)',
    () => {
      const root = demoRoot(
        TAGGED,
        'export interface Kv {',
        `  ${EMPTY_TAG}`,
        '  set(key: string): void;',
        '}',
      );
      const findings = check(root, mirrorsTag, probe({ name: 'Kv.set', line: 4 }));
      expect(places(findings)).toEqual([{ rule: 'mirrors-tag', name: 'Kv.set', line: 4 }]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-13] a member that a probe prints in a shared place follows the export, not the place (valid and invalid)',
    () => {
      const root = demoRoot(
        'interface HostShape {',
        '  readSync(): void;',
        '}',
        '/** @mirrors node:fs */',
        'export type Foreign = HostShape;',
        'export type Own = HostShape;',
        EMPTY_TAG,
        'export type Broken = HostShape;',
      );
      const reported = probe(
        { name: 'Foreign.readSync', line: 2 },
        { name: 'Own.readSync', line: 2 },
        { name: 'Broken.readSync', line: 2 },
      );
      const findings = check(root, mirrorsTag, reported);
      expect(namesOf(ofRule(findings, 'probe')).toSorted()).toEqual([
        'Broken.readSync',
        'Own.readSync',
      ]);
      expect(places(ofRule(findings, 'mirrors-tag'))).toEqual([
        { rule: 'mirrors-tag', name: 'Broken', line: 8 },
      ]);
      expect(mirrored(root)).toEqual([
        {
          packageName: PACKAGE,
          subpath: '.',
          name: 'Foreign',
          target: 'node:fs',
          file: INDEX_FILE,
          line: 5,
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[MT-14] a tagged and an untagged declaration on one line are told apart (valid and invalid)',
    () => {
      const root = demoRoot(
        `${TAGGED} export interface Kv { set(): void } export interface Mine { set(): void }`,
      );
      const reported = probe({ name: 'Kv.set', line: 1 }, { name: 'Mine.set', line: 1 });
      expect(namesOf(check(root, reported))).toEqual(['Mine.set']);
    },
    CHECK_TIMEOUT_MS,
  );

  for (const { title, extra, neighbours, reported, left, entries } of ENTRY_ROWS) {
    it(
      `[MT-15] each entry of each package gets its own result (invalid and valid): ${title}`,
      () => {
        const root = createFixtureRoot({
          demo: {
            files: {
              'src/index.ts': lines(
                TAGGED,
                'export interface Kv {',
                '  set(key: string): void;',
                '}',
              ),
              'src/extra.ts': lines(...extra),
            },
            exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
          },
          ...neighbours,
        });
        const findings = check(root, mirrorsTag, probe(...reported));
        expect(ofRule(findings, 'mirrors-tag')).toEqual([]);
        const kept = ofRule(findings, 'probe').map(({ packageName, name, subpath }) => ({
          packageName,
          name,
          subpath,
        }));
        expect(kept).toEqual(left);
        expect(mirrored(root)).toEqual(entries.map(mirroredKv));
      },
      CHECK_TIMEOUT_MS,
    );
  }

  it(
    '[MT-16] the export name is read from the compiler and never split out of the display name (valid and invalid)',
    () => {
      const root = demoRoot(
        TAGGED,
        'export interface Kv {',
        '  set(key: string): void;',
        '}',
        'interface Local {',
        '  get(): string;',
        '}',
        'export type { Local as "Kv.extra" };',
      );
      const { signatures } = readPublicApi(root, publicEntries(root), SOURCES);
      expect(signatures).toEqual(
        containing([
          expect.objectContaining({ name: 'Kv.set', exportName: 'Kv', subpath: '.' }),
          expect.objectContaining({ name: 'Kv.extra.get', exportName: 'Kv.extra', subpath: '.' }),
        ]),
      );
      expect(mirrored(root)).toEqual([mirroredKv('.')]);
      const reported = probe(
        { name: 'Kv.set', exportName: 'Kv', line: 3 },
        { name: 'Kv.extra.get', exportName: 'Kv.extra', line: 6 },
      );
      const findings = check(root, reported);
      expect(namesOf(findings)).toEqual(['Kv.extra.get']);
      const prefix = `${INDEX_FILE}:6: lint:api/probe Kv.extra.get:`;
      expect(formatFinding(first(findings)).slice(0, prefix.length)).toBe(prefix);
    },
    CHECK_TIMEOUT_MS,
  );
});
