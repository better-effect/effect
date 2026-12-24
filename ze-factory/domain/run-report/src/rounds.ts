export const ROUND_GROUPS: readonly string[] = Object.freeze([
  'refused effect',
  'result file problems',
  'gate failed',
  'input request',
  'other',
]);
export const ROUND_WIDTH = 90;

export interface RoundCause {
  readonly group: string;
  readonly key: string;
}

const GATE: Readonly<RegExp> = Object.freeze(/^The gate `(?:The gate )?([A-Za-z0-9_-]+)/u);
const REFUSED = 'Your result was refused: effect ';
const PROBLEMS = 'Your result was refused: ';
const REQUEST = 'You asked for: ';

export function normalizedLine(line: string): string {
  return line
    .replaceAll(/\b[0-9a-f]{40}\b/gu, '<sha>')
    .replaceAll(/\d+/gu, 'N')
    .trim();
}

export function roundCauseOf(line: string): RoundCause {
  const key = normalizedLine(line).slice(0, ROUND_WIDTH);
  const gate = GATE.exec(line)?.[1];
  if (gate !== undefined) return { group: 'gate failed', key: gate };
  if (line.startsWith(REFUSED)) return { group: 'refused effect', key };
  if (line.startsWith(PROBLEMS)) return { group: 'result file problems', key };
  if (line.startsWith(REQUEST)) return { group: 'input request', key };
  return { group: 'other', key };
}
