import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt } from '@better-effect/zf-model';
import type { GateFinding } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { changedFilesOf } from './gate-affected.ts';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { namesOf } from './gate-remote.ts';
import type { Gate } from './gate-run.ts';
import type { Step } from './gate-types.ts';
import { plannedFilesOf } from './planned-files.ts';

const MAIN = 'origin/main';
const GATE = 'closed-folders';

export interface ClosedFolder {
  readonly folder: string;
  readonly instead: string;
}

const HEADING: Readonly<RegExp> = Object.freeze(/^#{1,6}\s/u);
const FILE_HEADING: Readonly<RegExp> = Object.freeze(/^#{3,6}\s/u);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:```|~~~)/u);
const BETWEEN_WORDS: Readonly<RegExp> = Object.freeze(/[\s`,()"'<>]+/u);
const WORD_END: Readonly<RegExp> = Object.freeze(/(?::\d[\d-]*|[.:;]+)$/u);
const OPEN_PATTERN: Readonly<RegExp> = Object.freeze(/[*{}]/u);
const GOES: Readonly<RegExp> = Object.freeze(
  /\b(?:removed?|removes|deleted?|deletes|moved?|moves|leaves|goes)\b/iu,
);

export function closedFoldersIn(text: string): readonly ClosedFolder[] | undefined {
  const parsed = parseJson(text);
  const root = parsed.kind === 'ok' ? parsed.value : undefined;
  const listed = isRecord(root) ? root['folders'] : undefined;
  if (!isArray(listed)) return undefined;
  const folders = listed.flatMap((entry): readonly ClosedFolder[] => {
    if (!isRecord(entry)) return [];
    const { folder, instead } = entry;
    const good = isString(folder) && isString(instead) && /^[^/].*\/$/u.test(folder);
    return good ? [{ folder, instead }] : [];
  });
  return folders.length === listed.length ? folders : undefined;
}

export function processPathListIn(text: string): readonly string[] {
  const parsed = parseJson(text);
  const root = parsed.kind === 'ok' ? parsed.value : undefined;
  const listed = isRecord(root) ? root['processPaths'] : undefined;
  return isArray(listed) ? listed.filter(isString).filter((entry) => entry !== '') : [];
}

const NEW: Readonly<RegExp> = Object.freeze(/\(new\b/iu);
const WHAT: Readonly<RegExp> = Object.freeze(/^\s*(?:[-*]\s+)?(?:\*\*)?What:.{0,100}/u);

interface Block {
  readonly heading: string;
  readonly lines: string[];
}

function blocksOf(text: string): readonly Block[] {
  const blocks: Block[] = [];
  let current: Block | undefined;
  let fenced = false;
  for (const line of text.split(/\r?\n/u)) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && HEADING.test(line)) {
      current = FILE_HEADING.test(line) ? { heading: line, lines: [] } : undefined;
      if (current !== undefined) blocks.push(current);
    } else if (!fenced) current?.lines.push(line);
  }
  return blocks;
}

function goes({ heading, lines }: Block): boolean {
  if (GOES.test(heading)) return true;
  return !NEW.test(heading) && lines.some((line) => GOES.test(WHAT.exec(line)?.[0] ?? ''));
}

function inFolder(file: string, folders: readonly ClosedFolder[]): ClosedFolder | undefined {
  return folders.find(({ folder }) => file.startsWith(folder));
}

export function plannedIn(text: string, folders: readonly ClosedFolder[]): readonly string[] {
  const found = blocksOf(text)
    .filter((block) => !goes(block))
    .flatMap((block) => block.heading.split(BETWEEN_WORDS))
    .map((word) => word.replace(WORD_END, ''))
    .filter((word) => !OPEN_PATTERN.test(word) && path.posix.extname(word) !== '')
    .filter((word) => inFolder(word, folders) !== undefined);
  return [...new Set(found)];
}

function listOn(git: GitPort, file: string): Op<string | undefined> {
  return op('gate-closed-folders-list')(async (ctx) => {
    const read = await ctx.use(attempt(git.showFile(MAIN, file)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

function absentAt(
  git: GitPort,
  ref: string,
  files: readonly string[],
): Op<readonly string[] | undefined> {
  return op('gate-closed-folders-absent')(async (ctx) => {
    const absent: string[] = [];
    for (const file of files) {
      const read = await ctx.use(attempt(git.showFile(ref, file)));
      if (read.kind === 'failed') return undefined;
      if (read.value === undefined) absent.push(file);
    }
    return absent;
  });
}

function unjudged(why: string): Step {
  return { kind: 'ok', notes: [`${GATE}: not checked, ${why}`], unjudged: true };
}

function placesOf(files: readonly string[], folders: readonly ClosedFolder[]): string {
  const used = folders.filter(({ folder }) => files.some((file) => file.startsWith(folder)));
  return used
    .map(({ folder, instead }) => `The folder ${folder} takes no new file. ${instead}`)
    .join(' ');
}

const PLAN_EXIT =
  'Move the file in the plan, with each line that names its path. When the plan takes the file away, write "(removed)" in the heading of its block. Then send the plan again.';
const RED_EXIT =
  'Move the file when the approved plan does not name its path. When the plan names it, no push can pass: hand the item back to plan with the plan-gap hand-off, with no push.';
const GREEN_EXIT =
  'Move the file when it is yours. When it is a frozen test or the approved plan names its path, no push can pass: hand the item back to plan with the plan-gap hand-off, with no push.';

export interface ClosedPlan {
  readonly git: GitPort;
  readonly file: string | undefined;
  readonly text: string;
  readonly labels?: readonly string[];
}

const PERSON_LINK: Readonly<RegExp> = Object.freeze(/#issuecomment-\d+/u);
const SYSTEM_CHANGE = 'system-change';
const PROCESS_EXIT =
  'Move it to its own process change, or link the comment of the person that allows it in the block of the file.';

function processPath(file: string, paths: readonly string[]): boolean {
  return paths.some((entry) => (entry.endsWith('/') ? file.startsWith(entry) : file === entry));
}

export function processPathsIn(
  text: string,
  labels: readonly string[],
  paths: readonly string[],
): readonly string[] {
  if (labels.includes(SYSTEM_CHANGE)) return [];
  const { files, redFiles } = plannedFilesOf(text);
  const own = files.filter((file) => processPath(file.path, paths));
  const allowed = own.filter((file) => PERSON_LINK.test(file.text)).map((file) => file.path);
  const listed = redFiles.filter((file) => processPath(file, paths));
  const named = [...own.map((file) => file.path), ...listed];
  return [...new Set(named)].filter((file) => !allowed.includes(file));
}

function planFindings(
  process: readonly string[],
  added: readonly string[],
  folders: readonly ClosedFolder[],
): readonly GateFinding[] {
  const listed = `The plan of a product change lists a process path: ${namesOf(process)}.`;
  const closed = `The plan lists a new file in a closed folder: ${namesOf(added)}. ${placesOf(added, folders)}`;
  return [
    ...(process.length === 0 ? [] : [findingOf(listed, [], PROCESS_EXIT)]),
    ...(added.length === 0 ? [] : [findingOf(closed, [], PLAN_EXIT)]),
  ];
}

export function closedFoldersInPlan(input: ClosedPlan): Op<Step> {
  return op('gate-closed-folders-plan')(async (ctx) => {
    if (input.file === undefined) return { kind: 'ok' };
    const list = await ctx.use(listOn(input.git, input.file));
    const folders = list === undefined ? undefined : closedFoldersIn(list);
    if (list === undefined || folders === undefined) {
      return unjudged(`the list ${input.file} cannot be read on ${MAIN}`);
    }
    const process = processPathsIn(input.text, input.labels ?? [], processPathListIn(list));
    const planned = plannedIn(input.text, folders);
    const added = await ctx.use(absentAt(input.git, MAIN, planned));
    const found = planFindings(process, added ?? [], folders);
    if (found.length > 0) return findingsFollowUp(GATE, found);
    return added === undefined ? unjudged('git could not read a planned file') : { kind: 'ok' };
  });
}

function presentOf(g: Gate, files: readonly string[]): Op<readonly string[]> {
  return op('gate-closed-folders-present')(async (ctx) => {
    const present: string[] = [];
    for (const file of files) {
      if (await ctx.use(g.d.exists(path.join(g.i.worktree, file)))) present.push(file);
    }
    return present;
  });
}

export function closedFolders(g: Gate): Op<Step> {
  return op('gate-closed-folders')(async (ctx) => {
    const { git } = g.d;
    const { closedFolders: file } = g.i.commands;
    if (file === undefined) return { kind: 'ok' };
    const list = await ctx.use(listOn(git, file));
    const folders = list === undefined ? undefined : closedFoldersIn(list);
    if (folders === undefined) return unjudged(`the list ${file} cannot be read on ${MAIN}`);
    const changed = await ctx.use(changedFilesOf(g));
    const fork = await ctx.use(attempt(git.mergeBase(g.i.worktree, MAIN)));
    if (changed === undefined || fork.kind === 'failed' || fork.value === undefined) {
      return unjudged('the changed files of the branch cannot be read');
    }
    const inside = [...changed].filter((name) => inFolder(name, folders) !== undefined);
    const added = await ctx.use(absentAt(git, fork.value, inside));
    if (added === undefined) return unjudged('git could not read a changed file');
    const kept = await ctx.use(presentOf(g, added));
    if (kept.length === 0) return { kind: 'ok' };
    const what = `The branch adds a file to a closed folder: ${namesOf(kept)}. ${placesOf(kept, folders)}`;
    return findingsFollowUp(GATE, [
      findingOf(what, [], g.i.state === 'red' ? RED_EXIT : GREEN_EXIT),
    ]);
  });
}
