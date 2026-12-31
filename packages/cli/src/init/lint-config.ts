import plugin, { filterByCompilerFlags } from '@better-effect/lint';
import type { LeftOutRule } from '@better-effect/lint';
import { readCompilerFlags } from './compiler-flags.ts';
import type { CompilerFlagsRead } from './compiler-flags.ts';

export interface StrictLintConfigPlan {
  readonly tier: 'strict';
  readonly text: string;
  readonly evidence: readonly string[];
  readonly leftOut: readonly LeftOutRule[];
}

const TIER = 'strict';

const onOff = (value: boolean): string => (value ? 'on' : 'off');

function readEvidence(read: CompilerFlagsRead, directory: string): readonly string[] {
  if (read.kind === 'missing') return [`tsconfig: none in ${directory}`];
  if (read.kind === 'unreadable') {
    return [`tsconfig: ${read.file} could not be read: ${read.message}`];
  }
  return [
    `tsconfig: ${read.file}`,
    `strictNullChecks: ${onOff(read.flags.strictNullChecks ?? false)}`,
    `isolatedDeclarations: ${onOff(read.flags.isolatedDeclarations ?? false)}`,
  ];
}

export function planStrictLintConfig(directory: string): StrictLintConfigPlan {
  const read = readCompilerFlags(directory);
  const flags = read.kind === 'found' ? read.flags : {};
  const { entries, leftOut } = filterByCompilerFlags(plugin.configs.strict, flags);
  const rules = Object.fromEntries(entries.flatMap((entry) => Object.entries(entry.rules)));
  return {
    tier: TIER,
    text: `${JSON.stringify({ tier: TIER, rules }, null, 2)}\n`,
    evidence: [
      ...readEvidence(read, directory),
      `tier: ${TIER}`,
      ...leftOut.map((entry) => entry.line),
    ],
    leftOut,
  };
}
