import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnfilteredRetryRule } from '../../src/rules/no-unfiltered-retry.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. `retry` comes from `@better-effect/schedule`. Each expected report names the text it
// covers; `invalid1` checks that text at the position, so a wrong column fails at load. Syntax only.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-unfiltered-retry';

const DECLS = [
  'declare const load: unknown;',
  'declare const save: unknown;',
  'declare const fetchUser: unknown;',
  'declare const sendMail: unknown;',
  'declare const sendSms: unknown;',
  'declare const options: unknown;',
  'declare const shared: object;',
  'declare const retryOnError: unknown;',
  'declare function makeOptions(): unknown;',
  'declare function isTransient(error: unknown): boolean;',
];
const RETRY = "import { retry } from '@better-effect/schedule';";
const HEAD = [RETRY, ...DECLS];
const TAGGED_HEAD = [RETRY, "import { NamedError } from '@better-effect/core';", ...DECLS];

/** One expected report: position in the feature source and covered text. */
type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    return { messageId: 'unfilteredRetry', line: head.length + line, column };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('a tag, a list of tags or a predicate as retryOnError is valid', [
    "retry(load, { times: 3, retryOnError: 'TimeoutLimitError' })",
    "retry(load, { times: 3, retryOnError: ['TimeoutLimitError', 'Throttled'] })",
    "retry(load, { times: 3, retryOnError: (e) => e._tag !== 'NotFound' })",
  ]),
  valid1('an explicit retry-everything predicate is a deliberate choice', [
    'retry(load, { times: 3, retryOnError: () => true })',
  ]),
  valid1('shorthand and string-literal keys count as the filter', [
    'retry(load, { times: 3, retryOnError })',
    "retry(save, { times: 3, 'retryOnError': isTransient })",
  ]),
  valid1('options held in a variable, built by a call or spread are not inspected', [
    'retry(load, options)',
    'retry(load, makeOptions())',
    'retry(load, { times: 3, ...shared })',
  ]),
  valid1(
    'a retry function of another library is valid',
    ['retry(load, { times: 3 })'],
    ["import { retry } from 'some-retry-lib';", ...DECLS],
  ),
  valid1(
    'H7 name-based filters are valid',
    [
      "class NotFound extends NamedError('NotFound')<{}> {}",
      "retry(load, { times: 3, retryOnError: (e) => e.name !== 'NotFound' })",
      "retry(load, { times: 3, retryOnError: ['TimeoutLimitError', 'Throttled'] })",
    ],
    TAGGED_HEAD,
  ),
  valid1('a legacy predicate reading the old discriminant is still a filter', [
    "retry(load, { times: 3, retryOnError: (e) => e._tag === 'TimeoutLimitError' })",
  ]),
  valid1('a bracketed string-literal key counts as the filter', [
    "retry(load, { times: 3, ['retryOnError']: isTransient })",
  ]),
  valid1(
    'a bracketed key that is not a literal makes the options opaque',
    ['retry(load, { times: 3, [dynamicKey]: isTransient })'],
    [...HEAD, 'declare const dynamicKey: string;'],
  ),
  valid1('a local function named retry shadows the import', [
    'function run(retry) {',
    '  return retry(load, { times: 2 })',
    '}',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'retry with a count only',
    ['retry(load, { times: 3 })'],
    [[1, 1, 'retry(load, { times: 3 })']],
  ),
  invalid1(
    'retryIf filters ok values, not failures, so the retry stays unfiltered',
    ['const poll = retry(load, { times: 3, retryIf: (v) => v.empty })'],
    [[1, 14, 'retry(load, { times: 3, retryIf: (v) => v.empty })']],
  ),
  invalid1(
    'retry with a delay or a policy but no failure filter',
    [
      'retry(load, { times: 2, delay: 200 })',
      'retry(save, { policy: (info) => (info.attempt < 4 ? 500 : undefined) })',
    ],
    [
      [1, 1, 'retry(load, { times: 2, delay: 200 })'],
      [2, 1, 'retry(save, { policy: (info) => (info.attempt < 4 ? 500 : undefined) })'],
    ],
  ),
  invalid1(
    'retry with no options at all',
    ['export const resilient = retry(load)'],
    [[1, 26, 'retry(load)']],
  ),
  invalid1(
    'a retry inside an op body is checked the same way',
    [
      'op()(async ({ use }) => {',
      '  return await use(retry(fetchUser, { times: 5, delay: 100 }))',
      '})',
    ],
    [[2, 20, 'retry(fetchUser, { times: 5, delay: 100 })']],
    [RETRY, "import { op } from '@better-effect/core';", ...DECLS],
  ),
  invalid1(
    'retry reached through an alias or a namespace member is followed',
    ['again(load, { times: 3 })', 'schedule.retry(save, { times: 3 })'],
    [
      [1, 1, 'again(load, { times: 3 })'],
      [2, 1, 'schedule.retry(save, { times: 3 })'],
    ],
    [
      "import { retry as again } from '@better-effect/schedule';",
      "import * as schedule from '@better-effect/schedule';",
      ...DECLS,
    ],
  ),
  invalid1(
    'H7 code with no failure filter is reported',
    [
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export const robust = retry(load, { times: 3, delay: 100 })',
    ],
    [[2, 23, 'retry(load, { times: 3, delay: 100 })']],
    TAGGED_HEAD,
  ),
  invalid1(
    'a bracketed literal for another key is not a filter',
    ["retry(load, { ['delay']: 200 })"],
    [[1, 1, "retry(load, { ['delay']: 200 })"]],
  ),
  invalid1(
    'the same report on a second run of the same source',
    ['retry(sendMail, { times: 4, delay: 1_000 })'],
    [[1, 1, 'retry(sendMail, { times: 4, delay: 1_000 })']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['retry(sendSms, { times: 2 })'],
    [[1, 1, 'retry(sendSms, { times: 2 })']],
  ),
];

runRuleCases(NAME, noUnfilteredRetryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unfiltered-retry options', () => {
  it('[no-unfiltered-retry] takes no options', () => {
    expect(acceptsOptions(NAME, noUnfilteredRetryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnfilteredRetryRule, [{ tags: ['TimeoutLimitError'] }])).toBe(
      false,
    );
  });
});
