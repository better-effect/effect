import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { acceptsOptions } from '../support/options.ts';
import { NAME, at, invalid1, lines } from '../support/unlisted-secret-cases.ts';
import { noUnlistedSecretRule } from '../../src/rules/no-unlisted-secret.ts';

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
];

runRuleCases(NAME, noUnlistedSecretRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unlisted-secret options', () => {
  it('[no-unlisted-secret] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noUnlistedSecretRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnlistedSecretRule, [{ unknown: true }])).toBe(false);
  });
});
