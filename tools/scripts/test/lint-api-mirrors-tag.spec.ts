import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  API_RULES,
  checkRepository,
  formatFinding,
  publicEntries,
  readPublicApi,
} from '../lint-api.ts';
import type { ApiFinding, ApiRule } from '../lint-api.ts';
import { casing } from '../lint-api/casing.ts';
import { mirroredDeclarations, mirrorsTag } from '../lint-api/mirrors-tag.ts';
import type { MirroredDeclaration } from '../lint-api/mirrors-tag.ts';
import { syncTwinNaming } from '../lint-api/sync-twin-naming.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const PACKAGE = '@better-effect/demo';
const INDEX_FILE = 'packages/demo/src/index.ts';
const OTHER_PACKAGE = '@better-effect/other';
const TAGGED = '/** @mirrors keyv */';
const EMPTY_TAG = '/** @mirrors */';
const STANDARD_TARGET = '@standard-schema/spec';

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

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

const mirrored = (root: string): readonly MirroredDeclaration[] =>
  mirroredDeclarations(readPublicApi(root, publicEntries(root), SOURCES));

const check = (root: string, ...rules: readonly ApiRule[]): readonly ApiFinding[] =>
  checkRepository(root, rules, SOURCES).findings;

interface ProbeEntry {
  readonly name: string;
  readonly line: number;
  readonly file?: string;
  readonly packageName?: string;
  readonly subpath?: string;
  readonly exportName?: string;
}

function ownerOf(name: string): string {
  const dot = name.indexOf('.');
  return dot === -1 ? name : name.slice(0, dot);
}

function probeFinding(entry: ProbeEntry): ApiFinding {
  const { name, line, file = INDEX_FILE, subpath = '.', exportName = ownerOf(name) } = entry;
  const { packageName = PACKAGE } = entry;
  const message = 'reported by the probe';
  return { rule: 'probe', packageName, subpath, exportName, file, line, name, message };
}

const probe = (...entries: readonly ProbeEntry[]): ApiRule => ({
  id: 'probe',
  check: () => entries.map(probeFinding),
});

const KV_PROBE = probe(
  { name: 'Kv', line: 2 },
  { name: 'Kv.set', line: 3 },
  { name: 'Plain.set', line: 6 },
);

const namesOf = (findings: readonly ApiFinding[]): readonly string[] =>
  findings.map(({ name }) => name);

const ofRule = (findings: readonly ApiFinding[], rule: string): readonly ApiFinding[] =>
  findings.filter((finding) => finding.rule === rule);

const places = (findings: readonly ApiFinding[]) =>
  findings.map(({ rule, name, line }) => ({ rule, name, line }));

function first(findings: readonly ApiFinding[]): ApiFinding {
  const [found] = findings;
  return found ?? unreachable('there is no finding');
}

const mirroredKv = (subpath: string): MirroredDeclaration => ({
  packageName: PACKAGE,
  subpath,
  name: 'Kv',
  target: 'keyv',
  file: INDEX_FILE,
  line: 2,
});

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
    '[MT-06] only the findings of the tagged type are dropped (valid and invalid)',
    () => {
      expect(namesOf(check(kvAndPlain(TAGGED), KV_PROBE))).toStrictEqual(['Plain.set']);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each([EMPTY_TAG, '/** @mirrors @deprecated use New instead */', '/** @mirrors @ */'])(
    '[MT-07] a tag without a whole target exempts nothing (invalid): %s',
    (tag) => {
      const findings = check(kvAndPlain(tag), KV_PROBE, mirrorsTag);
      expect(namesOf(ofRule(findings, 'probe'))).toStrictEqual(['Kv', 'Kv.set', 'Plain.set']);
      expect(namesOf(ofRule(findings, 'mirrors-tag'))).toStrictEqual(['Kv']);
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
      expect(places(findings)).toStrictEqual([{ rule: 'mirrors-tag', name: 'Kv.set', line: 4 }]);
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
      const report = checkRepository(root, [mirrorsTag], SOURCES);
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
        .map(({ name }) => name);
      expect(standard.toSorted()).toStrictEqual([
        'StandardIssue',
        'StandardJSONSchema',
        'StandardJSONSchemaOptions',
        'StandardPathSegment',
        'StandardResult',
        'StandardSchema',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[MT-12] the rule is registered with the runner (valid)', () => {
    expect(API_RULES).toContain(mirrorsTag);
    expect(mirrorsTag.id).toBe('mirrors-tag');
  });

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
      expect(namesOf(ofRule(findings, 'probe')).toSorted()).toStrictEqual([
        'Broken.readSync',
        'Own.readSync',
      ]);
      expect(places(ofRule(findings, 'mirrors-tag'))).toStrictEqual([
        { rule: 'mirrors-tag', name: 'Broken', line: 8 },
      ]);
      expect(mirrored(root)).toStrictEqual([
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
      expect(namesOf(check(root, reported))).toStrictEqual(['Mine.set']);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(ENTRY_ROWS)(
    '[MT-15] each entry of each package gets its own result (invalid and valid): $title',
    ({ extra, neighbours, reported, left, entries }) => {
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
      expect(ofRule(findings, 'mirrors-tag')).toStrictEqual([]);
      const kept = ofRule(findings, 'probe').map(({ packageName, name, subpath }) => ({
        packageName,
        name,
        subpath,
      }));
      expect(kept).toStrictEqual(left);
      expect(mirrored(root)).toStrictEqual(entries.map(mirroredKv));
    },
    CHECK_TIMEOUT_MS,
  );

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
      expect(signatures).toStrictEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Kv.set', exportName: 'Kv', subpath: '.' }),
          expect.objectContaining({ name: 'Kv.extra.get', exportName: 'Kv.extra', subpath: '.' }),
        ]),
      );
      expect(mirrored(root)).toStrictEqual([mirroredKv('.')]);
      const reported = probe(
        { name: 'Kv.set', exportName: 'Kv', line: 3 },
        { name: 'Kv.extra.get', exportName: 'Kv.extra', line: 6 },
      );
      const findings = check(root, reported);
      expect(namesOf(findings)).toStrictEqual(['Kv.extra.get']);
      const prefix = `${INDEX_FILE}:6: lint:api/probe Kv.extra.get:`;
      expect(formatFinding(first(findings)).slice(0, prefix.length)).toBe(prefix);
    },
    CHECK_TIMEOUT_MS,
  );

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
            '../../tools/scripts/lint-api-casing-allow.json': JSON.stringify([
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
            '../../tools/scripts/lint-api-casing-allow.json': JSON.stringify([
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
          file: 'tools/scripts/lint-api-casing-allow.json',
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
