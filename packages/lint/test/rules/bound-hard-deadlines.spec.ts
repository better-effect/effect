import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { rules } from '../../src/rules/index.ts';
import { presets } from '../../src/presets.ts';
import { rowOf } from '../../src/catalogue.ts';
import type { PresetName } from '../../src/catalogue.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';

const RULE_ID = 'bound-hard-deadlines';
const registered: YagniRule | undefined = rules[RULE_ID];
if (registered === undefined) {
  panic(new Error(`${RULE_ID} is not registered under its new name`));
}

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  {
    name: '[bound-hard-deadlines] exceptional: an options identifier cannot be seen into and is not reported',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "import type { ScopeOptions } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'declare const options: ScopeOptions;',
      'export const viaOptions = scope(body, options);',
    ),
    filename: 'airlocks/lambda.ts',
  },
  {
    name: '[bound-hard-deadlines] valid: `abandonAfter` stated, with any value',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'declare const budget: number;',
      'export const a = scope(body, { abandonAfter: 2_000 });',
      "export const b = scope(body, { onExit: 'abort', abandonAfter: budget });",
      "export const c = scope(body, { ...{ onExit: 'join' as const }, 'abandonAfter': 1_000 });",
    ),
    filename: 'airlocks/lambda.ts',
  },
  {
    name: '[bound-hard-deadlines] valid: any `scope` outside an edge file',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const inner = scope(body);',
      "export const withOptions = scope(body, { onExit: 'join' });",
    ),
    filename: 'src/service.ts',
  },
  {
    name: '[bound-hard-deadlines] valid: a file whose name only starts like an edge name',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      "export const helper = scope(body, { onExit: 'abort' });",
    ),
    filename: 'airlocks/lambda-helpers.ts',
  },
  {
    name: '[bound-hard-deadlines] valid: a `scope` of another library in an edge file',
    code: lines(
      "import { scope } from 'some-structured-lib';",
      'declare function body(): Promise<number>;',
      'export const other = scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
  },
  {
    name: '[bound-hard-deadlines] valid: with a custom `edgeFiles` the default edges no longer apply',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const stillFine = scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
    options: [{ edgeFiles: ['src/handler'] }],
  },
  {
    name: '[bound-hard-deadlines] idempotent: the code produced by the suggestion is clean',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<void>;',
      "export const done = scope(body, { onExit: 'join', abandonAfter: 5_000 });",
    ),
    filename: 'airlocks/workers.ts',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[bound-hard-deadlines] a `scope` without options in `airlocks/lambda.ts` is reported and offered the bound',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "import type { Scope } from '@better-effect/core';",
      'export const handler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 76), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            "import type { Scope } from '@better-effect/core';",
            'export const handler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] options that state only `onExit` get `abandonAfter` added last',
    code: lines(
      "import { scope } from '@better-effect/core';",
      "import type { Scope } from '@better-effect/core';",
      "export const fetchHandler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { onExit: 'abort' });",
    ),
    filename: 'airlocks/workers.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 81), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            "import type { Scope } from '@better-effect/core';",
            "export const fetchHandler = (body: (s: Scope<never, {}>) => Promise<number>) => scope(body, { onExit: 'abort', abandonAfter: 5_000 });",
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] a multi-line options literal with a trailing comma gets a new last line',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const main = scope(body, {',
      "  onExit: 'join',",
      '});',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 21), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const main = scope(body, {',
            "  onExit: 'join',",
            '  abandonAfter: 5_000,',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] a multi-line options literal without a trailing comma gets a comma and a new last line',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const shutdown = scope(body, {',
      "  onExit: 'abort'",
      '});',
    ),
    filename: 'airlocks/main.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const shutdown = scope(body, {',
            "  onExit: 'abort',",
            '  abandonAfter: 5_000',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] an empty options literal is filled in',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const withEmpty = scope(body, {});',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 26), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const withEmpty = scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] option `suggestMs` sets the suggested bound and its formatting',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<string>;',
      'export const slowEdge = scope(body);',
    ),
    filename: 'airlocks/lambda.ts',
    options: [{ suggestMs: 30000 }],
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<string>;',
            'export const slowEdge = scope(body, { abandonAfter: 30_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] a trailing comma after the first argument is kept',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const trailing = scope(',
      '  body,',
      ');',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const trailing = scope(',
            '  body, { abandonAfter: 5_000 },',
            ');',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] the edge is recognised with another extension, a deeper path, an index file and a namespace import',
    code: lines(
      "import * as core from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const viaCore = core.scope(body);',
    ),
    filename: 'src/airlocks/workers.mts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 24), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import * as core from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const viaCore = core.scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] an index file of an edge directory is an edge',
    code: lines(
      "import { scope as nursery } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const edgeMain = nursery(body);',
    ),
    filename: 'airlocks/main/index.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope as nursery } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const edgeMain = nursery(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] exceptional: `scope()` with no argument is reported without suggestion',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare const none: never;',
      'export const broken = scope();',
      'void none;',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [suggest(reportAt('missingAbandonAfter', 3, 23), [])],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] exceptional: a spread in the options is reported without suggestion',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      "declare const base: { readonly onExit: 'abort' };",
      'export const spreadOnly = scope(body, { ...base });',
      "export const spreadMore = scope(body, { ...base, onExit: 'abort' });",
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 4, 27), []),
      suggest(reportAt('missingAbandonAfter', 5, 27), []),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] option `edgeFiles` moves the edge and replaces the default list',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function body(): Promise<number>;',
      'export const entry = scope(body);',
    ),
    filename: 'src/handler.ts',
    options: [{ edgeFiles: ['src/handler'] }],
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 22), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function body(): Promise<number>;',
            'export const entry = scope(body, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[bound-hard-deadlines] same output in all hosts',
    code: lines(
      "import { scope } from '@better-effect/core';",
      'declare function run(): Promise<boolean>;',
      'export const handler2 = scope(run);',
    ),
    filename: 'airlocks/lambda.ts',
    errors: [
      suggest(reportAt('missingAbandonAfter', 3, 25), [
        {
          messageId: 'addAbandonAfter',
          output: lines(
            "import { scope } from '@better-effect/core';",
            'declare function run(): Promise<boolean>;',
            'export const handler2 = scope(run, { abandonAfter: 5_000 });',
          ),
        },
      ]),
    ],
    output: null,
  },
];

describe('bound-hard-deadlines registration', () => {
  it('[Q23] registers bound-hard-deadlines only under its new name, at error in every preset that carries it, and no preset is named typed', () => {
    expect(registered).toBeDefined();
    expect(Object.keys(rules)).not.toContain('require-abandon-after');
    const carriers: readonly PresetName[] = [
      'recommended',
      'recommended-type-checked',
      'strict',
      'strict-type-checked',
      'migrate-from-effect',
    ];
    for (const name of carriers) {
      expect(presets[name]['@better-effect/bound-hard-deadlines']).toBe('error');
      expect(presets[name]['@better-effect/require-abandon-after']).toBeUndefined();
    }
    expect(Object.keys(presets)).not.toContain('typed');
    expect(rowOf('bound-hard-deadlines')).toMatchObject({
      status: 'built',
      renamedFrom: 'require-abandon-after',
    });
    expect(rowOf('require-abandon-after')).toBeUndefined();
  });
});

runRuleCases(RULE_ID, registered, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('bound-hard-deadlines options', () => {
  const accepts = (...options: unknown[]): boolean => acceptsOptions(RULE_ID, registered, options);
  it('[bound-hard-deadlines] invalid options are rejected by the schema', () => {
    expect(accepts({ edgeFiles: 'airlocks/lambda' })).toBe(false);
    expect(accepts({ edgeFiles: [1] })).toBe(false);
    expect(accepts({ suggestMs: 0 })).toBe(false);
    expect(accepts({ suggestMs: -5 })).toBe(false);
    expect(accepts({ suggestMs: 2.5 })).toBe(false);
    expect(accepts({ suggestMs: '5000' })).toBe(false);
    expect(accepts({ strict: true })).toBe(false);
  });
  it('[bound-hard-deadlines] accepts no option, an empty object, an empty edge list and both options', () => {
    expect(accepts()).toBe(true);
    expect(accepts({})).toBe(true);
    expect(accepts({ edgeFiles: [] })).toBe(true);
    expect(accepts({ edgeFiles: ['src/handler'], suggestMs: 10000 })).toBe(true);
  });
});
