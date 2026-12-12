import type { RuleId } from '../mapping.ts';

/**
 * Mapping key of a report whose source location names no mapped member (the report sits on a class name, a type
 * annotation or a clock layer, not on `Module.member`). Keyed by `<rule>/<messageId>`; a rule message whose site key
 * can be read from the source text needs no entry here. Every value is the key of a MAPPING row.
 */
export const MESSAGE_KEYS: Readonly<Record<`${RuleId}/${string}`, string>> = Object.freeze({
  'migrate-imports/autoAddImport': 'Imports.add',
  'migrate-imports/autoRemoveSpecifier': 'Imports.remove',
  'migrate-gen/autoOpContext': 'Effect.gen',
  'migrate-error-handling/autoMapError': 'Effect.mapError',
  'migrate-error-handling/autoSettleBody': 'Effect.catchCause',
  'migrate-error-handling/fallbackExitUsage': 'Effect.exit',
  'migrate-tagged-error/autoErrorTagRead': 'Data.TaggedError',
  'migrate-pipe/autoPipe': 'Function.pipe',
  'migrate-pipe/manualPipeArg': 'Function.pipe',
  'migrate-pipe/manualPipeShape': 'Function.pipe',
  'migrate-run/autoRun': 'Effect.runPromise',
  'migrate-run/autoRunExit': 'Effect.runPromiseExit',
  'migrate-run/autoRunProvide': 'Run.provide',
  'migrate-run/autoRunFactoryDeps': 'Run.provide',
  'migrate-run/fallbackExitUsage': 'Effect.runPromiseExit',
  'migrate-run/autoRunSyncUnwrap': 'Effect.runSync',
  'migrate-run/fallbackRunSync': 'Effect.runSync',
  'migrate-run/fallbackRunFork': 'Effect.runFork',
  'migrate-services/autoServiceInterface': 'Context.Service',
  'migrate-services/autoServiceDeps': 'Context.Service',
  'migrate-services/autoServiceImport': 'Context.Service',
  'migrate-services/autoStaticLayerUse': 'Layer.succeed',
  'migrate-services/autoServiceFactory': 'Layer.succeed',
  'migrate-services/autoLayerEntry': 'Layer.succeed',
  'migrate-services/autoLayerMerge': 'Layer.mergeAll',
  'migrate-services/autoLayerType': 'Layer.succeed',
  'migrate-services/autoLayerReturnType': 'Layer.succeed',
  'migrate-services/autoLayerParamType': 'Layer.succeed',
  'migrate-services/autoManagedRuntime': 'ManagedRuntime.make',
  'migrate-time/autoFakeClock': 'TestClock',
  'migrate-time/autoClockMover': 'TestClock',
  'migrate-time/autoNow': 'Clock.currentTimeMillis',
  'migrate-time/autoDuration': 'Duration.millis',
  'migrate-combinators/autoFlip': 'Effect.flip',
  'migrate-cache/autoMemo': 'Cache.makeWith',
  'migrate-cache/autoCacheGet': 'Cache.get',
  'migrate-cache/autoCacheMember': 'Cache.invalidate',
  // T-1505 migrate-schema (one separate block)
  'migrate-schema/autoAnnotate': 'Schema.annotate',
  'migrate-schema/autoMissingKey': 'Schema.annotateKey',
  'migrate-schema/autoSchemaType': 'Schema.Type',
  'migrate-schema/autoErrorIssues': 'Schema.SchemaError',
  'migrate-schema/autoIssueRead': 'SchemaIssue.makeFormatterStandardSchemaV1',
  'migrate-schema/autoIssueFormat': 'SchemaIssue.makeFormatterStandardSchemaV1',
  'migrate-schema/autoIssueFormatter': 'SchemaIssue.makeFormatterStandardSchemaV1',
  'migrate-schema/autoSchemaError': 'Schema.SchemaError',
  'migrate-schema/autoFilterThrows': 'Checks.canThrow',
  'migrate-schema/autoFilterCheckThrows': 'Checks.canThrow',
  'migrate-schema/fallbackFilterThrows': 'Checks.canThrow',
  // end of the T-1505 block
});

/**
 * Message ids whose key is read from MESSAGE_KEYS even where the report sits on `Module.member` text that names another
 * mapped row. A data-first `Effect.provide(op, deps)` rewritten by `migrate-run` reports on text that names the manual
 * `Effect.provide` row of the import rule, which would file the applied rewrite as a fallback (T-1415). Keyed by
 * `<rule>/<messageId>`; every entry is also a key of {@link MESSAGE_KEYS}.
 */
export const MESSAGE_KEY_WINS: ReadonlySet<string> = new Set([
  'migrate-run/autoRunProvide',
  'migrate-run/autoRunFactoryDeps',
  'migrate-schema/autoFilterThrows',
  'migrate-schema/autoFilterCheckThrows',
  'migrate-schema/fallbackFilterThrows',
]);
