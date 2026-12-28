import { PLUGIN_PREFIX } from '../presets.ts';
import type { PresetRules } from '../presets.ts';
import { renderPiece, renderShared } from './generate.ts';
import type { CompatPieceTexts } from './generate.ts';
import type { CompatPiece } from './table.ts';

export interface CompatDriftFinding {
  readonly row: string;
  readonly part: 'rule-name' | 'generated-row' | 'marker' | 'rule' | 'preset' | 'doc-page';
  readonly message: string;
}

export interface CompatDriftInput {
  readonly rows: readonly CompatPiece[];
  readonly generated: string;
  readonly ruleIds: readonly string[];
  readonly preset: PresetRules;
  readonly guideBlock: string;
}

interface Outputs {
  readonly generated: string;
  readonly union: readonly string[];
  readonly hasShared: boolean;
  readonly registered: ReadonlySet<string>;
  readonly preset: PresetRules;
  readonly sections: readonly string[];
}

const GEN_COMMAND = 'pnpm --filter @better-effect/lint gen:compat';
const UNION_HEAD = 'export type CompatRuleName =';

function unionMembers(generated: string): readonly string[] {
  const start = generated.indexOf(UNION_HEAD);
  if (start < 0) return [];
  const from = start + UNION_HEAD.length;
  const end = generated.indexOf(';', from);
  return generated
    .slice(from, end < 0 ? from : end)
    .split('\n')
    .map((line) => line.trim());
}

function partsOf(
  ruleId: string,
  texts: CompatPieceTexts,
  outputs: Outputs,
): readonly CompatDriftFinding['part'][] {
  const key = `${PLUGIN_PREFIX}/${ruleId}`;
  const checks: readonly (readonly [CompatDriftFinding['part'], boolean])[] = [
    ['rule-name', outputs.union.includes(texts.ruleName)],
    ['generated-row', outputs.hasShared && outputs.generated.includes(texts.row)],
    ['marker', outputs.generated.includes(texts.marker)],
    ['rule', outputs.registered.has(ruleId)],
    ['preset', Object.hasOwn(outputs.preset, key) && outputs.preset[key] === 'warn'],
    ['doc-page', outputs.sections.includes(texts.docSection)],
  ];
  return checks.filter(([, agrees]) => !agrees).map(([part]) => part);
}

export const compatDrift: (input: CompatDriftInput) => readonly CompatDriftFinding[] = (input) => {
  const rows = [...input.rows];
  const { generated, preset, guideBlock } = input;
  const outputs: Outputs = {
    generated,
    union: unionMembers(generated),
    hasShared: generated.includes(renderShared()),
    registered: new Set(input.ruleIds),
    preset,
    sections: guideBlock.split(/^(?=### )/mu).map((section) => section.trim()),
  };
  return Object.freeze(
    rows.flatMap((piece) => {
      const texts = renderPiece(piece);
      const ruleId = texts.ruleName.slice(3, -1);
      return partsOf(ruleId, texts, outputs).map((part) =>
        Object.freeze({
          row: ruleId,
          part,
          message: `${ruleId}: ${part} differs from the compat table; run \`${GEN_COMMAND}\``,
        }),
      );
    }),
  );
};
