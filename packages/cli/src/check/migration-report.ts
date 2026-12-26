import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';
import { REPORT_DIR } from '../report.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

export interface FallbackSite {
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

export interface MarkedCall {
  readonly line: number;
  readonly op: string;
}

export interface MarkedFile {
  readonly file: string;
  readonly sha256After: string;
  readonly callsBefore: number;
  readonly marks: readonly MarkedCall[];
}

export interface ReportFacts {
  readonly fallbacks: readonly FallbackSite[];
  readonly markedFiles: readonly MarkedFile[];
}

interface FileMark extends MarkedCall {
  readonly file: string;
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

function markOf(entry: unknown): readonly FileMark[] {
  if (!isRecord(entry)) return [];
  const { file, line, op: name } = entry;
  return typeof file === 'string' && typeof line === 'number' && typeof name === 'string'
    ? [{ file, line, op: name }]
    : [];
}

function allUsableMarksOf(value: unknown): readonly FileMark[] | undefined {
  if (!isArray(value)) return undefined;
  const marks = value.flatMap(markOf);
  return marks.length === value.length ? marks : undefined;
}

function markedFileOf(record: unknown, marks: readonly FileMark[]): readonly MarkedFile[] {
  if (!isRecord(record)) return [];
  const { file, sha256After, idempotentCallsBefore: callsBefore } = record;
  if (typeof file !== 'string' || typeof sha256After !== 'string') return [];
  if (typeof callsBefore !== 'number') return [];
  return [{ file, sha256After, callsBefore, marks: marks.filter((mark) => mark.file === file) }];
}

export const readReport = (cwd: string, ports: Ports): Op<ReportFacts | undefined> =>
  op('readReport')(async (): Promise<ReportFacts | undefined> => {
    const read = await attempt(async () => {
      const text = await ports.fs.readText(join(cwd, REPORT_DIR, REPORT_FILE));
      const parsed: unknown = JSON.parse(text);
      return isRecord(parsed) ? parsed : undefined;
    });
    if (read.kind !== 'ok' || read.value === undefined) return undefined;
    const files = listOf(read.value['files']);
    const marks = allUsableMarksOf(read.value['idempotentMarks']);
    return {
      fallbacks: files.flatMap(fallbacksOf),
      markedFiles:
        marks === undefined ? [] : files.flatMap((record) => markedFileOf(record, marks)),
    };
  });
