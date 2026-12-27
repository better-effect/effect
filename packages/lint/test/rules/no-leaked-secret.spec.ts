import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { hiddenSpanCases } from '../support/hidden-span.ts';
import { noLeakedSecretRule } from '../../src/rules/no-leaked-secret.ts';

const NAME = 'no-leaked-secret';
const lines = (...rows: string[]): string => rows.join('\n');

interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      panic(
        new Error(`bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`),
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-leaked-secret] without the option a method outside the default list is not a sink',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { audit(...args: unknown[]): void };',
      "export const record2 = (key: Redacted<string>): void => log.audit('key', reveal(key));",
    ),
  },
  {
    name: '[no-leaked-secret] valid, the revealed value goes into a call that needs the raw value',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const open = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a `reveal` of another library is not judged',
    code: lines(
      "import { reveal } from 'some-reveal-lib';",
      'export const line = (token: string): string => `token=${reveal(token)}`;',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a local function named `reveal` is not judged',
    code: lines(
      'const reveal = (value: string): string => value.trim();',
      'export const line = (token: string): string => `token=${reveal(token)}`;',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a tagged template decides what happens to the value',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function sql(parts: TemplateStringsArray, ...values: unknown[]): string;',
      'export const query = (pw: Redacted<string>): string => sql`select ${reveal(pw)}`;',
    ),
  },
  {
    name: '[no-leaked-secret] valid, a class that is not a tagged failure takes the raw value',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'class Credentials {',
      '  constructor(readonly key: string) {}',
      '}',
      'export const make = (key: Redacted<string>): Credentials => new Credentials(reveal(key));',
    ),
  },
  {
    name: '[no-leaked-secret] valid, logging the wrapped secret itself prints the placeholder',
    code: lines(
      "import type { Redacted } from '@better-effect/config';",
      "export const show = (token: Redacted<string>): void => console.log('token', token);",
    ),
  },
  {
    name: '[no-leaked-secret] exceptional, a value bound to a variable first is not followed',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export function show(token: Redacted<string>): void {',
      '  const raw = reveal(token);',
      '  console.log(raw);',
      '}',
    ),
  },
  {
    name: '[no-leaked-secret] exceptional, a `reveal` inside a function that is a sink argument is not judged',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { info(...args: unknown[]): void };',
      'export const lazy = (token: Redacted<string>): void => log.info(() => reveal(token));',
    ),
  },
  {
    name: '[no-leaked-secret] allowRevealIn, a `reveal` inside a boundary file is fine',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const openDb = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    options: [{ allowRevealIn: ['src/boundary/**'] }],
    filename: 'src/boundary/db.ts',
  },
  {
    name: '[no-leaked-secret] an empty `allowRevealIn` restricts nothing',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const openEmpty = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    options: [{ allowRevealIn: [] }],
    filename: 'src/app.ts',
  },
  {
    name: '[SPW-04] valid, a revealed value in the `attributes` of `traced` from @better-effect/otel is not reported',
    code: lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      "import { traced } from '@better-effect/otel';",
      "import type { Op } from '@better-effect/core';",
      'declare const load: Op<string>;',
      "export const run = (key: Redacted<string>) => traced('load', load, { attributes: { key: reveal(key) } });",
    ),
  },
  ...hiddenSpanCases(
    { parameter: 'SPW-19', constant: 'SPW-20', namespace: 'SPW-21', nestedVar: 'SPW-22' },
    [
      "import { reveal } from '@better-effect/config';",
      'declare const base: unknown;',
      'declare const key: never;',
    ],
    (span) => [`return ${span}('load', base, { attributes: { key: reveal(key) } });`],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a revealed value inside a template literal is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const line = (token: Redacted<string>): string => `token=${reveal(token)}`;',
    ),
    [at('leakedSecret', 3, 67, 'reveal(token)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value passed to a logger method is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { info(...args: unknown[]): void; warn(...args: unknown[]): void };',
      'export function audit(key: Redacted<string>): void {',
      "  log.info('auth', reveal(key));",
      '  log.warn(reveal(key));',
      '}',
    ),
    [
      at('leakedSecret', 5, 20, 'reveal(key)', undefined),
      at('leakedSecret', 6, 12, 'reveal(key)', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'a logger reached through `deps.log` is a sink too',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'interface Deps { readonly log: { debug(...args: unknown[]): void } }',
      'export function audit(deps: Deps, key: Redacted<string>): void {',
      '  deps.log.debug({ key: reveal(key) });',
      '}',
    ),
    [at('leakedSecret', 5, 25, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value inside `JSON.stringify` is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const body = (key: Redacted<string>): string => JSON.stringify({ k: reveal(key) });',
    ),
    [at('leakedSecret', 3, 76, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value passed to a console method is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export function debugDump(password: Redacted<string>): void {',
      "  console.error('login failed for', reveal(password));",
      '}',
    ),
    [at('leakedSecret', 4, 37, 'reveal(password)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a call that sits in two sinks is reported once',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const logger: { error(message: string): void };',
      'export const fail = (key: Redacted<string>): void => logger.error(`bad key ${reveal(key)}`);',
    ),
    [at('leakedSecret', 4, 78, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a renamed import of `reveal` is recognised',
    lines(
      "import { reveal as unwrap } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const line = (token: Redacted<string>): string => `token=${unwrap(token)}`;',
    ),
    [at('leakedSecret', 3, 67, 'unwrap(token)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value in the `attributes` of `withSpan` is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import type { Op } from '@better-effect/core';",
      'declare const load: Op<string>;',
      "export const run = (key: Redacted<string>) => withSpan('load', load, { attributes: { key: reveal(key) } });",
    ),
    [at('leakedSecret', 6, 91, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value in the constructor of a tagged failure is reported',
    lines(
      "import { NamedError } from '@better-effect/core';",
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      "class AuthFailed extends NamedError('AuthFailed')<{ key: string }> {}",
      'export const denied = (key: Redacted<string>): AuthFailed => new AuthFailed({ key: reveal(key) });',
    ),
    [at('leakedSecret', 5, 84, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'a revealed value given to `fail(...)` is reported',
    lines(
      "import { op } from '@better-effect/core';",
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const check = (key: Redacted<string>) =>',
      '  op<{ errors: { key: string } }>()(async ({ fail }) => {',
      '    return fail({ key: reveal(key) });',
      '  });',
    ),
    [at('leakedSecret', 6, 24, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    'the option `sinks` adds a logger method name',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare const log: { audit(...args: unknown[]): void };',
      "export const record = (key: Redacted<string>): void => log.audit('key', reveal(key));",
    ),
    [at('leakedSecret', 4, 73, 'reveal(key)', undefined)],
    null,
    { options: [{ sinks: ['audit'] }] },
  ),
  invalid1(
    'allowRevealIn, a `reveal` outside the boundary globs is reported',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const open = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    [at('revealOutsideBoundary', 4, 73, 'reveal(pw)', undefined)],
    null,
    {
      options: [{ allowRevealIn: ['src/boundary/**'] }],
      filename: 'src/app.ts',
    },
  ),
  invalid1(
    'allowRevealIn, a sink inside a boundary file is still a leak and is reported once',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const describeDb = (pw: Redacted<string>): string => `password ${reveal(pw)}`;',
    ),
    [at('leakedSecret', 3, 73, 'reveal(pw)', undefined)],
    null,
    {
      options: [{ allowRevealIn: ['src/boundary/**'] }],
      filename: 'src/boundary/db.ts',
    },
  ),
  invalid1(
    'allowRevealIn with several globs, a `*` glob stays inside one segment',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'declare function connect(options: { password: string }): void;',
      'export const openDeep = (pw: Redacted<string>): void => connect({ password: reveal(pw) });',
    ),
    [at('revealOutsideBoundary', 4, 77, 'reveal(pw)', undefined)],
    null,
    {
      options: [{ allowRevealIn: ['src/boundary/*.ts', 'src/edge/**'] }],
      filename: 'src/boundary/deep/db.ts',
    },
  ),
  invalid1(
    'same diagnostics in every host',
    lines(
      "import { reveal } from '@better-effect/config';",
      "import type { Redacted } from '@better-effect/config';",
      'export const header = (apiKey: Redacted<string>): string => `Bearer ${reveal(apiKey)}`;',
    ),
    [at('leakedSecret', 3, 71, 'reveal(apiKey)', undefined)],
    null,
    {},
  ),
  invalid1(
    '[SPW-56] [regression] a default uses the import before a const of the body',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import { reveal } from '@better-effect/config';",
      'declare const key: never, work: never;',
      "function go(x = withSpan('load', work, { attributes: { id: reveal(key) } })) { const withSpan = 0; }",
    ),
    [at('leakedSecret', 4, 60, 'reveal(key)', undefined)],
    null,
    {},
  ),
  invalid1(
    '[SPW-57] [regression] a default uses the import before a const of another name',
    lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import { reveal } from '@better-effect/config';",
      'declare const key: never, work: never;',
      "function go(x = withSpan('load', work, { attributes: { id: reveal(key) } })) { const other = 0; }",
    ),
    [at('leakedSecret', 4, 60, 'reveal(key)', undefined)],
    null,
    {},
  ),
];

runRuleCases(NAME, noLeakedSecretRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-leaked-secret options', () => {
  it('[no-leaked-secret] invalid options are configuration errors', () => {
    for (const accepted of [{}, { allowRevealIn: ['src/boundary/**'] }, { sinks: ['audit'] }]) {
      expect(acceptsOptions(NAME, noLeakedSecretRule, [accepted])).toBe(true);
    }
    for (const rejected of [
      { allowRevealIn: 'src/**' },
      { sinks: [1] },
      { unknown: true },
    ] satisfies unknown[]) {
      expect(acceptsOptions(NAME, noLeakedSecretRule, [rejected])).toBe(false);
    }
  });
});
