import { describe, expect, it } from '@rstest/core';
import { ownersOf, parseEntries, parseRules } from '../behaviour-owners.ts';
import type { LedgerEntry, OwnerPackage, OwnerRules, OwnerTopic } from '../behaviour-owners.ts';

const RECIPE_PATTERN = '[Rr]ecipe|airlocks/|R-\\d\\d';

function entryOf(
  id: string,
  beTarget: string,
  family: string,
  upstream: string,
  kind: string,
): LedgerEntry {
  return { id, kind, beTarget, upstream, family };
}

function specEntry(id: string, beTarget: string, family: string, upstream: string): LedgerEntry {
  return entryOf(id, beTarget, family, upstream, 'spec');
}

function openEntry(id: string, beTarget: string, family: string, upstream: string): LedgerEntry {
  return entryOf(id, beTarget, family, upstream, 'open');
}

function packageOf(fallback: number, topics?: readonly OwnerTopic[]): OwnerPackage {
  return topics === undefined ? { default: fallback } : { default: fallback, topics };
}

function rulesOf(packages: OwnerRules['packages'], families: OwnerRules['families']): OwnerRules {
  return { aliases: {}, recipePattern: RECIPE_PATTERN, families, packages };
}

describe('behaviour-owners', () => {
  it('[BO-01] every spec and open row is in exactly one list and the lists add up to the row count', () => {
    const rows = [
      specEntry('B-cache-demo-01', '@better-effect/cache: the cache op', 'Cache', ''),
      openEntry('B-core-list-02', '@better-effect/core: all and race', 'Core', ''),
      specEntry('B-recipes-sql-03', 'recipe R-01: SQL rows', 'Recipes', ''),
    ];
    const result = ownersOf(
      rows,
      rulesOf(
        {
          cache: packageOf(538),
          core: packageOf(537),
          recipes: packageOf(578),
        },
        {},
      ),
    );
    expect(result).toStrictEqual({
      ok: true,
      lists: {
        538: ['B-cache-demo-01'],
        537: ['B-core-list-02'],
        578: ['B-recipes-sql-03'],
      },
    });
  });

  it('[BO-02] na rows are in no list', () => {
    const rows = [
      specEntry('B-cache-demo-01', '@better-effect/cache: the cache op', 'Cache', ''),
      entryOf('B-cache-na-02', '@better-effect/cache: not built', 'Cache', '', 'na'),
    ];
    const result = ownersOf(rows, rulesOf({ cache: packageOf(538) }, {}));
    expect(result).toStrictEqual({ ok: true, lists: { 538: ['B-cache-demo-01'] } });
  });

  it('[BO-03] a package in beTarget decides the owner', () => {
    const rows = [
      specEntry('B-schedule-retry-01', '@better-effect/schedule: retryAfter', 'Schedule', ''),
    ];
    const result = ownersOf(rows, rulesOf({ schedule: packageOf(547) }, {}));
    expect(result).toStrictEqual({ ok: true, lists: { 547: ['B-schedule-retry-01'] } });
  });

  it('[BO-04] with two packages the first in the text decides', () => {
    const rows = [
      specEntry(
        'B-core-first-01',
        '@better-effect/core and @better-effect/cache: one row',
        'Core',
        '',
      ),
    ];
    const result = ownersOf(rows, rulesOf({ cache: packageOf(538), core: packageOf(537) }, {}));
    expect(result).toStrictEqual({ ok: true, lists: { 537: ['B-core-first-01'] } });
  });

  it('[BO-05] a recipe text with no package is a recipe row', () => {
    const rows = [specEntry('B-recipes-sql-01', 'recipe R-01: SQL rows', 'Recipes', '')];
    const result = ownersOf(rows, rulesOf({ recipes: packageOf(578) }, {}));
    expect(result).toStrictEqual({ ok: true, lists: { 578: ['B-recipes-sql-01'] } });
  });

  it('[BO-06] a package beats a recipe text', () => {
    const rows = [
      specEntry('B-core-airlock-01', '@better-effect/core recipe airlocks/x.ts', 'Core', ''),
    ];
    const result = ownersOf(rows, rulesOf({ core: packageOf(537) }, {}));
    expect(result).toStrictEqual({ ok: true, lists: { 537: ['B-core-airlock-01'] } });
  });

  it('[BO-07] a row with no package takes the package of its family', () => {
    const rows = [
      specEntry('B-cache-pkg-01', '@better-effect/cache: the cache op', 'Cache', ''),
      specEntry('B-cache-plain-02', 'a row that names no package', 'Cache', ''),
    ];
    const result = ownersOf(rows, rulesOf({ cache: packageOf(538) }, {}));
    expect(result).toStrictEqual({
      ok: true,
      lists: { 538: ['B-cache-pkg-01', 'B-cache-plain-02'] },
    });
  });

  it('[BO-08] a family with no package row is decided by the families table', () => {
    const rows = [
      specEntry('B-variant-row-01', 'a row that names no package', 'VariantSchema', ''),
    ];
    const result = ownersOf(rows, rulesOf({ schema: packageOf(550) }, { VariantSchema: 'schema' }));
    expect(result).toStrictEqual({ ok: true, lists: { 550: ['B-variant-row-01'] } });
  });

  it('[BO-09] invalid: a row with no package and no family entry is a problem that names the id', () => {
    const rows = [specEntry('B-orphan-row-01', 'a row that names no package', 'Unknown', '')];
    const result = ownersOf(rows, rulesOf({ cache: packageOf(538) }, {}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems).toHaveLength(1);
      const [problem] = result.problems;
      expect(problem).toContain('B-orphan-row-01');
    }
  });

  it('[BO-10] a null, n/a or - beTarget takes the family rules', () => {
    const rows = [
      specEntry('B-record-empty-01', '', 'Record', ''),
      specEntry('B-record-na-02', 'n/a', 'Record', ''),
      specEntry('B-record-dash-03', '-', 'Record', ''),
    ];
    const result = ownersOf(rows, rulesOf({ core: packageOf(537) }, { Record: 'core' }));
    expect(result).toStrictEqual({
      ok: true,
      lists: {
        537: ['B-record-empty-01', 'B-record-na-02', 'B-record-dash-03'],
      },
    });
  });

  it('[BO-11] invalid: an unknown package is a problem that names the id and the package', () => {
    const rows = [specEntry('B-nosuch-pkg-01', '@better-effect/nosuch: a row', 'Known', '')];
    const result = ownersOf(rows, rulesOf({ cache: packageOf(538) }, {}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems).toHaveLength(1);
      const [problem] = result.problems;
      expect(problem).toContain('B-nosuch-pkg-01');
      expect(problem).toContain('nosuch');
    }
  });

  it('[BO-12] the first matching topic decides', () => {
    const rows = [
      specEntry('B-core-topic-01', '@better-effect/core scope and race concurrently', 'Core', ''),
    ];
    const result = ownersOf(
      rows,
      rulesOf(
        {
          core: packageOf(537, [
            { owner: 543, pattern: 'scope|dispos' },
            { owner: 542, pattern: 'race|concurrent' },
          ]),
        },
        {},
      ),
    );
    expect(result).toStrictEqual({ ok: true, lists: { 543: ['B-core-topic-01'] } });
  });

  it('[BO-13] the default owner is used when no topic matches', () => {
    const rows = [specEntry('B-core-plain-01', '@better-effect/core nothing special', 'Core', '')];
    const result = ownersOf(
      rows,
      rulesOf(
        {
          core: packageOf(537, [
            { owner: 543, pattern: 'scope|dispos' },
            { owner: 542, pattern: 'race|concurrent' },
          ]),
        },
        {},
      ),
    );
    expect(result).toStrictEqual({ ok: true, lists: { 537: ['B-core-plain-01'] } });
  });

  it('[BO-14] a pattern matches the upstream text too', () => {
    const rows = [
      specEntry('B-core-fiber-01', '@better-effect/core plain words', 'Core', 'Fiber#interrupt'),
    ];
    const result = ownersOf(
      rows,
      rulesOf({ core: packageOf(537, [{ owner: 543, pattern: 'Fiber' }]) }, {}),
    );
    expect(result).toStrictEqual({ ok: true, lists: { 543: ['B-core-fiber-01'] } });
  });

  it('[BO-15] exceptional: text that is not JSON gives a message', () => {
    const result = parseRules('not json');
    expect(typeof result).toBe('string');
  });

  it('[BO-16] invalid: an owner that is not a positive integer names the field', () => {
    const text = JSON.stringify({
      aliases: {},
      recipePattern: RECIPE_PATTERN,
      families: {},
      packages: { core: { default: 0 } },
    });
    const result = parseRules(text);
    expect(typeof result).toBe('string');
    if (typeof result === 'string') {
      expect(result).toContain('default');
    }
  });

  it('[BO-17] invalid: a pattern that is not a regular expression, or a family with an unknown package, names the field', () => {
    const badPattern = JSON.stringify({
      aliases: {},
      recipePattern: RECIPE_PATTERN,
      families: {},
      packages: { core: { default: 537, topics: [{ owner: 543, pattern: '(' }] } },
    });
    const patternResult = parseRules(badPattern);
    expect(typeof patternResult).toBe('string');
    if (typeof patternResult === 'string') {
      expect(patternResult).toContain('pattern');
    }
    const badFamily = JSON.stringify({
      aliases: {},
      recipePattern: RECIPE_PATTERN,
      families: { Foo: 'nosuch' },
      packages: { core: { default: 537 } },
    });
    const familyResult = parseRules(badFamily);
    expect(typeof familyResult).toBe('string');
    if (typeof familyResult === 'string') {
      expect(familyResult).toContain('families');
    }
  });

  it('[BO-22] all problems are collected, not only the first', () => {
    const rows = [
      specEntry('B-nosuch-pkg-01', '@better-effect/nosuch: a row', 'Known', ''),
      specEntry('B-orphan-row-02', 'a row that names no package', 'Unknown', ''),
    ];
    const result = ownersOf(rows, rulesOf({ cache: packageOf(538) }, {}));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems).toHaveLength(2);
      const joined = result.problems.join('\n');
      expect(joined).toContain('B-nosuch-pkg-01');
      expect(joined).toContain('B-orphan-row-02');
    }
  });

  it('[BO-23] a row line that is not JSON names file and line', () => {
    const text = '{"id":"B-core-a-01","kind":"spec"}\nnot json\n';
    expect(() => parseEntries(text, 'ledger.jsonl')).toThrow(/ledger\.jsonl.*2/);
  });
});
