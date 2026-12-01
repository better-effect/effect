/*
# Feature: wire/typed-failures (packages/wire, src/wire.ts)

A factory may return a value, a promise (a throw or rejection is a defect) or an op `Op<V, E>`. The op is run with the build signal and the deps built so far; its typed failure `E` becomes part of the error type of `app.deps`, so `Wired<D, E>` carries the union of the factory errors (DL-32 closes Q-C09-04 as "yes", DV-18, CF-11; ⚑ Q-RP-02). No ledger row exists; every scenario is tagged @DL-32. Build, sharing and disposal rules are in build.feature.md.
Background:
  Given tagged failures ConfigInvalid (with `field`) and TlsUnavailable, and a virtual fake clock

@DL-32 @CF-11 @Q-RP-02 @new
Scenario: a factory op failing typed ends the run of deps with that failure
  Given `app = wire({ config: () => parseConfig(env) })` where `parseConfig` is an op failing `ConfigInvalid({ field: 'URL' })`
  When `run(use(app.deps), {})` runs
  Then the outcome kind is failure and its error is the identical ConfigInvalid object
  And the type of `app.deps` is `Op<D, ConfigInvalid>` (type test)

@DL-32 @new
Scenario: a factory op that succeeds yields its value in deps
  Given the same op now succeeding with `{ url: 'https://x' }`
  When deps runs
  Then the outcome is ok and `deps.config` is that value, and the op ran once across two runs of deps

@DL-32 @B-05 @new
Scenario: entries built before the typed failure are disposed in reverse order and the failure is not cached
  Given `a` and `b` (reads a) with logging disposers, then `c` (reads b) that is an op failing `ConfigInvalid` the first time and succeeding the second
  When deps runs twice in sequence
  Then the first outcome is a failure ConfigInvalid and the log is acquire a, acquire b, release b, release a
  And the second run builds everything again and is ok (acquire a, acquire b, then c ok)

@DL-32 @new
Scenario: a typed failure and a defect are told apart
  Given one factory op failing `ConfigInvalid` and another factory that throws Error 'boom' inside a plain function
  When each map is built on its own
  Then the first outcome is a failure with ConfigInvalid and the second is a defect with 'boom'

@DL-32 @Q-RP-02 @new
Scenario: a factory op receives the build signal
  Given a factory op that waits on `signal` and records the reason when it aborts
  When the run of deps is aborted with reason R while the op is pending
  Then the op saw the aborted signal with R, the outcome is aborted with R, and every entry built earlier was disposed

@DL-32 @new
Scenario: a factory op reads the deps built so far
  Given `config` (a plain value) and `client` as an op that reads `deps.config.url` and fails `TlsUnavailable` when the url does not start with 'https'
  When deps runs with url 'http://x'
  Then the outcome is a failure TlsUnavailable, and with url 'https://x' it is ok

@DL-32 @new
Scenario: two failing factories built in parallel report the first failure and keep the other
  Given independent factory ops `a` failing `ConfigInvalid` after 10 ms and `b` failing `TlsUnavailable` after 20 ms
  When deps runs and the clock advances 20 ms
  Then the outcome is a failure with ConfigInvalid, the TlsUnavailable failure is listed in `errors`, and the unrelated built entries are disposed
  And a slower sibling that is still pending when the first failure arrives has its signal aborted

@DL-32 @new
Scenario: the union of errors across factories
  Given factory ops failing `ConfigInvalid` and `TlsUnavailable` in one map
  Then `app.deps` has error type `ConfigInvalid | TlsUnavailable` (type test), and `recover(app.deps, { ConfigInvalid, TlsUnavailable })` handles both exhaustively

@DL-32 @new
Scenario: a typed failure whose cleanup throws becomes a defect with the failure errors
  Given `a` whose disposer throws 'cleanup bad' and a later factory op failing ConfigInvalid
  When deps runs
  Then the outcome is a defect with 'cleanup bad' and the ConfigInvalid failure in `errors`

@DL-32 @pr55 @new
Scenario: router config from the environment as an inline op
  Given `config` as an op that reads `env` and fails `ConfigInvalid({ field: 'STRIPE_SECRET' })` when a variable is missing, and `secrets` and `targets` factories that read `deps.config`
  When invocation 1 runs with the variable missing and invocation 2 runs after it is set
  Then invocation 1 ends with the ConfigInvalid failure and `secrets` and `targets` never started
  And invocation 2 builds all three and is ok, and invocation 3 reuses them (config op ran twice in total)

@DL-32 @new
Scenario: a factory op that needs deps not in the map does not compile
  Given a factory op typed as needing `{ clock: Clock }` while the map has no `clock` key
  Then the call to `wire` is a type error (type test), and an op needing only keys of the map compiles

@DL-32 @new
Scenario: a factory op returning a rejected promise or throwing synchronously is a defect
  Given one factory returning a rejected promise and one throwing before returning
  When each map is built
  Then both outcomes are defects carrying the thrown values, not failures

Unit tests are generated from this BDD description.
*/
/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { op, recover, run, NamedError } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { early, flushAll, untilAborted } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import { defectOf, failureOf, reasonOf, suppressedOf, valueOf } from './support/outcomes.ts';
import { acquire, failingRelease } from './support/resources.ts';
import { expectMutual } from './support/types.ts';

class ConfigInvalid extends NamedError('ConfigInvalid')<{
  readonly field: string;
}> {}
class TlsUnavailable extends NamedError('TlsUnavailable') {}

/** An op that fails ConfigInvalid(URL) or yields a config, depending on the switch. */
function parseConfig(shouldFail: () => boolean) {
  return op<{ errors: ConfigInvalid }>('parseConfig')((ctx) => {
    if (shouldFail()) return ctx.fail(new ConfigInvalid({ field: 'URL' }));
    return Promise.resolve({ url: 'https://x' });
  });
}

describe('wire/typed-failures', () => {
  it('[DL-32] a factory op failing typed ends the run of deps with that failure', async () => {
    const app = wire({ config: () => parseConfig(() => true) });
    const reading = op<{ errors: ConfigInvalid }>('reading')((ctx) => ctx.use(app.deps));
    const outcome = await run(reading, {});
    expect(failureOf(outcome)).toBeInstanceOf(ConfigInvalid);
    expect(failureOf(outcome).field).toBe('URL');
    const again = await run(app.deps);
    expect(failureOf(again)).toBeInstanceOf(ConfigInvalid);
    expectMutual<typeof app.deps, Op<{ readonly config: { url: string } }, ConfigInvalid>>();
  });

  it('[DL-32] a factory op that succeeds yields its value in deps', async () => {
    let runs = 0;
    const app = wire({
      config: () =>
        op('config')(() => {
          runs += 1;
          return Promise.resolve({ url: 'https://x' });
        }),
    });
    const first = valueOf(await run(app.deps));
    const second = valueOf(await run(app.deps));
    expect(first.config).toEqual({ url: 'https://x' });
    expect(second).toBe(first);
    expect(runs).toBe(1);
  });

  it('[R3-B-05] entries built before the typed failure are disposed in reverse order and the failure is not cached', async () => {
    const log: string[] = [];
    let attempts = 0;
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }) => acquire(log, 'b'),
      c: (_deps: { readonly b: unknown }) =>
        op<{ errors: ConfigInvalid }>('c')((ctx) => {
          attempts += 1;
          if (attempts === 1) return ctx.fail(new ConfigInvalid({ field: 'URL' }));
          log.push('c ok');
          return Promise.resolve('c');
        }),
    });
    const first = await run(app.deps);
    expect(failureOf(first)).toBeInstanceOf(ConfigInvalid);
    expect(log).toEqual(['acquire a', 'acquire b', 'release b', 'release a']);
    log.length = 0;
    valueOf(await run(app.deps));
    expect(log).toEqual(['acquire a', 'acquire b', 'c ok']);
  });

  it('[DL-32] a typed failure and a defect are told apart', async () => {
    const typed = wire({ config: () => parseConfig(() => true) });
    const crashing = wire({
      config: (): string => {
        throw new Error('boom');
      },
    });
    expect(failureOf(await run(typed.deps))).toBeInstanceOf(ConfigInvalid);
    expect(defectOf(await run(crashing.deps))).toEqual(new Error('boom'));
  });

  it('[Q-RP-02] a factory op receives the build signal', async () => {
    const log: string[] = [];
    let seen: unknown;
    const app = wire({
      a: () => acquire(log, 'a'),
      waiting: (_deps: { readonly a: unknown }) =>
        op('waiting')<never>(async (ctx) => {
          try {
            return await untilAborted(ctx.signal);
          } catch (thrown) {
            seen = thrown;
            throw thrown;
          }
        }),
    });
    const controller = new AbortController();
    const reason = new Error('R');
    const pending = early(run(app.deps, {}, { signal: controller.signal }));
    await flushAll();
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    expect(seen).toBe(reason);
    expect(log).toEqual(['acquire a', 'release a']);
  });

  it('[DL-32] a factory op reads the deps built so far', async () => {
    const needsConfig = op<{
      errors: TlsUnavailable;
      deps: { config: { url: string } };
    }>('needsConfig')((ctx) => {
      if (!ctx.deps.config.url.startsWith('https')) return ctx.fail(new TlsUnavailable());
      return Promise.resolve('client');
    });
    const build = (url: string) =>
      wire({
        config: () => ({ url }),
        client: () => needsConfig,
      });
    expect(failureOf(await run(build('http://x').deps))).toBeInstanceOf(TlsUnavailable);
    expect(valueOf(await run(build('https://x').deps)).client).toBe('client');
  });

  it('[DL-32] two failing factories built in parallel report the first failure and keep the other', async () => {
    const clock = virtualClock();
    const log: string[] = [];
    let siblingAborted = false;
    const app = wire({
      z: () => acquire(log, 'z'),
      a: () =>
        op<{ errors: ConfigInvalid }>('a')(async (ctx) => {
          await ctx.sleep(10);
          return ctx.fail(new ConfigInvalid({ field: 'A' }));
        }),
      b: () =>
        op<{ errors: TlsUnavailable }>('b')(async (ctx) => {
          await clock.sleep(20);
          return ctx.fail(new TlsUnavailable());
        }),
      slow: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        try {
          return await untilAborted(signal);
        } catch (thrown) {
          siblingAborted = signal.aborted;
          throw thrown;
        }
      },
    });
    const pending = early(run(app.deps, {}, { clock }));
    await flushAll();
    await clock.advance(20);
    const outcome = await pending;
    expect(failureOf(outcome)).toBeInstanceOf(ConfigInvalid);
    expect(suppressedOf(outcome).some((entry) => entry instanceof TlsUnavailable)).toBe(true);
    expect(log).toEqual(['acquire z', 'release z']);
    expect(siblingAborted).toBe(true);
  });

  it('[DL-32] the union of errors across factories', async () => {
    const app = wire({
      config: () => parseConfig(() => true),
      client: () =>
        op<{ errors: TlsUnavailable }>('client')((ctx) => ctx.fail(new TlsUnavailable())),
    });
    expectMutual<
      typeof app.deps,
      Op<
        { readonly config: { url: string }; readonly client: unknown },
        ConfigInvalid | TlsUnavailable
      >
    >();
    const handled = recover(app.deps, {
      ConfigInvalid: (failure) => `config:${failure.field}`,
      TlsUnavailable: () => 'tls',
    });
    const outcome = await run(handled);
    expect(valueOf(outcome)).toBe('config:URL');
  });

  it('[DL-32] a typed failure whose cleanup throws becomes a defect with the failure errors', async () => {
    const log: string[] = [];
    const app = wire({
      a: () => failingRelease(log, 'a', 'cleanup bad'),
      c: (_deps: { readonly a: unknown }) =>
        op<{ errors: ConfigInvalid }>('c')((ctx) => ctx.fail(new ConfigInvalid({ field: 'URL' }))),
    });
    const outcome = await run(app.deps);
    expect(defectOf(outcome)).toBe('cleanup bad');
    expect(suppressedOf(outcome).some((entry) => entry instanceof ConfigInvalid)).toBe(true);
  });

  it('[DL-32] router config from the environment as an inline op', async () => {
    const env: Record<string, string | undefined> = {};
    const started: string[] = [];
    let configRuns = 0;
    const app = wire({
      config: () =>
        op<{ errors: ConfigInvalid }>('config')((ctx) => {
          configRuns += 1;
          const secret = env['STRIPE_SECRET'];
          if (secret === undefined) return ctx.fail(new ConfigInvalid({ field: 'STRIPE_SECRET' }));
          return Promise.resolve({ secret });
        }),
      secrets: ({ config }: { readonly config: { readonly secret: string } }) => {
        started.push('secrets');
        return { value: config.secret };
      },
      targets: ({ config }: { readonly config: { readonly secret: string } }) => {
        started.push('targets');
        return { for: config.secret };
      },
    });
    const first = await run(app.deps);
    const failure = failureOf(first);
    expect(failure).toBeInstanceOf(ConfigInvalid);
    expect(failure.field).toBe('STRIPE_SECRET');
    expect(started).toEqual([]);
    env['STRIPE_SECRET'] = 'sk_x';
    const second = valueOf(await run(app.deps));
    expect(started.sort()).toEqual(['secrets', 'targets']);
    const third = valueOf(await run(app.deps));
    expect(third).toBe(second);
    expect(configRuns).toBe(2);
  });

  it('[DL-32] a factory op that needs deps not in the map does not compile', async () => {
    const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) =>
      Promise.resolve(ctx.deps.clock),
    );
    // @ts-expect-error the map has no clock key
    const missing = wire({ client: () => needsClock });
    const complete = wire({ clock: () => 7, client: () => needsClock });
    expect(missing).toBeDefined();
    expect(valueOf(await run(complete.deps)).client).toBe(7);
  });

  it('[DL-32] a factory op returning a rejected promise or throwing synchronously is a defect', async () => {
    const rejected = wire({ r: () => Promise.reject(new Error('rejected')) });
    const thrown = wire({
      r: (): string => {
        throw new Error('thrown');
      },
    });
    expect(defectOf(await run(rejected.deps))).toEqual(new Error('rejected'));
    expect(defectOf(await run(thrown.deps))).toEqual(new Error('thrown'));
  });
});
