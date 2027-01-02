import { STAGE_PREFIX } from '@better-effect/tools-pick/model';

export interface RepoEvent {
  readonly id: number;
  readonly event: string;
  readonly label: string | undefined;
  readonly number: number;
  readonly title: string;
  readonly pull: boolean;
}

export interface Change {
  readonly head: string;
  readonly what?: string | undefined;
  readonly from?: string | undefined;
}

const STATE_EVENTS: readonly string[] = Object.freeze(['closed', 'reopened', 'merged']);
const LABEL_SIGNS: Readonly<Record<string, string>> = Object.freeze({
  labeled: '+',
  unlabeled: '−',
});
const LABEL_PREFIXES: readonly string[] = Object.freeze([STAGE_PREFIX, 'wait:', 'decided-by:']);
const WAIT_PREFIX = 'wait:';
const DECIDED_PREFIX = 'decided-by:';
const STAGE_ORDER: readonly string[] = Object.freeze([
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
]);
const STAGE_WORK: Readonly<Record<string, string>> = Object.freeze({
  plan: 'a worker writes the plan',
  'plan-review': 'a reviewer checks the plan',
  red: 'a worker writes the failing tests',
  'red-review': 'a reviewer checks the tests',
  green: 'a worker writes the code',
  'code-review': 'a reviewer checks the code',
  merge: 'it waits for the merge',
  approval: 'it waits for the approval of the owner',
  decide: 'it waits for a decision',
});

export function watched(event: RepoEvent): boolean {
  if (STATE_EVENTS.includes(event.event)) return true;
  const label = event.label ?? '';
  return (
    LABEL_SIGNS[event.event] !== undefined &&
    LABEL_PREFIXES.some((prefix) => label.startsWith(prefix))
  );
}

function labelsOf(events: readonly RepoEvent[], name: string, prefix: string): readonly string[] {
  return events
    .filter((event) => event.event === name && (event.label ?? '').startsWith(prefix))
    .map((event) => (event.label ?? '').slice(prefix.length));
}

function stagesOf(events: readonly RepoEvent[], name: string): readonly RepoEvent[] {
  return events.filter(
    (event) => event.event === name && (event.label ?? '').startsWith(STAGE_PREFIX),
  );
}

function stageName(event: RepoEvent | undefined): string | undefined {
  return event?.label?.slice(STAGE_PREFIX.length);
}

export function stageChange(
  fresh: readonly RepoEvent[],
  known: readonly RepoEvent[],
): readonly Change[] {
  const added = stagesOf(fresh, 'labeled').at(-1);
  const now = stageName(added);
  if (added === undefined || now === undefined) return [];
  const left = stagesOf(fresh, 'unlabeled').findLast((event) => stageName(event) !== now);
  const earlier = stagesOf(known, 'labeled').findLast((event) => event.id < added.id);
  const from = stageName(left) ?? stageName(earlier);
  const what = STAGE_WORK[now];
  if (from === undefined || from === now) return [{ head: `now in ${now}`, what }];
  const back = STAGE_ORDER.indexOf(now) < STAGE_ORDER.indexOf(from);
  const bothKnown = STAGE_ORDER.includes(now) && STAGE_ORDER.includes(from);
  const head = back && bothKnown ? `sent back from ${from} to ${now}` : `${from} → ${now}`;
  return [{ head, what, from }];
}

export function waitChange(events: readonly RepoEvent[]): readonly Change[] {
  const now = events.findLast((event) => (event.label ?? '').startsWith(WAIT_PREFIX));
  if (now === undefined) return [];
  const who = (now.label ?? '').slice(WAIT_PREFIX.length);
  const head = now.event === 'labeled' ? `waits for the ${who}` : `no longer waits for the ${who}`;
  return [{ head }];
}

export function otherChange(events: readonly RepoEvent[]): readonly Change[] {
  const names = events.map((event) => event.event);
  const state = ['merged', 'closed', 'reopened'].find((name) => names.includes(name));
  const decided = labelsOf(events, 'labeled', DECIDED_PREFIX).map((who) => `decided by ${who}`);
  return [...(state === undefined ? [] : [state]), ...decided].map((head) => ({ head }));
}
