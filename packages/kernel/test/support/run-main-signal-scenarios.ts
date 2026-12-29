import { op } from '../../src/op.ts';
import { panic } from '../../src/panic.ts';
import { runMain } from '../../src/run-main.ts';
import type { MainSignal } from '../../src/run-main.ts';

type Scenario = (argument: string) => void;

export function signalScenarios(
  emit: (event: Readonly<Record<string, unknown>>) => void,
  listeners: () => Readonly<Record<string, number>>,
): Readonly<Record<string, Scenario>> {
  const instantOp = op('instant')(async () => {
    await Promise.resolve();
    emit({ event: 'op-end' });
  });
  return {
    'signal-once': (argument) => {
      const other = (): void => {
        emit({ event: 'other' });
      };
      process.on('SIGINT', other);
      const names: MainSignal[] = ['SIGINT', 'SIGTERM', 'SIGINT'];
      const app = op('watch')(async (ctx) => {
        emit({ event: 'op-started', listeners: listeners() });
        if (argument === 'normal') return;
        names.length = 0;
        process.emit('SIGINT', 'SIGINT');
        emit({ event: 'after-first', listeners: listeners() });
        if (argument === 'array') process.emit('SIGTERM', 'SIGTERM');
        await ctx.sleep(60_000);
      });
      let reads = 0;
      const report = (): void => {
        emit({ event: 'released', listeners: listeners(), reads });
        process.off('SIGINT', other);
      };
      if (argument === 'array') {
        runMain(app, { signals: names.slice(0, 2), report });
        return;
      }
      const signals = {
        get once() {
          reads += 1;
          return reads === 1 ? names : [];
        },
      };
      Reflect.apply(runMain, undefined, [app, { signals, report }]);
    },
    'signal-partial': (argument) => {
      const other = (): void => {};
      process.on('SIGINT', other);
      const names: MainSignal[] = ['SIGINT', 'SIGTERM'];
      Object.defineProperty(names, 1, { get: () => panic(new Error('signals-marker')) });
      const once: Readonly<Record<string, unknown>> = {
        throwing: names,
        invalid: ['SIGINT', 'toString'],
        'not-array': null,
      };
      Reflect.apply(runMain, undefined, [instantOp, { signals: { once: once[argument] } }]);
      emit({ event: 'released', listeners: listeners() });
      process.off('SIGINT', other);
    },
  };
}
