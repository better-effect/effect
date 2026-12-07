import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { NAME, at, invalid1, lines } from '../support/unlisted-secret-cases.ts';
import { noUnlistedSecretRule } from '../../src/rules/no-unlisted-secret.ts';

const invalid: InvalidCase[] = [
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

runRuleCases(NAME, noUnlistedSecretRule, { valid: [], invalid }, { hosts: ['eslint', 'oxlint'] });
