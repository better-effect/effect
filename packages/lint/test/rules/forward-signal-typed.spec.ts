import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { lines, missing } from '../support/forward-signal.ts';

const typedInvalid: InvalidCase[] = [
  {
    name: '[forward-signal] typed: a callee whose last parameter accepts an optional signal is treated as signal-taking',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
      'export const get = (url: string) => io(({ signal }) => download(url));',
    ),
    errors: [
      missing(
        4,
        56,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
          'export const get = (url: string) => io(({ signal }) => download(url, { signal }));',
        ),
        'download',
      ),
    ],
    output: null,
  },
];

runRuleCases(
  'forward-signal (typed)',
  forwardSignalRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
