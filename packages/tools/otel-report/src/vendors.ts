import { notImplemented } from '@better-effect/kernel';
import type { SessionTelemetry } from './model.ts';

export interface VendorRow {
  readonly vendor: string;
  readonly sessions: number;
  readonly errors: number;
  readonly modelCalls: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export const vendorOf: (session: SessionTelemetry) => string = notImplemented;

export const vendorRows: (sessions: readonly SessionTelemetry[]) => readonly VendorRow[] =
  notImplemented;

export const vendorTable: (rows: readonly VendorRow[]) => string = notImplemented;
