import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { FILE, NAME } from '../support/no-runtime-sniffing.ts';

runRuleCases(
  'no-runtime-sniffing',
  noRuntimeSniffingRule,
  {
    valid: [
      {
        name: `[${NAME}] [NRS-1226-03] [regression] a parameter named globalThis read through a wrapper is not the holder`,
        filename: FILE,
        code: [
          'export function own(globalThis: { process: { versions: string } }): string {',
          '  return (globalThis as { process: { versions: string } }).process.versions;',
          '}',
        ].join('\n'),
      },
    ],
    invalid: [
      {
        name: `[${NAME}] [NRS-1226-01] [regression] a sniffed member read through a wrapped holder is reported`,
        filename: FILE,
        code: [
          'export const facts = [',
          '  (globalThis as typeof globalThis).process.versions,',
          '  self!.navigator.userAgent,',
          '  (globalThis satisfies typeof globalThis).process.release,',
          '  (<typeof globalThis>self).navigator.userAgentData,',
          '];',
        ].join('\n'),
        errors: [
          reportAt('runtimeSniffing', 2, 3, { name: 'process.versions' }),
          reportAt('runtimeSniffing', 3, 3, { name: 'navigator.userAgent' }),
          reportAt('runtimeSniffing', 4, 3, { name: 'process.release' }),
          reportAt('runtimeSniffing', 5, 3, { name: 'navigator.userAgentData' }),
        ],
        output: null,
      },
      {
        name: `[${NAME}] [NRS-1226-02] [regression] a sniffed key destructured from a wrapped holder is reported on the property`,
        filename: FILE,
        code: [
          'const { version } = (self as typeof globalThis).process;',
          'export const later = version;',
        ].join('\n'),
        errors: [reportAt('runtimeSniffing', 1, 9, { name: 'process.version' })],
        output: null,
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
