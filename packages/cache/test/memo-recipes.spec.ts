import { NamedError, op } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { memo } from '../src/index.ts';
import type { MemoKey } from '../src/index.ts';
import { HOUR, MINUTE, SECOND, id } from './support/memo-fixtures.ts';
import { call, deferred, failWith, flush, loader, succeed } from './support/ops.ts';

const SECRET_CACHE_MS = 5 * MINUTE;
const DISCOVERY_CACHE_MS = 10 * MINUTE;

class SecretUnavailable extends NamedError('SecretUnavailable') {}
class DiscoveryFailed extends NamedError('DiscoveryFailed') {}

describe('cache/memo', () => {
  it('[pr55] ten concurrent secret lookups make one request', async () => {
    const gate = deferred<string>();
    let fetches = 0;
    const fetchSecret: (arn: string) => Op<string> = () =>
      op('fetchSecret')(async () => {
        fetches += 1;
        return gate.promise;
      });
    const getSecret = memo((arn: string) => fetchSecret(arn), {
      key: (arn: string) => arn,
    });
    const calls = Array.from({ length: 10 }, async () => await call(getSecret('arn:one')));
    await flush();
    gate.resolve('s3cret');
    const results = await Promise.all(calls);
    expect(fetches).toBe(1);
    expect(results.every((r) => r.kind === 'ok' && r.value === 's3cret')).toBe(true);
  });

  it('[pr55] secret cache stores only a non-empty success', async () => {
    const clock = fakeClock();
    const l = loader<string, string, SecretUnavailable>((_arn, n) => {
      if (n <= 2) return succeed('s3cret');
      if (n === 3) return succeed('');
      if (n === 4) return succeed('');
      return failWith(new SecretUnavailable());
    });
    const m = memo((arn: string) => l.factory(arn), {
      key: (arn: string) => arn,
      capacity: 1,
      ttl: (r: Result<string, SecretUnavailable>) =>
        r.kind === 'ok' && r.value !== '' ? SECRET_CACHE_MS : 0,
    });
    await call(m('arn'), { clock });
    await clock.advance(SECRET_CACHE_MS - 1);
    await call(m('arn'), { clock });
    expect(l.loads).toHaveLength(1);
    await clock.advance(2);
    await call(m('arn'), { clock });
    expect(l.loads).toHaveLength(2);
    await clock.advance(SECRET_CACHE_MS + 1);
    await call(m('arn'), { clock });
    await call(m('arn'), { clock });
    expect(l.loads).toHaveLength(4);
    const failed = await call(m('arn'), { clock });
    await call(m('arn'), { clock });
    expect(failed.kind).toBe('failure');
    expect(l.loads).toHaveLength(6);
  });

  it('[pr55] discovery cache with a zero argument factory', async () => {
    const clock = fakeClock();
    const l = loader<undefined, readonly string[], DiscoveryFailed>((_k, n) =>
      n === 2 ? failWith(new DiscoveryFailed()) : succeed(['item']),
    );
    const keys: MemoKey[] = [];
    const m = memo(() => l.factory(undefined), {
      capacity: 1,
      ttl: (result: Result<readonly string[], DiscoveryFailed>, key: MemoKey) => {
        keys.push(key);
        return result.kind === 'ok' ? DISCOVERY_CACHE_MS : 0;
      },
    });
    await call(m(), { clock });
    await call(m(), { clock });
    expect(l.loads).toHaveLength(1);
    await clock.advance(DISCOVERY_CACHE_MS + 1);
    const failed = await call(m(), { clock });
    expect(failed.kind).toBe('failure');
    const next = await call(m(), { clock });
    expect(next).toEqual({ kind: 'ok', value: ['item'] });
    expect(l.loads).toHaveLength(3);
    expect(keys.every((key) => key === undefined)).toBe(true);
  });

  it('[B-WorkloadIdentity-ai04-01] ttl derived from the value with a safety margin', async () => {
    interface Token {
      readonly expiresInMs: number;
    }
    const clock = fakeClock();
    const l = loader<string, Token, never>(() => succeed({ expiresInMs: HOUR }));
    const m = memo(l.factory, {
      key: id,
      ttl: (r: Result<Token, never>) => (r.kind === 'ok' ? r.value.expiresInMs - MINUTE : 0),
    });
    const first = await call(m('k'), { clock });
    await clock.advance(3539 * SECOND);
    const second = await call(m('k'), { clock });
    expect(first.kind === 'ok' && first.value).toBe(second.kind === 'ok' && second.value);
    await clock.advance(2 * SECOND);
    const third = await call(m('k'), { clock });
    expect(l.loads).toHaveLength(2);
    expect(third.kind === 'ok' && third.value).not.toBe(first.kind === 'ok' && first.value);
  });
});
