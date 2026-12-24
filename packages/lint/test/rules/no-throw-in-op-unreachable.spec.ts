import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { plain, rule, throwingOps } from '../support/no-throw-in-op.ts';
import type { Throwing } from '../support/no-throw-in-op.ts';

const OP_ONLY = "import { op } from '@better-effect/core';";
const WITH_UNREACHABLE = "import { op, unreachable } from '@better-effect/core';";
const WITH_ALIAS = "import { op, unreachable as stop } from '@better-effect/core';";

function throwingError(
  name: string,
  params: string,
  ...body: readonly string[]
): readonly string[] {
  return [
    `export const ${name} = op()(async ${params} => {`,
    ...body,
    "  throw new Error('x');",
    '});',
  ];
}

const withheld = (...parts: Parameters<typeof throwingError>): Throwing => {
  const before = throwingError(...parts);
  return { before, after: before };
};

const calling = (access: string, before: readonly string[]): Throwing => ({
  before,
  after: before.map((row) => row.replace('throw new Error(', `return ${access}(`)),
});

const called = (line: number, column: number, name: string, output: string): ExpectedReport => ({
  messageId: 'throwInOp',
  data: { name },
  line,
  column,
  suggestions: [{ messageId: 'callUnreachable', output }],
});

const calledWithImport: typeof called = (line, column, name, output) =>
  called(line, column, name, output.replace(OP_ONLY, WITH_UNREACHABLE));

const SIBLING_BLOCK = ['  {', '    const unreachable = 1;', '    void unreachable;', '  }'];

const cases: InvalidCase[] = [
  {
    name: '[NTU-01] a nearer binding of the imported unreachable gets no suggestion @DL-122',
    ...throwingOps(
      [WITH_UNREACHABLE],
      [
        withheld('a', '()', '  const unreachable = 1;', '  void unreachable;'),
        withheld('b', '({ use: unreachable })', '  void unreachable;'),
      ],
      plain,
    ),
  },
  {
    name: '[NTU-02] a nearer binding of an aliased unreachable gets no suggestion @DL-122',
    ...throwingOps([WITH_ALIAS], [withheld('c', '()', '  const stop = 1;', '  void stop;')], plain),
  },
  {
    name: '[NTU-03] unreachable is not imported over a module binding @DL-122',
    ...throwingOps([OP_ONLY, 'const unreachable = 1;'], [withheld('d', '()')], plain),
  },
  {
    name: '[NTU-04] unreachable is not imported over an import of another module @DL-122',
    ...throwingOps(
      [OP_ONLY, "import { unreachable } from './local.ts';"],
      [withheld('e', '()')],
      plain,
    ),
  },
  {
    name: '[NTU-05] unreachable is not imported over a type of that name @DL-122',
    ...throwingOps([OP_ONLY, 'type unreachable = string;'], [withheld('f', '()')], plain),
  },
  {
    name: '[NTU-06] unreachable is not imported when the body binds the name @DL-122',
    ...throwingOps([OP_ONLY], [withheld('g', '()', '  const unreachable = 1;')], plain),
  },
  {
    name: '[NTU-07] unreachable is not imported when the file reads a global of that name @DL-122',
    ...throwingOps([OP_ONLY, 'void unreachable;'], [withheld('h', '()')], plain),
  },
  {
    name: '[NTU-08][regression] a binding in a sibling block keeps the call @DL-122',
    ...throwingOps(
      [WITH_UNREACHABLE],
      [calling('unreachable', throwingError('i', '()', ...SIBLING_BLOCK))],
      called,
    ),
  },
  {
    name: '[NTU-09][regression] an aliased unreachable is called by its local name @DL-122',
    ...throwingOps([WITH_ALIAS], [calling('stop', throwingError('j', '()'))], called),
  },
  {
    name: '[NTU-10][regression] a binding in a sibling block keeps the added import @DL-122',
    ...throwingOps(
      [OP_ONLY],
      [calling('unreachable', throwingError('k', '()', ...SIBLING_BLOCK))],
      calledWithImport,
    ),
  },
];

runRuleCases(
  'no-throw-in-op',
  rule,
  { valid: [], invalid: cases },
  { hosts: ['eslint', 'oxlint'] },
);
