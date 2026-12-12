import { noRuntimeSniffingRule } from '../../src/rules/no-runtime-sniffing.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { FILE, NAME } from '../support/no-runtime-sniffing.ts';

const VALUE_BLOCKS: readonly string[] = [
  'declare global { var Bun: { version: string }; }',
  'declare global { const Bun: { version: string }; }',
  'declare global { function Bun(): void; }',
  'declare global { namespace Bun { const version: string } }',
  "declare module 'host' { global { var Bun: { version: string }; } }",
  'interface Bun {} declare global { var Bun: { version: string }; }',
];
const TYPE_BLOCKS: readonly string[] = [
  'declare global { interface Bun { version: string } }',
  'declare global { type Bun = { version: string }; }',
  'declare global { var Deno: { version: string }; }',
];
const DIRECT = 'export const u = Bun.version;';
const HOLDER_READS: readonly string[] = [
  'export const u = globalThis.Bun.version;',
  'export const u = self.Bun.version;',
];
const DESTRUCTURED: readonly string[] = [
  'export const { version } = globalThis.Bun;',
  'export const { version } = self.Bun;',
];
const AUGMENTATIONS: readonly string[] = [
  'declare global { var self: Window & typeof globalThis; var navigator: Navigator; }',
  'declare global { var self: { navigator: { userAgent: string } }; }',
];
const AGENT_READS: readonly string[] = [
  'export const agent = self.navigator.userAgent;',
  'export const agent = globalThis.navigator.userAgent;',
  'export const agent = navigator.userAgent;',
];
const SAME_NAME_NAMESPACE = 'declare namespace Bun { interface Named {} }';
const VALUE = '[regression] a value that declare global declares is still the real global';
const TYPES =
  '[regression] a type or another name that declare global declares leaves the real global';
const HOLDER =
  '[regression] a read through a holder of a name that declare global declares is reported';
const DESTRUCTURING =
  '[regression] a destructuring of a name that declare global declares is reported on the property';
const AUGMENTATION =
  '[regression] a declare global that augments a runtime global is still the real one';
const NAMESPACE = '[regression] a type-only namespace of the same name keeps declare global silent';

function sourceOf(global: string, withComment: boolean, lines: readonly string[]): string {
  return [...(withComment ? [`/* global ${global} */`] : []), ...lines].join('\n');
}

function reported(
  title: string,
  global: string,
  lines: readonly string[],
  at: readonly [number, number],
  name: string,
): readonly InvalidCase[] {
  return [true, false].map((withComment) => ({
    name: `[${NAME}] ${title} (${withComment ? 'with' : 'without'} the global comment)`,
    filename: FILE,
    code: sourceOf(global, withComment, lines),
    errors: [reportAt('runtimeSniffing', at[0] + (withComment ? 1 : 0), at[1], { name })],
    output: null,
  }));
}

const reports: readonly InvalidCase[] = [
  ...VALUE_BLOCKS.flatMap((block) =>
    reported(VALUE, 'Bun', [block, DIRECT], [2, 18], 'Bun.version'),
  ),
  ...HOLDER_READS.flatMap((read) =>
    reported(HOLDER, 'Bun', [VALUE_BLOCKS[0] ?? '', read], [2, 18], 'Bun.version'),
  ),
  ...DESTRUCTURED.flatMap((read) =>
    reported(DESTRUCTURING, 'Bun', [VALUE_BLOCKS[0] ?? '', read], [2, 16], 'Bun.version'),
  ),
  ...TYPE_BLOCKS.flatMap((block) =>
    reported(TYPES, 'Bun', [block, DIRECT], [2, 18], 'Bun.version'),
  ),
  ...AUGMENTATIONS.flatMap((block) =>
    AGENT_READS.flatMap((read) =>
      reported(AUGMENTATION, 'navigator', [block, read], [2, 22], 'navigator.userAgent'),
    ),
  ),
];

const invalid: readonly InvalidCase[] = reports.map((testCase, index) => ({
  ...testCase,
  name: `${testCase.name ?? NAME} (${String(index + 1)})`,
}));

const valid: readonly ValidCase[] = VALUE_BLOCKS.slice(0, 4).map((block, index) => ({
  name: `[${NAME}] ${NAMESPACE} (${String(index + 1)})`,
  filename: FILE,
  code: sourceOf('Bun', true, [SAME_NAME_NAMESPACE, block, DIRECT]),
}));

runRuleCases(
  'no-runtime-sniffing',
  noRuntimeSniffingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
