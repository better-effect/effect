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

const COMMAND = 'pnpm --filter @better-effect/lint gen:compat';

const finding = (row: string, part: CompatDriftFinding['part']): CompatDriftFinding => ({
  row,
  part,
  message: `${row}: ${part} differs from the compat table; run \`${COMMAND}\``,
});

const sectionOf = (text: string, ruleId: string): string => {
  const heading = `### rule-${ruleId}\n`;
  const at = text.indexOf(heading);
  if (at < 0) return '';
  const rest = text.slice(at);
  const next = rest.slice(heading.length).search(/^### /mu);
  return next < 0 ? rest : rest.slice(0, heading.length + next);
};

export function compatDrift(input: CompatDriftInput): readonly CompatDriftFinding[] {
  const rendered = generateCompat({ rows: input.rows, handWrittenIds: [], markerIds: [] });
  const sharedMatches = input.generated.includes(renderShared());
  const findings: CompatDriftFinding[] = [];
  for (const row of input.rows) {
    const expected = renderPiece(row);
    const ruleNamePresent = input.generated.includes(expected.ruleName);
    if (!ruleNamePresent) findings.push(finding(row.ruleId, 'rule-name'));
    if (!sharedMatches || !input.generated.includes(expected.row)) {
      findings.push(finding(row.ruleId, 'generated-row'));
    }
    if (!input.generated.includes(expected.marker)) findings.push(finding(row.ruleId, 'marker'));
    if (!input.ruleIds.includes(row.ruleId)) findings.push(finding(row.ruleId, 'rule'));
    if (input.preset[`@better-effect/${row.ruleId}`] !== 'warn') {
      findings.push(finding(row.ruleId, 'preset'));
    }
    if (sectionOf(input.guideBlock, row.ruleId) !== sectionOf(rendered.guideBlock, row.ruleId)) {
      findings.push(finding(row.ruleId, 'doc-page'));
    }
  }
  return findings;
}
