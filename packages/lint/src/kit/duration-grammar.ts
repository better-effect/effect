import { formatNumber } from './duration.ts';

/** Milliseconds per unit of the full duration text grammar (sub-millisecond units are fractions). */
export const GRAMMAR_UNIT_MS: Readonly<Record<string, number>> = {
  nano: 1e-6,
  micro: 1e-3,
  milli: 1,
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
};

/** Milliseconds per `Duration.<unit>(n)` constructor. */
export const CONSTRUCTOR_UNIT_MS: Readonly<Record<string, number>> = {
  millis: 1,
  seconds: 1_000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
  weeks: 604_800_000,
};

/** `<number>[ ]<unit>` with decimals and singular or plural units. */
const TEXT_FORM = /^(\d+(?:\.\d+)?) ?(nano|micro|milli|second|minute|hour|day|week)s?$/;

/** Source text of a millisecond value: thousands separators for integers, plain decimals otherwise. */
export function formatMilliseconds(value: number): string {
  return Number.isFinite(value) ? formatNumber(value) : 'Infinity';
}

/**
 * Millisecond value of a duration text of the full grammar (`1.5 hours`, `500 micros`, `10seconds`, `Infinity`),
 * or undefined when the text is outside it (compound texts, unknown units).
 */
export function durationTextToMs(text: string): number | undefined {
  if (text === 'Infinity') return Infinity;
  const match = TEXT_FORM.exec(text);
  const amount = match?.[1];
  const unit = match?.[2];
  if (amount === undefined || unit === undefined) return undefined;
  const perUnit = GRAMMAR_UNIT_MS[unit];
  if (perUnit === undefined) return undefined;
  return perUnit < 1 ? Number(amount) / Math.round(1 / perUnit) : Number(amount) * perUnit;
}
