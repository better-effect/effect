import { PLUGIN_PREFIX } from '../presets.ts';
import { generateCompat, renderPiece, renderShared } from './generate.ts';
import type { PresetRules } from '../presets.ts';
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

const GEN_COMMAND = 'pnpm --filter @better-effect/lint gen:compat';

const finding = (row: string, part: CompatDriftFinding['part']): CompatDriftFinding => ({
  row,
  part,
  message: `${row}: ${part} differs from the compat table; run \`${GEN_COMMAND}\``,
});

export const compatDrift = (input: CompatDriftInput): readonly CompatDriftFinding[] => {
  const { rows: givenRows, generated, ruleIds, preset, guideBlock } = input;
  const rows = givenRows.map((row) => {
    const { id, ruleId, written, message, docPage, emitter, reportText, decisions } = row;
    return { id, ruleId, written, message, docPage, emitter, reportText, decisions };
  });
  generateCompat({ rows, handWrittenIds: [], markerIds: [] });
  const sharedMatches = generated.includes(renderShared());
  const namesStart = generated.indexOf('export type CompatRuleName =');
  const namesEnd = namesStart < 0 ? -1 : generated.indexOf(';', namesStart);
  const names = namesStart < 0 || namesEnd < 0 ? '' : generated.slice(namesStart, namesEnd);
  const registered = new Set(ruleIds);
  const findings: CompatDriftFinding[] = [];
  for (const row of rows) {
    const { ruleId } = row;
    const texts = renderPiece(row);
    if (!names.includes(texts.ruleName)) findings.push(finding(ruleId, 'rule-name'));
    if (!sharedMatches || !generated.includes(texts.row)) {
      findings.push(finding(ruleId, 'generated-row'));
    }
    if (!generated.includes(texts.marker)) findings.push(finding(ruleId, 'marker'));
    if (!registered.has(ruleId)) findings.push(finding(ruleId, 'rule'));
    const presetID = `${PLUGIN_PREFIX}/${ruleId}`;
    if (!Object.hasOwn(preset, presetID) || preset[presetID] !== 'warn') {
      findings.push(finding(ruleId, 'preset'));
    }
    if (!guideBlock.includes(texts.docSection)) findings.push(finding(ruleId, 'doc-page'));
  }
  return findings;
};
