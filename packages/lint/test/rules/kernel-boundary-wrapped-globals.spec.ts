import { kernelBoundaryRule } from '../../src/rules/kernel-boundary.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const SAMPLE_FILE = 'src/wrapped.ts';

runRuleCases(
  'kernel-boundary',
  kernelBoundaryRule,
  {
    valid: [
      {
        name: '[kernel-boundary] [KB-1226-02] [regression] the global undefined read through a wrapped holder is inert',
        filename: SAMPLE_FILE,
        code: [
          'declare const pending: Promise<void>;',
          'declare function run(): void;',
          'void pending.catch((globalThis as typeof globalThis).undefined);',
          'void pending.then(run, self!.undefined);',
        ].join('\n'),
      },
      {
        name: '[kernel-boundary] [KB-1226-03] [regression] a parameter named globalThis or self read through a wrapper is not the global',
        filename: SAMPLE_FILE,
        code: [
          'interface Host {',
          '  AbortController: new () => unknown;',
          '  AbortSignal: { timeout(delay: number): unknown };',
          '  setTimeout: (run: () => void) => void;',
          '}',
          'export function probe(globalThis: Host, self: Host): void {',
          '  void new (globalThis as Host).AbortController();',
          '  (globalThis satisfies Host).setTimeout(() => {});',
          '  void self!.AbortSignal.timeout(5);',
          '  void (<Host>self).AbortSignal.timeout(5);',
          '}',
        ].join('\n'),
      },
    ],
    invalid: [
      {
        name: '[kernel-boundary] [KB-1226-01] [regression] a global or a global holder in an erased wrapper is reported like its bare form',
        filename: SAMPLE_FILE,
        code: [
          'export const stop = new (AbortController as typeof AbortController)();',
          'export const soon = () => (globalThis as typeof globalThis).setTimeout(() => 1, 5);',
          'export const own = () => self!.AbortSignal.timeout(5);',
          'export const next = () => (<typeof globalThis>globalThis).queueMicrotask(() => 1);',
          'export const first = (list: AbortSignal[]) => (AbortSignal satisfies typeof AbortSignal).any(list);',
        ].join('\n'),
        errors: [
          reportAt('cancellationGraph', 1, 21, { name: 'new AbortController()' }),
          reportAt('hostScheduler', 2, 27, { name: 'setTimeout' }),
          reportAt('cancellationTimeout', 3, 26, { name: 'AbortSignal.timeout' }),
          reportAt('hostYield', 4, 27, { name: 'queueMicrotask' }),
          reportAt('cancellationGraph', 5, 47, { name: 'AbortSignal.any' }),
        ],
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
