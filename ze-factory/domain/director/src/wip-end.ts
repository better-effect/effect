import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, RUN_FILES, wipBranchOf } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { KeptFile } from '@better-effect/zf-ports';
import { ACCEPTED_FILE } from './finish-intake.ts';
import type { FinishDeps } from './finish-types.ts';
import { keptText } from './public-text.ts';
import { appended, bounded } from './wip-push.ts';
import type { WipDeps } from './wip-push.ts';

export const WIP_FOLDER = '.wip';
export const WIP_END_FILE = 'wip-end.txt';
export const DRAFT_FILE = 'plan-draft.md';
export const KEPT_LOG_CHARS = 200_000;
const LOG_READ_BYTES = 16_777_216;
const KEPT_FILE_MAX = 1_048_576;
const TRACE_FILE = 'trace.md';
const PLAN_BODY = `${RUN_FILES.bodies}/plan.md`;
const HANDED: readonly string[] = Object.freeze(['handed-off', 'completed', 'no-turn']);
const GATE_LOG: Readonly<RegExp> = Object.freeze(/^gate-[\w.-]+\.log$/u);
const SHA_FORM: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);

export type EndDeps = WipDeps & Pick<FinishDeps, 'files'>;

export interface EndAsk {
  readonly slot: string;
  readonly issue: number;
  readonly runId: string;
  readonly runDir: string;
  readonly state: string;
  readonly outcome: string;
  readonly text: string;
}

export type WipEnd =
  | { readonly kind: 'off' }
  | {
      readonly kind: 'kept';
      readonly sha: string;
      readonly lines: readonly string[];
      readonly whole: boolean;
    }
  | { readonly kind: 'failed'; readonly why: string };

const OFF: WipEnd = Object.freeze({ kind: 'off' });

function folderOf(runID: string): string {
  return `${WIP_FOLDER}/${runID.replaceAll(/[^\w.-]+/gu, '-')}`;
}

interface RawFile extends KeptFile {
  readonly max: number;
}

interface EndFiles {
  readonly files: readonly KeptFile[];
  readonly lost: readonly string[];
}

function fileText(
  d: EndDeps,
  dir: string,
  name: string,
  maxBytes = KEPT_FILE_MAX,
): Op<string | undefined> {
  return op('wip-file-text')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(dir, name, maxBytes)));
    if (read.kind === 'failed' || read.value.kind === 'missing') return undefined;
    return read.value.kind === 'text' ? read.value.text : `[not kept: ${read.value.why}]\n`;
  });
}

function firstOf(d: EndDeps, dir: string, names: readonly string[]): Op<string | undefined> {
  return op('wip-first-of')(async (ctx) => {
    for (const name of names) {
      const text = await ctx.use(fileText(d, dir, name));
      if (text !== undefined) return text;
    }
    return undefined;
  });
}

function planBodyOf(result: string | undefined): readonly string[] {
  const parsed = parseJson(result ?? '');
  const effects = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['effects'] : [];
  const list: readonly unknown[] = Array.isArray(effects) ? effects : [];
  const named = list.flatMap((effect) => {
    if (!isRecord(effect) || effect['kind'] !== 'edit-issue-body') return [];
    const file = effect['bodyFile'];
    return isString(file) ? [file] : [];
  });
  return [...named, PLAN_BODY];
}

function maskedFiles(d: EndDeps, raw: readonly RawFile[]): Op<EndFiles> {
  return op('wip-masked-files')(async (ctx) => {
    const files: KeptFile[] = [];
    const lost: string[] = [];
    for (const { path, text, max } of raw) {
      const safe = await ctx.use(keptText(d, text, max));
      if (safe === undefined) lost.push(path);
      else files.push({ path, text: safe });
    }
    return { files, lost };
  });
}

function bothOf(one: EndFiles, two: EndFiles): EndFiles {
  return { files: [...one.files, ...two.files], lost: [...one.lost, ...two.lost] };
}

function gateLogs(d: EndDeps, runDir: string): Op<EndFiles> {
  return op('wip-gate-logs')(async (ctx) => {
    const dir = `${runDir}/${RUN_FILES.logs}`;
    const names = await ctx.use(attempt(d.files.list(dir)));
    let kept: EndFiles = { files: [], lost: [] };
    for (const name of names.kind === 'ok'
      ? names.value.filter((each) => GATE_LOG.test(each))
      : []) {
      const text = await ctx.use(fileText(d, dir, name, LOG_READ_BYTES));
      if (text === undefined) continue;
      const path = `${RUN_FILES.logs}/${name}`;
      kept = bothOf(kept, await ctx.use(maskedFiles(d, [{ path, text, max: KEPT_LOG_CHARS }])));
    }
    return kept;
  });
}

function endFiles(d: EndDeps, ask: EndAsk, fault: string | undefined): Op<EndFiles> {
  return op('wip-end-files')(async (ctx) => {
    const result = await ctx.use(firstOf(d, ask.runDir, [RUN_FILES.result, ACCEPTED_FILE]));
    const drafted = ask.state === 'plan' && !HANDED.includes(ask.outcome);
    const draft = drafted ? await ctx.use(firstOf(d, ask.runDir, planBodyOf(result))) : undefined;
    const max = KEPT_FILE_MAX;
    const data = await ctx.use(
      maskedFiles(d, [
        ...(result === undefined ? [] : [{ path: RUN_FILES.result, text: result, max }]),
        ...(draft === undefined ? [] : [{ path: DRAFT_FILE, text: draft, max }]),
      ]),
    );
    const kept = bothOf(data, await ctx.use(gateLogs(d, ask.runDir)));
    const text = [ask.text, ...faultLines(fault), ...lostLines(kept.lost), ''].join('\n');
    return bothOf(await ctx.use(maskedFiles(d, [{ path: TRACE_FILE, text, max }])), kept);
  });
}

function endPushed(d: EndDeps, ask: EndAsk, files: readonly KeptFile[]): Op<string, GitError> {
  const folder = folderOf(ask.runId);
  return appended(d, ask.issue, (tip) => {
    const base = tip ?? 'origin/main';
    return d.git.keptCommit({
      tree: base,
      parents: [base],
      files: files.map(({ path, text }) => ({ path: `${folder}/${path}`, text })),
      message: `chore(wip): keep the data of run ${ask.runId}`,
    });
  });
}

export function endCommit(d: EndDeps, ask: EndAsk): Op<WipEnd> {
  return op('wip-end-commit')(async (ctx) => {
    const { wip } = d;
    if (wip === undefined || ask.state === 'job') return OFF;
    const fault = wip.faults.get(ask.runId);
    const before = await ctx.use(attempt(d.files.read(ask.runDir, WIP_END_FILE)));
    const sha = before.kind === 'ok' ? (before.value ?? '').trim() : '';
    if (SHA_FORM.test(sha)) return { kind: 'kept', sha, lines: faultLines(fault), whole: false };
    const { files, lost } = await ctx.use(endFiles(d, ask, fault));
    const done = await ctx.use(bounded(d, ask, endPushed(d, ask, files)));
    wip.spent.delete(ask.runId);
    if (done.kind === 'failed') return done;
    if (lost.length === 0) {
      await ctx.use(attempt(d.files.write(ask.runDir, WIP_END_FILE, `${done.value}\n`)));
    }
    const lines = [...faultLines(fault), ...lostLines(lost)];
    return { kind: 'kept', sha: done.value, lines, whole: lost.includes(TRACE_FILE) };
  });
}

function faultLines(why: string | undefined): readonly string[] {
  return why === undefined ? [] : [`wip push failed: ${why}`];
}

function lostLines(lost: readonly string[]): readonly string[] {
  return lost.map((path) => `wip file not kept: ${path} (the mask failed)`);
}

export function traceComment(
  ask: Pick<EndAsk, 'issue' | 'runId'>,
  end: WipEnd,
  text: string,
): string {
  switch (end.kind) {
    case 'off':
      return text;
    case 'failed':
      return [text, ...faultLines(end.why)].join('\n');
    case 'kept':
      return [
        end.whole ? text : (text.split('\n')[0] ?? ''),
        `wip: branch=${wipBranchOf(ask.issue)} sha=${end.sha} folder=${folderOf(ask.runId)}`,
        ...end.lines,
      ].join('\n');
    default:
      return end satisfies never;
  }
}
