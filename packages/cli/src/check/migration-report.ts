import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

export interface FallbackSite {
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

export interface ReportFacts {
  readonly fallbacks: readonly FallbackSite[];
}

const REPORT_FILE = 'report.json';

function listOf(value: unknown): readonly unknown[] {
  return isArray(value) ? value : [];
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

export function readReport(cwd: string, ports: Ports): Op<ReportFacts | undefined> {
  return op('read-report')(async () => {
    const read = await attempt(async () => {
      const text = await ports.fs.readText(join(cwd, REPORT_DIR, REPORT_FILE));
      const parsed: unknown = JSON.parse(text);
      return isRecord(parsed) ? parsed : undefined;
    });
    if (read.kind !== 'ok' || read.value === undefined) return undefined;
    return { fallbacks: listOf(read.value['files']).flatMap(fallbacksOf) };
  });
}
