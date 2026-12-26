import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { makeDirectory, movePath, parseJson, readText, writeFile } from '@better-effect/tools-io';
import type { TrackerError } from '@better-effect/zf-model';
import path from 'node:path';
import { numberField } from './row-fields.ts';

export const QUESTION_FILE_VERSION = 1;

export interface QuestionScanInput {
  readonly file?: string;
}

export interface ScanMark {
  readonly queue: number;
  readonly commentsMax: number;
  readonly scannedAt: number;
}

function rowIn(file: string): unknown {
  const text = readText(file);
  const parsed = text.kind === 'ok' ? parseJson(text.value) : undefined;
  return parsed?.kind === 'ok' ? parsed.value : undefined;
}

function markIn(row: unknown): ScanMark | undefined {
  if (!isRecord(row) || row['version'] !== QUESTION_FILE_VERSION) return undefined;
  const queue = numberField(row, 'queue');
  const commentsMax = numberField(row, 'commentsMax');
  const scannedAt = numberField(row, 'scannedAt');
  if (queue === undefined || commentsMax === undefined || scannedAt === undefined) return undefined;
  return { queue, commentsMax, scannedAt };
}

export function loadMark(
  file: string | undefined,
  queue: number,
  window: { readonly now: number; readonly ms: number },
): ScanMark | undefined {
  const mark = markIn(file === undefined ? undefined : rowIn(file));
  if (mark?.queue !== queue) return undefined;
  const age = window.now - mark.scannedAt;
  return age >= 0 && age < window.ms ? mark : undefined;
}

export function saveMark(file: string | undefined, mark: ScanMark): boolean {
  if (file === undefined || makeDirectory(path.dirname(file)).kind !== 'ok') return false;
  const temp = `${file}.tmp`;
  const text = JSON.stringify({ version: QUESTION_FILE_VERSION, ...mark });
  return writeFile(temp, text).kind === 'ok' && movePath(temp, file).kind === 'ok';
}

export function createdPath(api: string, rows: number): string {
  return `${api}/issues/comments?sort=created&direction=desc&per_page=${String(rows)}`;
}

export interface CreatedPage {
  readonly rows: number;
  readonly max: number;
  readonly oldest: number;
}

export function oldestOf(lines: readonly unknown[]): number | undefined {
  const times = lines.map((row) =>
    isRecord(row) && typeof row['created_at'] === 'string'
      ? Date.parse(row['created_at'])
      : Number.NaN,
  );
  return times.some((at) => Number.isNaN(at)) ? undefined : Math.min(...times);
}

export function pagesBack(input: {
  readonly from: number;
  readonly page: number;
  readonly max: number;
  readonly width: number;
  readonly most: number;
  readonly fullPage: number;
  readonly read: (page: number) => Op<CreatedPage, TrackerError>;
  readonly reached: (page: number, max: number) => void;
}): Op<number | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('question-pages-back')(async (ctx) => {
    let { page, max } = input;
    while (page <= input.most) {
      const width = page === 1 ? 1 : input.width;
      const wave = Array.from({ length: width }, (_, index) => input.read(page + index));
      const pages = await ctx.use(all(wave, { concurrency: width }));
      max = Math.max(max, ...pages.map((each) => each.max));
      page += width;
      if (pages.some((each) => each.rows < input.fullPage || each.oldest < input.from)) return max;
      input.reached(page, max);
    }
    return undefined;
  });
}
