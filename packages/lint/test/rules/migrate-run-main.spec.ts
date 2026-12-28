import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const NODE_IMPORT = "import { NodeRuntime } from '@effect/platform-node';";
const EFFECT_IMPORT = "import { Effect } from 'effect';";
const PIPE_IMPORT = "import { pipe } from 'effect';";

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[RMC-01] [regression] a local object named NodeRuntime is left alone',
    code: lines('const NodeRuntime = own;', 'NodeRuntime.runMain(program);'),
  },
  {
    name: '[RMC-02] [regression] a parameter that shadows the imported NodeRuntime is left alone',
    code: lines(NODE_IMPORT, 'export const go = (NodeRuntime) => NodeRuntime.runMain(program);'),
  },
  {
    name: '[RMC-03] [regression] a NodeRuntime from a project file is left alone',
    code: lines("import { NodeRuntime } from './own.ts';", 'NodeRuntime.runMain(program);'),
  },
  {
    name: '[RMC-04] [regression] another member of NodeRuntime is left alone',
    code: lines(NODE_IMPORT, 'NodeRuntime.other(program);'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[RMC-10] a call with only the program becomes runMain and the unused import goes',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(program);'),
    errors: [report('autoRunMain')],
    output: 'runMain(program);',
  },
  {
    name: '[RMC-11] a provided program gives one report and its layer becomes the deps option',
    code: lines(EFFECT_IMPORT, NODE_IMPORT, 'NodeRuntime.runMain(Effect.provide(program, layer));'),
    errors: [report('autoRunMain')],
    output: lines(EFFECT_IMPORT, 'runMain(program, { deps: layer });'),
  },
  {
    name: '[RMC-12] disabled error reporting becomes report false',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(program, { disableErrorReporting: true });'),
    errors: [report('autoRunMain')],
    output: 'runMain(program, { report: false });',
  },
  {
    name: '[RMC-13] error reporting that is not disabled needs no option',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(program, { disableErrorReporting: false });'),
    errors: [report('autoRunMain')],
    output: 'runMain(program);',
  },
  {
    name: '[RMC-14] only NodeRuntime leaves an import that has another used name',
    code: lines(
      "import { NodeFileSystem, NodeRuntime } from '@effect/platform-node';",
      'NodeRuntime.runMain(program);',
      'use(NodeFileSystem);',
    ),
    errors: [report('autoRunMain')],
    output: lines(
      "import { NodeFileSystem } from '@effect/platform-node';",
      'runMain(program);',
      'use(NodeFileSystem);',
    ),
  },
  {
    name: '[RMC-15] runMain imported under an alias from the subpath is rewritten',
    code: lines(
      "import { runMain as start } from '@effect/platform-node/NodeRuntime';",
      'start(program);',
    ),
    errors: [report('autoRunMain')],
    output: 'runMain(program);',
  },
  {
    name: '[RMC-16] NodeRuntime from the shared platform package is rewritten',
    code: lines(
      "import { NodeRuntime } from '@effect/platform-node-shared';",
      'NodeRuntime.runMain(program);',
    ),
    errors: [report('autoRunMain')],
    output: 'runMain(program);',
  },
  {
    name: '[RMC-17] the import stays while NodeRuntime has another use',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(program);', 'use(NodeRuntime);'),
    errors: [report('autoRunMain')],
    output: lines(NODE_IMPORT, 'runMain(program);', 'use(NodeRuntime);'),
  },
  {
    name: '[RMC-18] a namespace import of the subpath is rewritten and goes',
    code: lines(
      "import * as NodeRuntime from '@effect/platform-node/NodeRuntime';",
      'NodeRuntime.runMain(program);',
    ),
    errors: [report('autoRunMain')],
    output: 'runMain(program);',
  },
  {
    name: '[RMC-19] a direct import of runMain gives the call a name that does not clash with it',
    code: lines(
      "import { runMain } from '@effect/platform-node/NodeRuntime';",
      'runMain(program);',
    ),
    errors: [report('autoRunMain')],
    output: 'runMainOp(program);',
  },
  {
    name: '[RMC-20] an option without a counterpart is reported without a fix',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(program, { teardown });'),
    errors: [report('fallbackRunMain')],
    output: null,
  },
  {
    name: '[RMC-21] an error reporting option that is not a literal is reported without a fix',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(program, { disableErrorReporting: quiet });'),
    errors: [report('fallbackRunMain')],
    output: null,
  },
  {
    name: '[RMC-22] spread arguments are reported without a fix',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain(...args);'),
    errors: [report('fallbackRunMain')],
    output: null,
  },
  {
    name: '[RMC-23] the curried form gives one report without a fix',
    code: lines(NODE_IMPORT, 'NodeRuntime.runMain({ disableErrorReporting: true })(program);'),
    errors: [report('fallbackRunMain')],
    output: null,
  },
  {
    name: '[RMC-24] a program that another rule still has to convert waits without a fix',
    code: lines(
      EFFECT_IMPORT,
      NODE_IMPORT,
      'NodeRuntime.runMain(Effect.gen(function* () { return 1; }));',
    ),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[RMC-25] runMain as the last step of a pipe method becomes a direct call first',
    code: lines(NODE_IMPORT, 'program.pipe(stage, NodeRuntime.runMain);'),
    errors: [report('autoRunMain')],
    output: lines(NODE_IMPORT, 'NodeRuntime.runMain(program.pipe(stage));'),
    followUp: true,
  },
  {
    name: '[RMC-26] runMain as the last step of the pipe function becomes a direct call first',
    code: lines(PIPE_IMPORT, NODE_IMPORT, 'pipe(program, NodeRuntime.runMain);'),
    errors: [report('autoRunMain')],
    output: lines(PIPE_IMPORT, NODE_IMPORT, 'NodeRuntime.runMain(program);'),
    followUp: true,
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
