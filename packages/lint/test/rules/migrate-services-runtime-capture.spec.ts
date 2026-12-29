import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import {
  FACTORY,
  FILENAME,
  IMPORTS,
  MAKE,
  WIRED,
  WIRED_FACTORY,
  bothCalls,
  bothRuns,
  lines,
  rewritten,
  wrapped,
} from '../support/managed-runtime-cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const LOAD = 'const load = (id: string) => make(id);';
const EFFECT_ERRORS = '<{ errors: ErrorOf<typeof effect> | ErrorOf<typeof rt> }>';
const ORDERED = { options: ', opts()', capture: 'effect' };

const capturedName = (name: string, declaration: string, spec = EFFECT_ERRORS): InvalidCase =>
  rewritten(
    name,
    [MAKE, declaration, ...bothCalls('q, opts()')],
    [WIRED, declaration, ...bothRuns({ operand: 'q', line: 4, spec, ...ORDERED })],
  );

const bareName = (name: string, declaration: string, spec = EFFECT_ERRORS): InvalidCase =>
  rewritten(
    name,
    [MAKE, declaration, ...bothCalls('q')],
    [WIRED, declaration, ...bothRuns({ operand: 'q', line: 4, spec })],
  );

const renamedUse = (row: string, to: string): string =>
  row.replace('({ use }) => use(', `({ use: ${to} }) => ${to}(`).replace('use(rt)', `${to}(use)`);

const captures: readonly InvalidCase[] = [
  rewritten(
    '[RTC-95] an operand is evaluated once and before the options @DL-294',
    [MAKE, LOAD, ...bothCalls('load(key), opts()')],
    [WIRED, LOAD, ...bothRuns({ operand: 'load(key)', line: 4, spec: EFFECT_ERRORS, ...ORDERED })],
  ),
  {
    name: '[RTC-96] a captured operand keeps the merge of the call options with the clock options @DL-294',
    filename: FILENAME,
    options: [{ clockRuntimeExports: ['makeHandler'] }],
    code: lines(
      IMPORTS,
      'export const makeHandler = (layer) => {',
      `  ${MAKE}`,
      '  return async (key) => await rt.runPromise(make(key), opts());',
      '};',
    ),
    errors: [reportAt('autoManagedRuntime', 3, 14)],
    output: lines(
      IMPORTS,
      'export const makeHandler = (layer, runOptions: Parameters<typeof run>[2] = {}) => {',
      `  ${WIRED}`,
      `  return async (key) => unwrap(await ${wrapped({ operand: 'make(key)', line: 4, options: ', { ...opts(), ...runOptions }', capture: 'effect' })});`,
      '};',
    ),
  },
  capturedName(
    '[RTC-97] a name that is assigned again is captured before the options @DL-294',
    'let q = make(); q = other();',
  ),
  capturedName('[RTC-98] a constant of the file is captured @DL-294', 'const q = make();'),
  capturedName('[RTC-145] an imported name is captured @DL-294', "import { q } from './q.ts';"),
  capturedName(
    '[RTC-146] a name that is imported under another name is captured @DL-294',
    "import { current as q } from './q.ts';",
  ),
  capturedName('[RTC-147] a default import is captured @DL-294', "import q from './q.ts';"),
  capturedName(
    '[RTC-148] a name that the file does not declare is captured @DL-294',
    'start();',
    '',
  ),
  capturedName('[RTC-149] an ambient constant is captured @DL-294', 'declare const q: Program;'),
  bareName(
    '[RTC-269] a name that the file does not declare is captured without options @DL-294',
    'start();',
    '',
  ),
  bareName(
    '[RTC-270] an ambient constant is captured without options @DL-294',
    'declare const q: Program;',
  ),
  bareName(
    '[RTC-271] an imported name is captured without options @DL-294',
    "import { q } from './q.ts';",
  ),
  bareName(
    '[RTC-272] a constant of the file is captured without options @DL-294',
    'const q = make();',
  ),
  bareName('[RTC-273] a let of the file is captured without options @DL-294', 'let q = make();'),
];

const names: readonly InvalidCase[] = [
  rewritten(
    '[RTC-99] a file that declares effect gets another name for the capture @DL-294',
    [MAKE, 'const effect = 1;', ...bothCalls('make(effect), opts()')],
    [
      WIRED,
      'const effect = 1;',
      ...bothRuns({ operand: 'make(effect)', line: 4, ...ORDERED, capture: 'effectOp' }),
    ],
  ),
  rewritten(
    '[RTC-100] a runtime named use stays visible in the wrapper @DL-294',
    [MAKE.replace('rt', 'use'), ...bothCalls('p', 'use')],
    [
      WIRED.replace('rt', 'use'),
      ...bothRuns({ operand: 'p', line: 3 }).map((row) => renamedUse(row, 'useOp')),
    ],
    13,
  ),
  rewritten(
    '[RTC-101] a handle named use gets a free name in the wrapper @DL-294',
    [FACTORY, 'const use = build();', 'const useOp = 1;', ...bothCalls('p', 'use')],
    [
      WIRED_FACTORY,
      'const use = build();',
      'const useOp = 1;',
      ...bothRuns({ operand: 'p', line: 5 }).map((row) => renamedUse(row, 'useOp2')),
    ],
    21,
  ),
  rewritten(
    '[RTC-102] a file that declares ReturnType gets an inferred return type @DL-294',
    [MAKE, LOAD, 'type ReturnType = string;', ...bothCalls("load('a')")],
    [
      WIRED,
      LOAD,
      'type ReturnType = string;',
      ...bothRuns({ operand: "load('a')", line: 5, spec: EFFECT_ERRORS, capture: 'effect' }),
    ],
  ),
];

runRuleCases(
  'migrate-services keeps the order and the names of a managed runtime call',
  migrateServicesRule,
  { valid: [], invalid: [...captures, ...names] },
  { hosts: ['eslint', 'oxlint'] },
);
