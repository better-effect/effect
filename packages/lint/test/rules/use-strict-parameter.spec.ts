import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { noNestedRunRule } from '../../src/rules/no-nested-run.ts';
import { noThrowInOpRule } from '../../src/rules/no-throw-in-op.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, RunOptions, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { lines, missing } from '../support/forward-signal.ts';

const HOSTS: RunOptions = { hosts: ['eslint', 'oxlint'] };
const USE_STRICT = "  'use strict';";
const USE_CLIENT = "  'use client';";

const NESTED_HEAD: readonly string[] = [
  "import { op, run } from '@better-effect/core';",
  "const sub = op('sub')(async () => 1);",
];

const nestedOp = (params: string, call: string, ...before: readonly string[]): string =>
  lines(...NESTED_HEAD, `op('outer')(async ${params} => {`, ...before, `  await ${call};`, '});');

const suggesting = (
  report: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...report, suggestions });

const nestedCase = (
  name: string,
  before: readonly string[],
  suggestions: readonly ExpectedSuggestion[],
): InvalidCase => ({
  name,
  code: nestedOp('()', 'run(sub, {})', ...before),
  errors: [
    suggesting(reportAt('nestedRun', NESTED_HEAD.length + before.length + 2, 9), suggestions),
  ],
  output: null,
});

const withheld = (name: string, ...before: readonly string[]): InvalidCase =>
  nestedCase(name, before, []);

const offered = (name: string, ...before: readonly string[]): InvalidCase =>
  nestedCase(name, before, [
    { messageId: 'useSubAddBinding', output: nestedOp('({ use })', 'use(sub)', ...before) },
  ]);

const nestedRuns: readonly InvalidCase[] = [
  withheld('[USP-01] no-nested-run: a use strict body gets no use parameter', USE_STRICT),
  withheld(
    '[USP-02] no-nested-run: use strict after another directive counts too',
    USE_CLIENT,
    USE_STRICT,
  ),
  offered('[USP-03] [regression] no-nested-run: a body without a directive gets the use parameter'),
  offered(
    '[USP-04] [regression] no-nested-run: another directive keeps the suggestion',
    USE_CLIENT,
  ),
  offered(
    '[USP-05] [regression] no-nested-run: use strict of a nested function is ignored',
    '  const strict = () => {',
    "    'use strict';",
    '  };',
    '  strict();',
  ),
];

const SIGNAL_HEAD: readonly string[] = [
  "import { airlock, op } from '@better-effect/core';",
  'declare const url: string;',
  'declare const signal: AbortSignal;',
];

const callback = (head: string, ...body: readonly string[]): string =>
  lines(...SIGNAL_HEAD, `${head} => {`, ...body, '});');

const FETCH = '  return fetch(url);';
const FETCH_WITH_SIGNAL = '  return fetch(url, { signal });';

const missingSignals: readonly InvalidCase[] = [
  {
    name: '[USP-06] forward-signal: a use strict op body gets no signal parameter',
    code: callback("op('load')(async ()", USE_STRICT, FETCH),
    errors: [suggesting(reportAt('missingSignal', 6, 10, { name: 'fetch' }), [])],
    output: null,
  },
  {
    name: '[USP-07] [regression] forward-signal: an op body without the directive gets the signal parameter',
    code: callback("op('load')(async ()", FETCH),
    errors: [missing(5, 10, callback("op('load')(async ({ signal })", FETCH_WITH_SIGNAL), 'fetch')],
    output: null,
  },
  {
    name: '[USP-09] forward-signal: a controller signal in a strict body is reported without a fix',
    code: callback(
      "op('load')(async ()",
      USE_STRICT,
      '  const controller = new AbortController();',
      '  return fetch(url, { signal: controller.signal });',
    ),
    errors: [
      reportAt('unlinkedControllerSignal', 7, 31, { controller: 'controller', run: 'signal' }),
    ],
    output: null,
  },
  {
    name: '[USP-10] [regression] forward-signal: a use strict airlock callback gets a plain signal parameter',
    code: callback("airlock('load')(()", USE_STRICT, FETCH),
    errors: [
      missing(6, 10, callback("airlock('load')((signal)", USE_STRICT, FETCH_WITH_SIGNAL), 'fetch'),
    ],
    output: null,
  },
];

const passedSignals: readonly ValidCase[] = [
  {
    name: '[USP-08] [regression] forward-signal: a strict body that already passes a signal is not reported',
    code: callback("op('load')(async ()", USE_STRICT, FETCH_WITH_SIGNAL),
  },
];

const thrownFailures: readonly InvalidCase[] = [
  {
    name: '[USP-11] [regression] no-throw-in-op: a use strict op body gets no fail parameter',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound') {}",
      "op('find')(async () => {",
      USE_STRICT,
      '  throw new NotFound({});',
      '});',
    ),
    errors: [suggesting(reportAt('throwInOp', 5, 3, { name: 'NotFound' }), [])],
    output: null,
  },
];

runRuleCases('no-nested-run', noNestedRunRule, { valid: [], invalid: nestedRuns }, HOSTS);
runRuleCases(
  'forward-signal',
  forwardSignalRule,
  { valid: passedSignals, invalid: missingSignals },
  HOSTS,
);
runRuleCases('no-throw-in-op', noThrowInOpRule, { valid: [], invalid: thrownFailures }, HOSTS);
