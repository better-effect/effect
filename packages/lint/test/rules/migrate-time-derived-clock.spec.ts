import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

const HEADER = "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const derivedClock = (...members: string[]): string =>
  lines(
    'const fixedClock = (nowMs: number) =>',
    '  Layer.effect(',
    '    Clock.Clock,',
    '    Effect.map(Clock.Clock, (real) => ({',
    ...members.map((member) => `      ${member},`),
    '    })),',
    '  );',
  );

const ROUTER_MEMBERS = [
  'currentTimeMillisUnsafe: () => nowMs',
  'currentTimeMillis: Effect.succeed(nowMs)',
  'currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n',
  'currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n)',
  'monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe()',
  'monotonicTimeNanos: real.monotonicTimeNanos',
  'sleep: (duration) => real.sleep(duration)',
];

const FAKE_REAL = lines(
  'const fixedClock = (nowMs: number) =>',
  "  fakeClock({ now: nowMs, sleep: 'real' });",
);

const derivedFallback = (name: string, ...members: string[]): InvalidCase => {
  const code = withHeader(derivedClock(...members));
  return {
    name: `[migrate-time] [T-1315] a derived clock layer that is not a plain pin: ${name}`,
    code,
    errors: [reportAt('fallbackClock', 3, 3)],
    output: null,
  };
};

const invalid: InvalidCase[] = [
  {
    name: '[migrate-time] [T-1315] a derived clock layer that pins the wall time becomes fakeClock',
    code: withHeader(derivedClock(...ROUTER_MEMBERS)),
    errors: [reportAt('autoFakeClock', 3, 3)],
    output: withHeader(FAKE_REAL),
  },
  {
    name: '[migrate-time] [T-1315] the pinned time written as a migrated op or only as the unsafe thunk',
    code: withHeader(
      lines(
        "const a = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, currentTimeMillis: op('currentTimeMillis')(async () => nowMs), sleep: real.sleep })));",
        'const b = (nowMs: number) => Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ currentTimeMillisUnsafe: () => nowMs, sleep: real.sleep })));',
      ),
    ),
    errors: [reportAt('autoFakeClock', 2, 30), reportAt('autoFakeClock', 3, 30)],
    output: withHeader(
      lines(
        "const a = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });",
        "const b = (nowMs: number) => fakeClock({ now: nowMs, sleep: 'real' });",
      ),
    ),
  },
  derivedFallback(
    'the time is read from Date.now()',
    'currentTimeMillisUnsafe: () => Date.now()',
    'sleep: real.sleep',
  ),
  derivedFallback(
    'the two pinned members differ',
    'currentTimeMillisUnsafe: () => nowMs',
    'currentTimeMillis: Effect.succeed(other)',
    'sleep: real.sleep',
  ),
  derivedFallback(
    'sleep does not delegate to the real clock',
    'currentTimeMillisUnsafe: () => nowMs',
    'sleep: () => Effect.void',
  ),
  derivedFallback(
    'a member is unknown',
    'currentTimeMillisUnsafe: () => nowMs',
    'sleep: real.sleep',
    'tick: real.sleep',
  ),
  derivedFallback('no member pins the time', 'sleep: real.sleep'),
  derivedFallback('the mapper returns a spread', '...real', 'currentTimeMillisUnsafe: () => nowMs'),
  {
    name: '[migrate-time] [T-1315] Effect.map over the clock outside a layer keeps its per-reference fallback',
    code: withHeader('const probe = Effect.map(Clock.Clock, (real) => real);'),
    errors: [reportAt('fallbackClock', 2, 26)],
    output: null,
  },
];

runRuleCases(
  'migrate-time',
  migrateTimeRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
