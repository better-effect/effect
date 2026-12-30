import type { JSONValue } from '@better-effect/zf-model';
import type { CoresView, ShortWidth } from './queue-width.ts';

const SECOND_MS = 1000;
const FULL_PERCENT = 100;

export type WidthView = Pick<CoresView, 'running' | 'others'> &
  Partial<Pick<CoresView, 'load' | 'freeMemory'>>;
export interface WidthNote {
  readonly told: (
    width: ShortWidth,
    view: WidthView,
    at: { readonly now: number; readonly waiting: number },
  ) => Record<string, JSONValue> | undefined;
}

function rounded(value: number): number {
  return Math.round(value * FULL_PERCENT) / FULL_PERCENT;
}

export function widthNote(everySeconds: number | undefined): WidthNote {
  let last: (ShortWidth & { readonly at: number }) | undefined;
  return {
    told: (width, view, { now, waiting }) => {
      if (everySeconds === undefined) return undefined;
      if (last?.lanes === width.lanes && last.by === width.by) return undefined;
      if (last !== undefined && now - last.at < everySeconds * SECOND_MS) return undefined;
      last = { ...width, at: now };
      const { running, others, load, freeMemory } = view;
      return {
        ...width,
        running,
        others,
        waiting,
        ...(load === undefined || Number.isNaN(load) ? {} : { load: rounded(load) }),
        ...(freeMemory === undefined
          ? {}
          : { freeMemoryPercent: Math.round(freeMemory * FULL_PERCENT) }),
      };
    },
  };
}
