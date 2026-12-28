import { describe, expect, it } from '@rstest/core';
import { idempotentCalls, retryCalls } from '../src/idempotent-marks.ts';
import { parseUpgradeArgs } from '../src/upgrade/args.ts';

function messageOf(args: readonly string[]): string | undefined {
  const parsed = parseUpgradeArgs(args);
  return parsed.kind === 'invalid' ? parsed.message : undefined;
}

describe('[T-1245 parseUpgradeArgs]', () => {
  it('a flag followed by another flag has no value', () => {
    expect(messageOf(['--only', '--no-bench'])).toBe('Option --only needs a value.');
    expect(messageOf(['--report-dir'])).toBe('Option --report-dir needs a value.');
  });

  it('a later flag of the same kind wins', () => {
    const parsed = parseUpgradeArgs(['--report-dir', 'a', '--report-dir', 'b']);
    expect(parsed.kind === 'ok' && parsed.options.reportDir).toBe('b');
  });

  it('an unknown option is reported with its name', () => {
    expect(messageOf(['--nope'])).toContain('Unknown option: --nope.');
  });

  it('the first error wins and nothing after it is read', () => {
    expect(messageOf(['--nope', '--only'])).toContain('Unknown option: --nope.');
  });
});

describe('[T-1245 idempotent scanners]', () => {
  it('idempotent calls carry the op name, else the binding name, else a dash', () => {
    const text = [
      "const a = op('fetch')(() => idempotent(x));",
      'function named() {',
      '  return idempotent(y);',
      '}',
      'idempotent(z);',
    ].join('\n');
    expect(idempotentCalls(text)).toStrictEqual([
      { line: 1, op: 'fetch' },
      { line: 3, op: 'named' },
      { line: 5, op: '-' },
    ]);
  });

  it('an unparsable text has no calls', () => {
    expect(idempotentCalls('const = = (')).toStrictEqual([]);
    expect(retryCalls('const = = (')).toStrictEqual([]);
  });

  it('retry calls need two arguments and tell marked from plain ones', () => {
    const text = [
      'retry(idempotent(a), 3);',
      'x.retry(b, 2);',
      'retry(c);',
      "x['retry'](d, 1);",
      'y.other(e, 1);',
    ].join('\n');
    expect(retryCalls(text)).toStrictEqual([
      { text: 'retry(idempotent(a), 3)', marked: true },
      { text: 'x.retry(b, 2)', marked: false },
    ]);
  });
});
