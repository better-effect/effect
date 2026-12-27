import type { SiteCase } from './site-case.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const CLASSES: readonly string[] = [
  "import { NamedError } from '@better-effect/core';",
  "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
  "class Gone extends NamedError('Gone')<{ id: string }> {}",
];

export const OP_RULE_CASES: readonly SiteCase[] = [
  {
    rule: 'explicit-return-type',
    messageId: 'missingReturnType',
    code: 'export const size = (text: string) => text.length;',
    typed: true,
  },
  {
    rule: 'forward-signal',
    messageId: 'unlinkedControllerSignal',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare const consume: (signal: AbortSignal) => void;',
      "export const work = op('work')(async (ctx) => {",
      '  const controller = new AbortController();',
      '  consume(controller.signal);',
      '});',
    ),
  },
  {
    rule: 'no-comments',
    messageId: 'comment',
    code: lines('const first = 1; // the first number', 'const second = 2;'),
  },
  {
    rule: 'no-duration-string',
    messageId: 'durationString',
    code: lines(
      "import { op } from '@better-effect/core';",
      "export const wait = op('wait')(async ({ sleep }) => {",
      "  await sleep('5 seconds');",
      '});',
    ),
  },
  {
    rule: 'no-fail-without-return',
    messageId: 'failNotReturned',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "export const find = (id: string) => op<{ errors: NotFound }>('find')(async ({ fail }) => {",
      '  fail(new NotFound({ id }));',
      '});',
    ),
  },
  {
    rule: 'no-floating-op',
    messageId: 'floatingCall',
    code: lines(
      "import { op } from '@better-effect/core';",
      "const sub = op('sub')(async () => 1);",
      "export const main = op('main')(async ({ use }) => {",
      '  use(sub);',
      '});',
    ),
  },
  {
    rule: 'no-instanceof-failure',
    messageId: 'instanceofFailure',
    code: lines(
      ...CLASSES,
      'export function label(e: NotFound | Gone): string {',
      "  return e instanceof NotFound ? 'missing' : 'gone';",
      '}',
    ),
  },
  {
    rule: 'no-nonexhaustive-switch',
    messageId: 'nonExhaustiveSwitch',
    code: lines(
      "type Failure = { readonly name: 'NotFound' } | { readonly name: 'Gone' };",
      'export function label(e: Failure): string {',
      '  switch (e.name) {',
      "    case 'NotFound':",
      "      return 'missing';",
      "    case 'Gone':",
      "      return 'gone';",
      '  }',
      '}',
    ),
  },
  {
    rule: 'no-platform-duplicate',
    messageId: 'platformDuplicate',
    code: lines(
      "import { cloneDeep, get } from 'lodash';",
      "export const read = (x: { a: number }) => get(cloneDeep(x), 'a');",
    ),
  },
  {
    rule: 'no-renamed-api',
    messageId: 'renamedApi',
    code: lines(
      "import { Tagged } from '@better-effect/core';",
      "class NotFound extends Tagged('NotFound')<{ id: string }> {}",
    ),
  },
  {
    rule: 'no-retry-if',
    messageId: 'retryIfTakesError',
    code: lines(
      "import { retry } from '@better-effect/schedule';",
      "import type { Op } from '@better-effect/core';",
      "class HttpError extends Error { readonly name = 'HttpError' as const }",
      'interface Page { readonly title: string }',
      'declare const load: Op<Page, HttpError>;',
      'export const safe = retry(load, { times: 3, retryIf: (error: HttpError) => true });',
    ),
    typed: true,
  },
  {
    rule: 'no-traced-single-op',
    messageId: 'tracedSingleOp',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import { op } from '@better-effect/core';",
      "export const work = withSpan('charge', op('charge')(async () => 1));",
    ),
  },
  {
    rule: 'no-underscore-tag',
    messageId: 'underscoreTag',
    code: lines(
      "import { recover } from '@better-effect/core';",
      "import type { Op } from '@better-effect/core';",
      'declare const load: Op<string, { readonly name: string }>;',
      "export const safe = recover(load, { A: (e) => e._tag === 'A' });",
    ),
  },
  {
    rule: 'no-undisposed-handle',
    messageId: 'requireUsing',
    code: lines(
      "import { op, resource } from '@better-effect/core';",
      "export const work = op('work')(async ({ use }) => {",
      '  const dir = await use(resource(makeDir, removeDir));',
      '  await read(dir.value);',
      '});',
    ),
  },
  {
    rule: 'no-unwrap-as-throw',
    messageId: 'unwrapAsThrow',
    code: lines(
      "import { err, unwrap } from '@better-effect/kernel';",
      "export const value = unwrap(err(new RangeError('x')));",
    ),
  },
  {
    rule: 'no-use-in-stream-callback',
    messageId: 'useInStreamCallback',
    code: lines(
      "import { use } from '@better-effect/core';",
      "import { forEach } from '@better-effect/stream';",
      'export const all = forEach(src, (x) => use(save(x)));',
    ),
  },
  {
    rule: 'no-wire-deps',
    messageId: 'wireDepsRun',
    code: lines(
      "import { wire } from '@better-effect/wire';",
      'const app = wire(factories);',
      'await run(app.deps);',
    ),
  },
];
