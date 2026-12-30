import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, messagesOf, rowOf } from '../src/catalogue.ts';
import { rules } from '../src/rules/index.ts';
import { lookup } from '../src/mapping.ts';
import { MESSAGE_KEYS } from '../src/mapping/site-keys.ts';
import { presets } from '../src/presets.ts';
import {
  FAILURE_NAME_IDS,
  fixOf,
  membersOf,
  TYPE_CHECKED_TIERS,
  registeredNames,
  textsOf,
  whatOf,
} from './support/catalogue-constants.ts';
import { MESSAGE_CONTRACTS } from './support/catalogue-message-contracts.ts';

describe('catalogue H7 texts', () => {
  it('[DL-58] failure rows say name and kind, never _tag', () => {
    for (const id of FAILURE_NAME_IDS) {
      expect(textsOf(id).length, id).toBeGreaterThan(0);
      if (id === 'no-tag-on-data') continue;
      for (const text of textsOf(id)) expect(text.includes('_tag'), `${id}: ${text}`).toBe(false);
    }
    expect(whatOf('no-nonexhaustive-switch', 'nonExhaustiveSwitch')).toContain('`name`');
    expect(whatOf('no-duplicate-error-name', 'duplicateTag')).toContain('`name`');
    expect(whatOf('no-name-class-mismatch', 'tagMismatch')).toContain('`name`');
    expect(fixOf('no-empty', 'found')).toContain('`name`');
    expect(fixOf('no-catch-all-in-op', 'catchAllToFailure')).toContain('error names');
  });

  it('[T-1179] the autoAirlock fix of migrate-promise-interop writes retryOnError: false', () => {
    expect(fixOf('migrate-promise-interop', 'autoAirlock')).toContain(
      'inline `airlock({ classify, retryOnError: false })`',
    );
    expect(fixOf('migrate-promise-interop', 'autoCallback')).not.toContain(
      'retryOnError: undefined',
    );
  });

  it('[DL-49] the fix of no-instanceof-failure tells the user what to type', () => {
    expect(fixOf('no-instanceof-failure', 'instanceofFailure')).toBe("compare `e.name === 'Name'`");
  });

  it('[DL-58] rows that flag the old field still name it, next to name', () => {
    for (const [id, messageId] of [
      ['no-tag-on-data', 'tagOnData'],
      ['no-underscore-tag', 'underscoreTag'],
    ] as const) {
      expect(whatOf(id, messageId), id).toContain('_tag');
      expect(whatOf(id, messageId), id).toContain('`name`');
    }
    expect(fixOf('no-tag-on-data', 'tagOnData')).toBe('use a `kind` field for data unions');
  });

  it('[DL-58][T-1287] the migrate-tagged-error data-class fix uses kind, not the flagged _tag', () => {
    const fix = fixOf('migrate-tagged-error', 'autoTaggedClass');
    expect(fix).toContain("`readonly kind = 'T'`");
    expect(fix).not.toContain('_tag');
    expect(fix).not.toContain('as const');
  });

  it('[DL-58][T-1172] migrate-tagged-error has the tag-read message and the wire note, its other ids stay', () => {
    const row = rowOf('migrate-tagged-error');
    expect(Object.keys(row?.messages ?? {}).toSorted()).toStrictEqual([
      'autoDataClass',
      'autoDataError',
      'autoErrorTagRead',
      'autoTaggedClass',
      'autoTaggedError',
      'fallbackAnonymous',
      'fallbackDataFields',
      'fallbackSchemaError',
      'noteEquality',
      'noteErrorWire',
    ]);
    expect(row?.messages['autoErrorTagRead']).toStrictEqual({
      what: 'A failure is told apart by `name`, not by the old `_tag` field',
      fix: "Compare `e.name === 'Name'` where the old code compared `_tag`, and write `switch (e.name)` for a switch; see `#tagged-errors`",
    });
    expect(row?.messages['noteErrorWire']).toStrictEqual({
      what: 'This failure is serialised as a whole, and the new failure has `name` where the old one had `_tag`',
      fix: 'Write the encoder by hand so that it reads `name` where the old one read `_tag`; see `#tagged-errors`',
    });
    expect(row?.fix).toBe('fix');
    expect(row?.needs).toBe('syntax-subset');
  });

  it('[T-1317] migrate-cache has the hoist message, its other ids stay', () => {
    const row = rowOf('migrate-cache');
    expect(Object.keys(row?.messages ?? {}).toSorted()).toStrictEqual([
      'autoBatch',
      'autoBatchCall',
      'autoCacheGet',
      'autoCacheMember',
      'autoMemo',
      'autoMemoHoist',
      'fallbackCacheMember',
      'fallbackCacheShape',
      'fallbackRequestCall',
      'fallbackResolver',
      'fallbackTtl',
    ]);
    expect(row?.messages['autoMemoHoist']).toStrictEqual({
      what: 'A cache made inside an op is built again on every run',
      fix: 'Create it once at module level and read it in the op; if it needs a value of the op, build it in a `wire` factory by hand; see `#cache-memo`',
    });
    expect(row?.fix).toBe('fix');
  });

  it('[migrate-cli][MC-13] migrate-cli is a fix row of migrate-from-effect with two messages of one action each, a mapping row and two site keys', () => {
    const row = rowOf('migrate-cli');
    expect(row?.fix).toBe('fix');
    expect(Object.keys(row?.messages ?? {}).toSorted()).toStrictEqual([
      'autoCliTree',
      'fallbackCliTree',
    ]);
    for (const message of Object.values(row?.messages ?? {})) {
      expect(message.what.length).toBeGreaterThan(0);
      expect(message.fix.length).toBeGreaterThan(0);
    }
    expect(presets['migrate-from-effect']['@better-effect/migrate-cli']).toBe('error');
    expect(lookup('Command', 'make')).toMatchObject({
      rule: 'migrate-cli',
      fix: 'auto',
      group: 'OS-07',
      source: 'docs/conversion/C14-effect-cli-01.md',
    });
    const keys = new Map(Object.entries(MESSAGE_KEYS));
    expect(keys.get('migrate-cli/autoCliTree')).toBe('Command.make');
    expect(keys.get('migrate-cli/fallbackCliTree')).toBe('Command.make');
  });

  it('[SP-17][T-1177] migrate-schedule has the idempotent-mark message, its other ids stay', () => {
    const row = rowOf('migrate-schedule');
    expect(Object.keys(row?.messages ?? {}).toSorted()).toStrictEqual([
      'autoRepeat',
      'autoRetry',
      'autoRetryIdempotent',
      'fallbackDuration',
      'fallbackPredicate',
      'fallbackSchedule',
      'retryOnValue',
      'suggestRetryOnValue',
    ]);
    expect(row?.messages['autoRetryIdempotent']).toStrictEqual({
      what: 'A retry around a deadline needs the `idempotent` mark',
      fix: 'Add the `idempotent` mark to the call after you check that it is safe to repeat; see `#retry`',
    });
    expect(row?.messages['autoRetry']).toStrictEqual({
      what: "Effect's schedule options map to explicit `retry` options",
      fix: 'Write `times`, `delay` and `retryOnError` in the retry options; see `#retry`',
    });
    expect(row?.fix).toBe('fix');
  });

  it('[DL-50] name-your-ops shows the named form op<Spec>(name)', () => {
    const fix = fixOf('name-your-ops', 'unnamedOp');
    expect(fix).toContain("op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) =>");
    expect(fix).toContain("`traced('name', x)` only for an extra span");
    expect(whatOf('name-your-ops', 'unnamedOp')).toContain('`liveOps`');
    expect(fix).not.toContain("op('chargeCard')");
  });

  it('[DL-54] no-unsafe-transient names unsafe retries and moves deadlocks to the transaction', () => {
    const row = rowOf('no-unsafe-transient');
    expect(Object.keys(row?.messages ?? {}).toSorted()).toStrictEqual([
      'retryAll',
      'retryDeadlock',
      'retryNotTransient',
    ]);
    expect(whatOf('no-unsafe-transient', 'retryNotTransient')).toContain('`transient = false`');
    expect(whatOf('no-unsafe-transient', 'retryDeadlock')).toContain('one SQL statement');
    expect(fixOf('no-unsafe-transient', 'retryDeadlock')).toContain('whole transaction');
  });

  it('[DL-62] unwrap-at-edges says what to type inside an op and at an edge', () => {
    const fix = fixOf('unwrap-at-edges', 'unwrapInOp');
    expect(fix).toContain('`await use(sub)`');
    expect(fix).toContain('`unwrap(await run(op, deps, { signal }))`');
    expect(whatOf('unwrap-at-edges', 'unwrapInOp')).toContain('typed failure is lost');
  });

  it('[DL-58] no-underscore-tag shows the class, the comparison and the recover key', () => {
    const fix = fixOf('no-underscore-tag', 'underscoreTag');
    expect(fix).toContain("class NotFound extends NamedError('NotFound')<{ id: string }> {}");
    expect(fix).toContain("`e.name === 'NotFound'`");
    expect(fix).toContain('key `recover` by `name`');
  });

  it('[G8-EA-07][T-1139] no-unused-deps is a built row in recommended, strict and migrate-from-effect with its own messages', () => {
    const row = rowOf('no-unused-deps');
    expect(row?.status).toBe('built');
    expect(row?.kind).toBe('enforce');
    expect(row?.presets).toStrictEqual(['recommended', 'strict', 'migrate-from-effect']);
    expect(Object.keys(row?.messages ?? {})).not.toContain('found');
    for (const preset of ['recommended', 'strict', 'migrate-from-effect'] as const) {
      expect(membersOf(preset)).toContain('no-unused-deps');
    }
    expect(registeredNames).toContain('no-unused-deps');
  });

  it('[DL-123] no-renamed-api is a built row in recommended, strict and migrate-from-effect with the renamedApi message', () => {
    const row = rowOf('no-renamed-api');
    expect(row).toMatchObject({
      status: 'built',
      kind: 'enforce',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      engine: 'L1',
      presets: ['recommended', 'strict', 'migrate-from-effect'],
    });
    expect(Object.keys(row?.messages ?? {})).toStrictEqual(['renamedApi']);
    expect(row?.messages['renamedApi']?.fix).toMatch(/^Write /);
    for (const preset of ['recommended', 'strict', 'migrate-from-effect'] as const) {
      expect(membersOf(preset)).toContain('no-renamed-api');
    }
    expect(registeredNames).toContain('no-renamed-api');
  });

  it('[Q17 Q87] no-retry-if is a built type-aware row in recommended, strict, migrate-from-effect and the type-checked tiers', () => {
    const row = rowOf('no-retry-if');
    expect(row).toMatchObject({
      status: 'built',
      kind: 'enforce',
      severity: 'error',
      needs: 'types',
      fix: 'fix',
      engine: 'L2',
      presets: [
        'recommended',
        'strict',
        'migrate-from-effect',
        'recommended-type-checked',
        'strict-type-checked',
      ],
      docRow: 'lint-and-tooling-plan §3.1 #21',
      goal: 'Failures are retried through `retryOnError`, values through `retryIf` (QG-12, type-aware)',
    });
    expect(Object.keys(row?.messages ?? {})).toStrictEqual([
      'retryIfTakesError',
      'retryIfDoesNotFitRetryOnError',
      'retryOnErrorAlreadySet',
    ]);
    for (const preset of ['recommended', 'strict', 'migrate-from-effect', ...TYPE_CHECKED_TIERS]) {
      expect(membersOf(preset)).toContain('no-retry-if');
    }
    expect(registeredNames).toContain('no-retry-if');
  });

  it('[texts-only] severity, needs, fix, engine and letter of the other touched rows stay as before (exceptional)', () => {
    const before: Readonly<Record<string, readonly [string, string, string, string]>> = {
      'no-duplicate-error-name': ['error', 'syntax', 'none', 'L1+L3'],
      'no-instanceof-failure': ['error', 'syntax-subset', 'fix', 'L1'],
      'no-name-class-mismatch': ['error', 'syntax', 'suggestion', 'L1'],
      'no-tag-on-data': ['warn', 'types', 'none', 'L2'],
      'no-unfiltered-retry': ['warn', 'syntax', 'none', 'L1'],
      'no-catch-all-in-op': ['error', 'syntax-subset', 'suggestion', 'L1'],
      'name-your-ops': ['error', 'syntax', 'suggestion', 'L1'],
      'no-unsafe-transient': ['error', 'syntax-subset', 'none', 'L1'],
      'unwrap-at-edges': ['error', 'syntax-subset', 'suggestion', 'L1'],
      'no-underscore-tag': ['error', 'syntax', 'fix', 'L1'],
    };
    for (const [id, [severity, needs, fix, engine]] of Object.entries(before)) {
      const row = rowOf(id);
      expect([row?.severity, row?.needs, row?.fix, row?.engine], id).toStrictEqual([
        severity,
        needs,
        fix,
        engine,
      ]);
    }
  });

  it('[NX-09] no-nonexhaustive-switch is an error row of needs syntax, fix fix, engine L1', () => {
    const row = rowOf('no-nonexhaustive-switch');
    expect([row?.severity, row?.needs, row?.fix, row?.engine]).toStrictEqual([
      'error',
      'syntax',
      'fix',
      'L1',
    ]);
  });
});

describe('catalogue message contracts', () => {
  it('[catalogue] every listed row has exactly the message ids and texts of its feature contract', () => {
    const ids = Object.keys(MESSAGE_CONTRACTS);
    expect(ids.length).toBeGreaterThanOrEqual(46);
    for (const id of ids) {
      const found = rowOf(id);
      expect(found, id).toBeDefined();
      const expected = MESSAGE_CONTRACTS[id] ?? {};
      expect(Object.keys(found?.messages ?? {}).toSorted(), id).toStrictEqual(
        Object.keys(expected).toSorted(),
      );
      for (const [messageId, [what, fix]] of Object.entries(expected)) {
        expect(found?.messages[messageId], `${id}.${messageId}`).toStrictEqual({
          what,
          fix,
        });
      }
    }
  });

  it('[catalogue] no enforce row keeps the placeholder message id found (exceptional)', () => {
    const enforce = CATALOGUE.filter((row) => row.kind === 'enforce');
    expect(enforce.length).toBeGreaterThan(0);
    for (const row of enforce) expect(Object.keys(row.messages), row.id).not.toContain('found');
  });

  it('[catalogue] writes data placeholders as {{name}} and every placeholder has a closing brace pair (invalid forms)', () => {
    for (const row of CATALOGUE) {
      for (const message of Object.values(row.messages)) {
        for (const text of [message.what, message.fix]) {
          expect(text.replaceAll(/\{\{\w+\}\}/g, '').includes('{{'), row.id).toBe(false);
        }
      }
    }
    expect(messagesOf('no-platform-duplicate')['platformDuplicate']).toBe(
      '`{{name}}` from `{{module}}` duplicates a function the platform already has. Fix: use `{{platform}}`',
    );
  });
});

describe('no-comments row', () => {
  it('[NC-16] is one built enforce row with the six message ids of the DL-216 rule, in the rules record', () => {
    const found = rowOf('no-comments');
    expect(found?.kind).toBe('enforce');
    expect(Object.keys(found?.messages ?? {})).toStrictEqual([
      'comment',
      'workaroundTarget',
      'directiveReason',
      'docNotPublic',
      'docShape',
      'mirrorsShape',
    ]);
    expect(CATALOGUE.filter((row) => row.id === 'no-comments')).toHaveLength(1);
    expect(Object.keys(rules)).toContain('no-comments');
  });
});

describe('see-link-resolves row', () => {
  it('[SL-19] is one built enforce row with the two message ids, in the rules record', () => {
    const found = rowOf('see-link-resolves');
    expect(found?.kind).toBe('enforce');
    expect(found?.status).toBe('built');
    expect(Object.keys(found?.messages ?? {})).toStrictEqual(['seeLinkMalformed', 'seeLinkDead']);
    expect(CATALOGUE.filter((row) => row.id === 'see-link-resolves')).toHaveLength(1);
    expect(Object.keys(rules)).toContain('see-link-resolves');
  });
});

describe('no-untyped-failure row', () => {
  it('[NUF-24] is one built enforce row on the eslint host with one message id, in the rules record', () => {
    const found = rowOf('no-untyped-failure');
    expect(found?.kind).toBe('enforce');
    expect(found?.status).toBe('built');
    expect(found?.host).toStrictEqual(['eslint']);
    expect(Object.keys(found?.messages ?? {})).toStrictEqual(['untypedFailure']);
    expect(CATALOGUE.filter((row) => row.id === 'no-untyped-failure')).toHaveLength(1);
    expect(Object.keys(rules)).toContain('no-untyped-failure');
  });
});

describe('no-wildcard-module-syntax row', () => {
  it('[NWM-22] is one built enforce row on the oxlint host with two message ids, in the rules record and the three presets', () => {
    const found = rowOf('no-wildcard-module-syntax');
    expect(found?.kind).toBe('enforce');
    expect(found?.status).toBe('built');
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(Object.keys(found?.messages ?? {})).toStrictEqual([
      'wildcardImport',
      'wildcardReExport',
    ]);
    expect(CATALOGUE.filter((row) => row.id === 'no-wildcard-module-syntax')).toHaveLength(1);
    expect(Object.keys(rules)).toContain('no-wildcard-module-syntax');
    expect(presets.recommended['@better-effect/no-wildcard-module-syntax']).toBe('error');
    expect(presets.strict['@better-effect/no-wildcard-module-syntax']).toBe('error');
    expect(presets['migrate-from-effect']['@better-effect/no-wildcard-module-syntax']).toBe(
      'error',
    );
    expect(
      presets['recommended-type-checked']['@better-effect/no-wildcard-module-syntax'],
    ).toBeUndefined();
    expect(
      presets['strict-type-checked']['@better-effect/no-wildcard-module-syntax'],
    ).toBeUndefined();
  });
});
