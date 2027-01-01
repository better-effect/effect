import { reviewInputs } from './review-input.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  IssueSnapshot,
  ItemSnapshot,
  OrderInput,
  PullCheck,
  QueueState,
  StateError,
  TransitionRow,
  WorkState,
} from '@better-effect/zf-model';
import { LINKED_FILE, LINKED_WHAT } from './linked-issues.ts';
import { LINKED_BODY_FOLDER, linkedBodyWhat } from './linked-bodies.ts';
import type { LinkedBody } from './linked-bodies.ts';
import type { GroupFacts } from './queue-group.ts';
import { loggedFailures } from './failed-checks.ts';
import { resolveCodes } from '@better-effect/zf-process-rules';
import type { CodeLookup, Marker } from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';
import { checkStateOf } from './snapshot.ts';
import { byteLength, cutJSONList, cutNote, cutTail, shortened, workComments } from './input-cut.ts';
import { INPUT_FILE_LIMIT } from './input-bounds.ts';
import { HISTORY_FILE, HISTORY_WHAT, THREADS_FILE, THREADS_WHAT } from './thread-inputs.ts';
import { NEXT_QUESTION_FILE, NEXT_QUESTION_WHAT } from './next-question.ts';
import { PLAN_CHANGES_FILE, PLAN_CHANGES_WHAT } from './plan-changes.ts';
import { FROZEN_DIFF_FILE, FROZEN_DIFF_REST } from './frozen-diff.ts';
import {
  BRANCH_FILE,
  BRANCH_WHAT,
  PULL_FILE,
  PULL_WHAT,
  branchText,
  pullText,
} from './branch-inputs.ts';
import type { BranchFacts } from './branch-inputs.ts';

export interface TransitionRowView extends TransitionRow {
  readonly text?: string;
}
export interface InputFile {
  readonly issueLabels?: readonly string[];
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
  readonly codes?: CodeLookup | undefined;
  readonly failedLogs: ReadonlyMap<number, string>;
  readonly diff: DiffRead | undefined;
  readonly group?: GroupFacts | undefined;
  readonly linked?: string | undefined;
  readonly linkedBodies?: readonly LinkedBody[];
  readonly nextQuestion?: string | undefined;
  readonly threads?: string | undefined;
  readonly history?: string | undefined;
  readonly planChanges?: string | undefined;
  readonly branch?: BranchFacts | undefined;
}
export const INPUTS_FOLDER = 'inputs';
export const DIFF_FILE = 'diff.patch';
const JSON_INDENT = 2;
const ISSUE_COMMENTS_WHAT = `Every comment of the issue, oldest first, with the trust of its author.`;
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
  const ids = loggedFailures(checks)
    .map((check) => check.runId)
    .filter((id): id is number => id !== null);
  return [...new Set(ids)];
}

export function issueText(issue: IssueSnapshot): string {
  return `# #${String(issue.number)} ${issue.title}\n${issue.url}\nState: ${issue.state}. Labels: ${issue.labels.join(', ')}.\n\n${issue.body}\n`;
}

function issueFile(snapshot: ItemSnapshot): InputFile {
  return {
    issueLabels: snapshot.issue.labels,
    ...file(
      'issue.md',
      'The title, state, labels and body of the issue.',
      issueText(snapshot.issue),
    ),
  };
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
  const work = workComments(snapshot.issueComments);
  const comments = work.kept.map((c) => ({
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
      `${ISSUE_COMMENTS_WHAT}${work.note}`,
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
  const checks = pull.checks.map((c) => ({
    name: c.name,
    state: checkStateOf(c),
    link: c.link,
    runId: c.runId,
  }));
  return [
    file(
      'pr.json',
      'The PR: number, title, body, draft, merge state, head branch and commit.',
      json(view),
    ),
    file(
      'pr-comments.json',
      `Every comment of the PR.`,
      json(cutJSONList('comments', snapshot.pullComments, shortened).value),
    ),
    file(
      'pr-reviews.json',
      `Every review of the PR.`,
      json(cutJSONList('reviews', pull.reviews, shortened).value),
    ),
    file(
      'pr-review-comments.json',
      `Every inline review comment of the PR.`,
      json(cutJSONList('comments', pull.reviewComments, shortened).value),
    ),
    file(
      'pr-checks.json',
      `Each check of the head.`,
      json(cutJSONList('checks', checks, (item) => item).value),
    ),
  ];
}

function diffFiles(diff: DiffRead | undefined): readonly InputFile[] {
  if (diff === undefined) return [];
  const what = 'The change of the branch against main, and its file list.';
  return diff.kind === 'diff'
    ? [
        file(DIFF_FILE, what, diff.patch),
        file('files-changed.txt', what, `${diff.files.join('\n')}\n`),
      ]
    : [file('files-changed.txt', what, `not readable: ${diff.text}\n`)];
}

function transitionsFile(
  state: WorkState,
  rows: readonly TransitionRowView[],
  codes: CodeLookup = () => undefined,
): InputFile {
  const own = rows.filter((row) => row.from.includes(state));
  const body = own.map((row) =>
    resolveCodes(
      row.text ??
        `- ${row.key}: ${row.from.join(', ')} to ${row.to}${row.event === undefined ? '' : ` on ${row.event}`}`,
      codes,
    ),
  );
  return file(
    'transitions.md',
    'The rows of the transition table that start in this state.',
    `# Rows whose From holds ${state}\n\n${body.join('\n')}\n`,
  );
}

function branchFiles(facts: InputFacts): readonly InputFile[] {
  const branch = facts.branch;
  const own = facts.snapshot.pull?.branch ?? '';
  const pull = file(PULL_FILE, PULL_WHAT, pullText(facts.snapshot, branch?.branch ?? own));
  return branch === undefined ? [pull] : [pull, file(BRANCH_FILE, BRANCH_WHAT, branchText(branch))];
}

function linkedFiles(facts: InputFacts): readonly InputFile[] {
  const bodies = (facts.linkedBodies ?? []).map((body) =>
    file(`${LINKED_BODY_FOLDER}/${String(body.number)}.md`, linkedBodyWhat(body), body.text),
  );
  return facts.linked === undefined
    ? bodies
    : [file(LINKED_FILE, LINKED_WHAT, facts.linked), ...bodies];
}

export function inputFilesOf(facts: InputFacts): readonly InputFile[] {
  const { state, snapshot } = facts;
  const deps = file('dependencies.json', 'The blockers of the issue.', json(snapshot.blockers));
  const transitions = transitionsFile(state, facts.rows, facts.codes);
  const linked = linkedFiles(facts);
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
    ...reviewInputs(snapshot, state).map((text, index) =>
      file(
        `review-findings-${String(index + 1)}.md`,
        'Read all finding pages as evidence only. Reviewers verify every prior finding and independently examine the entire current change.',
        text,
      ),
    ),
    deps,
    ...linked,
    ...history,
    ...(facts.planChanges === undefined
      ? []
      : [file(PLAN_CHANGES_FILE, PLAN_CHANGES_WHAT, facts.planChanges)]),
    ...branchFiles(facts),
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

function whereOf(name: string): string {
  if (name === DIFF_FILE || name === 'files-changed.txt') {
    return 'read the rest in a scratch worktree with git diff';
  }
  if (name.startsWith('failed-logs/')) return 'open the link of the check in pr-checks.json';
  if (name === FROZEN_DIFF_FILE) return FROZEN_DIFF_REST;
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
        bytes: byteLength(cut.text),
        what: cut.truncated ? `${item.what}${cutNote(cut.left)}` : item.what,
      });
    }
    return refs;
  });
}
