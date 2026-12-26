import { isArray, isNumber, isString } from '@better-effect/kernel/guards';
import { detailNumber } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { Span } from './spans.ts';

const KIND: Readonly<RegExp> = Object.freeze(/^(?:gh|git)\.[a-z][a-z_.-]{0,55}$/u);

export interface CallRow extends Span {
  readonly kind: string;
}
export interface StepRow extends Span {
  readonly step: string;
}

function rowsOf(event: ReportEvent, key: string): readonly (readonly [string, number, number])[] {
  const listed = event.detail[key];
  if (!isArray(listed)) return [];
  return listed.flatMap((row: unknown) => {
    if (!isArray(row)) return [];
    const [name, offset, ms]: readonly unknown[] = row;
    const whole = isString(name) && isNumber(offset) && isNumber(ms) && ms >= 0;
    return whole ? [[name, offset, ms] as const] : [];
  });
}

export function callRowsOf(event: ReportEvent): readonly CallRow[] {
  const from = detailNumber(event, 'from');
  if (event.event !== 'call-times' || from === undefined) return [];
  return rowsOf(event, 'calls')
    .filter(([kind]) => KIND.test(kind))
    .map(([kind, offset, ms]) => ({ kind, from: from + offset, to: from + offset + ms }));
}

export function stepRowsOf(event: ReportEvent): readonly StepRow[] {
  const from = detailNumber(event, 'from');
  if (from === undefined) return [];
  return rowsOf(event, 'spans').map(([step, offset, ms]) => ({
    step,
    from: from + offset,
    to: from + offset + ms,
  }));
}
