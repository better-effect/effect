import { notImplemented } from '@better-effect/kernel';
import type { UsageEvent } from '@better-effect/tools-otel-report';
import type {
  ClaimMarker,
  ClaimWindow,
  CostInput,
  CostView,
  PriceRow,
  PriceTable,
} from './cost-model.ts';

export const parsePrices: (value: unknown) => PriceTable | undefined = notImplemented;

export const priceOf: (table: PriceTable, model: string) => PriceRow | undefined = notImplemented;

export const usageCost: (table: PriceTable, usage: UsageEvent) => number | undefined =
  notImplemented;

export const claimWindowsOf: (
  markers: readonly ClaimMarker[],
  now: number,
) => readonly ClaimWindow[] = notImplemented;

export const costView: (input: CostInput) => CostView = notImplemented;

export const costText: (view: CostView) => string = notImplemented;
