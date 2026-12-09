import { describe, expect, it } from '@rstest/core';
import { isTransient } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import { panic } from '../src/panic.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class Refused extends NamedError('Refused')<{ cause: unknown }> {
  readonly transient = false as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

const inherited: unknown = Object.create({
  get transient(): boolean {
    return true;
  },
});

const TRANSIENT: ReadonlyArray<readonly [string, unknown]> = [
  ['an instance of a flagged class', new ConnectionLost({ cause: 'down' })],
  ['an object { transient: true }', { transient: true }],
  ['an object whose prototype getter returns true', inherited],
];

const OTHERS: ReadonlyArray<readonly [string, unknown]> = [
  ['a class flagged false', new Refused({ cause: 'no' })],
  ['a class without a flag', new QueryFailed({ cause: 'bad' })],
  ["{ transient: 'true' }", { transient: 'true' }],
  ['{ transient: 1 }', { transient: 1 }],
  ['null', null],
  ['undefined', undefined],
  ["the text 'transient'", 'transient'],
  ['42', 42],
  ['a function with transient true', Object.assign(() => undefined, { transient: true })],
];

describe('core/is-transient', () => {
  for (const [label, value] of TRANSIENT) {
    it(`[IT-01] a failure whose transient property reads true is transient (${label})`, () => {
      expect(isTransient(value)).toBe(true);
    });
  }

  for (const [label, value] of OTHERS) {
    it(`[IT-02] anything else is not transient (${label})`, () => {
      expect(isTransient(value)).toBe(false);
    });
  }

  it('[IT-03] a getter that throws is not swallowed', () => {
    const k = new Error('getter broke');
    const failure = {
      get transient(): boolean {
        return panic(k);
      },
    };
    let thrown: unknown;
    try {
      isTransient(failure);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(k);
  });
});
