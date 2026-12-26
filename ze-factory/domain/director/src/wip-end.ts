import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, RUN_FILES, wipBranchOf } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { KeptFile } from '@better-effect/zf-ports';
import { ACCEPTED_FILE } from './finish-intake.ts';
import type { FinishDeps } from './finish-types.ts';
import { appended, bounded } from './wip-push.ts';
import type { WipDeps } from './wip-push.ts';

export const WIP_FOLDER = '.wip';
export const WIP_END_FILE = 'wip-end.txt';
export const DRAFT_FILE = 'plan-draft.md';
export const KEPT_LOG_CHARS = 200_000;
const READ_MAX_BYTES = 16_777_216;
const PLAN_BODY = `${RUN_FILES.bodies}/plan.md`;
const HANDED: readonly string[] = Object.freeze(['handed-off', 'completed', 'no-turn']);
const GATE_LOG: Readonly<RegExp> = Object.freeze(/^gate-[\w.-]+\.log$/u);
const SHA_FORM: Readonly<RegExp> = Object.freeze(/^[0-9a-f]{40}$/u);

export type EndDeps = WipDeps & Pick<FinishDeps, 'files' | 'env'>;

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
  | { readonly kind: 'kept'; readonly sha: string; readonly fault: string | undefined }
  | { readonly kind: 'failed'; readonly why: string };

const OFF: WipEnd = Object.freeze({ kind: 'off' });

function folderOf(runID: string): string {
  return `${WIP_FOLDER}/${runID.replaceAll(/[^\w.-]+/gu, '-')}`;
}

export function publicText(d: Pick<EndDeps, 'mainClone' | 'env'>, text: string): string {
  const tokens =
    /\bgh[a-z]_[\w.-]{16,}|\bgithub_pat_\w{16,}|\bsk-[\w-]{16,}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/gu;
  const home = d.env['HOME'] ?? '';
  const short = text.replaceAll(d.mainClone, '<clone>');
  return (home.length > 1 ? short.replaceAll(home, '~') : short).replaceAll(tokens, '[token]');
}

function fileText(d: EndDeps, dir: string, name: string): Op<string | undefined> {
  return op('wip-file-text')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(dir, name, READ_MAX_BYTES)));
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

function gateLogs(d: EndDeps, runDir: string): Op<readonly KeptFile[]> {
  return op('wip-gate-logs')(async (ctx) => {
    const dir = `${runDir}/${RUN_FILES.logs}`;
    const names = await ctx.use(attempt(d.files.list(dir)));
    const kept: KeptFile[] = [];
    for (const name of names.kind === 'ok'
      ? names.value.filter((each) => GATE_LOG.test(each))
      : []) {
      const text = await ctx.use(fileText(d, dir, name));
      if (text !== undefined) {
        kept.push({ path: `${RUN_FILES.logs}/${name}`, text: text.slice(-KEPT_LOG_CHARS) });
      }
    }
    return kept;
  });
}

function endFiles(d: EndDeps, ask: EndAsk, fault: string | undefined): Op<readonly KeptFile[]> {
  return op('wip-end-files')(async (ctx) => {
    const result = await ctx.use(firstOf(d, ask.runDir, [RUN_FILES.result, ACCEPTED_FILE]));
    const drafted = ask.state === 'plan' && !HANDED.includes(ask.outcome);
    const draft = drafted ? await ctx.use(firstOf(d, ask.runDir, planBodyOf(result))) : undefined;
    const trace = [ask.text, ...faultLines(fault)].join('\n');
    const files: readonly KeptFile[] = [
      { path: 'trace.md', text: `${trace}\n` },
      ...(result === undefined ? [] : [{ path: RUN_FILES.result, text: result }]),
      ...(draft === undefined ? [] : [{ path: DRAFT_FILE, text: draft }]),
      ...(await ctx.use(gateLogs(d, ask.runDir))),
    ];
    const folder = folderOf(ask.runId);
    return files.map(({ path, text }) => ({
      path: `${folder}/${path}`,
      text: publicText(d, text),
    }));
  });
}

function endPushed(d: EndDeps, ask: EndAsk, files: readonly KeptFile[]): Op<string, GitError> {
  return appended(d, ask.issue, (tip) => {
    const base = tip ?? 'origin/main';
    return d.git.keptCommit({
      tree: base,
      parents: [base],
      files,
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
    if (SHA_FORM.test(sha)) return { kind: 'kept', sha, fault };
    const files = await ctx.use(endFiles(d, ask, fault));
    const done = await ctx.use(bounded(d, ask, endPushed(d, ask, files)));
    if (done.kind === 'failed') return done;
    await ctx.use(attempt(d.files.write(ask.runDir, WIP_END_FILE, `${done.value}\n`)));
    return { kind: 'kept', sha: done.value, fault };
  });
}

function faultLines(why: string | undefined): readonly string[] {
  return why === undefined ? [] : [`wip push failed: ${why}`];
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
        text.split('\n')[0] ?? '',
        `wip: branch=${wipBranchOf(ask.issue)} sha=${end.sha} folder=${folderOf(ask.runId)}`,
        ...faultLines(end.fault),
      ].join('\n');
    default:
      return end satisfies never;
  }
}
