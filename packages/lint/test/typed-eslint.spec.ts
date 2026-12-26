import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '../src/kit/ast.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const FIXTURE_DIR = path.join(PACKAGE_ROOT, 'test/fixtures/typed');
const ESLINT_BIN = path.join(REPO_ROOT, 'node_modules/.bin/eslint');
const PLUGIN_ENTRY = pathToFileURL(path.join(REPO_ROOT, 'packages/lint/src/lint.plugin.ts')).href;
const TSESLINT_ENTRY = pathToFileURL(
  path.join(REPO_ROOT, 'node_modules/typescript-eslint/dist/index.js'),
).href;
const RULE_PREFIX = '@better-effect/';
const CHILD_TIMEOUT_MS = 120_000;

type ObservationKind = 'report' | 'suggestion' | 'fix';

interface ObservationSpec {
  readonly kind: ObservationKind;
  readonly messageId?: string;
  readonly fragment?: string;
}

interface TypedRuleCase {
  readonly id: string;
  readonly rule: string;
  readonly observation: ObservationSpec;
  readonly source: string;
}

interface EslintMessage {
  readonly ruleID: string | undefined;
  readonly messageID: string | undefined;
  readonly suggestionMessageIDs: readonly string[];
  readonly fixText: string | undefined;
}

const lines = (...rows: readonly string[]): string => rows.join('\n');

const CASE_FILE = 'case.ts';

const CASES: readonly TypedRuleCase[] = [
  {
    id: 'TYE-01',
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
  },
  {
    id: 'TYE-02',
    rule: 'no-orphan-promise',
    observation: { kind: 'report', messageId: 'orphanPromise' },
    source: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void save(1);',
      '});',
    ),
  },
  {
    id: 'TYE-03',
    rule: 'forward-signal',
    observation: { kind: 'report', messageId: 'missingSignal' },
    source: lines(
      "import { airlock } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
      'export const get = (url: string) => io((signal) => download(url));',
    ),
  },
  {
    id: 'TYE-04',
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
  },
  {
    id: 'TYE-05',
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
  },
  {
    id: 'TYE-06',
    rule: 'no-leaky-failure-body',
    observation: { kind: 'report', messageId: 'leakyFailureBody' },
    source: lines(
      "import type { Op } from '@better-effect/core';",
      "interface DbError { readonly _tag: 'DbError'; readonly sql: string }",
      'declare const load: Op<string, DbError>;',
      'declare function opRoute(op: unknown, options: { readonly failures: unknown }): void;',
      'opRoute(load, { failures: { DbError: 500 } });',
    ),
  },
  {
    id: 'TYE-07',
    rule: 'no-tag-on-data',
    observation: { kind: 'report', messageId: 'tagOnData' },
    source: lines(
      "type Shape = { readonly _tag: 'Circle'; readonly r: number } | { readonly _tag: 'Square'; readonly s: number };",
      'export function area(shape: Shape): number {',
      "  return shape._tag === 'Circle' ? shape.r * shape.r * 3 : shape.s * shape.s;",
      '}',
    ),
  },
  {
    id: 'TYE-08',
    rule: 'explicit-return-type',
    observation: { kind: 'suggestion', messageId: 'addReturnType' },
    source: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (id: string) => op()(async () => id);',
    ),
  },
  {
    id: 'TYE-09',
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
  },
  {
    id: 'TYE-10',
    rule: 'migrate-concurrency',
    observation: { kind: 'fix', fragment: '[...set]' },
    source: lines(
      "import { Effect } from 'effect';",
      'declare const set: Set<string>;',
      'declare const f: (s: string) => Effect<void>;',
      'Effect.forEach(set, f);',
    ),
  },
];

const EFFECT_ITERABLE_SHIM = lines(
  "declare module 'effect' {",
  '  export namespace Effect {',
  '    function forEach<A, B, E, R>(',
  '      self: Iterable<A>,',
  '      f: (a: A) => Effect<B, E, R>,',
  '      options?: unknown,',
  '    ): Effect<readonly B[], E, R>;',
  '  }',
  '}',
  '',
);

function withScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-typed-eslint-'));
  try {
    for (const name of readdirSync(FIXTURE_DIR)) {
      if (name.endsWith('.d.ts') || name === 'tsconfig.json') {
        copyFileSync(path.join(FIXTURE_DIR, name), path.join(folder, name));
      }
    }
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, name), text);
    }
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function eslintMessages(
  source: string,
  rule: string,
  typed: boolean,
  folder: string,
): readonly EslintMessage[] {
  writeFileSync(path.join(folder, CASE_FILE), source);
  const name = typed ? 'eslint.typed.mjs' : 'eslint.untyped.mjs';
  const parserOptions = typed
    ? `, parserOptions: { projectService: true, tsconfigRootDir: ${JSON.stringify(folder)} }`
    : '';
  writeFileSync(
    path.join(folder, name),
    [
      `import tseslint from ${JSON.stringify(TSESLINT_ENTRY)};`,
      `import plugin from ${JSON.stringify(PLUGIN_ENTRY)};`,
      'export default [{',
      "  files: ['**/*.ts'],",
      "  plugins: { '@better-effect': plugin },",
      `  languageOptions: { parser: tseslint.parser${parserOptions} },`,
      `  rules: { '${RULE_PREFIX}${rule}': 'error' },`,
      '}];',
      '',
    ].join('\n'),
  );
  const child = spawnSync(ESLINT_BIN, ['-c', name, '--no-config-lookup', '-f', 'json', CASE_FILE], {
    cwd: folder,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.error).toBeUndefined();
  const parsed: unknown = JSON.parse(child.stdout);
  const files: readonly unknown[] = Array.isArray(parsed) ? parsed : [];
  const first: unknown = files[0];
  const messages = isRecord(first) ? first['messages'] : undefined;
  expect(Array.isArray(messages), child.stdout).toBe(true);
  return (Array.isArray(messages) ? messages : []).flatMap((message): EslintMessage[] => {
    if (!isRecord(message)) return [];
    const suggestions = message['suggestions'];
    const fix = message['fix'];
    return [
      {
        ruleID: typeof message['ruleId'] === 'string' ? message['ruleId'] : undefined,
        messageID: typeof message['messageId'] === 'string' ? message['messageId'] : undefined,
        suggestionMessageIDs: Array.isArray(suggestions)
          ? suggestions.flatMap((entry) =>
              isRecord(entry) && typeof entry['messageId'] === 'string' ? [entry['messageId']] : [],
            )
          : [],
        fixText: isRecord(fix) && typeof fix['text'] === 'string' ? fix['text'] : undefined,
      },
    ];
  });
}

function observes(
  messages: readonly EslintMessage[],
  rule: string,
  observation: ObservationSpec,
): boolean {
  const ruleID = `${RULE_PREFIX}${rule}`;
  return messages.some((message) => {
    if (message.ruleID !== ruleID) return false;
    if (observation.kind === 'report') return message.messageID === observation.messageId;
    if (observation.kind === 'suggestion') {
      return message.suggestionMessageIDs.includes(observation.messageId ?? '');
    }
    return (message.fixText ?? '').includes(observation.fragment ?? '');
  });
}

describe('typed rules in ESLint', () => {
  for (const entry of CASES) {
    it(`[${entry.id}] [regression] ${entry.rule}: ESLint reports it with types and not without`, () => {
      withScratch(
        { [CASE_FILE]: entry.source, 'iterable-shim.d.ts': EFFECT_ITERABLE_SHIM },
        (folder) => {
          expect(
            observes(
              eslintMessages(entry.source, entry.rule, true, folder),
              entry.rule,
              entry.observation,
            ),
          ).toBe(true);
          expect(
            observes(
              eslintMessages(entry.source, entry.rule, false, folder),
              entry.rule,
              entry.observation,
            ),
          ).toBe(false);
        },
      );
    });
  }
});
