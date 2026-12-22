import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  IssueSnapshot,
  ItemSnapshot,
  OrderInput,
  PullCheck,
  QueueState,
  StateError,
  TrackerError,
  TransitionRow,
  WorkState,
} from '@better-effect/zf-model';
import { LINKED_FILE, LINKED_WHAT, linkedIssuesText } from './linked-issues.ts';
import type {
  GitPort,
  IssueTrackerPort,
  MergeQueuePort,
  PullRequestPort,
} from '@better-effect/zf-ports';
import { groupFacts, removedAtOf } from './queue-group.ts';
import type { GroupFacts } from './queue-group.ts';
import { FAILED_EXCLUDED } from './route.ts';
import type { Marker, MarkerText } from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';
import { attemptGit } from '@better-effect/zf-model';
import { checkStateOf } from './snapshot.ts';
import { cutJSONList, cutNote, cutTail, LIST_NOTE, logTail, shortened } from './input-cut.ts';
import { INPUT_FILE_LIMIT } from './input-bounds.ts';
import {
  HISTORY_FILE,
  HISTORY_WHAT,
  THREADS_FILE,
  THREADS_WHAT,
  historyText,
  threadsText,
  wantsHistory,
  wantsThreads,
} from './thread-inputs.ts';
import { NEXT_QUESTION_FILE, NEXT_QUESTION_WHAT, nextQuestionText } from './next-question.ts';

export interface TransitionRowView extends TransitionRow {
  readonly text?: string;
}
export interface InputFile {
  readonly name: string;
  readonly path: string;
  readonly what: string;
  readonly text: string;
}
export type DiffRead =
  | { readonly kind: 'diff'; readonly patch: string; readonly files: readonly string[] }
  | { readonly kind: 'unreadable'; readonly text: string };
export interface InputFacts {
  readonly state: WorkState;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly rows: readonly TransitionRowView[];
  readonly failedLogs: ReadonlyMap<number, string>;
  readonly diff: DiffRead | undefined;
  readonly group?: GroupFacts | undefined;
  readonly linked?: string | undefined;
  readonly nextQuestion?: string | undefined;
  readonly threads?: string | undefined;
  readonly history?: string | undefined;
}
export interface CollectInput {
  readonly state: WorkState;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly markerTexts: readonly MarkerText[];
  readonly rows: readonly TransitionRowView[];
  readonly mainClone: string;
  readonly branch: string;
  readonly questionQueue: number;
}

export const INPUTS_FOLDER = 'inputs';
const JSON_INDENT = 2;
const ISSUE_COMMENTS_WHAT = `Every comment of the issue, oldest first, with the trust of its author. ${LIST_NOTE}`;
const CLAIM_KEYS: readonly string[] = Object.freeze(['claim', 'released']);

function json(value: unknown): string {
  return `${JSON.stringify(value, undefined, JSON_INDENT)}\n`;
}

function file(name: string, what: string, text: string): InputFile {
  return { name, path: `${INPUTS_FOLDER}/${name}`, what, text };
}

export function lastLines(text: string, count: number): string {
  const lines = text.split('\n');
  return lines.length <= count ? text : lines.slice(lines.length - count).join('\n');
}

export function failedRuns(checks: readonly PullCheck[]): readonly number[] {
  const ids = checks
    .filter(
      (check) =>
        checkStateOf(check) === 'failure' &&
        !FAILED_EXCLUDED.includes(check.name) &&
        check.runId !== null,
    )
    .map((check) => check.runId)
    .filter((id): id is number => id !== null);
  return [...new Set(ids)];
}

export function issueText(issue: IssueSnapshot): string {
  return `# #${String(issue.number)} ${issue.title}\n${issue.url}\nState: ${issue.state}. Labels: ${issue.labels.join(', ')}.\n\n${issue.body}\n`;
}

function issueFile(snapshot: ItemSnapshot): InputFile {
  return file(
    'issue.md',
    'The title, state, labels and body of the issue.',
    issueText(snapshot.issue),
  );
}

function trustedSource(snapshot: ItemSnapshot, marker: Marker): boolean {
  if (marker.on === 'issue') {
    return snapshot.issueComments.some((c) => c.id === marker.id && c.trusted);
  }
  return marker.kind === 'review'
    ? (snapshot.pull?.reviews ?? []).some((r) => r.id === marker.id && r.trusted)
    : snapshot.pullComments.some((c) => c.id === marker.id && c.trusted);
}

export function decideCommentFiles(
  snapshot: ItemSnapshot,
  markers: readonly Marker[],
): readonly InputFile[] {
  const comments = snapshot.issueComments.map((c) => ({
    id: c.id,
    url: c.url,
    author: c.author,
    created: c.createdAt,
    updated: c.updatedAt,
    body: c.body,
    trusted: c.trusted,
  }));
  const trusted = markers.filter((marker) => trustedSource(snapshot, marker));
  const lines = trusted.map((m) => `${m.createdAt} ${m.key} ${m.on} ${m.url} ${m.firstLine}`);
  const claims = trusted
    .filter((m) => CLAIM_KEYS.includes(m.key))
    .map((m) => {
      const updated = snapshot.issueComments.find((c) => c.id === m.id)?.updatedAt ?? m.createdAt;
      return `${m.createdAt} ${String(m.id)} ${m.url} ${updated} ${m.firstLine}`;
    });
  return [
    file(
      'issue-comments.json',
      ISSUE_COMMENTS_WHAT,
      json(cutJSONList('comments', comments, shortened).value),
    ),
    file(
      'markers.txt',
      'One line per marker of the issue and the PR, oldest first. Only the markers of trusted authors are listed.',
      `${lines.join('\n')}\n`,
    ),
    file(
      'claim-markers.txt',
      'The claim and released markers, oldest first.',
      `${claims.join('\n')}\n`,
    ),
  ];
}

function pullFiles(snapshot: ItemSnapshot): readonly InputFile[] {
  const { pull } = snapshot;
  if (pull === undefined) return [];
  const view = {
    number: pull.number,
    title: pull.title,
    body: pull.body,
    draft: pull.draft,
    state: pull.state,
    mergeable: pull.mergeable,
    mergeState: pull.mergeState,
    branch: pull.branch,
    headSha: pull.headSha,
  };
  const checks = pull.checks.map((c) => ({ name: c.name, state: checkStateOf(c), link: c.link }));
  return [
    file(
      'pr.json',
      'The PR: number, title, body, draft, merge state, head branch and commit.',
      json(view),
    ),
    file(
      'pr-comments.json',
      `Every comment of the PR. ${LIST_NOTE}`,
      json(cutJSONList('comments', snapshot.pullComments, shortened).value),
    ),
    file(
      'pr-reviews.json',
      `Every review of the PR. ${LIST_NOTE}`,
      json(cutJSONList('reviews', pull.reviews, shortened).value),
    ),
    file(
      'pr-review-comments.json',
      `Every inline review comment of the PR. ${LIST_NOTE}`,
      json(cutJSONList('comments', pull.reviewComments, shortened).value),
    ),
    file(
      'pr-checks.json',
      `Each check of the head. ${LIST_NOTE}`,
      json(cutJSONList('checks', checks, (item) => item).value),
    ),
  ];
}

function diffFiles(diff: DiffRead | undefined): readonly InputFile[] {
  if (diff === undefined) return [];
  const what = 'The change of the branch against main, and its file list.';
  return diff.kind === 'diff'
    ? [
        file('diff.patch', what, diff.patch),
        file('files-changed.txt', what, `${diff.files.join('\n')}\n`),
      ]
    : [file('files-changed.txt', what, `not readable: ${diff.text}\n`)];
}

function transitionsFile(state: WorkState, rows: readonly TransitionRowView[]): InputFile {
  const own = rows.filter((row) => row.from.includes(state));
  const body = own.map(
    (row) =>
      row.text ??
      `- ${row.key}: ${row.from.join(', ')} to ${row.to}${row.event === undefined ? '' : ` on ${row.event}`}`,
  );
  return file(
    'transitions.md',
    'The rows of the transition table that start in this state.',
    `# Rows whose From holds ${state}\n\n${body.join('\n')}\n`,
  );
}

export function inputFilesOf(facts: InputFacts): readonly InputFile[] {
  const { state, snapshot } = facts;
  const deps = file('dependencies.json', 'The blockers of the issue.', json(snapshot.blockers));
  const transitions = transitionsFile(state, facts.rows);
  const linked = facts.linked === undefined ? [] : [file(LINKED_FILE, LINKED_WHAT, facts.linked)];
  const history =
    facts.history === undefined ? [] : [file(HISTORY_FILE, HISTORY_WHAT, facts.history)];
  const threads =
    facts.threads === undefined ? [] : [file(THREADS_FILE, THREADS_WHAT, facts.threads)];
  const question =
    facts.nextQuestion === undefined
      ? []
      : [file(NEXT_QUESTION_FILE, NEXT_QUESTION_WHAT, facts.nextQuestion)];
  if (state === 'decide') return [issueFile(snapshot), deps, ...linked, ...question, transitions];
  const logs = [...facts.failedLogs].map(([run, text]) =>
    file(`failed-logs/${String(run)}.log`, `The failed steps of CI run ${String(run)}.`, text),
  );
  return [
    issueFile(snapshot),
    ...decideCommentFiles(snapshot, facts.markers),
    deps,
    ...linked,
    ...history,
    ...pullFiles(snapshot),
    ...threads,
    ...logs,
    ...diffFiles(facts.diff),
    ...(facts.queue === undefined
      ? []
      : [
          file(
            'queue-state.json',
            'The PR in the merge queue. After a removal it holds `groupChecks`: the runs of the merge group, or `error`. A failed run has its log in `failed-logs/`, at most 10 logs; `logOmitted` marks the others.',
            json(
              facts.group === undefined
                ? facts.queue
                : { ...facts.queue, groupChecks: facts.group.checks },
            ),
          ),
        ]),
    ...question,
    transitions,
  ];
}

function readLog(tracker: PullRequestPort, run: number): Op<string> {
  return recover(
    map(tracker.failedLog(run), (text) => logTail(text)),
    {
      TrackerError: (error: TrackerError): string =>
        `request failed: ${error.class}: ${error.message}\n`,
    },
  );
}

function readDiff(git: GitPort, input: CollectInput): Op<DiffRead | undefined> {
  return op('read-diff')(async (ctx) => {
    const remote = await ctx.use(attemptGit(git.remoteHead(input.branch)));
    if (!remote.ok) return { kind: 'unreadable', text: remote.detail };
    if (remote.value === undefined) return undefined;
    const range = `origin/main...origin/${input.branch}`;
    const patch = await ctx.use(attemptGit(git.diff(input.mainClone, range, false)));
    const names = await ctx.use(attemptGit(git.diff(input.mainClone, range, true)));
    if (!patch.ok) return { kind: 'unreadable', text: patch.detail };
    if (!names.ok) return { kind: 'unreadable', text: names.detail };
    return {
      kind: 'diff',
      patch: patch.value,
      files: names.value.split('\n').filter((l) => l !== ''),
    };
  });
}

interface LogFacts {
  readonly failedLogs: Map<number, string>;
  readonly group: GroupFacts | undefined;
}

function checkLogs(
  tracker: IssueTrackerPort & PullRequestPort,
  input: CollectInput,
): Op<Map<number, string>> {
  return op('check-logs')(async (ctx) => {
    const logs = new Map<number, string>();
    if (input.state === 'decide') return logs;
    for (const run of failedRuns(input.snapshot.pull?.checks ?? [])) {
      logs.set(run, await ctx.use(readLog(tracker, run)));
    }
    return logs;
  });
}

function groupOf(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  input: CollectInput,
): Op<GroupFacts | undefined> {
  return op('group-of')(async (ctx) => {
    const removedAt = input.queue === undefined ? undefined : removedAtOf(input.queue);
    const pullNumber = input.snapshot.pull?.number;
    if (removedAt === undefined || pullNumber === undefined) return undefined;
    return await ctx.use(
      groupFacts(tracker, pullNumber, removedAt, (run) => readLog(tracker, run)),
    );
  });
}

function readLogs(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  input: CollectInput,
): Op<LogFacts> {
  return op('read-logs')(async (ctx) => {
    const failedLogs = await ctx.use(checkLogs(tracker, input));
    const group = await ctx.use(groupOf(tracker, input));
    for (const [run, text] of group?.logs ?? []) {
      if (!failedLogs.has(run)) failedLogs.set(run, text);
    }
    return { failedLogs, group };
  });
}

export function collectInputs(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  git: GitPort,
  input: CollectInput,
): Op<readonly InputFile[]> {
  return op('collect-inputs')(async (ctx) => {
    const { failedLogs, group } = await ctx.use(readLogs(tracker, input));
    const diff = input.state === 'decide' ? undefined : await ctx.use(readDiff(git, input));
    const linked = await ctx.use(linkedIssuesText(tracker, input.markerTexts, input.snapshot));
    const nextQuestion = await ctx.use(nextQuestionText(tracker, input.questionQueue));
    const pull = input.snapshot.pull?.number;
    const threads = wantsThreads(input.state, pull)
      ? await ctx.use(threadsText(tracker, pull))
      : undefined;
    const history = wantsHistory(input.state)
      ? await ctx.use(historyText(tracker, input.snapshot.issue.number))
      : undefined;
    return inputFilesOf({
      ...input,
      failedLogs,
      diff,
      group,
      linked,
      nextQuestion,
      threads,
      history,
    });
  });
}

function whereOf(name: string): string {
  if (name === 'diff.patch' || name === 'files-changed.txt') {
    return 'read the rest in a scratch worktree with git diff';
  }
  if (name.startsWith('failed-logs/')) return 'open the link of the check in pr-checks.json';
  return 'ask for a narrower input with a request';
}

export function writeInputs(
  files: RunFiles,
  runDir: string,
  list: readonly InputFile[],
): Op<readonly OrderInput[], StateError> {
  return op<{ errors: StateError }>('write-inputs')(async (ctx) => {
    const refs: OrderInput[] = [];
    for (const item of list) {
      const path = `${runDir}/${item.path}`;
      const cut = item.name.endsWith('.json')
        ? { text: item.text, truncated: false, left: 0 }
        : cutTail(item.text, INPUT_FILE_LIMIT, whereOf(item.name));
      await ctx.use(files.writeText(path, cut.text));
      refs.push({
        name: item.name,
        path,
        what: cut.truncated ? `${item.what}${cutNote(cut.left)}` : item.what,
      });
    }
    return refs;
  });
}
