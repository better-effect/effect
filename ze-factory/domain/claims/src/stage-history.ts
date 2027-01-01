import { firstLineOf } from '@better-effect/zf-model';
import type { ItemSnapshot, TrackerComment } from '@better-effect/zf-model';
import {
  approvedVerdict,
  itemMarkersOf,
  listsNoRedFiles,
  markerKeyOfLine,
  newestOfKey,
} from '@better-effect/zf-process-rules';
import type { ItemMarker } from '@better-effect/zf-process-rules';

const direct: Readonly<Record<string, string>> = Object.freeze({
  'plan-ready': 'plan-review',
  verified: 'plan-review',
  'plan-gap': 'plan',
  'lint-plan-gap': 'plan',
  'tests-ready': 'red-review',
  'dispute-accepted': 'red-review',
  'tests-carried': 'red-review',
  dispute: 'red',
  'dispute-rejected': 'green',
  'implementation-ready': 'code-review',
  queued: 'merge',
});

const OTHER_EVENT_KEYS: readonly string[] = Object.freeze([
  'verdict-approved',
  'verdict-changes-requested',
  'not-ready',
  'queue-ejected',
  'merge-check-failed',
  'conflict',
  'failed-check',
  'frozen-line-missing',
  'merge-withdrawn',
]);

export const STAGE_EVENT_KEYS: readonly string[] = Object.freeze([
  ...Object.freeze(Object.keys(direct)),
  ...OTHER_EVENT_KEYS,
]);

function verdict(
  s: ItemSnapshot,
  m: ItemMarker,
  before: readonly ItemMarker[],
): string | undefined {
  const author = before.findLast((item) =>
    ['verified', 'plan-ready', 'tests-ready', 'implementation-ready'].includes(item.key),
  );
  const stage = m.fields.get('stage') ?? (author && direct[author.key]);
  const approved = m.key === 'verdict-approved';
  const sha = m.fields.get('sha');
  const matchesHead = () => sha !== undefined && sha === s.pull?.headSha;
  const reviewVerdict = (): string | undefined => {
    if (stage === 'code-review') {
      if (!approved) return 'green';
      return matchesHead() ? 'merge' : 'code-review';
    }
    if (stage === 'red-review') {
      if (!approved) return 'red';
      return sha !== undefined && sha === newestOfKey(before, 'tests-ready')?.fields.get('sha')
        ? 'green'
        : 'red-review';
    }

    return undefined;
  };
  if (stage !== 'plan-review') return reviewVerdict();
  const planVerdict = (): string | undefined => {
    if (!approved) return 'plan';
    const plan = newestOfKey(before, 'plan-ready')?.body;
    if (
      author?.key === 'verified' ||
      /^(?:#+\s*)?(?:(?:plan )?conclusion:?\s*)?(?:this issue is )?not needed\b/imu.test(
        [plan, s.issue.body].join('\n'),
      )
    )
      return undefined;
    return listsNoRedFiles(s.issue.body, plan) ? 'green' : 'red';
  };
  return planVerdict();
}

function stageAt(s: ItemSnapshot, m: ItemMarker, prior: readonly ItemMarker[]): string | undefined {
  if (direct[m.key] !== undefined) return direct[m.key];
  if (['verdict-approved', 'verdict-changes-requested'].includes(m.key))
    return verdict(s, m, prior);
  if (['not-ready', 'queue-ejected', 'merge-check-failed'].includes(m.key))
    return newestOfKey(prior, 'implementation-ready') ? 'green' : undefined;
  if (['conflict', 'failed-check'].includes(m.key)) return failureStage(m, prior);
  if (m.key === 'frozen-line-missing') return 'red-review';
  if (m.key === 'merge-withdrawn') return withdrawn();
  return undefined;
  function withdrawn() {
    const sha = approvedVerdict(prior, 'code-review')?.fields.get('sha');
    return sha !== undefined && sha === s.pull?.headSha ? 'green' : 'code-review';
  }
}
function failureStage(m: ItemMarker, prior: readonly ItemMarker[]): string | undefined {
  if (newestOfKey(prior, 'implementation-ready')) return 'green';
  const last = prior.findLast((item) => item.key === 'tests-ready' || item.key === 'plan-ready');
  if (last?.key !== 'tests-ready') return 'plan';
  return m.key === 'conflict' ? 'red' : undefined;
}

export function pullCommentsWithReviews(s: ItemSnapshot): readonly TrackerComment[] {
  const reviews = (s.pull?.reviews ?? []).map((r) => ({
    ...r,
    createdAt: r.submittedAt,
    updatedAt: r.submittedAt,
  }));
  return [...s.pullComments, ...reviews];
}

export function historyStage(s: ItemSnapshot): string | undefined {
  const snapshot = { ...s, pullComments: pullCommentsWithReviews(s) };
  const belongs = (body: string): boolean => {
    const target = /(?:^|\s)issue=#?(\d+)\b/u.exec(body.split('\n', 3).join('\n'))?.[1];
    return target === undefined || Number(target) === s.issue.number;
  };
  const markers = itemMarkersOf(snapshot).filter((m) => belongs(m.body));
  const comments = [...s.issueComments, ...snapshot.pullComments].filter((c) => belongs(c.body));
  const answers = comments
    .filter((c) => /^(?:ANSWER \(|SETTLED by )/u.test(c.body))
    .flatMap((c) => {
      const stage =
        /\b(?:stage|state|step)[=:]\s*(?:in-)?(plan-review|red-review|code-review|green|red|plan|merge)\b/u.exec(
          c.body,
        )?.[1];
      return stage !== undefined ? [{ stage, time: Date.parse(c.createdAt) }] : [];
    })
    .toSorted((a, b) => b.time - a.time);
  const answer = answers[0];
  const relevant = markers.filter(
    (m) =>
      direct[m.key] !== undefined ||
      [
        'verdict-approved',
        'verdict-changes-requested',
        'merge-withdrawn',
        'frozen-line-missing',
        'not-ready',
        'queue-ejected',
        'merge-check-failed',
        'conflict',
        'failed-check',
      ].includes(m.key),
  );
  const frozen = /^RED-SHA:\s*(\S+)/mu.exec(s.pull?.body ?? '')?.[1];
  const last = relevant.findLast(
    (m) =>
      m.key !== 'frozen-line-missing' || frozen === undefined || frozen !== m.fields.get('sha'),
  );
  const lastTime = () => (last ? Date.parse(last.createdAt) : 0);
  const answerTime = () => answer?.time ?? 0;
  const latest = Math.max(lastTime(), answerTime());

  if (
    comments.some(
      (c) =>
        /^(?:VERDICT:|(?:PLAN|RED|GREEN) READY\b|VERIFIED\b|QUEUED |DISPUTE )/u.test(c.body) &&
        Date.parse(c.createdAt) >= latest &&
        !relevant.some((m) => m.body === c.body && m.createdAt === c.createdAt),
    )
  )
    return undefined;
  const lastStage = (): string | undefined => {
    if (answer && answer.time > lastTime()) {
      return answers[1]?.time === answer.time ? undefined : answer.stage;
    }
    if (last) {
      const previous = relevant.slice(0, relevant.indexOf(last));
      if (
        previous.at(-1)?.createdAt === last.createdAt ||
        answer?.time === Date.parse(last.createdAt)
      )
        return undefined;
      return stageAt(s, last, previous);
    }

    return undefined;
  };
  if (answer || last) return lastStage();
  const intake = (): string | undefined => {
    if (
      s.pull ||
      relevant.length > 0 ||
      comments.some((c) =>
        /^(?:CLAIM |RELEASED |VERDICT:|(?:PLAN|RED|GREEN) READY\b|VERIFIED\b|MERGE |QUEUED |DISPUTE |ANSWER |SETTLED |QUESTION )/u.test(
          c.body,
        ),
      )
    )
      return undefined;
    return s.issue.labels.includes('priority:hotfix') && !s.blockers.some((b) => b.open)
      ? 'plan'
      : undefined;
  };
  return intake();
}

export function hasStageHistory(comments: readonly TrackerComment[]): boolean {
  return comments.some((comment) => {
    const key = markerKeyOfLine(firstLineOf(comment.body));
    return (
      (key !== undefined && key !== 'never') || /^(?:ANSWER \(|SETTLED by )/u.test(comment.body)
    );
  });
}
