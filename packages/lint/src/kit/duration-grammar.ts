import { formatNumber } from './duration.ts';

export const GRAMMAR_UNIT_MS: Readonly<Record<string, number>> = Object.freeze({
  nano: 1e-6,
  micro: 1e-3,
  milli: 1,
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
});

export const CONSTRUCTOR_UNIT_MS: Readonly<Record<string, number>> = Object.freeze({
  millis: 1,
  seconds: 1_000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
  weeks: 604_800_000,
});

const TEXT_FORM = Object.freeze(
  /^(\d+(?:\.\d+)?) ?(nano|micro|milli|second|minute|hour|day|week)s?$/,
);

export function formatMilliseconds(value: number): string {
  return Number.isFinite(value) ? formatNumber(value) : 'Infinity';
}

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
