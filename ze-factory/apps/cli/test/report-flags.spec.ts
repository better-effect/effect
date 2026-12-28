import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { sampleFlags } from '@better-effect/zf-testkit';
import { parseFlags } from '../src/flags.ts';

function messageOf(args: readonly string[]): string {
  const parsed = parseFlags(args);
  return parsed.kind === 'failure' ? parsed.error.message : unreachable('expected a failure');
}

describe('report flags: unit tests generated from this BDD description: Given the words after --report, When they are parsed, Then --since takes minutes, hours or days, --from and --to take UTC times, --json is kept, --otlp and --otlp-file ask for the spans, and a mix, an order or a form that is wrong is a usage error', () => {
  it('[RPF-01] --since takes 15m, 6h and 2d, and a plain number is hours (valid)', () => {
    const cases = [
      ['15m', 0.25],
      ['6h', 6],
      ['2d', 48],
      ['3', 3],
    ] as const;
    for (const [text, sinceHours] of cases) {
      expect(parseFlags(['--report', '--since', text])).toStrictEqual({
        kind: 'ok',
        value: sampleFlags({ report: true, sinceHours }),
      });
    }
  });

  it('[RPF-02] a window with --from and --to, and --json, come out as times and a flag (valid)', () => {
    const words = [
      '--report',
      '--json',
      '--from',
      '2026-12-24T22:02:00Z',
      '--to',
      '2026-12-24T22:18Z',
    ];
    expect(parseFlags(words)).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({
        report: true,
        json: true,
        fromAt: Date.UTC(2026, 11, 24, 22, 2),
        toAt: Date.UTC(2026, 11, 24, 22, 18),
      }),
    });
  });

  it('[RPF-03] a flag of the report with no --report, a mix of --since and --from, and --to alone are refused (invalid)', () => {
    expect(messageOf(['--json'])).toBe('--json needs --report');
    expect(messageOf(['--from', '2026-12-24T22:02:00Z'])).toBe('--from needs --report');
    expect(messageOf(['--report', '--since', '1', '--from', '2026-12-24T22:02:00Z'])).toBe(
      'choose --since, or --from with --to',
    );
    expect(messageOf(['--report', '--to', '2026-12-24T22:02:00Z'])).toBe('--to needs --from');
  });

  it('[RPF-04] a time with no zone, a day that does not exist, an end before the start and a span over 366 days are refused (invalid, exceptional)', () => {
    const wrong = '--from needs a UTC time such as 2026-12-24T22:02:00Z';
    expect(messageOf(['--report', '--from', '2026-12-24T22:02:00'])).toBe(wrong);
    expect(messageOf(['--report', '--from', '2026-13-24T22:02:00Z'])).toBe(wrong);
    expect(
      messageOf(['--report', '--from', '2026-12-24T22:02:00Z', '--to', '2026-12-24T22:01:00Z']),
    ).toBe('--to needs a time after --from');
    expect(messageOf(['--report', '--since', '367d'])).toContain('(366 days)');
    expect(messageOf(['--report', '--since', '0m'])).toContain('--since needs a whole number');
  });

  it('[RPF-05] --otlp and --otlp-file come out with the window (valid)', () => {
    expect(parseFlags(['--report', '--since', '1', '--otlp'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ report: true, sinceHours: 1, otlp: true }),
    });
    expect(parseFlags(['--report', '--otlp-file', 'spans.jsonl'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ report: true, otlpFile: 'spans.jsonl' }),
    });
  });

  it('[RPF-06] the spans with no --report, both targets, a mix with --json and an empty path are refused (invalid, exceptional)', () => {
    expect(messageOf(['--otlp'])).toBe('--otlp needs --report');
    expect(messageOf(['--otlp-file', 'a'])).toBe('--otlp-file needs --report');
    expect(messageOf(['--report', '--otlp', '--otlp-file', 'a'])).toBe(
      'choose --otlp or --otlp-file',
    );
    const mix = 'choose --json, or the spans with --otlp or --otlp-file';
    expect(messageOf(['--report', '--json', '--otlp'])).toBe(mix);
    expect(messageOf(['--report', '--json', '--otlp-file', 'a'])).toBe(mix);
    expect(messageOf(['--report', '--otlp-file', ' '])).toBe(
      '--otlp-file needs the path of a new file',
    );
  });

  it('[RPF-07] --otlp-all goes with a target of the spans and with nothing else (valid, invalid)', () => {
    expect(parseFlags(['--report', '--otlp', '--otlp-all'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ report: true, otlp: true, otlpAll: true }),
    });
    expect(messageOf(['--report', '--otlp-all'])).toBe('--otlp-all needs --otlp or --otlp-file');
    expect(messageOf(['--otlp-all'])).toBe('--otlp-all needs --report');
  });

  it('[RPF-08] --otel is a flag of a run, so it is refused beside a mode (valid, invalid, exceptional)', () => {
    expect(parseFlags(['--otel'])).toStrictEqual({
      kind: 'ok',
      value: sampleFlags({ otel: true }),
    });
    expect(messageOf(['--report', '--otel'])).toBe('--report takes no run flag: --otel');
    expect(messageOf(['--dry-start', '--otel'])).toBe('--dry-start takes no run flag: --otel');
  });
});
