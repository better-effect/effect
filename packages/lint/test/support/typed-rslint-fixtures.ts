export type ProgramState = 'absent' | 'present';
export type Observation = 'silent' | 'reports';
export type ObservationKind = 'report' | 'suggestion' | 'fix';

export interface ObservationSpec {
  readonly kind: ObservationKind;
  readonly messageId?: string;
  readonly fragment?: string;
}

export interface TypedRuleCase {
  readonly rule: string;
  readonly observation: ObservationSpec;
  readonly source: string;
  readonly program: ProgramState;
  readonly rslint: Observation;
}

export const lines = (...rows: readonly string[]): string => rows.join('\n');
export const CASES: readonly TypedRuleCase[] = [
  {
    rule: 'no-floating-op',
    observation: { kind: 'report', messageId: 'floatingOp' },
    source: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare function verify(id: string): Op<void, never, {}>;',
      'export const main = op()(async () => {',
      "  verify('a');",
      '});',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'no-orphan-promise',
    observation: { kind: 'report', messageId: 'orphanPromise' },
    source: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void save(1);',
      '});',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'forward-signal',
    observation: { kind: 'report', messageId: 'missingSignal' },
    source: lines(
      "import { airlock } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
      'export const get = (url: string) => io((signal) => download(url));',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'no-retry-if',
    observation: { kind: 'report', messageId: 'retryIfTakesError' },
    source: lines(
      "import { retry } from '@better-effect/schedule';",
      "import type { Op } from '@better-effect/core';",
      'interface Page { readonly title: string }',
      "class HttpError extends Error { readonly name = 'HttpError' as const; readonly status = 500 }",
      "class RateLimitError extends Error { readonly name = 'RateLimitError' as const }",
      'declare const load: Op<Page, HttpError | RateLimitError>;',
      'export const safe = retry(load, { times: 3, retryIf: (outcome: HttpError | RateLimitError) => true });',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'no-unmapped-failure',
    observation: { kind: 'report', messageId: 'widenedFailures' },
    source: lines(
      "import type { Op } from '@better-effect/core';",
      "interface NotFound { readonly _tag: 'NotFound' }",
      "interface Forbidden { readonly _tag: 'Forbidden' }",
      'declare const getUser: Op<string, NotFound | Forbidden>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'declare const widened: Record<string, number>;',
      'opRoute(getUser, { failures: widened });',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'no-leaky-failure-body',
    observation: { kind: 'report', messageId: 'leakyFailureBody' },
    source: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const load: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(load, { failures: { DbError: 500 } });',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'no-tag-on-data',
    observation: { kind: 'report', messageId: 'tagOnData' },
    source: lines(
      "type Shape = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };",
      'export function area(shape: Shape): number {',
      "  return shape._tag === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;",
      '}',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'explicit-return-type',
    observation: { kind: 'suggestion', messageId: 'addReturnType' },
    source: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (id: string) => op()(async () => id);',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'migrate-gen',
    observation: { kind: 'suggestion', messageId: 'inlineSpec' },
    source: lines(
      "import { Effect } from 'effect';",
      'class Rejected {}',
      'class DiscoveryFailed {}',
      'declare const x: number;',
      'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
      'Effect.gen(function* () { return yield* verify(x); });',
    ),
    program: 'absent',
    rslint: 'silent',
  },
  {
    rule: 'migrate-concurrency',
    observation: { kind: 'fix', fragment: '[...set]' },
    source: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(set, f);',
    ),
    program: 'absent',
    rslint: 'silent',
  },
];
