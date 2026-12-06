import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const RSLINT_TYPES = path.resolve(PACKAGE_ROOT, '../../node_modules/@rslint/core/dist/index.d.ts');
const TYPED_IMPORT = /from '(?:\.\.\/)+kit\/typed\.ts'/;
const OXC_PREFIX = 'oxc/';
const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';
const OXLINT_TYPESCRIPT_PREFIX = 'typescript/';
const HOSTS: readonly string[] = ['eslint', 'rslint', 'oxlint'];
const ESLINT_ONLY: readonly string[] = [
  '@typescript-eslint/no-generated-empty-object-type',
  '@typescript-eslint/no-unsafe-class-instance-assignment',
  '@typescript-eslint/no-unsafe-enum-assignment',
];
const TYPED_RULE_IDS: readonly string[] = [
  'explicit-return-type',
  'forward-signal',
  'migrate-concurrency',
  'migrate-gen',
  'no-floating-op',
  'no-leaky-failure-body',
  'no-orphan-promise',
  'no-retry-if',
  'no-tag-on-data',
  'no-unmapped-failure',
];
const SORT_COMPARE = 'require-array-sort-compare';

interface Row {
  readonly id: string;
  readonly host: unknown;
  readonly internal: readonly unknown[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const toRow = (candidate: unknown): Row[] =>
  isRecord(candidate) && typeof candidate['id'] === 'string'
    ? [
        {
          id: candidate['id'],
          host: candidate['host'],
          internal: asList(candidate['internal']),
        },
      ]
    : [];

const loadSource = async (file: string): Promise<Readonly<Record<string, unknown>>> => {
  const loaded: unknown = await import(pathToFileURL(path.join(PACKAGE_ROOT, 'src', file)).href);
  return isRecord(loaded) ? loaded : {};
};

const borrowedRows = async (): Promise<readonly Row[]> => {
  const loaded = await loadSource('catalogue/borrowed.ts');
  return asList(loaded['BORROWED_ROWS']).flatMap(toRow);
};

const rslintRuleIds = (): ReadonlySet<string> => {
  const text = readFileSync(RSLINT_TYPES, 'utf8');
  const body = text.slice(text.indexOf('interface RulesRecord'));
  return new Set(
    [...body.matchAll(/^\s+"([^"]+)"\?: RuleEntry/gm)].flatMap((match) => match[1] ?? []),
  );
};

const canonical = (id: string): string =>
  id.startsWith(OXLINT_TYPESCRIPT_PREFIX)
    ? `${TYPESCRIPT_ESLINT_PREFIX}${id.slice(OXLINT_TYPESCRIPT_PREFIX.length)}`
    : id;

const supportedByRslint = (id: string, supported: ReadonlySet<string>): boolean =>
  [id, `${TYPESCRIPT_ESLINT_PREFIX}${id}`].some((candidate) => supported.has(candidate));

const ownRows = (): readonly Row[] =>
  CATALOGUE.filter((row) => row.kind !== 'borrowed' && row.status === 'built').flatMap((row) =>
    toRow({ ...row }),
  );

const catalogueBorrowed = (): readonly Row[] =>
  CATALOGUE.filter((row) => row.kind === 'borrowed').flatMap((row) => toRow({ ...row }));

const expectedThirdPartyHost = (id: string, supported: ReadonlySet<string>): string | undefined => {
  if (supportedByRslint(id, supported)) {
    return 'rslint';
  }
  if (ESLINT_ONLY.includes(canonical(id))) {
    return 'eslint';
  }
  return id.startsWith(OXC_PREFIX) ? 'oxlint' : undefined;
};

describe('[repo-hosts][DL-219] each repository lint rule runs in one tool', () => {
  it('[RH-01] every catalogue row and every borrowed row names exactly one known host', async () => {
    const rows = [...CATALOGUE.flatMap((row) => toRow({ ...row })), ...(await borrowedRows())];
    expect(rows.length).toBeGreaterThan(CATALOGUE.length);
    const wrong = rows.filter((row) => typeof row.host !== 'string' || !HOSTS.includes(row.host));
    expect(wrong.map((row) => row.id)).toEqual([]);
  });

  it('[RH-02] a third-party rule that rslint supports is hosted by rslint, the three it lacks by ESLint', async () => {
    const supported = rslintRuleIds();
    expect(supported.size).toBeGreaterThan(800);
    const rows = [...(await borrowedRows()), ...catalogueBorrowed()];
    const mismatched = rows
      .filter((row) => !row.id.startsWith(OXC_PREFIX))
      .filter((row) => expectedThirdPartyHost(row.id, supported) !== undefined)
      .filter((row) => row.host !== expectedThirdPartyHost(row.id, supported));
    expect(mismatched.map((row) => `${row.id}: ${String(row.host)}`)).toEqual([]);
    for (const id of ESLINT_ONLY) {
      const found = rows.find((row) => canonical(row.id) === id);
      expect({ id, host: found?.host }).toEqual({ id, host: 'eslint' });
    }
  });

  it('[RH-03] an oxc rule is hosted by oxlint', async () => {
    const oxc = (await borrowedRows()).filter((row) => row.id.startsWith(OXC_PREFIX));
    expect(oxc.length).toBeGreaterThan(0);
    expect(oxc.filter((row) => row.host !== 'oxlint').map((row) => row.id)).toEqual([]);
  });

  it('[RH-04] an own rule whose source imports the typed kit is hosted by ESLint, every other own rule by oxlint', () => {
    const typed = ownRows().filter((row) =>
      TYPED_IMPORT.test(readFileSync(path.join(PACKAGE_ROOT, 'src/rules', `${row.id}.ts`), 'utf8')),
    );
    expect(typed.map((row) => row.id).toSorted()).toEqual(TYPED_RULE_IDS);
    for (const row of ownRows()) {
      const expected = TYPED_RULE_IDS.includes(row.id) ? 'eslint' : 'oxlint';
      expect({ id: row.id, host: row.host }).toEqual({ id: row.id, host: expected });
    }
  });

  it('[RH-05] the type-aware sort-compare rule has no internal setting until it is turned on', async () => {
    const found = (await borrowedRows()).filter((row) => row.id.endsWith(SORT_COMPARE));
    expect(found).toHaveLength(1);
    expect(found[0]?.internal).toEqual([]);
  });

  it('[RH-06] the generated oxlint config names no third-party rule that rslint supports', async () => {
    const render = (await loadSource('repo/oxlint-config.ts'))['renderOxlintrc'];
    const text: unknown = typeof render === 'function' ? Reflect.apply(render, undefined, []) : '';
    const parsed: unknown = JSON.parse(typeof text === 'string' && text !== '' ? text : '{}');
    const config = isRecord(parsed) ? parsed : {};
    const blocks = [config, ...asList(config['overrides'])];
    const ids = blocks.flatMap((block) =>
      isRecord(block) && isRecord(block['rules']) ? Object.keys(block['rules']) : [],
    );
    expect(ids.length).toBeGreaterThan(0);
    const supported = rslintRuleIds();
    const clash = ids.filter((id) => supported.has(canonical(id)));
    expect(clash).toEqual([]);
  });

  it('[RH-07] a row with two hosts makes the generator throw with the row named', async () => {
    const build = (await loadSource('repo/rule-blocks.ts'))['buildHostBlocks'];
    expect(typeof build).toBe('function');
    const row = {
      id: 'two-hosts',
      host: ['eslint', 'rslint'],
      internal: [{ gate: 'root', level: 'error' }],
    };
    const call = (): unknown => {
      const built: unknown =
        typeof build === 'function'
          ? Reflect.apply(build, undefined, ['eslint', [], [row], 'root'])
          : undefined;
      return built;
    };
    expect(call).toThrow(/two-hosts/);
  });

  it('[RH-08] a third-party rule that rslint lacks, that is no oxc rule and not one of the three ESLint-only rules, is named as a failure', async () => {
    const supported = rslintRuleIds();
    const unexplained = (await borrowedRows())
      .filter((row) => !supportedByRslint(row.id, supported))
      .filter((row) => !ESLINT_ONLY.includes(canonical(row.id)) && !row.id.startsWith(OXC_PREFIX))
      .map((row) => row.id);
    expect(unexplained).toEqual([]);
    expect(expectedThirdPartyHost('invented/unknown-rule', supported)).toBeUndefined();
    expect(expectedThirdPartyHost('typescript/no-unsafe-enum-assignment', supported)).toBe(
      'eslint',
    );
  });
});
