import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnlistedSecretRule } from '../../src/rules/no-unlisted-secret.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-unlisted-secret';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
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
      // An empty list asserts that the report carries no suggestion.
      suggestions: suggestion === undefined ? [] : [suggestion],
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
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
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
    name: '[no-unlisted-secret] valid, a bracketed `secrets` key lists the path',
    code: lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load21 = config(object({ token: secret(string()) }), envSource(), { ['secrets']: [['token']] });",
    ),
  },
  {
    name: '[no-unlisted-secret] valid, the path is listed',
    code: lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load11 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['db', 'password']] });",
    ),
  },
  {
    name: '[no-unlisted-secret] valid, a schema imported from another file cannot be seen',
    code: lines(
      "import { config, envSource } from '@better-effect/config';",
      "import { schema } from './schema.ts';",
      'export const load13 = config(schema, envSource());',
    ),
  },
  {
    name: '[no-unlisted-secret] valid, a schema without secrets',
    code: lines(
      "import { config, envSource } from '@better-effect/config';",
      "import { number, object, string } from 'valibot';",
      'export const load14 = config(object({ host: string(), port: number() }), envSource());',
    ),
  },
  {
    name: '[no-unlisted-secret] valid, `secret` and `config` from other modules are not judged',
    code: lines(
      "import { config } from 'other-config-lib';",
      "import { secret } from 'other-secret-lib';",
      "import { object, string } from 'valibot';",
      'export const load15 = config(object({ token: secret(string()) }), {});',
    ),
  },
  {
    name: '[no-unlisted-secret] exceptional, computed keys and spreads inside the schema are not followed',
    code: lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const key: string;',
      'declare const rest: Record<string, never>;',
      'export const load19 = config(object({ [key]: secret(string()), ...rest }), envSource());',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'options with an unreadable computed key are reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const key: string;',
      "export const load22 = config(object({ token: secret(string()) }), envSource(), { [key]: [['token']] });",
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'a nested secret with no options gets the options object as a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load = config(object({ db: object({ password: secret(string()) }) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        50,
        'password: secret(string())',
        { path: 'db.password' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['db', 'password']] });",
          ),
          data: { path: 'db.password' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'a top-level secret is a path of one key',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load2 = config(object({ token: secret(string()) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        38,
        'token: secret(string())',
        { path: 'token' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load2 = config(object({ token: secret(string()) }), envSource(), { secrets: [['token']] });",
          ),
          data: { path: 'token' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'an empty options object receives the `secrets` property',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load3 = config(object({ token: secret(string()) }), envSource(), {});',
    ),
    [
      at('unlistedSecret', 3, 38, 'token: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load3 = config(object({ token: secret(string()) }), envSource(), { secrets: [['token']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'a `secrets` list without the path gets the path appended',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load4 = config(object({ db: object({ user: secret(string()), password: secret(string()) }) }), envSource(), { secrets: [['db', 'user']] });",
    ),
    [
      at('unlistedSecret', 3, 75, 'password: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load4 = config(object({ db: object({ user: secret(string()), password: secret(string()) }) }), envSource(), { secrets: [['db', 'user'], ['db', 'password']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'an empty `secrets` array receives the path',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load5 = config(object({ key: secret(string()) }), envSource(), { secrets: [] });',
    ),
    [
      at('unlistedSecret', 3, 38, 'key: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load5 = config(object({ key: secret(string()) }), envSource(), { secrets: [['key']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'an options object with other properties gets `secrets` appended',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load6 = config(object({ key: secret(string()) }), envSource(), { extra: true });',
    ),
    [
      at('unlistedSecret', 3, 38, 'key: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load6 = config(object({ key: secret(string()) }), envSource(), { extra: true, secrets: [['key']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'a secret made with `redacted` inside a transform is found',
    lines(
      "import { config, envSource, redacted } from '@better-effect/config';",
      "import { object, pipe, string, transform } from 'valibot';",
      'export const load7 = config(object({ dsn: pipe(string(), transform((s) => redacted(s))) }), envSource());',
    ),
    [
      at('unlistedSecret', 3, 38, 'dsn: pipe(', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, redacted } from '@better-effect/config';",
          "import { object, pipe, string, transform } from 'valibot';",
          "export const load7 = config(object({ dsn: pipe(string(), transform((s) => redacted(s))) }), envSource(), { secrets: [['dsn']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'a plain object literal schema is walked the same way',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { string } from 'valibot';",
      'export const load8 = config({ db: { password: secret(string()) } }, envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        37,
        'password: secret(string())',
        { path: 'db.password' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { string } from 'valibot';",
            "export const load8 = config({ db: { password: secret(string()) } }, envSource(), { secrets: [['db', 'password']] });",
          ),
          data: { path: 'db.password' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'a schema held in a same-file const is followed',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'const schema = object({ token: secret(string()) });',
      'export const load9 = config(schema, envSource());',
    ),
    [
      at('unlistedSecret', 3, 25, 'token: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          'const schema = object({ token: secret(string()) });',
          "export const load9 = config(schema, envSource(), { secrets: [['token']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'two unlisted secrets give two reports with independent suggestions',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        39,
        'user: secret(string())',
        { path: 'user' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource(), { secrets: [['user']] });",
          ),
          data: { path: 'user' },
        },
      ),
      at(
        'unlistedSecret',
        3,
        63,
        'pass: secret(string())',
        { path: 'pass' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load10 = config(object({ user: secret(string()), pass: secret(string()) }), envSource(), { secrets: [['pass']] });",
          ),
          data: { path: 'pass' },
        },
      ),
    ],
    null,
    {},
  ),
  invalid1(
    'a listed path with another key order does not list this path',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      "export const load12 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['password']] });",
    ),
    [
      at('unlistedSecret', 3, 52, 'password: secret(string())', undefined, {
        messageId: 'addSecretPath',
        output: lines(
          "import { config, envSource, secret } from '@better-effect/config';",
          "import { object, string } from 'valibot';",
          "export const load12 = config(object({ db: object({ password: secret(string()) }) }), envSource(), { secrets: [['password'], ['db', 'password']] });",
        ),
      }),
    ],
    null,
    {},
  ),
  invalid1(
    'an options spread cannot be read, so it is reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const base: { secrets?: readonly (readonly string[])[] };',
      'export const load16 = config(object({ token: secret(string()) }), envSource(), { ...base });',
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'options held in an identifier are reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const options: { readonly secrets: readonly (readonly string[])[] };',
      'export const load17 = config(object({ token: secret(string()) }), envSource(), options);',
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'a `secrets` list with a spread element is reported without a suggestion',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'declare const shared: readonly (readonly string[])[];',
      'export const load18 = config(object({ token: secret(string()) }), envSource(), { secrets: [...shared] });',
    ),
    [at('unlistedSecret', 4, 39, 'token: secret(string())', undefined)],
    null,
    {},
  ),
  invalid1(
    'same diagnostics in every host',
    lines(
      "import { config, envSource, secret } from '@better-effect/config';",
      "import { object, string } from 'valibot';",
      'export const load20 = config(object({ apiKey: secret(string()) }), envSource());',
    ),
    [
      at(
        'unlistedSecret',
        3,
        39,
        'apiKey: secret(string())',
        { path: 'apiKey' },
        {
          messageId: 'addSecretPath',
          output: lines(
            "import { config, envSource, secret } from '@better-effect/config';",
            "import { object, string } from 'valibot';",
            "export const load20 = config(object({ apiKey: secret(string()) }), envSource(), { secrets: [['apiKey']] });",
          ),
          data: { path: 'apiKey' },
        },
      ),
    ],
    null,
    {},
  ),
];

runRuleCases(NAME, noUnlistedSecretRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unlisted-secret options', () => {
  it('[no-unlisted-secret] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noUnlistedSecretRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnlistedSecretRule, [{ unknown: true }])).toBe(false);
  });
});
