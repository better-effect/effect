import {
  SKIP_CODES,
  countOrNone,
  fieldsOf,
  isSkipCode,
  markerListOf,
  wordsOf,
} from '@better-effect/zf-model';
import type { SkipCode } from '@better-effect/zf-model';

export const SLOT_STATES = Object.freeze([
  'works',
  'idle',
  'waits-heavy',
  'starts',
  'not-started',
  'job',
  'retired',
] as const);

export type SlotState = (typeof SLOT_STATES)[number];

export const SLOT_WORD = 'SLOT';

const NO_VALUE = 'none';

export interface SlotLine {
  readonly slot: string;
  readonly state: SlotState;
  readonly since: string;
  readonly item: number | undefined;
  readonly runs: number;
  readonly skips: ReadonlyMap<SkipCode, number>;
}

export interface ParsedSlotLine {
  readonly slot: string;
  readonly state?: SlotState;
  readonly since?: string;
  readonly item?: number;
  readonly runs?: number;
  readonly skips: ReadonlyMap<SkipCode, number>;
}

export function skipsText(skips: ReadonlyMap<SkipCode, number>): string {
  const parts = SKIP_CODES.flatMap((code) => {
    const count = skips.get(code) ?? 0;
    return count > 0 ? [`${code}:${String(count)}`] : [];
  });
  return parts.length === 0 ? NO_VALUE : parts.join(',');
}

export function slotLine(line: SlotLine): string {
  const item = line.item === undefined ? NO_VALUE : String(line.item);
  return `${SLOT_WORD} ${line.slot} state=${line.state} since=${line.since} item=${item} runs=${String(line.runs)} skips=${skipsText(line.skips)}`;
}

function isSlotState(text: string | undefined): text is SlotState {
  return SLOT_STATES.some((state) => state === text);
}

function timeOf(text: string | undefined): string | undefined {
  return text !== undefined && !Number.isNaN(Date.parse(text)) ? text : undefined;
}

function skipsOf(text: string | undefined): ReadonlyMap<SkipCode, number> {
  const skips = new Map<SkipCode, number>();
  for (const entry of markerListOf(text ?? '')) {
    const at = entry.lastIndexOf(':');
    const code = entry.slice(0, at);
    const count = countOrNone(entry.slice(at + 1));
    if (at > 0 && isSkipCode(code) && count !== undefined && !skips.has(code)) {
      skips.set(code, count);
    }
  }
  return skips;
}

function parseSlotLine(line: string): ParsedSlotLine | undefined {
  const words = wordsOf(line);
  const slot = words[1];
  if (words[0] !== SLOT_WORD || slot === undefined || slot.includes('=')) return undefined;
  const fields = fieldsOf(words.slice(2));
  const state = fields.get('state');
  const since = timeOf(fields.get('since'));
  const item = countOrNone(fields.get('item'));
  const runs = countOrNone(fields.get('runs'));
  return {
    slot,
    ...(isSlotState(state) ? { state } : {}),
    ...(since === undefined ? {} : { since }),
    ...(item === undefined ? {} : { item }),
    ...(runs === undefined ? {} : { runs }),
    skips: skipsOf(fields.get('skips')),
  };
}

export function parseSlotLines(body: string): readonly ParsedSlotLine[] {
  const seen = new Set<string>();
  const parsed: ParsedSlotLine[] = [];
  for (const line of body.split(/\r?\n/u).slice(1)) {
    const slot = parseSlotLine(line);
    if (slot !== undefined && !seen.has(slot.slot)) {
      seen.add(slot.slot);
      parsed.push(slot);
    }
  }
  return parsed;
}
