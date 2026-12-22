import { linesOf, trimmed } from './setup-codex.ts';
import { GROK_BLOCK, GROK_BLOCK_END, GROK_BLOCK_START } from './setup-texts.ts';

const TELEMETRY_TABLE: Readonly<RegExp> = Object.freeze(/^\s*\[+\s*telemetry\s*[\].]/u);
const TELEMETRY_DOTTED: Readonly<RegExp> = Object.freeze(/^\s*telemetry\s*\./u);
const LEADING_NEWLINES: Readonly<RegExp> = Object.freeze(/^\n+/u);

function outsideBlock(text: string): readonly string[] {
  const kept: string[] = [];
  let inBlock = false;
  for (const line of linesOf(text)) {
    if (line.startsWith(GROK_BLOCK_START)) inBlock = true;
    else if (line.startsWith(GROK_BLOCK_END)) inBlock = false;
    else if (!inBlock) kept.push(line);
  }
  return kept;
}

export function hasGrokBlock(text: string): boolean {
  return linesOf(text).some((line) => line.startsWith(GROK_BLOCK_START));
}

export function hasTelemetryTable(text: string): boolean {
  return outsideBlock(text).some(
    (line) => TELEMETRY_TABLE.test(line) || TELEMETRY_DOTTED.test(line),
  );
}

export function withoutGrokBlock(text: string): string {
  return trimmed(outsideBlock(text).join('\n')).replace(LEADING_NEWLINES, '');
}

export function withGrokBlock(text: string): string | undefined {
  const rest = withoutGrokBlock(text);
  if (hasTelemetryTable(rest)) return undefined;
  return rest === '' ? GROK_BLOCK : `${GROK_BLOCK}\n\n${rest}`;
}
