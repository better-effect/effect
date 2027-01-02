import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { early, flushAll } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

describe('wire/later-key', () => {
  it('[WLK-01] a factory that reads a later key runs its body once, after that key is built', async () => {
    const log: string[] = [];
    const app = wire({
      router: ({ config }: { readonly config: string }) => {
        log.push(`router sees ${config}`);
        return 'r';
      },
      config: () => {
        log.push('config');
        return 'c';
      },
    });
    expect(assertOk(await run(app))).toStrictEqual({ router: 'r', config: 'c' });
    expect(log).toStrictEqual(['config', 'router sees c']);
  });

  it('[WLK-02] [regression] a cycle of three keys is a defect that names its path', async () => {
    const app = wire({
      a: ({ b }: { readonly b: string }) => b,
      b: ({ c }: { readonly c: string }) => c,
      c: ({ a }: { readonly a: string }) => a,
    });
    const defect = defectOf(await run(app));
    expect(defect).toMatchObject({ name: 'WireCycleError' });
    expect(String(defect)).toContain('wire: cycle');
    const path: unknown = Reflect.get(Object(defect), 'path');
    expect(path).toHaveLength(4);
  });

  it('[WLK-03] independent factories listed after their reader build concurrently', async () => {
    const clock = virtualClock();
    const log: string[] = [];
    const app = wire({
      reader: ({ a, b }: { readonly a: string; readonly b: string }) => {
        log.push(`reader start ${String(clock.now())}`);
        return `${a}${b}`;
      },
      a: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        log.push(`a start ${String(clock.now())}`);
        await clock.sleep(50, { signal });
        return 'A';
      },
      b: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        log.push(`b start ${String(clock.now())}`);
        await clock.sleep(50, { signal });
        return 'B';
      },
    });
    const pending = early(run(app, {}, { clock }));
    await flushAll();
    await clock.advance(50);
    expect(assertOk(await pending).reader).toBe('AB');
    expect(log).toStrictEqual(['a start 0', 'b start 0', 'reader start 50']);
  });
});
