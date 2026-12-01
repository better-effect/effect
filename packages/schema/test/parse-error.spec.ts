/*
# Feature: schema/parse-error (packages/schema, src/parse-error.ts, src/format-issues.ts)

`ParseError` is the typed failure of `decode` and `encode` (D-32, schema.d.ts §2). It is a core `Tagged` failure (core has `Tagged` today and no `NamedError`; renaming is a follow-up). Rules:
- An `Error` with `name === 'ParseError'`, and two fields: `issues` and `message`.
- An issue has exactly two fields: `message` (the validator's text, unchanged) and `path` (a fresh array of plain keys: strings, numbers, symbols; `{ key }` segments are unwrapped; `[]` is the root). The rejected input, `received`, `expected`, `code` and any other vendor field are never copied.
- `message` is `formatIssues(issues)`: one line per issue, `path: message` with keys joined by `.`; a root issue has no prefix and no colon; an empty list gives the empty text.
- The rejected input is never in the issues or the message by default. `formatIssues(issues, { includeInput: true, input })` is the opt-in: it appends `, got <value>` (a string in single quotes) to each issue whose path leads to a value in `input`, reading own properties only and never throwing.
- The wire form (`toJSON`) is `{ name: 'ParseError', issues, message }`.
- Applications may build one: `new ParseError({ issues, message })`.

Background:
  Given hand-written Standard Schema validators that report the issues named in each scenario

@D-32
Scenario: a ParseError is an Error named ParseError with issues and message
  Given a validator reporting one issue `{ message: 'Expected a name', path: ['name'] }`
  When its input is decoded and the failure is read
  Then the failure is an instance of Error, its `name` is 'ParseError', `issues` has one entry and `message` is 'name: Expected a name'
  And `String(failure)` is 'ParseError: name: Expected a name'

@D-32
Scenario: every issue has a message and a flattened path of plain keys
  Given a validator reporting paths `['user', 0, 'tags']`, `[{ key: 'user' }, { key: 1 }, 'x']`, and a symbol key S
  When decoded
  Then the issue paths are `['user', 0, 'tags']`, `['user', 1, 'x']` and `[S]`
  And each path is an array of strings, numbers and symbols only

@D-32
Scenario: a missing or empty path is the root
  Given a validator reporting one issue without a path and one with `path: []`
  When decoded
  Then both issues have `path` equal to `[]`

@D-32
Scenario: only message and path are copied from the validator's issues
  Given a validator whose issue is `{ message: 'm', path: ['a'], input: 'secret-token', received: 'secret-token', expected: 'string', code: 'invalid_type' }`
  When decoded
  Then the issue has exactly the keys `message` and `path`
  And `JSON.stringify` of the failure does not contain 'secret-token'

@D-32
Scenario: the issues are copies, not the validator's own arrays
  Given a validator that keeps its issue objects and path arrays, and the failure got from decoding
  When the validator's path array is changed afterwards
  Then the failure's issue path is unchanged

@D-32
Scenario: the message lists one line per issue as path: message
  Given a validator reporting `{ message: 'too short', path: ['a', 'b'] }`, `{ message: 'bad', path: [] }` and `{ message: 'odd', path: ['list', 2] }`
  When decoded
  Then the message is the three lines 'a.b: too short', 'bad' and 'list.2: odd' joined with newlines
  And it equals `formatIssues(failure.issues)`

@D-32
Scenario: a symbol key prints as Symbol(description) in the message
  Given an issue with path `[Symbol('k'), 'x']`
  When formatted
  Then the line starts with 'Symbol(k).x: '

@D-32
Scenario: formatIssues of an empty list is the empty text
  When `formatIssues([])` runs
  Then the result is ''

@D-32
Scenario: by default the rejected input never appears in the message
  Given a real `zod/mini` schema `z.object({ password: z.string().check(z.minLength(8, 'too short')) })` and the input `{ password: 'hunter2' }`
  When it is decoded
  Then the failure's message is 'password: too short' and neither the message nor the JSON of the failure contains 'hunter2'

@D-32
Scenario: includeInput appends the value found at each issue's path
  Given issues with paths `['password']` and `['tags', 1]` and the input `{ password: 'hunter2', tags: ['a', 'b'] }`
  When `formatIssues(issues, { includeInput: true, input })` runs
  Then the lines end with ", got 'hunter2'" and ", got 'b'" (the value rendered as a bounded, readable text)

@D-32
Scenario: includeInput appends nothing when the path leads nowhere
  Given an issue with path `['missing', 'deep']` and the input `{ other: 1 }`
  When formatted with `includeInput: true`
  Then the line is 'missing.deep: <message>' with nothing appended

@D-32
Scenario: includeInput reads own properties only and never throws
  Given an input whose property getter throws, and an input where the path goes through an inherited property (`toString`)
  When formatted with `includeInput: true`
  Then the call does not throw, the throwing getter prints '<unreadable>', and the inherited property appends nothing

@D-32
Scenario: includeInput false behaves like the default
  Given the same issues and input
  When formatted with `{ includeInput: false }`
  Then the text equals the default text and contains no 'got'

@D-32
Scenario: the wire form of a ParseError
  Given a failure with one issue
  When `JSON.stringify(failure)` runs
  Then the parsed JSON has exactly `name: 'ParseError'`, `issues` (message and path only) and `message`

@D-32
Scenario: applications can build a ParseError and tell it apart by name
  Given `new ParseError({ issues: [{ message: 'x', path: ['a'] }], message: 'a: x' })`
  Then it is an Error with name 'ParseError', and `recover(op, { ParseError })` accepts it by that name
  And creating it without `issues` is a type error, and an issue with an `input` field is a type error (type test)

@D-32
Scenario: formatIssues with includeInput true requires the input
  Then `formatIssues(issues, { includeInput: true })` is a type error and `formatIssues(issues, { includeInput: true, input })` compiles (type test)

Unit tests are generated from this BDD description.
*/
/* rslint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
/* eslint-disable no-restricted-syntax -- project convention: zod/mini is imported as `z` */
/* oxlint-disable import/no-namespace -- project convention: zod/mini is imported as `z` */
import { describe, expect, it } from '@rstest/core';
import { op, recover, run } from '@better-effect/core';
import * as z from 'zod/mini';
import { decode, formatIssues, ParseError } from '../src/index.ts';
import type { Issue, StandardIssue } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import { failureOf, valueOf } from './support/outcomes.ts';
import { validator } from './support/validators.ts';

/** Decodes with a validator that reports the given issues, and returns the failure. */
async function parseFailure(issues: readonly StandardIssue[]): Promise<ParseError> {
  const rejecting = validator<unknown, never>(() => ({ issues }));
  return failureOf(await run(decode(rejecting)('input')));
}

describe('schema/parse-error', () => {
  it('[D-32] a ParseError is an Error named ParseError with issues and message', async () => {
    const failure = await parseFailure([{ message: 'Expected a name', path: ['name'] }]);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe('ParseError');
    expect(failure.issues).toHaveLength(1);
    expect(failure.message).toBe('name: Expected a name');
    const asError: Error = failure;
    expect(asError.toString()).toBe('ParseError: name: Expected a name');
  });

  it('[D-32] every issue has a message and a flattened path of plain keys', async () => {
    const symbol = Symbol('s');
    const failure = await parseFailure([
      { message: 'a', path: ['user', 0, 'tags'] },
      { message: 'b', path: [{ key: 'user' }, { key: 1 }, 'x'] },
      { message: 'c', path: [symbol] },
    ]);
    expect(failure.issues.map((issue) => issue.path)).toEqual([
      ['user', 0, 'tags'],
      ['user', 1, 'x'],
      [symbol],
    ]);
    for (const issue of failure.issues) {
      for (const key of issue.path) {
        expect(['string', 'number', 'symbol']).toContain(typeof key);
      }
    }
  });

  it('[D-32] a missing or empty path is the root', async () => {
    const failure = await parseFailure([{ message: 'no path' }, { message: 'empty', path: [] }]);
    expect(failure.issues.map((issue) => issue.path)).toEqual([[], []]);
  });

  it('[D-32] only message and path are copied from the validator issues', async () => {
    const vendorIssue = {
      message: 'm',
      path: ['a'],
      input: 'secret-token',
      received: 'secret-token',
      expected: 'string',
      code: 'invalid_type',
    };
    const failure = await parseFailure([vendorIssue]);
    const [issue] = failure.issues;
    expect(Object.keys(issue ?? {}).sort()).toEqual(['message', 'path']);
    expect(JSON.stringify(failure)).not.toContain('secret-token');
  });

  it("[D-32] the issues are copies, not the validator's own arrays", async () => {
    const path = ['a'];
    const source = { message: 'm', path };
    const failure = await parseFailure([source]);
    path.push('z');
    expect(failure.issues[0]?.path).toEqual(['a']);
    expect(failure.issues[0]).not.toBe(source);
  });

  it('[D-32] the message lists one line per issue as path: message', async () => {
    const failure = await parseFailure([
      { message: 'too short', path: ['a', 'b'] },
      { message: 'bad', path: [] },
      { message: 'odd', path: ['list', 2] },
    ]);
    expect(failure.message).toBe('a.b: too short\nbad\nlist.2: odd');
    expect(failure.message).toBe(formatIssues(failure.issues));
  });

  it('[D-32] a symbol key prints as Symbol(description) in the message', () => {
    const text = formatIssues([{ message: 'm', path: [Symbol('k'), 'x'] }]);
    expect(text.startsWith('Symbol(k).x: ')).toBe(true);
  });

  it('[D-32] formatIssues of an empty list is the empty text', () => {
    expect(formatIssues([])).toBe('');
  });

  it('[D-32] by default the rejected input never appears in the message', async () => {
    const Login = z.object({ password: z.string().check(z.minLength(8, 'too short')) });
    const failure = failureOf(await run(decode(Login)({ password: 'hunter2' })));
    expect(failure.message).toBe('password: too short');
    expect(failure.message).not.toContain('hunter2');
    expect(JSON.stringify(failure)).not.toContain('hunter2');
  });

  it("[D-32] includeInput appends the value found at each issue's path", () => {
    const issues: readonly Issue[] = [
      { message: 'weak', path: ['password'] },
      { message: 'odd', path: ['tags', 1] },
    ];
    const input = { password: 'hunter2', tags: ['a', 'b'] };
    const lines = formatIssues(issues, { includeInput: true, input }).split('\n');
    expect(lines[0]).toBe("password: weak, got 'hunter2'");
    expect(lines[1]).toBe("tags.1: odd, got 'b'");
  });

  it('[D-32] includeInput appends nothing when the path leads nowhere', () => {
    const text = formatIssues([{ message: 'gone', path: ['missing', 'deep'] }], {
      includeInput: true,
      input: { other: 1 },
    });
    expect(text).toBe('missing.deep: gone');
  });

  it('[D-32] includeInput reads own properties only and never throws', () => {
    const hostile = {
      get bad(): string {
        throw new Error('getter exploded');
      },
    };
    const unreadable = formatIssues([{ message: 'm', path: ['bad'] }], {
      includeInput: true,
      input: hostile,
    });
    expect(unreadable).toContain('<unreadable>');
    const inherited = formatIssues([{ message: 'm', path: ['toString'] }], {
      includeInput: true,
      input: {},
    });
    expect(inherited).toBe('toString: m');
  });

  it('[D-32] includeInput false behaves like the default', () => {
    const issues: readonly Issue[] = [{ message: 'weak', path: ['password'] }];
    const text = formatIssues(issues, { includeInput: false });
    expect(text).toBe(formatIssues(issues));
    expect(text).not.toContain('got');
  });

  it('[D-32] the wire form of a ParseError', async () => {
    const failure = await parseFailure([{ message: 'm', path: ['a'] }]);
    expect(JSON.parse(JSON.stringify(failure))).toEqual({
      name: 'ParseError',
      issues: [{ message: 'm', path: ['a'] }],
      message: 'a: m',
    });
  });

  it('[D-32] applications can build a ParseError and tell it apart by name', async () => {
    const made = new ParseError({ issues: [{ message: 'x', path: ['a'] }], message: 'a: x' });
    expect(made).toBeInstanceOf(Error);
    expect(made.name).toBe('ParseError');
    const failing = op<{ errors: ParseError }>('failing')((ctx) => ctx.fail(made));
    const recovered = recover(failing, { ParseError: (error) => `handled ${error.message}` });
    expect(valueOf(await run(recovered))).toBe('handled a: x');
    typeOnly(() => {
      // @ts-expect-error -- issues are required
      new ParseError({ message: 'x' });
      // @ts-expect-error -- an issue carries no input field
      const withInput: Issue = { message: 'm', path: [], input: 'secret' };
      return withInput;
    });
  });

  it('[D-32] formatIssues with includeInput true requires the input', () => {
    const issues: readonly Issue[] = [];
    typeOnly(() => {
      // @ts-expect-error -- includeInput true needs the input to read from
      formatIssues(issues, { includeInput: true });
      formatIssues(issues, { includeInput: true, input: {} });
    });
    expect(formatIssues(issues, { includeInput: true, input: {} })).toBe('');
  });
});
