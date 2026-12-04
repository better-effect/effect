import { join } from 'node:path';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report.ts';

export interface FallbackSite {
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

export interface ReportFacts {
  readonly fallbacks: readonly FallbackSite[];
}

const REPORT_FILE = 'report.json';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function whyOf(fallback: unknown): string {
  if (!isRecord(fallback)) return '';
  const { kind, reason } = fallback;
  return typeof kind === 'string' && typeof reason === 'string' ? ` (${kind}: ${reason})` : '';
}

function fallbackOf(file: string, site: unknown): readonly FallbackSite[] {
  if (!isRecord(site) || site['outcome'] !== 'fallback') return [];
  const line = site['line'];
  return typeof line === 'number' ? [{ file, line, why: whyOf(site['fallback']) }] : [];
}

function fallbacksOf(record: unknown): readonly FallbackSite[] {
  if (!isRecord(record)) return [];
  const file = record['file'];
  if (typeof file !== 'string') return [];
  return listOf(record['sites']).flatMap((site) => fallbackOf(file, site));
}

export async function readReport(cwd: string, ports: Ports): Promise<ReportFacts | undefined> {
  try {
    const text = await ports.fs.readText(join(cwd, REPORT_DIR, REPORT_FILE));
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return undefined;
    return { fallbacks: listOf(parsed['files']).flatMap(fallbacksOf) };
  } catch {
    return undefined;
  }
}
