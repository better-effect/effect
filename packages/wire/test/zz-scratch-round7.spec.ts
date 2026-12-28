import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flushAll, gate } from './support/async.ts';
import { reasonOf } from './support/outcomes.ts';
import { failingRelease } from './support/resources.ts';

const FORMS = ['typed echo', 'queued sync throw', 'queued disposal'] as const;
const REASONS = [
  ['an error', new Error('left')],
  ['NaN', Number.NaN],
] as const;

describe.each(REASONS)('scratch round 7 with %s', (_name, reason) => {
  describe.each(FORMS)('%s', (form) => {
    it.each([false, true])('shared: %s', async (shared) => {
      const buildError = new Error('build');
      const firstLate = new Error('late');
      const distinct = new Error('distinct');
      const caller = abortController();
      const cleanup = gate();
      const broken = gate();
      const late = gate();
      const second = gate();
      const sibling = gate();
      const other = gate();
      const reported: unknown[] = [];
      const app = wire(
        {
          held: (): AsyncDisposable => ({ [Symbol.asyncDispose]: async () => cleanup.promise }),
          broken: async () => {
            await broken.promise;
            return panic(buildError);
          },
          late: async () => {
            await late.promise;
            return failingRelease([], 'late', firstLate);
          },
          second: async () => {
            await second.promise;
            if (form === 'queued sync throw') {
              return {
                [Symbol.dispose]: () => {
                  panic(reason);
                },
              };
            }
            if (form === 'queued disposal') {
              return { [Symbol.asyncDispose]: async () => panic(reason) };
            }
            return 'second';
          },
          sibling: async (_deps: object, context: FactoryContext<unknown>) => {
            await sibling.promise;
            return form === 'typed echo' ? context.fail(reason) : 'sibling';
          },
          other: async () => {
            await other.promise;
            return panic(distinct);
          },
        },
        {
          onError: (error) => {
            reported.push(error);
            if (error !== firstLate) return;
            caller.abort(reason);
            sibling.resolve();
          },
        },
      );
      const leaving = early(run(app, {}, { signal: caller.signal }));
      const staying = shared ? early(run(app)) : undefined;
      await flushAll();
      broken.resolve();
      await flushAll();
      late.resolve();
      await flushAll();
      second.resolve();
      await flushAll();
      cleanup.resolve();
      expect(reasonOf(await leaving)).toBe(reason);
      await staying;
      await flushAll();
      other.resolve();
      await flushAll();
      expect(reported).toStrictEqual(
        shared ? [firstLate, distinct] : [firstLate, buildError, distinct],
      );
    });
  });
});
