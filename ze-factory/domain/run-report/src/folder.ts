import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES, tried } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';

export const ACCEPTED_FILE = 'result-accepted.json';
const ROUND_FILE: Readonly<RegExp> = Object.freeze(/^work-order-(\d+)\.md$/u);
const RESULT_FILE: Readonly<RegExp> = Object.freeze(/^result-(\d+)\.json$/u);
const CAUSE_LINE = 2;

export type ReportFiles = Pick<RunFiles, 'readText' | 'list' | 'modifiedAt'>;

export interface FolderFacts {
  readonly orderAt: number | undefined;
  readonly firstResultAt: number | undefined;
  readonly acceptedAt: number | undefined;
  readonly endedAt: number | undefined;
  readonly state: string | undefined;
  readonly model: string | undefined;
  readonly issue: number | undefined;
  readonly swapTo?: string | undefined;
  readonly swapRow?: string | undefined;
  readonly summary?: string | undefined;
  readonly causes: readonly string[];
  readonly unreadable: number;
}

interface Counted<A> {
  readonly value: A;
  readonly unreadable: number;
}

function timeOf(files: ReportFiles, file: string): Op<Counted<number | undefined>> {
  return op('report-file-time')(async (ctx) => {
    const read = await ctx.use(tried(files.modifiedAt(file)));
    return read.ok ? { value: read.value, unreadable: 0 } : { value: undefined, unreadable: 1 };
  });
}

function textOf(files: ReportFiles, file: string): Op<Counted<string | undefined>> {
  return op('report-file-text')(async (ctx) => {
    const read = await ctx.use(tried(files.readText(file)));
    return read.ok ? { value: read.value, unreadable: 0 } : { value: undefined, unreadable: 1 };
  });
}

function namesOf(files: ReportFiles, dir: string): Op<Counted<readonly string[]>> {
  return op('report-folder-list')(async (ctx) => {
    const read = await ctx.use(tried(files.list(dir)));
    return read.ok ? { value: read.value, unreadable: 0 } : { value: [], unreadable: 1 };
  });
}

function numberedOf(names: readonly string[], pattern: Readonly<RegExp>): readonly string[] {
  return names
    .map((name) => ({ name, round: Number(pattern.exec(name)?.[1] ?? Number.NaN) }))
    .filter((entry) => Number.isFinite(entry.round))
    .toSorted((left, right) => left.round - right.round)
    .map((entry) => entry.name);
}

function orderFactsOf(text: string | undefined): Pick<FolderFacts, 'state' | 'model' | 'issue'> {
  const parsed = text === undefined ? undefined : parseJson(text);
  const value = parsed?.kind === 'ok' ? parsed.value : undefined;
  if (!isRecord(value)) return { state: undefined, model: undefined, issue: undefined };
  const issue = value['issue'];
  const number = isRecord(issue) ? issue['number'] : issue;
  return {
    state: isString(value['state']) ? value['state'] : undefined,
    model: isString(value['model']) ? value['model'] : undefined,
    issue: isNumber(number) ? number : undefined,
  };
}

function swapOf(effects: unknown): Readonly<Record<string, unknown>> {
  const list: readonly unknown[] = Array.isArray(effects) ? effects : [];
  return list.filter(isRecord).find((effect) => effect['kind'] === 'swap-state-label') ?? {};
}

type AcceptedFacts = Pick<FolderFacts, 'swapTo' | 'swapRow' | 'summary'>;

export function acceptedFactsOf(text: string | undefined): AcceptedFacts {
  const parsed = text === undefined ? undefined : parseJson(text);
  if (parsed?.kind !== 'ok' || !isRecord(parsed.value)) return {};
  const { effects, summary } = parsed.value;
  const { to, row } = swapOf(effects);
  return {
    ...(isString(to) ? { swapTo: to } : {}),
    ...(isString(row) ? { swapRow: row } : {}),
    ...(isString(summary) ? { summary } : {}),
  };
}

export function swapTargetOf(text: string | undefined): string | undefined {
  return acceptedFactsOf(text).swapTo;
}

function causesOf(
  files: ReportFiles,
  dir: string,
  names: readonly string[],
): Op<Counted<readonly string[]>> {
  return op('report-round-causes')(async (ctx) => {
    const causes: string[] = [];
    let unreadable = 0;
    for (const name of numberedOf(names, ROUND_FILE)) {
      const read = await ctx.use(textOf(files, `${dir}/${name}`));
      unreadable += read.unreadable;
      const line = read.value?.split('\n')[CAUSE_LINE];
      if (line !== undefined && line.trim() !== '') causes.push(line.trim());
      else if (read.value !== undefined) unreadable += 1;
    }
    return { value: causes, unreadable };
  });
}

export function folderFacts(files: ReportFiles, dir: string): Op<FolderFacts> {
  return op('report-folder-facts')(async (ctx) => {
    const names = await ctx.use(namesOf(files, dir));
    const first = numberedOf(names.value, RESULT_FILE)[0] ?? RUN_FILES.result;
    const order = await ctx.use(timeOf(files, `${dir}/${RUN_FILES.orderText}`));
    const result = await ctx.use(timeOf(files, `${dir}/${first}`));
    const accepted = await ctx.use(timeOf(files, `${dir}/${ACCEPTED_FILE}`));
    const ended = await ctx.use(timeOf(files, `${dir}/${RUN_FILES.ended}`));
    const json = await ctx.use(textOf(files, `${dir}/${RUN_FILES.order}`));
    const causes = await ctx.use(causesOf(files, dir, names.value));
    const verdict = await ctx.use(textOf(files, `${dir}/${ACCEPTED_FILE}`));
    const parts = [names, order, result, accepted, ended, json, causes, verdict];
    const missing = names.value.length === 0 ? 1 : 0;
    return {
      orderAt: order.value,
      firstResultAt: result.value,
      acceptedAt: accepted.value,
      endedAt: ended.value,
      ...orderFactsOf(json.value),
      ...acceptedFactsOf(verdict.value),
      causes: causes.value,
      unreadable: parts.reduce((total, part) => total + part.unreadable, missing),
    };
  });
}
