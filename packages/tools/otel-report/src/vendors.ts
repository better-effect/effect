import type { Harness, SessionTelemetry } from './model.ts';

export interface VendorRow {
  readonly vendor: string;
  readonly sessions: number;
  readonly errors: number;
  readonly modelCalls: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export const COST_DIGITS = 2;

function modelVendors(): readonly (readonly [RegExp, string])[] {
  return [
    [/^claude/u, 'anthropic'],
    [/^(?:gpt|codex|o\d)/u, 'openai'],
    [/^grok/u, 'xai'],
    [/^glm/u, 'zhipu'],
    [/^gemini/u, 'google'],
  ];
}

function harnessVendor(harness: Harness): string {
  if (harness === 'claude') return 'anthropic';
  if (harness === 'codex') return 'openai';
  if (harness === 'grok') return 'xai';
  return harness;
}

export function vendorOf(session: SessionTelemetry): string {
  const model = session.model ?? '';
  const found = modelVendors().find(([pattern]) => pattern.test(model));
  return found === undefined ? harnessVendor(session.key.harness) : found[1];
}

function emptyRow(vendor: string): VendorRow {
  return { vendor, sessions: 0, errors: 0, modelCalls: 0, tokensIn: 0, tokensOut: 0, cost: 0 };
}

function added(row: VendorRow, session: SessionTelemetry): VendorRow {
  const counts = session.counts;
  return {
    vendor: row.vendor,
    sessions: row.sessions + 1,
    errors: row.errors + counts.apiErrors,
    modelCalls: row.modelCalls + counts.modelCalls,
    tokensIn: row.tokensIn + counts.tokensIn,
    tokensOut: row.tokensOut + counts.tokensOut,
    cost: row.cost + counts.cost,
  };
}

export function vendorRows(sessions: readonly SessionTelemetry[]): readonly VendorRow[] {
  const rows = new Map<string, VendorRow>();
  for (const session of sessions) {
    const vendor = vendorOf(session);
    rows.set(vendor, added(rows.get(vendor) ?? emptyRow(vendor), session));
  }
  return [...rows.values()].toSorted((first, second) => first.vendor.localeCompare(second.vendor));
}

function header(): readonly string[] {
  return ['vendor', 'sessions', 'errors', 'model', 'tokens in/out', 'cost'];
}

function cells(row: VendorRow): readonly string[] {
  return [
    row.vendor,
    String(row.sessions),
    String(row.errors),
    String(row.modelCalls),
    `${String(row.tokensIn)}/${String(row.tokensOut)}`,
    row.cost > 0 ? row.cost.toFixed(COST_DIGITS) : '-',
  ];
}

export function vendorTable(rows: readonly VendorRow[]): string {
  const lines = [header(), ...rows.map((row) => cells(row))];
  const widths = header().map((_, column) =>
    Math.max(...lines.map((line) => (line[column] ?? '').length)),
  );
  return lines
    .map((line) =>
      line
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}
