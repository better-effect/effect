import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { makeLog } from '../src/log.ts';

const START = Date.UTC(2026, 11, 18, 10, 0, 0);

interface Harness {
  readonly appended: string[];
  readonly out: string[];
  readonly errors: string[];
  readonly log: ReturnType<typeof makeLog>;
}

function harness(failOn?: string, quiet?: () => boolean): Harness {
  const appended: string[] = [];
  const out: string[] = [];
  const errors: string[] = [];
  const append = (line: string): Op<void, StateError> => {
    return async () => {
      await Promise.resolve();
      if (line === failOn) {
        return err(new StateError({ message: 'disk full', file: 'events.jsonl', problems: [] }));
      }
      appended.push(line);
      return ok(undefined);
    };
  };
  const clock = fakeClock({ now: START });
  const log = makeLog({
    append,
    clock,
    out: (line) => out.push(line),
    err: (line) => errors.push(line),
    ...(quiet === undefined ? {} : { quiet }),
  });
  return { appended, out, errors, log };
}

describe('log: unit tests generated from this BDD description: Given a log on a fake clock, When lines and events are written, Then each event is one JSON line with the time of the clock, in order, and no secret is printed', () => {
  it('[ADL-01] an event is one JSON line with the time of the clock and fixed key order', async () => {
    const { appended, log } = harness();
    log.event({ slot: 'mbp-worker-1', runId: 'r1', event: 'claimed', detail: { issue: 7 } });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(appended).toStrictEqual([
      '{"at":"2026-12-18T10:00:00.000Z","v":2,"slot":"mbp-worker-1","runId":"r1","event":"claimed","detail":{"issue":7}}',
    ]);
  });

  it('[ADL-02] say and line give the prefixes, and warn goes to the error stream', () => {
    const { out, errors, log } = harness();
    log.say('the core is ready');
    log.line('mbp-worker-1', 'claimed #7');
    log.warn('contribute: a warning');
    expect(out).toStrictEqual(['contribute: the core is ready', 'mbp-worker-1  claimed #7']);
    expect(errors).toStrictEqual(['contribute: a warning']);
  });

  it('[ADL-03] a detail key that ends in TOKEN, KEY or SECRET is masked', async () => {
    const { appended, log } = harness();
    log.event({
      event: 'env',
      detail: { GH_TOKEN: 'abc', API_KEY: 'k', clientSecret: 's', slot: 'visible' },
    });
    expect((await log.flush()({})).kind).toBe('ok');
    const line = appended[0] ?? '';
    expect(line).not.toContain('abc');
    expect(line).toContain('"GH_TOKEN":"***"');
    expect(line).toContain('"API_KEY":"***"');
    expect(line).toContain('"clientSecret":"***"');
    expect(line).toContain('"slot":"visible"');
  });

  it('[ADL-04] a failed append is one error line and never a failure of the caller', async () => {
    const first = '{"at":"2026-12-18T10:00:00.000Z","v":2,"event":"one"}';
    const { errors, log } = harness(first);
    log.event({ event: 'one' });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(errors).toStrictEqual(['contribute: the event log was not written: disk full']);
  });

  it('[ADL-05] two events keep their order after a flush', async () => {
    const { appended, log } = harness();
    log.event({ event: 'first' });
    log.event({ event: 'second' });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(appended).toStrictEqual([
      '{"at":"2026-12-18T10:00:00.000Z","v":2,"event":"first"}',
      '{"at":"2026-12-18T10:00:00.000Z","v":2,"event":"second"}',
    ]);
  });

  it('[ADL-06] a quiet log writes say, line and warn as console events and prints nothing (valid)', async () => {
    const { appended, out, errors, log } = harness(undefined, () => true);
    log.say('the core is ready');
    log.line('mbp-worker-1', 'claimed #7');
    log.warn('contribute: a warning');
    expect((await log.flush()({})).kind).toBe('ok');
    expect(out).toStrictEqual([]);
    expect(errors).toStrictEqual([]);
    expect(appended.map((line): unknown => JSON.parse(line))).toStrictEqual([
      {
        at: '2026-12-18T10:00:00.000Z',
        v: 2,
        event: 'console',
        detail: { stream: 'out', text: 'contribute: the core is ready' },
      },
      {
        at: '2026-12-18T10:00:00.000Z',
        v: 2,
        event: 'console',
        detail: { stream: 'out', text: 'mbp-worker-1  claimed #7' },
      },
      {
        at: '2026-12-18T10:00:00.000Z',
        v: 2,
        event: 'console',
        detail: { stream: 'err', text: 'contribute: a warning' },
      },
    ]);
  });

  it('[ADL-07] a log that turns quiet in the middle keeps the order of its lines: the lines before go to the console, the lines after to the event log (exceptional)', async () => {
    let quiet = false;
    const { appended, out, log } = harness(undefined, () => quiet);
    log.say('first');
    quiet = true;
    log.say('second');
    expect((await log.flush()({})).kind).toBe('ok');
    expect(out).toStrictEqual(['contribute: first']);
    expect(appended).toHaveLength(1);
    expect(appended[0]).toContain('contribute: second');
  });

  it('[ADL-08] a secret key is masked at any depth, in an object and in a list, and the values beside it stay (invalid)', async () => {
    const { appended, log } = harness();
    log.event({
      event: 'env',
      detail: {
        call: {
          env: { GH_TOKEN: 'deep-one', HOME: '/home/x' },
          attempt: 2,
          password: ['deep-four'],
        },
        list: [{ apiKey: 'deep-two' }, 'plain', null, true],
        token: 'deep-three',
      },
    });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(JSON.parse(appended[0] ?? '')).toStrictEqual({
      at: '2026-12-18T10:00:00.000Z',
      v: 2,
      event: 'env',
      detail: {
        call: { env: { GH_TOKEN: '***', HOME: '/home/x' }, attempt: 2, password: '***' },
        list: [{ apiKey: '***' }, 'plain', null, true],
        token: '***',
      },
    });
  });

  it('[ADL-09] a token inside a text is masked in an event and in a printed line, and the text around it stays (invalid)', async () => {
    const { appended, out, errors, log } = harness();
    const github = `ghp_${'a'.repeat(36)}`;
    const model = `sk-ant-${'b'.repeat(40)}`;
    const secrets = [
      `HTTP 401 for ${github}, try later`,
      `the key ${model} was refused`,
      `https://x-access-token:${'c'.repeat(24)}@github.com/o/r.git`,
      `Authorization: Bearer ${'d'.repeat(24)}`,
      `run with ANTHROPIC_API_KEY=${'e'.repeat(24)} set`,
      `HTTP 401 for ghs_1234567_eyJ${'f'.repeat(30)}.eyJ${'g'.repeat(300)}.${'h-_'.repeat(50)}, try later`,
      `export MY_API_KEY="${'i'.repeat(12)} ${'j'.repeat(4)}" and OTHER_TOKEN='${'k'.repeat(12)}'`,
      JSON.stringify({
        env: { GH_TOKEN: 'l'.repeat(12), HOME: '/home/x' },
        apiKey: 'm'.repeat(12),
      }),
      JSON.stringify(JSON.stringify({ password: 'n'.repeat(12) })),
      `x-api-key: ${'o'.repeat(12)}`,
      `run with DB_PASSWORD=ab@${'p'.repeat(12)} set`,
      String.raw`{"GH_TOKEN":"before\"after","issue":7}`,
    ];
    log.event({ event: 'failed', detail: { why: secrets } });
    log.say(`pushed with ${github}`);
    log.warn(`refused ${model}`);
    expect((await log.flush()({})).kind).toBe('ok');
    expect(JSON.parse(appended[0] ?? '')).toMatchObject({
      detail: {
        why: [
          'HTTP 401 for ***, try later',
          'the key *** was refused',
          'https://x-access-token:***@github.com/o/r.git',
          'Authorization: Bearer ***',
          'run with ANTHROPIC_API_KEY=*** set',
          'HTTP 401 for ***, try later',
          `export MY_API_KEY="***" and OTHER_TOKEN='***'`,
          '{"env":{"GH_TOKEN":"***","HOME":"/home/x"},"apiKey":"***"}',
          String.raw`"{\"password\":\"***\"}"`,
          'x-api-key: ***',
          'run with DB_PASSWORD=*** set',
          '{"GH_TOKEN":"***","issue":7}',
        ],
      },
    });
    expect(out).toStrictEqual(['contribute: pushed with ***']);
    expect(errors).toStrictEqual(['refused ***']);
  });

  it('[ADL-10] [regression] a text with no secret stays as it is: a sha, a run id, a link, a ref and a word such as disk-low (valid)', async () => {
    const { appended, log } = harness();
    const texts = [
      'a'.repeat(40),
      'octo/mbp/mbp-worker-1@20261218T100000Z',
      'https://github.com/o/r/issues/7#issuecomment-1000',
      'refs/heads/claim/red-7',
      'disk-low-on-the-machine-of-the-worker',
      'the bearer of the claim is worker-1',
      'round=3 key=value',
      'gate.token.spec.ts reads env.GH_TOKEN and config.apiKey, tokens=1200',
      'NAMING-KEY: retry:core/retry',
      '{"key":"f1","issue":7}',
    ];
    log.event({ event: 'note', detail: { texts } });
    expect((await log.flush()({})).kind).toBe('ok');
    expect(JSON.parse(appended[0] ?? '')).toMatchObject({ detail: { texts } });
  });
});
