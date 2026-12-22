import type { ResultFile } from '@better-effect/zf-model';
import { checkSchema, frozenSchema } from '@better-effect/zf-model';

export const RESULT_SCHEMA = Object.freeze(
  frozenSchema({
    type: 'object',
    additionalProperties: false,
    required: ['version', 'runId', 'outcome', 'step', 'summary', 'effects', 'trace'],
    properties: {
      version: { const: 1 },
      runId: { type: 'string' },
      outcome: { enum: ['completed', 'handed-off', 'blocked', 'paused', 'failed', 'needs-input'] },
      releaseReason: { enum: ['done', 'handoff', 'waiting', 'blocked', 'stopped'] },
      step: { type: 'string', pattern: '^[a-z0-9-]+$' },
      summary: { type: 'string', maxLength: 500 },
      cause: { type: 'string', maxLength: 500 },
      expectedRedFailures: { type: 'boolean' },
      verification: { type: 'string', maxLength: 2000 },
      change: {
        type: 'object',
        additionalProperties: false,
        required: ['base', 'message', 'patch'],
        properties: {
          base: { type: 'string', pattern: '^[a-f0-9]{40}$' },
          message: { type: 'string', maxLength: 200 },
          patch: { type: 'string', maxLength: 262144 },
        },
      },
      effects: { type: 'array', maxItems: 30, items: { $ref: '#/$defs/effect' } },
      requests: { type: 'array', maxItems: 10, items: { $ref: '#/$defs/request' } },
      trace: {
        type: 'object',
        additionalProperties: false,
        required: ['read', 'offPath'],
        properties: {
          read: { type: 'array', items: { type: 'string' } },
          offPath: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'file', 'missing'],
              properties: {
                kind: { enum: ['guess', 'search', 'stop'] },
                file: { type: 'string' },
                missing: { type: 'string' },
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
            properties: { fromEffect: { type: 'string' } },
          },
        ],
      },
      effect: {
        type: 'object',
        required: ['kind'],
        oneOf: [
          { properties: { kind: { const: 'push' } } },
          {
            properties: {
              kind: { const: 'comment' },
              on: { enum: ['issue', 'pr'] },
              marker: { type: 'string' },
              bodyFile: { type: 'string' },
              issue: { $ref: '#/$defs/issueRef' },
            },
            required: ['on', 'marker', 'bodyFile'],
          },
          {
            properties: {
              kind: { const: 'swap-state-label' },
              from: { type: 'string' },
              to: { type: 'string' },
              row: { type: 'string' },
            },
            required: ['from', 'to', 'row'],
          },
          {
            properties: {
              kind: { enum: ['add-label', 'remove-label'] },
              label: { type: 'string' },
              issue: { $ref: '#/$defs/issueRef' },
            },
            required: ['label'],
          },
          {
            properties: { kind: { const: 'edit-issue-body' }, bodyFile: { type: 'string' } },
            required: ['bodyFile'],
          },
          {
            properties: {
              kind: { const: 'open-pr' },
              draft: { type: 'boolean' },
              bodyFile: { type: 'string' },
            },
            required: ['draft', 'bodyFile'],
          },
          { properties: { kind: { const: 'mark-pr-ready' } } },
          { properties: { kind: { const: 'convert-pr-to-draft' } } },
          {
            properties: { kind: { const: 'edit-pr-body' }, bodyFile: { type: 'string' } },
            required: ['bodyFile'],
          },
          {
            properties: { kind: { const: 'review' }, file: { type: 'string' } },
            required: ['file'],
          },
          {
            properties: {
              kind: { const: 'verdict-status' },
              state: { enum: ['success', 'pending', 'failure'] },
              description: { type: 'string' },
            },
            required: ['state', 'description'],
          },
          {
            properties: {
              kind: { const: 'file-issue' },
              id: { type: 'string' },
              title: { type: 'string' },
              bodyFile: { type: 'string' },
              labels: { type: 'array', items: { type: 'string' } },
              parent: { type: 'integer' },
            },
            required: ['id', 'title', 'bodyFile', 'labels'],
          },
          {
            properties: {
              kind: { enum: ['add-dependency', 'remove-dependency'] },
              blocker: { $ref: '#/$defs/issueRef' },
            },
            required: ['blocker'],
          },
          {
            properties: {
              kind: { const: 'close-issue' },
              reason: { enum: ['completed', 'not planned'] },
              comment: { type: 'string' },
              issue: { $ref: '#/$defs/issueRef' },
            },
            required: ['reason', 'comment'],
          },
          {
            properties: {
              kind: { enum: ['queue-pr', 'enqueue-pr', 'update-branch', 'rerun-verdict'] },
            },
          },
          {
            properties: { kind: { const: 'rerun-failed-jobs' }, run: { type: 'integer' } },
            required: ['run'],
          },
          {
            properties: {
              kind: { const: 'dismiss-review' },
              review: { type: 'integer' },
              message: { type: 'string' },
            },
            required: ['review', 'message'],
          },
          {
            properties: {
              kind: { const: 'reply-thread' },
              pr: { type: 'integer' },
              thread: { type: 'string' },
              bodyFile: { type: 'string' },
            },
            required: ['pr', 'thread', 'bodyFile'],
          },
          {
            properties: {
              kind: { enum: ['resolve-thread', 'reopen-thread'] },
              pr: { type: 'integer' },
              thread: { type: 'string' },
            },
            required: ['pr', 'thread'],
          },
        ],
      },
      request: {
        type: 'object',
        required: ['kind'],
        oneOf: [
          {
            properties: { kind: { enum: ['issue', 'pr'] }, number: { type: 'integer' } },
            required: ['number'],
          },
          {
            properties: { kind: { const: 'search' }, query: { type: 'string' } },
            required: ['query'],
          },
          {
            properties: { kind: { const: 'failed-log' }, run: { type: 'integer' } },
            required: ['run'],
          },
          {
            properties: {
              kind: { const: 'scratch-worktree' },
              base: { enum: ['origin/main', 'issue-branch', 'issue-branch-merged-with-main'] },
            },
            required: ['base'],
          },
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

export function withDefaultEffects(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  if ('effects' in value || !('outcome' in value)) return value;
  const { outcome } = value;
  return typeof outcome === 'string' && EFFECTS_OPTIONAL.includes(outcome)
    ? { ...value, effects: [] }
    : value;
}
