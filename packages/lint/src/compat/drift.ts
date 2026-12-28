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

function findingsForRow(
  row: CompatPiece,
  names: string,
  generated: string,
  sharedMatches: boolean,
  registered: ReadonlySet<string>,
  preset: PresetRules,
  guideBlock: string,
): CompatDriftFinding[] {
  const { ruleId } = row;
  const texts = renderPiece(row);
  const found: CompatDriftFinding[] = [];
  if (!names.includes(texts.ruleName)) found.push(finding(ruleId, 'rule-name'));
  if (!sharedMatches || !generated.includes(texts.row))
    found.push(finding(ruleId, 'generated-row'));
  if (!generated.includes(texts.marker)) found.push(finding(ruleId, 'marker'));
  if (!registered.has(ruleId)) found.push(finding(ruleId, 'rule'));
  const presetID = `${PLUGIN_PREFIX}/${ruleId}`;
  if (!Object.hasOwn(preset, presetID) || preset[presetID] !== 'warn') {
    found.push(finding(ruleId, 'preset'));
  }
  if (!guideBlock.includes(texts.docSection)) found.push(finding(ruleId, 'doc-page'));
  return found;
}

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
  return rows.flatMap((row) =>
    findingsForRow(row, names, generated, sharedMatches, registered, preset, guideBlock),
  );
};
