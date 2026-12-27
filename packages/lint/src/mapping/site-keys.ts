import type { RuleID } from './entry-types.ts';

/**
 * The mapping entry that each migration rule message belongs to.
 * @see https://better-effect.dev/api/lint/MESSAGE_KEYS
 */
export const MESSAGE_KEYS: Readonly<Record<`${RuleID}/${string}`, string>> = Object.freeze({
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
  'migrate-services/fallbackExitUsage': 'ManagedRuntime.runPromiseExit',
  'migrate-services/fallbackRuntimeMember': 'ManagedRuntime.make',
  'migrate-time/autoFakeClock': 'TestClock',
  'migrate-time/autoClockMover': 'TestClock',
  'migrate-time/autoNow': 'Clock.currentTimeMillis',
  'migrate-time/autoDuration': 'Duration.millis',
  'migrate-combinators/autoFlip': 'Effect.flip',
  'migrate-combinators/autoShield': 'Effect.uninterruptible',
  'migrate-cache/autoMemo': 'Cache.makeWith',
  'migrate-cache/autoCacheGet': 'Cache.get',
  'migrate-cache/autoCacheMember': 'Cache.invalidate',
  'migrate-schema/autoAnnotate': 'Schema.annotate',
  'migrate-schema/autoMissingKey': 'Schema.annotateKey',
  'migrate-schema/autoSchemaType': 'Schema.Type',
  'migrate-schema/autoErrorIssues': 'Schema.SchemaError',
  'migrate-schema/autoIssueRead': 'SchemaIssue.makeFormatterStandardSchemaV1',
  'migrate-schema/autoIssueFormat': 'SchemaIssue.makeFormatterStandardSchemaV1',
  'migrate-schema/autoIssueFormatter': 'SchemaIssue.makeFormatterStandardSchemaV1',
  'migrate-schema/autoSchemaError': 'Schema.SchemaError',
  'migrate-schema/autoTaggedStruct': 'Schema.Struct',
  'migrate-schema/autoTaggedUnion': 'Schema.Struct',
  'migrate-schema/autoFilterThrows': 'Checks.canThrow',
  'migrate-schema/autoFilterCheckThrows': 'Checks.canThrow',
  'migrate-schema/fallbackFilterThrows': 'Checks.canThrow',
});

/**
 * The messages whose entry in `MESSAGE_KEYS` wins over the mapping entry of the call that they report.
 * @see https://better-effect.dev/api/lint/MESSAGE_KEY_WINS
 */
export const MESSAGE_KEY_WINS: ReadonlySet<string> = new Set([
  'migrate-run/autoRunProvide',
  'migrate-run/autoRunFactoryDeps',
  'migrate-schema/autoFilterThrows',
  'migrate-schema/autoFilterCheckThrows',
  'migrate-schema/fallbackFilterThrows',
]);
