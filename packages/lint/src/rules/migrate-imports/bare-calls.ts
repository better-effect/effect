import { parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { MappingEntry, RuleID } from '../../mapping/entry-types.ts';

const RULES_WITHOUT_NAMED_CALL_FIX: ReadonlySet<RuleID> = new Set<RuleID>([
  'migrate-concurrency',
  'migrate-cache',
  'migrate-services',
  'migrate-logging',
  'migrate-option',
  'migrate-schema',
]);

const CALL_WITHOUT_FIX: ReadonlySet<string> = new Set([
  'Effect.gen',
  'Effect.fn',
  'Effect.fnUntraced',
  'Effect.flatMap',
  'Effect.tryPromise',
  'Effect.try',
  'Effect.callback',
  'Effect.catchCause',
  'Effect.failCause',
  'Effect.timeoutOrElse',
  'Effect.timeout',
  'Effect.fork',
  'Effect.forkChild',
  'Effect.retry',
  'Effect.repeat',
  'Effect.runSync',
  'Effect.runSyncExit',
  'Effect.runFork',
  'Effect.acquireUseRelease',
  'Effect.acquireRelease',
  'Effect.addFinalizer',
  'Cause.pretty',
  'Cause.hasInterruptsOnly',
  'Cause.squash',
  'Clock.currentTimeMillis',
  'Random.next',
  'Random.nextBoolean',
  'Random.nextInt',
  'Duration.zero',
  'Schedule.spaced',
  'Schedule.recurs',
  'Schedule.exponential',
  'Schedule.fixed',
  'Cache.make',
  'Cache.makeWith',
  'RequestResolver.makeBatched',
  'RequestResolver.batchN',
  'RequestResolver.setDelay',
  'Request.completeEffect',
  'Effect.request',
  'Latch.makeUnsafe',
  'Latch.make',
  'Latch.open',
  'Latch.openUnsafe',
  'Latch.release',
  'Latch.await',
  'Latch.close',
  'Latch.closeUnsafe',
  'Latch.isOpen',
  'Effect.makeLatch',
  'Effect.unsafeMakeLatch',
  'Semaphore.makeUnsafe',
  'Semaphore.make',
  'Semaphore.withPermits',
  'Semaphore.withPermit',
  'Effect.makeSemaphore',
  'Exit.isSuccess',
  'Exit.isFailure',
  'Data.TaggedError',
  'Data.Error',
  'Data.TaggedClass',
  'Data.Class',
  'Context.Service',
  'Context.Reference',
  'Context.GenericTag',
  'Context.Tag',
  'Logger.make',
  'Logger.layer',
  'Function.pipe',
  'Schema.annotate',
  'Schema.annotateKey',
  'Schema.isNonEmpty',
  'Schema.makeFilter',
  'SchemaIssue.makeFormatterStandardSchemaV1',
]);

function takesFunction(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined || parent['type'] === 'YieldExpression') return false;
  return parent['object'] !== node && parent['callee'] !== node && parent['superClass'] !== node;
}

export function isMigratedByCall(entry: MappingEntry, node: NodeRecord): boolean {
  if (entry.fix !== 'auto' || CALL_WITHOUT_FIX.has(entry.key)) return false;
  if (node['type'] === 'Identifier' && RULES_WITHOUT_NAMED_CALL_FIX.has(entry.rule)) return false;
  return takesFunction(node);
}
