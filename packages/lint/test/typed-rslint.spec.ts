import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { messagesOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const FIXTURE_DIR = path.join(PACKAGE_ROOT, 'test/fixtures/typed');
const RSLINT_BIN = path.join(REPO_ROOT, 'node_modules/.bin/rslint');
const ESLINT_BIN = path.join(REPO_ROOT, 'node_modules/.bin/eslint');
const COMPAT_ENTRY = pathToFileURL(
  path.join(REPO_ROOT, 'node_modules/@oxlint/plugins/index.js'),
).href;
const PLUGIN_ENTRY = pathToFileURL(path.join(REPO_ROOT, 'packages/lint/src/lint.plugin.ts')).href;
const TSESLINT_ENTRY = pathToFileURL(
  path.join(REPO_ROOT, 'node_modules/typescript-eslint/dist/index.js'),
).href;
const RULE_PREFIX = '@better-effect/';
const PROBE_RULE = 'probe/program';
const CONTROL_RULE = `${RULE_PREFIX}no-comments`;
const CHILD_TIMEOUT_MS = 120_000;

type ProgramState = 'absent' | 'present';
type Observation = 'silent' | 'reports';
type ObservationKind = 'report' | 'suggestion' | 'fix';

interface ObservationSpec {
  readonly kind: ObservationKind;
  readonly messageId?: string;
  readonly fragment?: string;
}

interface TypedRuleCase {
  readonly rule: string;
  readonly observation: ObservationSpec;
  readonly source: string;
  readonly program: ProgramState;
  readonly rslint: Observation;
}

interface ChildRun {
  readonly error: Error | undefined;
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface EslintMessage {
  readonly ruleId: string | undefined;
  readonly messageId: string | undefined;
  readonly suggestionMessageIds: readonly string[];
  readonly fixText: string | undefined;
}

interface Diagnostic {
  readonly filePath: string;
  readonly ruleName: string;
  readonly message: string;
  readonly fixText?: string;
  readonly suggestionMessageIds: readonly string[];
}

const lines = (...rows: readonly string[]): string => rows.join('\n');

const CASE_FILE = 'case.ts';
const CONTROL_FILE = 'control.ts';
const GOOD_FILE = 'good.ts';
const CONTROL_SOURCE = lines('// a control comment', 'export const control = 1;');
const GOOD_SOURCE = 'export const good = 2;';

const CASES: readonly TypedRuleCase[] = [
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

const RSLINT_CONFIG = lines(
  `import { eslintCompatPlugin } from '${COMPAT_ENTRY}';`,
  `import plugin from '${PLUGIN_ENTRY}';`,
  '',
  'const probe = eslintCompatPlugin({',
  "  meta: { name: 'probe' },",
  '  rules: {',
  '    program: {',
  "      meta: { schema: [], messages: { present: 'program present', absent: 'program absent' } },",
  '      create(context) {',
  '        const program = context.sourceCode?.parserServices?.program;',
  "        const present = typeof program?.getTypeChecker === 'function';",
  "        return { Program(node) { context.report({ node, messageId: present ? 'present' : 'absent' }); } };",
  '      },',
  '    },',
  '  },',
  '});',
  '',
  'export default [',
  '  {',
  "    files: ['**/*.ts'],",
  "    plugins: { '@better-effect': plugin, probe },",
  "    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: '__TS_CONFIG_ROOT__' } },",
  '    rules: {',
  "      '__RULE_ID__': 'error',",
  `      '${CONTROL_RULE}': 'error',`,
  `      '${PROBE_RULE}': 'error',`,
  '    },',
  '  },',
  '];',
  '',
);

function withScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-typed-rslint-'));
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
        ruleId: typeof message['ruleId'] === 'string' ? message['ruleId'] : undefined,
        messageId: typeof message['messageId'] === 'string' ? message['messageId'] : undefined,
        suggestionMessageIds: Array.isArray(suggestions)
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
  const ruleId = `${RULE_PREFIX}${rule}`;
  return messages.some((message) => {
    if (message.ruleId !== ruleId) return false;
    if (observation.kind === 'report') return message.messageId === observation.messageId;
    if (observation.kind === 'suggestion') {
      return message.suggestionMessageIds.includes(observation.messageId ?? '');
    }
    return (message.fixText ?? '').includes(observation.fragment ?? '');
  });
}

function rslintRun(folder: string, rule: string): readonly Diagnostic[] {
  const config = RSLINT_CONFIG.replace('__TS_CONFIG_ROOT__', folder).replace(
    '__RULE_ID__',
    `${RULE_PREFIX}${rule}`,
  );
  writeFileSync(path.join(folder, 'rslint.config.mjs'), config);
  const run = (): ChildRun => {
    const result = spawnSync(
      RSLINT_BIN,
      ['--format', 'jsonline', CASE_FILE, GOOD_FILE, CONTROL_FILE],
      { cwd: folder, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS },
    );
    return {
      error: result.error,
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };
  let child = run();
  for (let attempt = 0; attempt < 2 && child.error !== undefined; attempt += 1) {
    child = run();
  }
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr).toBe(1);
  return child.stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): unknown => JSON.parse(line))
    .flatMap((entry): Diagnostic[] => {
      if (
        !isRecord(entry) ||
        typeof entry['filePath'] !== 'string' ||
        typeof entry['ruleName'] !== 'string' ||
        typeof entry['message'] !== 'string'
      ) {
        return [];
      }
      const fix = entry['fix'];
      const suggestions = entry['suggestions'];
      return [
        {
          filePath: entry['filePath'],
          ruleName: entry['ruleName'],
          message: entry['message'],
          ...(isRecord(fix) && typeof fix['text'] === 'string' ? { fixText: fix['text'] } : {}),
          suggestionMessageIds: Array.isArray(suggestions)
            ? suggestions.flatMap((suggestion) =>
                isRecord(suggestion) && typeof suggestion['messageId'] === 'string'
                  ? [suggestion['messageId']]
                  : [],
              )
            : [],
        },
      ];
    });
}

function rslintObservation(diagnostics: readonly Diagnostic[], entry: TypedRuleCase): Observation {
  const ruleId = `${RULE_PREFIX}${entry.rule}`;
  const onCase = diagnostics.filter(
    (diagnostic) => diagnostic.filePath === CASE_FILE && diagnostic.ruleName === ruleId,
  );
  if (entry.observation.kind === 'suggestion') {
    return onCase.some((diagnostic) =>
      diagnostic.suggestionMessageIds.includes(entry.observation.messageId ?? ''),
    )
      ? 'reports'
      : 'silent';
  }
  if (entry.observation.kind === 'fix') {
    return onCase.some((diagnostic) =>
      (diagnostic.fixText ?? '').includes(entry.observation.fragment ?? ''),
    )
      ? 'reports'
      : 'silent';
  }
  const expected = messagesOf(entry.rule)[entry.observation.messageId ?? ''];
  return onCase.some((diagnostic) => diagnostic.message === expected) ? 'reports' : 'silent';
}

describe('DL-299 rslint typed-services probe', () => {
  for (const entry of CASES) {
    it(`[DL-299] [regression] ${entry.rule}: rslint supplies ${entry.program} program and the typed observation is ${entry.rslint}`, () => {
      withScratch(
        {
          [CASE_FILE]: entry.source,
          [GOOD_FILE]: GOOD_SOURCE,
          [CONTROL_FILE]: CONTROL_SOURCE,
          'iterable-shim.d.ts': EFFECT_ITERABLE_SHIM,
        },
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

          const diagnostics = rslintRun(folder, entry.rule);
          const probes = diagnostics.filter(
            (diagnostic) => diagnostic.ruleName === PROBE_RULE && diagnostic.filePath === CASE_FILE,
          );
          expect(probes).toHaveLength(1);
          expect(probes[0]?.message).toBe(`program ${entry.program}`);

          const controls = diagnostics.filter(
            (diagnostic) =>
              diagnostic.ruleName === CONTROL_RULE && diagnostic.filePath === CONTROL_FILE,
          );
          expect(controls).toHaveLength(1);
          expect(
            diagnostics.filter(
              (diagnostic) =>
                diagnostic.ruleName === CONTROL_RULE && diagnostic.filePath === GOOD_FILE,
            ),
          ).toStrictEqual([]);

          expect(rslintObservation(diagnostics, entry)).toBe(entry.rslint);
        },
      );
    });
  }
});
