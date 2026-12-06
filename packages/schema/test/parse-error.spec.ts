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
    expect(failure.issues.map((issue) => issue.path)).toStrictEqual([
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
    expect(failure.issues.map((issue) => issue.path)).toStrictEqual([[], []]);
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
    expect(Object.keys(issue ?? {}).sort()).toStrictEqual(['message', 'path']);
    expect(JSON.stringify(failure)).not.toContain('secret-token');
  });

  it("[D-32] the issues are copies, not the validator's own arrays", async () => {
    const path = ['a'];
    const source = { message: 'm', path };
    const failure = await parseFailure([source]);
    path.push('z');
    expect(failure.issues[0]?.path).toStrictEqual(['a']);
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
    expect(JSON.parse(JSON.stringify(failure))).toStrictEqual({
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
