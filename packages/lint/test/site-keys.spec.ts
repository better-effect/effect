import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { MAPPING } from '../src/mapping.ts';
import { MESSAGE_KEYS } from '../src/mapping/site-keys.ts';

const OFF_MEMBER_MESSAGES: readonly string[] = [
  'migrate-cache/autoMemo',
  'migrate-cache/autoCacheGet',
  'migrate-cache/autoCacheMember',
];

const EXPECTED_MESSAGE_KEYS: readonly (readonly [string, string])[] = [
  ['migrate-cache/autoBatch', 'RequestResolver.makeBatched'],
  ['migrate-cache/autoBatchCall', 'Effect.request'],
  ['migrate-cache/autoCacheGet', 'Cache.get'],
  ['migrate-cache/autoCacheMember', 'Cache.invalidate'],
  ['migrate-cache/autoMemo', 'Cache.makeWith'],
  ['migrate-combinators/autoFlip', 'Effect.flip'],
  ['migrate-combinators/autoShield', 'Effect.uninterruptible'],
  ['migrate-concurrency/autoGate', 'Latch.make'],
  ['migrate-concurrency/autoObservable', 'SubscriptionRef.make'],
  ['migrate-error-handling/autoMapError', 'Effect.mapError'],
  ['migrate-error-handling/autoSettleBody', 'Effect.catchCause'],
  ['migrate-error-handling/fallbackExitUsage', 'Effect.exit'],
  ['migrate-gen/autoOpContext', 'Effect.gen'],
  ['migrate-imports/autoAddImport', 'Imports.add'],
  ['migrate-imports/autoRemoveSpecifier', 'Imports.remove'],
  ['migrate-pipe/autoPipe', 'Function.pipe'],
  ['migrate-pipe/manualPipeArg', 'Function.pipe'],
  ['migrate-pipe/manualPipeShape', 'Function.pipe'],
  ['migrate-run/autoPluginImport', 'Imports.add'],
  ['migrate-run/autoPluginTest', 'Effect.runPromise'],
  ['migrate-run/autoRun', 'Effect.runPromise'],
  ['migrate-run/autoRunExit', 'Effect.runPromiseExit'],
  ['migrate-run/autoRunFactoryDeps', 'Run.provide'],
  ['migrate-run/autoRunProvide', 'Run.provide'],
  ['migrate-run/autoRunSyncUnwrap', 'Effect.runSync'],
  ['migrate-run/fallbackExitUsage', 'Effect.runPromiseExit'],
  ['migrate-run/fallbackRunFork', 'Effect.runFork'],
  ['migrate-run/fallbackRunSync', 'Effect.runSync'],
  ['migrate-schema/autoAnnotate', 'Schema.annotate'],
  ['migrate-schema/autoErrorIssues', 'Schema.SchemaError'],
  ['migrate-schema/autoFilterCheckThrows', 'Checks.canThrow'],
  ['migrate-schema/autoFilterThrows', 'Checks.canThrow'],
  ['migrate-schema/autoIssueFormat', 'SchemaIssue.makeFormatterStandardSchemaV1'],
  ['migrate-schema/autoIssueFormatter', 'SchemaIssue.makeFormatterStandardSchemaV1'],
  ['migrate-schema/autoIssueRead', 'SchemaIssue.makeFormatterStandardSchemaV1'],
  ['migrate-schema/autoMissingKey', 'Schema.annotateKey'],
  ['migrate-schema/autoSchemaError', 'Schema.SchemaError'],
  ['migrate-schema/autoSchemaType', 'Schema.Type'],
  ['migrate-schema/autoTaggedStruct', 'Schema.Struct'],
  ['migrate-schema/autoTaggedUnion', 'Schema.Struct'],
  ['migrate-schema/fallbackFilterAsyncOrGenerator', 'Checks.canThrow'],
  ['migrate-schema/fallbackFilterThrows', 'Checks.canThrow'],
  ['migrate-services/autoLayerEntry', 'Layer.succeed'],
  ['migrate-services/autoLayerMerge', 'Layer.mergeAll'],
  ['migrate-services/autoLayerParamType', 'Layer.succeed'],
  ['migrate-services/autoLayerReturnType', 'Layer.succeed'],
  ['migrate-services/autoLayerType', 'Layer.succeed'],
  ['migrate-services/autoManagedRuntime', 'ManagedRuntime.make'],
  ['migrate-services/autoServiceDeps', 'Context.Service'],
  ['migrate-services/autoServiceFactory', 'Layer.succeed'],
  ['migrate-services/autoServiceImport', 'Context.Service'],
  ['migrate-services/autoServiceInterface', 'Context.Service'],
  ['migrate-services/autoStaticLayerUse', 'Layer.succeed'],
  ['migrate-tagged-error/autoErrorTagRead', 'Data.TaggedError'],
  ['migrate-time/autoClockMover', 'TestClock'],
  ['migrate-time/autoDuration', 'Duration.millis'],
  ['migrate-time/autoFakeClock', 'TestClock'],
  ['migrate-time/autoFakeRandom', 'Random.next'],
  ['migrate-time/autoNow', 'Clock.currentTimeMillis'],
  ['migrate-time/autoRandom', 'Random.next'],
];

const keyOf = (id: string): string | undefined =>
  Object.entries(MESSAGE_KEYS).find(([messageKey]) => messageKey === id)?.[1];

describe('MESSAGE_KEYS (T-1272)', () => {
  it('[site-keys] every entry names a catalogue message id and a MAPPING row', () => {
    const rows = new Set(MAPPING.map((entry) => entry.key));
    const messages = new Set(
      CATALOGUE.flatMap((row) => Object.keys(row.messages).map((id) => `${row.id}/${id}`)),
    );
    const stale = Object.entries(MESSAGE_KEYS).filter(
      ([id, key]) => !id.startsWith('migrate-') || !messages.has(id) || !rows.has(key),
    );
    expect(stale).toStrictEqual([]);
  });

  for (const id of OFF_MEMBER_MESSAGES) {
    it(`[site-keys] ${id} reports off member text and has a key`, () => {
      expect(keyOf(id)).toBeDefined();
    });
  }

  it('[site-keys] the memo read maps to Cache.makeWith', () => {
    expect(keyOf('migrate-cache/autoMemo')).toBe('Cache.makeWith');
  });

  it('[site-keys] cache maintenance maps to Cache.invalidate (T-1292)', () => {
    expect(keyOf('migrate-cache/autoCacheMember')).toBe('Cache.invalidate');
  });

  for (const key of ['Cache.invalidate', 'Cache.invalidateAll']) {
    it(`[site-keys] ${key} is an auto migrate-cache row with a bundle line (T-1292)`, () => {
      const row = MAPPING.find((entry) => entry.key === key);
      expect(row?.fix).toBe('auto');
      expect(row?.rule).toBe('migrate-cache');
      expect(row?.source).toMatch(/^C08:\d+/);
    });
  }

  it('[MS-05] MESSAGE_KEYS keeps its entries and is frozen (valid)', () => {
    expect(Object.entries(MESSAGE_KEYS).toSorted(([a], [b]) => (a < b ? -1 : 1))).toStrictEqual(
      EXPECTED_MESSAGE_KEYS,
    );
    expect(Object.isFrozen(MESSAGE_KEYS)).toBe(true);
  });

  it('[site-keys] an unknown message id has no key', () => {
    expect(keyOf('migrate-cache/notAMessage')).toBeUndefined();
  });
});
