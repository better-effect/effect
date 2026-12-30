import { describe, expect, it } from '@rstest/core';
import { realClockUses } from '../src/real-clock-uses.ts';
import { retryNumbers } from '../src/retry-numbers.ts';

const CONSTANTS = `
  import { retry } from '@better-effect/core';
  import { fakeClock } from '@better-effect/test';
  const TRIES = { write: 0, read: 3 };
  const MODES = { fast: 'virtual', slow: 'real' };
  const WAITS = { slow: 5, fast: 4 };
  const RETRIES = { write: { times: 0 }, read: { times: 3 } };
  const CLOCKS = { fast: { sleep: 'virtual' }, slow: { sleep: 'real' } };
`;

const retryCodes = (line: string): readonly string[] =>
  retryNumbers({ file: 'demo.ts', text: `${CONSTANTS}${line}` }).map(
    (problem) => problem.split('`')[1] ?? problem,
  );

const clockCount = (line: string): number =>
  realClockUses({ file: 'demo.spec.ts', text: `${CONSTANTS}${line}` }).length;

describe('a choice that reads the same constant object twice', () => {
  it.each([
    'retry(op, { times: isRead ? TRIES.read : TRIES.write });',
    'retry(op, { times: isWrite ? TRIES.write : TRIES.read });',
    "retry(op, { times: isWrite ? TRIES['write'] : TRIES['read'] });",
    'retry(op, { times: TRIES.custom ?? TRIES.read });',
    'const extraTries = isWrite ? TRIES.write : TRIES.read;',
    'if (retried < (isWrite ? TRIES.write : TRIES.read)) stop();',
    'const maxTries = (isWrite ? TRIES.write : TRIES.read) + 1;',
    'retry(op, isWrite ? RETRIES.write : RETRIES.read);',
  ])('reports 3: %s', (line) => {
    expect(retryCodes(line)).toStrictEqual(['3']);
  });

  it('reports the member of each branch', () => {
    expect(retryCodes('retry(op, { times: isSlow ? WAITS.slow : WAITS.fast });')).toStrictEqual([
      '5',
      '4',
    ]);
  });

  it.each([
    'fakeClock({ sleep: isSlow ? MODES.slow : MODES.fast });',
    'fakeClock({ sleep: isFast ? MODES.fast : MODES.slow });',
    'fakeClock(isFast ? CLOCKS.fast : CLOCKS.slow);',
  ])('reports one real sleep: %s', (line) => {
    expect(clockCount(line)).toBe(1);
  });

  it.each([
    ['250', 'const WAIT = 250; retry(op, { delay: () => WAIT });'],
    ['250', 'const WAIT = 250; retry(op, { delay: () => { return WAIT; } });'],
    ['100', 'const BASE = 100; retry(op, { delay: BASE * SCALE });'],
    ['3', 'const LIMITS = { times: 3 }; const { times } = LIMITS; retry(op, { times });'],
    ['3', 'const LIMITS = Object.freeze({ times: 3 }); retry(op, LIMITS);'],
  ])('reports %s of a note: %s', (code, line) => {
    expect(retryCodes(line)).toStrictEqual([code]);
  });

  it.each([
    'const { slow } = MODES; fakeClock({ sleep: slow });',
    "const OPTIONS = Object.freeze({ sleep: 'real' }); fakeClock(OPTIONS);",
  ])('reports the real sleep of a note: %s', (line) => {
    expect(clockCount(line)).toBe(1);
  });

  it('ends a circle through a destructured name', () => {
    expect(retryCodes('const { times } = times; retry(op, { times });')).toStrictEqual([]);
  });

  it('ends a circle through a spread and through a member', () => {
    expect(retryCodes('const a = { ...a }; retry(op, { times: a.times });')).toStrictEqual([]);
    expect(retryCodes('const o = { times: o.times }; retry(op, o);')).toStrictEqual([]);
  });
});
