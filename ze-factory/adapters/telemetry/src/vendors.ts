import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import type { HarnessID } from '@better-effect/zf-model';
import type { SessionTelemetry } from './model.ts';
import { columnsText } from './render.ts';

export interface VendorRow {
  readonly vendor: string;
  readonly sessions: number;
  readonly errors: number;
  readonly modelCalls: number;
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export const COST_DIGITS = 2;

function harnessVendor(entries: readonly HarnessTelemetry[], harness: HarnessID): string {
  return entries.find((entry) => entry.harness === harness)?.vendor ?? harness;
}

export function vendorOfModel(
  entries: readonly HarnessTelemetry[],
  model: string,
): string | undefined {
  return entries.flatMap((entry) => entry.modelVendors).find((known) => known.pattern.test(model))
    ?.vendor;
}

export function vendorOf(entries: readonly HarnessTelemetry[], session: SessionTelemetry): string {
  const model = session.model ?? '';
  return vendorOfModel(entries, model) ?? harnessVendor(entries, session.key.harness);
}

function emptyRow(vendor: string): VendorRow {
  return {
    vendor,
    sessions: 0,
    errors: 0,
    modelCalls: 0,
    tokensIn: 0,
    tokensCached: 0,
    tokensOut: 0,
    cost: 0,
  };
}

function added(row: VendorRow, session: SessionTelemetry): VendorRow {
  const counts = session.counts;
  return {
    vendor: row.vendor,
    sessions: row.sessions + 1,
    errors: row.errors + counts.apiErrors,
    modelCalls: row.modelCalls + counts.modelCalls,
    tokensIn: row.tokensIn + counts.tokensIn,
    tokensCached: row.tokensCached + counts.tokensCached,
    tokensOut: row.tokensOut + counts.tokensOut,
    cost: row.cost + counts.cost,
  };
}

export function vendorRows(
  entries: readonly HarnessTelemetry[],
  sessions: readonly SessionTelemetry[],
): readonly VendorRow[] {
  const rows = new Map<string, VendorRow>();
  for (const session of sessions) {
    const vendor = vendorOf(entries, session);
    rows.set(vendor, added(rows.get(vendor) ?? emptyRow(vendor), session));
  }
  return [...rows.values()].toSorted((first, second) => first.vendor.localeCompare(second.vendor));
}

function header(): readonly string[] {
  return ['vendor', 'sessions', 'errors', 'model', 'tokens in/cached/out', 'cost'];
}

function cells(row: VendorRow): readonly string[] {
  return [
    row.vendor,
    String(row.sessions),
    String(row.errors),
    String(row.modelCalls),
    `${String(row.tokensIn)}/${String(row.tokensCached)}/${String(row.tokensOut)}`,
    row.cost > 0 ? row.cost.toFixed(COST_DIGITS) : '-',
  ];
}

export function vendorTable(rows: readonly VendorRow[]): string {
  return columnsText([header(), ...rows.map((row) => cells(row))]);
}
