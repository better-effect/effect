import { ALWAYS_MARKERS, newestOfKey } from './marker-keys.ts';
import type { ItemMarker, MarkerKey } from './marker-keys.ts';
import { sameSha } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { RowRule } from './transition-rows.ts';

export interface StageMarker {
  readonly key: MarkerKey;
  readonly stage: string | undefined;
  readonly sha: string | undefined;
  readonly reviewer: string | undefined;
}
export interface ApprovedEnd {
  readonly conclusion: 'not-needed' | 'verified';
  readonly url: string;
}
export interface EvidenceFacts {
  readonly agentId: string;
  readonly prHead: string | undefined;
  readonly newest: StageMarker | undefined;
  readonly previous: StageMarker | undefined;
  readonly testsReadySha: string | undefined;
  readonly redApprovedOnReady: boolean;
  readonly codeApprovedOnHead: boolean;
  readonly greenAfterRed: boolean;
  readonly planNoRedFiles: boolean;
  readonly planStatesNoRed: boolean;
  readonly approvedEnd: ApprovedEnd | undefined;
}
export interface EvidenceInput {
  readonly markers: readonly ItemMarker[];
  readonly agentId: string;
  readonly prHead: string | undefined;
  readonly issueBody: string;
}

export const NO_EVIDENCE: EvidenceFacts = Object.freeze({
  agentId: '',
  prHead: undefined,
  newest: undefined,
  previous: undefined,
  testsReadySha: undefined,
  redApprovedOnReady: false,
  codeApprovedOnHead: false,
  greenAfterRed: false,
  planNoRedFiles: false,
  planStatesNoRed: false,
  approvedEnd: undefined,
});

const RED_FILES_BLOCK: Readonly<RegExp> = Object.freeze(/<!--\s*red-files\b([\s\S]*?)-->/u);
const TEST_FILE: Readonly<RegExp> = Object.freeze(
  /\.(?:spec|test)\.[cm]?[jt]sx?\b|(?:^|[\s`/(])test\/[\w./-]+/mu,
);
const NONE_STATED: Readonly<RegExp> = Object.freeze(/\bRED files:\s*none\b/iu);
const BOLD_NONE_STATED: Readonly<RegExp> = Object.freeze(
  /^(?:- )?\*\*(?:RED files|Tests \(RED\))(?::\*\*|\*\*:)[ \t]*none[ \t]*(?:[.(]|$)/imu,
);
const RED_LIST_EMPTY: Readonly<RegExp> = Object.freeze(
  /^(?:- )?The RED list and the GREEN list are empty(?:\.|$)/imu,
);
const NOT_NEEDED: Readonly<RegExp> = Object.freeze(
  /^(?:#+\s*)?(?:(?:plan )?conclusion:?\s*)?(?:this issue is )?not needed\b/imu,
);
const VERDICT_KEYS: readonly MarkerKey[] = Object.freeze<MarkerKey[]>([
  'verdict-approved',
  'verdict-changes-requested',
]);

function stageMarkerOf(marker: ItemMarker): StageMarker {
  return {
    key: marker.key,
    stage: marker.fields.get('stage'),
    sha: marker.fields.get('sha'),
    reviewer: marker.fields.get('reviewer'),
  };
}

function unmarked(text: string): string {
  return text.replaceAll(/[*`]/gu, '');
}

function namesRedFiles(planReady: string | undefined): boolean {
  const block = RED_FILES_BLOCK.exec(planReady ?? '')?.[1] ?? '';
  return block.split(/\r?\n/u).some((line) => line.trim() !== '');
}

export function statesNoRedFiles(issueBody: string, planReady: string | undefined): boolean {
  if (namesRedFiles(planReady)) return false;
  const stated = `${planReady ?? ''}\n${issueBody}`;
  const plain = stated.replaceAll('`', '');
  return NONE_STATED.test(plain) || BOLD_NONE_STATED.test(plain) || RED_LIST_EMPTY.test(stated);
}

export function listsNoRedFiles(issueBody: string, planReady: string | undefined): boolean {
  if (namesRedFiles(planReady)) return false;
  return statesNoRedFiles(issueBody, planReady) || !TEST_FILE.test(issueBody);
}

export function saysNotNeeded(text: string): boolean {
  return NOT_NEEDED.test(unmarked(text));
}

function approvedEndOf(staged: readonly ItemMarker[], issueBody: string): ApprovedEnd | undefined {
  const verdict = staged.at(-1);
  const plan = staged.at(-2);
  if (verdict?.key !== 'verdict-approved' || verdict.fields.get('stage') !== 'plan-review') {
    return undefined;
  }
  if (plan?.key === 'verified') return { conclusion: 'verified', url: verdict.url };
  return plan?.key === 'plan-ready' && saysNotNeeded(`${plan.body}\n${issueBody}`)
    ? { conclusion: 'not-needed', url: verdict.url }
    : undefined;
}

function approvedOn(
  markers: readonly ItemMarker[],
  stage: string,
  sha: string | undefined,
): boolean {
  const verdict = markers.findLast(
    (marker) => VERDICT_KEYS.includes(marker.key) && marker.fields.get('stage') === stage,
  );
  return (
    verdict?.key === 'verdict-approved' && sha !== undefined && verdict.fields.get('sha') === sha
  );
}

function greenAfterRed(markers: readonly ItemMarker[]): boolean {
  const green = markers.findLastIndex((marker) => marker.key === 'implementation-ready');
  const red = markers.findLastIndex((marker) => marker.key === 'tests-ready');
  return green >= 0 && green > red;
}

export function evidenceOf(input: EvidenceInput): EvidenceFacts {
  const { markers } = input;
  const staged = markers.filter((marker) => !ALWAYS_MARKERS.includes(marker.key));
  const newest = staged.at(-1);
  const previous = staged.at(-2);
  const testsReadySha = newestOfKey(markers, 'tests-ready')?.fields.get('sha');
  const planReady = newestOfKey(markers, 'plan-ready')?.body;
  return {
    agentId: input.agentId,
    prHead: input.prHead,
    newest: newest === undefined ? undefined : stageMarkerOf(newest),
    previous: previous === undefined ? undefined : stageMarkerOf(previous),
    testsReadySha,
    redApprovedOnReady: approvedOn(markers, 'red-review', testsReadySha),
    codeApprovedOnHead: approvedOn(markers, 'code-review', input.prHead),
    greenAfterRed: greenAfterRed(markers),
    planNoRedFiles: listsNoRedFiles(input.issueBody, planReady),
    planStatesNoRed: statesNoRedFiles(input.issueBody, planReady),
    approvedEnd: approvedEndOf(staged, input.issueBody),
  };
}

function approvalBy(e: EvidenceFacts, stage: string, state: WorkState): string | undefined {
  const n = e.newest;
  if (n?.key !== 'verdict-approved' || n.stage !== stage) {
    return `the newest stage marker is no approving ${stage} verdict`;
  }
  const author = state === 'plan' || state === 'red' || state === 'green';
  return author && (n.reviewer === undefined || n.reviewer === e.agentId)
    ? 'the approving verdict is not the verdict of another agent'
    : undefined;
}

function testsApprove(state: WorkState, e: EvidenceFacts, posted: boolean): string | undefined {
  if (state === 'red') {
    const n = e.newest;
    return (
      approvalBy(e, 'red-review', state) ??
      (n?.sha === e.testsReadySha &&
      e.previous?.key === 'tests-ready' &&
      e.previous.sha === e.testsReadySha
        ? undefined
        : 'the tests-ready marker that the verdict names is not the newest stage marker before it')
    );
  }
  return posted || e.redApprovedOnReady
    ? undefined
    : 'tests-approve needs an approving red-review verdict on the newest tests-ready sha';
}

function codeApprove(e: EvidenceFacts, posted: boolean): string | undefined {
  return posted || e.codeApprovedOnHead
    ? undefined
    : 'code-approve needs an approving code-review verdict on the head of the PR';
}

function noRedFiles(e: EvidenceFacts): string | undefined {
  return e.planNoRedFiles ? undefined : 'the plan lists RED files: the row is plan-approve';
}

function redFiles(e: EvidenceFacts): string | undefined {
  return e.planStatesNoRed ? STATES_NO_RED : undefined;
}

interface RuleInput {
  readonly state: WorkState;
  readonly to: string;
  readonly evidence: EvidenceFacts;
  readonly posted: boolean;
}
type Rule = (r: RuleInput) => string | undefined;

const STATES_NO_RED =
  'the plan states that it has no RED files, so the swap goes to green: use the row plan-approve-no-red with a new verdict, or plan-verdict-swap-repair with an earlier one';
const NO_GREEN = 'no GREEN READY marker is newer than the RED READY marker';
const NO_CHANGES_ON_HEAD =
  'the newest stage marker is not a code-review verdict that asks for changes on the head of the PR';
const NOT_GREEN_ON_HEAD = 'the newest stage marker is not a GREEN READY on the head of the PR';

const RULES: Readonly<Record<string, Rule>> = Object.freeze({
  'tests-approve': (r) => testsApprove(r.state, r.evidence, r.posted),
  'code-approve': (r) => codeApprove(r.evidence, r.posted),
  'plan-approve': (r) => redFiles(r.evidence),
  'plan-approve-no-red': (r) => noRedFiles(r.evidence),
  'red-no-red-files-repair': (r) =>
    approvalBy(r.evidence, 'plan-review', r.state) ?? noRedFiles(r.evidence),
  'plan-verdict-swap-repair': (r) =>
    approvalBy(r.evidence, 'plan-review', r.state) ??
    (r.to === 'green' ? noRedFiles(r.evidence) : redFiles(r.evidence)),
  'approval-swap-repair': (r) =>
    approvalBy(r.evidence, 'code-review', r.state) ??
    (r.evidence.greenAfterRed ? undefined : NO_GREEN),
  'green-handoff-swap-repair': (r) =>
    r.evidence.newest?.key === 'implementation-ready' && r.evidence.newest.sha === r.evidence.prHead
      ? undefined
      : NOT_GREEN_ON_HEAD,
  'code-changes-swap-repair': ({ evidence: { newest, prHead } }) =>
    newest?.key === 'verdict-changes-requested' &&
    newest.stage === 'code-review' &&
    sameSha(newest.sha, prHead)
      ? undefined
      : NO_CHANGES_ON_HEAD,
});

function keyedProblem(row: RowRule, newestKey: MarkerKey | undefined): string | undefined {
  return row.evidence === undefined || (newestKey !== undefined && row.evidence.includes(newestKey))
    ? undefined
    : `${row.key} is a repair row: its evidence ${row.evidence.join(', ')} is not the newest stage marker`;
}

const END_OF_ROW: Readonly<Record<string, ApprovedEnd['conclusion']>> = Object.freeze({
  'verify-confirm': 'verified',
  'not-needed-approve': 'not-needed',
});

export function closeEvidenceProblem(row: RowRule, e: EvidenceFacts): string | undefined {
  const wanted = END_OF_ROW[row.key];
  return wanted !== undefined && e.approvedEnd?.conclusion === wanted
    ? undefined
    : `${row.key} closes from plan only when the newest stage marker is a plan verdict that approves a ${wanted === 'verified' ? 'VERIFIED marker' : '`Not needed` conclusion'}`;
}

export function swapEvidenceProblem(
  row: RowRule,
  input: {
    readonly state: WorkState;
    readonly to: string;
    readonly evidence: EvidenceFacts;
    readonly posted: readonly MarkerKey[];
    readonly newestKey: MarkerKey | undefined;
  },
): string | undefined {
  const rule = RULES[row.key];
  return rule === undefined
    ? keyedProblem(row, input.newestKey)
    : rule({
        state: input.state,
        to: input.to,
        evidence: input.evidence,
        posted: input.posted.includes('verdict-approved'),
      });
}
