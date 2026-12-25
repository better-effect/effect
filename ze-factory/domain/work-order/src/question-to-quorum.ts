import type { ResultEffect, ResultFile, WorkState } from '@better-effect/zf-model';

type CommentEffect = Extract<ResultEffect, { kind: 'comment' }>;
type FileIssueEffect = Extract<ResultEffect, { kind: 'file-issue' }>;

export const NEVER_IDS: readonly string[] = Object.freeze([
  'secret-or-money',
  'outside-the-repo',
  'license-or-legal',
  'process-rules',
  'weakens-a-check',
  'reverses-a-person',
  'person-acts',
]);
export const QUORUM_ISSUE_ID = 'quorum-decision';
export const QUORUM_BODY_FILE = 'quorum-decision.md';

const OWNER_WAIT = 'wait:owner';
const DECIDED_BY_MODELS = 'decided-by:models';
const TITLE_MAX = 200;
const NEVER_LINE: Readonly<RegExp> = Object.freeze(/^Never:[ \t]*`?([a-z-]+)`?[ \t]*\r?$/mu);
const HEADING_LINE: Readonly<RegExp> = Object.freeze(/^##[ \t]+(Q\d+):[ \t]*(.*?)[ \t]*\r?$/mu);

export type QuorumKeep =
  | 'off'
  | 'decide-state'
  | 'effects-done'
  | 'not-blocked'
  | 'no-question'
  | 'never'
  | 'no-body'
  | 'id-taken';

export type QuorumRewrite =
  | { readonly kind: 'rewrite'; readonly result: ResultFile; readonly body: string }
  | { readonly kind: 'keep'; readonly why: QuorumKeep };

export interface QuorumInput {
  readonly result: ResultFile;
  readonly state: WorkState;
  readonly issue: number;
  readonly vendor: string;
  readonly runId: string;
  readonly effectsDone: number;
  readonly questionBody: string | undefined;
}

export interface QuestionAt {
  readonly index: number;
  readonly bodyFile: string;
}

export function neverLineOf(body: string): string | undefined {
  const id = NEVER_LINE.exec(body)?.[1];
  return id !== undefined && NEVER_IDS.includes(id) ? id : undefined;
}

function isQuestion(effect: ResultEffect): effect is CommentEffect {
  return effect.kind === 'comment' && effect.marker === 'question';
}

export function questionOf(result: ResultFile, issue: number): QuestionAt | undefined {
  const asked = result.effects.flatMap((effect, index) =>
    isQuestion(effect) ? [{ index, effect }] : [],
  );
  const [only] = asked;
  if (asked.length !== 1 || only === undefined) return undefined;
  const { effect, index } = only;
  const onItem = effect.on === 'issue' && (effect.issue === undefined || effect.issue === issue);
  return onItem ? { index, bodyFile: effect.bodyFile } : undefined;
}

function isOwnWait(effect: ResultEffect, issue: number): boolean {
  return (
    effect.kind === 'add-label' &&
    effect.label === OWNER_WAIT &&
    (effect.issue === undefined || effect.issue === issue)
  );
}

function isDecisionIssue(effect: ResultEffect): effect is FileIssueEffect {
  return (
    effect.kind === 'file-issue' &&
    effect.labels.includes('kind:decision') &&
    effect.labels.includes('stage:decide')
  );
}

function withDecidedBy(effect: ResultEffect): ResultEffect {
  return isDecisionIssue(effect) && !effect.labels.includes(DECIDED_BY_MODELS)
    ? { ...effect, labels: [...effect.labels, DECIDED_BY_MODELS] }
    : effect;
}

function titleOf(body: string, issue: number, run: string): string {
  const found = HEADING_LINE.exec(body);
  const number = found?.[1];
  const text = (found?.[2] ?? '').replace(/[ \t]*\([^()]*\)$/u, '').trim();
  const line =
    number === undefined || text === ''
      ? `Decision for #${String(issue)}: question of run ${run}`
      : `Decision ${number} for #${String(issue)}: ${text}`;
  return line.slice(0, TITLE_MAX);
}

function bodyOf(input: QuorumInput, question: string): string {
  const number = HEADING_LINE.exec(question)?.[1];
  const text = question
    .replace(HEADING_LINE, '')
    .replaceAll(/^(?:Asker-vendor|Never|Reversibility|Rollback):.*\r?$/gmu, '')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();
  return [
    number === undefined ? '## Question' : `## Question (was ${number})`,
    text,
    '',
    'The number or letter that starts each option above is its id.',
    "The recommendation of the question is the asker's preference. It is one input to each pick.",
    'Reversibility: unknown',
    'Rollback: unknown',
    `Asker-vendor: ${input.vendor}`,
    'Used by:',
    `- #${String(input.issue)}`,
    `Filed by the agent-director from the question of run ${input.runId}.`,
    '',
  ].join('\n');
}

function rewrittenEffects(
  input: QuorumInput,
  question: QuestionAt,
  title: string,
): readonly ResultEffect[] {
  const effects = input.result.effects;
  const dropped = (effect: ResultEffect, index: number): boolean =>
    index === question.index || isOwnWait(effect, input.issue);
  const at = effects.findIndex(dropped);
  const kept = effects.flatMap((effect, index) =>
    dropped(effect, index) ? [] : [withDecidedBy(effect)],
  );
  const filed: ResultEffect = {
    kind: 'file-issue',
    id: QUORUM_ISSUE_ID,
    title,
    bodyFile: QUORUM_BODY_FILE,
    labels: ['kind:decision', 'stage:decide', DECIDED_BY_MODELS],
  };
  const blocker: ResultEffect = {
    kind: 'add-dependency',
    blocker: { fromEffect: QUORUM_ISSUE_ID },
  };
  return [...kept.slice(0, at), filed, blocker, ...kept.slice(at)];
}

function keepOf(input: QuorumInput): QuorumKeep | undefined {
  if (input.state === 'decide') return 'decide-state';
  if (input.effectsDone > 0) return 'effects-done';
  if (input.result.outcome !== 'blocked') return 'not-blocked';
  if (input.result.effects.some((e) => e.kind === 'file-issue' && e.id === QUORUM_ISSUE_ID))
    return 'id-taken';
  return undefined;
}

export function quorumRewriteOf(input: QuorumInput): QuorumRewrite {
  const early = keepOf(input);
  if (early !== undefined) return { kind: 'keep', why: early };
  const question = questionOf(input.result, input.issue);
  if (question === undefined) return { kind: 'keep', why: 'no-question' };
  const text = input.questionBody;
  if (text === undefined || text.trim() === '') return { kind: 'keep', why: 'no-body' };
  if (neverLineOf(text) !== undefined) return { kind: 'keep', why: 'never' };
  const effects = rewrittenEffects(input, question, titleOf(text, input.issue, input.runId));
  return {
    kind: 'rewrite',
    result: { ...input.result, effects },
    body: bodyOf(input, text),
  };
}
