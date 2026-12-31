import { describe, expect, it } from '@rstest/core';
import { MAPPING, MODULE_FATES } from '../src/mapping.ts';
import { EFFECT_ROWS } from '../src/mapping/entries-effect.ts';
import { entryOf } from './support/mapping-fixtures.ts';

const STALE_TOKENS: readonly RegExp[] = [
  /\.ok\b/,
  /_tag/,
  /adapter/i,
  /Q-C08-03/,
  /\bkeyed\(/,
  /\bleaseMap\b/,
];

function staleTokens(text: string): readonly string[] {
  return STALE_TOKENS.filter((token) => token.test(text)).map((token) => token.source);
}

describe('mapping H7 content', () => {
  it('[h7-content] no stale token in any replacement text', () => {
    const offenders = [
      ...MAPPING.filter((entry) => staleTokens(entry.replacement).length > 0).map(
        (entry) => entry.key,
      ),
      ...MODULE_FATES.filter((fate) => staleTokens(fate.target).length > 0).map(
        (fate) => fate.module,
      ),
    ];
    expect(offenders).toStrictEqual([]);
  });

  it('[h7-content] the stale-token check flags stale text and accepts current text', () => {
    expect(staleTokens('if (!r.ok) return')).toHaveLength(1);
    expect(staleTokens('warn(e._tag)')).toHaveLength(1);
    expect(staleTokens('waitUntil in adapters')).toHaveLength(1);
    expect(staleTokens('Q-C08-03: open')).toHaveLength(1);
    expect(staleTokens('`keyed((key) => open(key))`')).toHaveLength(1);
    expect(staleTokens('`leaseMap(open)`')).toHaveLength(1);
    expect(staleTokens('a keyed lookup')).toStrictEqual([]);
    expect(staleTokens('')).toStrictEqual([]);
    expect(staleTokens("if (r.kind === 'ok') return")).toStrictEqual([]);
  });

  it('[h7-content] LayerMap, RcMap and ScopedCache become resourceMap from the wire package (DL-241)', () => {
    for (const module of ['LayerMap', 'RcMap', 'ScopedCache']) {
      const fate = MODULE_FATES.find((candidate) => candidate.module === module);
      expect(fate, module).toBeDefined();
      expect(fate?.target, module).toContain('`@better-effect/wire` `resourceMap(');
    }
    const scoped = MODULE_FATES.find((candidate) => candidate.module === 'ScopedCache');
    expect(scoped?.target).not.toMatch(/lease/i);
  });

  it('[h7-content] raceFirst and raceAllFirst are decided by DL-59', () => {
    for (const member of ['raceFirst', 'raceAllFirst']) {
      const entry = entryOf('Effect', member);
      expect(entry.target, member).toBe('@better-effect/core');
      expect(entry.replacement, member).toContain('race([a, b, c])');
      expect(entry.replacement, member).toContain('Promise.race');
      expect(entry.replacement, member).toMatch(/`race` \(first success\) is `any`/);
      expect(entry.decisions, member).toContain('DL-59');
    }
    for (const member of ['race', 'raceAll']) {
      expect(entryOf('Effect', member).decisions, member).toContain('DL-59');
    }
  });

  it('[h7-content] result checks read the kind', () => {
    const keys = [
      ['Effect', 'isSuccess'],
      ['Effect', 'isFailure'],
      ['Effect', 'fromResult'],
      ['Effect', 'partition'],
      ['Effect', 'validate'],
      ['Exit', 'isSuccess'],
      ['Exit', 'isFailure'],
    ] as const;
    for (const [module, member] of keys) {
      expect(entryOf(module, member).replacement, `${module}.${member}`).toMatch(
        /kind (===|!==) 'ok'/,
      );
    }
  });

  it('[h7-content] error discriminants read name', () => {
    const members = [
      'catchReason',
      'catchReasons',
      'unwrapReason',
      'tapError',
      'tapErrorTag',
      'TagsWithReason',
    ];
    for (const member of members) {
      expect(entryOf('Effect', member).replacement, member).toMatch(/\bname\b/);
    }
    expect(MODULE_FATES.find((fate) => fate.module === 'Filter')?.target).toContain('`x.name`');
    expect(MODULE_FATES.find((fate) => fate.module === 'Result')?.target).toContain(
      "`if (r.kind === 'ok')`",
    );
  });

  it('[h7-content] sequential zips and airlock without retry', () => {
    expect(entryOf('Effect', 'zip').replacement).toContain('concurrency: 1');
    expect(entryOf('Effect', 'zipWith').replacement).toContain('concurrency: 1');
    const tryPromise = entryOf('Effect', 'tryPromise');
    expect(tryPromise.replacement).toContain('retryOnError: false');
    expect(tryPromise.replacement).toContain('DL-54');
  });

  it('[T-1179] every promise lifter that becomes an inline airlock shows retryOnError: false', () => {
    for (const member of ['tryPromise', 'try', 'promise', 'callback']) {
      expect(entryOf('Effect', member).replacement, member).toContain('retryOnError: false');
    }
  });

  it('[T-4321] the two request rows show a loader that returns one Result for each key', () => {
    const rows = EFFECT_ROWS.filter(
      ({ member }) => member === 'request' || member === 'requestUnsafe',
    ).map(({ member, replacement }) => [member, replacement]);
    const loader =
      '`const loadUser = batch(async (ids: readonly string[]) => (await fetchUsers(ids)).map(ok)); await use(loadUser(id))` from `@better-effect/cache`';
    expect(rows).toStrictEqual([
      ['request', loader],
      ['requestUnsafe', loader],
    ]);
  });

  it('[V-16] memo texts name inFlight, not shareInFlight', () => {
    const offenders = [
      ...MAPPING.filter((entry) => entry.replacement.includes('shareInFlight')).map(
        (entry) => entry.key,
      ),
      ...MODULE_FATES.filter((fate) => fate.target.includes('shareInFlight')).map(
        (fate) => fate.module,
      ),
    ];
    expect(offenders).toStrictEqual([]);
    expect(entryOf('Effect', 'cachedWithTTL').replacement).toContain("inFlight: 'share'");
    expect(MODULE_FATES.find((fate) => fate.module === 'Cache')?.target).toContain('inFlight');
  });

  it('[h7-content] entry points and detached work live in recipes', () => {
    const runtime = MODULE_FATES.find((fate) => fate.module === 'Runtime');
    expect(runtime?.target).toContain('process-main recipe');
    expect(runtime?.target).toContain('airlocks/main.ts');
    const forkDetach = entryOf('Effect', 'forkDetach');
    expect(forkDetach.replacement).toContain('`waitUntil(op)`');
    expect(forkDetach.replacement).toContain('`run` a `waitUntil` sink');
    expect(forkDetach.replacement).not.toContain('Q-C08-04');
    expect(forkDetach.target).toBe('@better-effect/core');
  });
});
