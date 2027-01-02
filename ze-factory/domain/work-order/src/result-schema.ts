import type { ResultFile } from '@better-effect/zf-model';
import { checkSchema, frozenSchema } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import { RUN_TARGET_WORDS } from './run-rules.ts';

const FILE_MAX = 512;
const LABEL_MAX = 50;
const DESCRIPTION_MAX = 140;
const TITLE_MAX = 256;
const MESSAGE_MAX = 1000;
const NAME = '[A-Za-z_$][A-Za-z0-9_$]*';
const TRAILER_LINE = `^(?:Rename-only: ${NAME} -> ${NAME}|Formatter-only: true)$`;

function text(maxLength: number): { readonly type: 'string'; readonly maxLength: number } {
  return { type: 'string', maxLength };
}

function variant(
  properties: Readonly<Record<string, JSONValue>>,
  required: readonly string[] = [],
): JSONValue {
  return {
    additionalProperties: false,
    properties,
    ...(required.length === 0 ? {} : { required }),
  };
}

export const RESULT_SCHEMA = Object.freeze(
  frozenSchema({
    type: 'object',
    additionalProperties: false,
    required: ['version', 'runId', 'outcome', 'step', 'summary', 'effects', 'trace'],
    properties: {
      version: { const: 1 },
      runId: text(200),
      outcome: { enum: ['completed', 'handed-off', 'blocked', 'paused', 'failed', 'needs-input'] },
      releaseReason: { enum: ['done', 'handoff', 'waiting', 'blocked', 'stopped'] },
      step: { type: 'string', pattern: '^[a-z0-9-]+$', maxLength: 100 },
      summary: { type: 'string', maxLength: 500 },
      cause: { type: 'string', maxLength: 500 },
      expectedRedFailures: { type: 'boolean' },
      verification: {
        type: 'string',
        maxLength: 2000,
        description:
          'Required, and not empty, when effects holds swap-state-label, push, queue-pr, enqueue-pr or close-issue: the evidence that you checked.',
      },
      change: {
        type: 'object',
        additionalProperties: false,
        required: ['base', 'message'],
        properties: {
          base: { type: 'string', pattern: '^[a-f0-9]{40}$' },
          message: { type: 'string', maxLength: 200 },
          patch: { type: 'string', maxLength: 262144 },
          remove: {
            type: 'array',
            maxItems: 100,
            items: { type: 'string', maxLength: 400 },
          },
          trailers: {
            type: 'array',
            maxItems: 100,
            items: { type: 'string', maxLength: MESSAGE_MAX, pattern: TRAILER_LINE },
          },
        },
      },
      effects: { type: 'array', maxItems: 30, items: { $ref: '#/$defs/effect' } },
      requests: { type: 'array', maxItems: 10, items: { $ref: '#/$defs/request' } },
      trace: {
        type: 'object',
        additionalProperties: false,
        required: ['read', 'offPath'],
        properties: {
          read: { type: 'array', maxItems: 200, items: text(FILE_MAX) },
          offPath: {
            type: 'array',
            maxItems: 50,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'file', 'missing'],
              properties: {
                kind: { enum: ['guess', 'search', 'stop'] },
                file: text(FILE_MAX),
                missing: text(MESSAGE_MAX),
              },
            },
          },
        },
      },
    },
    $defs: {
      issueRef: {
        oneOf: [
          { type: 'integer' },
          {
            type: 'object',
            additionalProperties: false,
            required: ['fromEffect'],
            properties: { fromEffect: text(100) },
          },
        ],
      },
      effect: {
        type: 'object',
        required: ['kind'],
        oneOf: [
          variant({ kind: { const: 'push' } }),
          variant(
            {
              kind: { const: 'comment' },
              on: { enum: ['issue', 'pr'] },
              marker: text(100),
              bodyFile: text(FILE_MAX),
              issue: { $ref: '#/$defs/issueRef' },
            },
            ['marker', 'bodyFile'],
          ),
          variant(
            {
              kind: { const: 'swap-state-label' },
              from: text(100),
              to: text(100),
              row: text(100),
            },
            ['from', 'to', 'row'],
          ),
          variant(
            {
              kind: { enum: ['add-label', 'remove-label'] },
              label: text(LABEL_MAX),
              issue: { $ref: '#/$defs/issueRef' },
            },
            ['label'],
          ),
          variant({ kind: { const: 'edit-issue-body' }, bodyFile: text(FILE_MAX) }, ['bodyFile']),
          variant(
            { kind: { const: 'open-pr' }, draft: { type: 'boolean' }, bodyFile: text(FILE_MAX) },
            ['draft', 'bodyFile'],
          ),
          variant({ kind: { const: 'mark-pr-ready' } }),
          variant({ kind: { const: 'convert-pr-to-draft' } }),
          variant({ kind: { const: 'edit-pr-body' }, bodyFile: text(FILE_MAX) }, ['bodyFile']),
          variant({ kind: { const: 'review' }, file: text(FILE_MAX) }, ['file']),
          variant(
            {
              kind: { const: 'verdict-status' },
              state: { enum: ['success', 'pending', 'failure'] },
              description: text(DESCRIPTION_MAX),
            },
            ['state', 'description'],
          ),
          variant(
            {
              kind: { const: 'file-issue' },
              id: text(100),
              title: text(TITLE_MAX),
              bodyFile: text(FILE_MAX),
              labels: { type: 'array', maxItems: 20, items: text(LABEL_MAX) },
              parent: { type: 'integer' },
            },
            ['id', 'title', 'bodyFile', 'labels'],
          ),
          variant(
            {
              kind: { enum: ['add-dependency', 'remove-dependency'] },
              blocker: { $ref: '#/$defs/issueRef' },
            },
            ['blocker'],
          ),
          variant(
            {
              kind: { const: 'close-issue' },
              reason: { enum: ['completed', 'not planned'] },
              comment: text(FILE_MAX),
              issue: { $ref: '#/$defs/issueRef' },
            },
            ['reason', 'comment'],
          ),
          variant({
            kind: { enum: ['queue-pr', 'enqueue-pr', 'update-branch', 'rerun-verdict'] },
          }),
          variant({ kind: { const: 'rerun-failed-jobs' }, run: { type: 'integer' } }, ['run']),
          variant(
            {
              kind: { const: 'dismiss-review' },
              review: { type: 'integer' },
              message: text(MESSAGE_MAX),
            },
            ['review', 'message'],
          ),
          variant(
            {
              kind: { const: 'reply-thread' },
              pr: { type: 'integer' },
              thread: text(200),
              bodyFile: text(FILE_MAX),
            },
            ['pr', 'thread', 'bodyFile'],
          ),
          variant(
            {
              kind: { enum: ['resolve-thread', 'reopen-thread'] },
              pr: { type: 'integer' },
              thread: text(200),
            },
            ['pr', 'thread'],
          ),
        ],
      },
      request: {
        type: 'object',
        required: ['kind'],
        oneOf: [
          variant({ kind: { enum: ['issue', 'pr'] }, number: { type: 'integer' } }, ['number']),
          variant({ kind: { const: 'search' }, query: text(TITLE_MAX) }, ['query']),
          variant({ kind: { const: 'failed-log' }, run: { type: 'integer' } }, ['run']),
          variant(
            {
              kind: { const: 'scratch-worktree' },
              base: { enum: ['origin/main', 'issue-branch', 'issue-branch-merged-with-main'] },
            },
            ['base'],
          ),
          variant(
            {
              kind: { const: 'run-tests' },
              specs: { type: 'array', maxItems: 10, items: text(FILE_MAX) },
              at: text(40),
              base: { enum: ['origin/main', 'issue-branch', 'issue-branch-merged-with-main'] },
              patch: text(262144),
            },
            ['specs'],
          ),
          variant(
            {
              kind: { const: 'run-target' },
              target: { type: 'string', maxLength: 100, pattern: RUN_TARGET_WORDS },
              project: text(100),
              base: { enum: ['origin/main', 'issue-branch', 'issue-branch-merged-with-main'] },
              patch: text(262144),
            },
            ['target', 'project'],
          ),
        ],
      },
    },
  }),
);

export function resultProblems(value: unknown): readonly string[] {
  return checkSchema(RESULT_SCHEMA, value);
}

export function isResultFile(value: unknown): value is ResultFile {
  return resultProblems(value).length === 0;
}

const EFFECTS_OPTIONAL: readonly string[] = Object.freeze(['paused', 'failed', 'needs-input']);

function withCommentTarget(effect: unknown): unknown {
  return typeof effect === 'object' &&
    effect !== null &&
    !Array.isArray(effect) &&
    'kind' in effect &&
    effect.kind === 'comment' &&
    !('on' in effect)
    ? { ...effect, on: 'issue' }
    : effect;
}

function stepNameOf(step: string): string {
  return step
    .trim()
    .replace(/^.*[\\/]/u, '')
    .replace(/\.md$/u, '');
}

export function withStepName(value: unknown): unknown {
  return typeof value === 'object' &&
    value !== null &&
    'step' in value &&
    typeof value.step === 'string'
    ? { ...value, step: stepNameOf(value.step) }
    : value;
}

function withDefaultComments(value: object): unknown {
  return 'effects' in value && Array.isArray(value.effects)
    ? { ...value, effects: value.effects.map(withCommentTarget) }
    : value;
}

export function withDefaultEffects(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  if ('effects' in value || !('outcome' in value)) return withDefaultComments(value);
  const { outcome } = value;
  return typeof outcome === 'string' && EFFECTS_OPTIONAL.includes(outcome)
    ? { ...value, effects: [] }
    : value;
}
