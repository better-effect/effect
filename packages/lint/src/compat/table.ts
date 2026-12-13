import { guideUrl } from '../mapping.ts';

export interface CompatPiece {
  readonly id: string;
  readonly ruleId: string;
  readonly written: string;
  readonly message: string;
  readonly docPage: string;
  readonly emitter: string;
  readonly reportText: string;
  readonly decisions: readonly string[];
}

type PieceInput = Omit<CompatPiece, 'ruleId' | 'docPage'>;

const DEPRECATED_TEXT = 'kept for Effect behaviour; remove when no longer needed';

const piece = (input: PieceInput): CompatPiece => {
  const ruleId = `no-legacy-${input.id}`;
  return { ...input, ruleId, docPage: guideUrl(`rule-${ruleId}`) };
};

const ROWS: readonly CompatPiece[] = Object.freeze([
  Object.freeze(
    piece({
      id: 'sequential-concurrency',
      written: 'concurrency: 1',
      message:
        "`concurrency: 1` keeps Effect's one-at-a-time default here; remove it when these calls may run in parallel.",
      emitter: 'packages/lint/src/rules/migrate-concurrency/options.ts',
      reportText:
        '`concurrency: 1` kept for Effect behaviour (sequential-concurrency): remove it when these calls may run in parallel.',
      decisions: Object.freeze(['DL-59', 'SP-01']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'airlock-no-retry',
      written: 'retryOnError: false',
      message:
        "`retryOnError: false` keeps Effect's no-retry behaviour for this airlock; remove it to retry the failures marked transient.",
      emitter: 'packages/lint/src/kit/airlock-text.ts',
      reportText:
        '`retryOnError: false` kept for Effect behaviour (airlock-no-retry): remove it to retry the failures marked transient.',
      decisions: Object.freeze(['DL-54', 'DL-169', 'SP-09', 'SP-12']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'build-not-retried',
      written: "onBuildFailure: 'keep'",
      message:
        "`onBuildFailure: 'keep'` keeps Effect's rule that a failed build is never tried again; remove it to build again on the next use.",
      emitter: 'packages/lint/src/kit/wire-options.ts',
      reportText:
        "`onBuildFailure: 'keep'` kept for Effect behaviour (build-not-retried): remove it to build again on the next use.",
      decisions: Object.freeze(['DL-93', 'DL-271']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'fixed-window',
      written: "algorithm: 'fixed-window'",
      message:
        "`algorithm: 'fixed-window'` keeps Effect's rate-limit counting; remove it to use the token bucket.",
      emitter: '#345',
      reportText:
        "`algorithm: 'fixed-window'` kept for Effect behaviour (fixed-window): remove it to use the token bucket.",
      decisions: Object.freeze(['DL-81', 'DV-40']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'wire-tag',
      written: '_tag',
      message:
        "This `_tag` field keeps Effect's wire shape for errors; replace it with `name` once every receiver reads `name`.",
      emitter: '#348',
      reportText:
        '`_tag` kept for Effect behaviour (wire-tag): replace it with `name` once every receiver reads `name`.',
      decisions: Object.freeze(['DL-96', 'DL-115']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'tag-kind-codec',
      written: 'z.codec',
      message:
        "This `z.codec` maps Effect's `_tag` to `kind` at the edge; remove it once both sides use `kind`.",
      emitter: '#1472',
      reportText:
        '`z.codec` kept for Effect behaviour (tag-kind-codec): remove it once both sides use `kind`.',
      decisions: Object.freeze(['DL-118']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'unbounded-capacity',
      written: 'capacity',
      message:
        "This large `capacity` stands in for Effect's unbounded size; replace it with the size the workload needs.",
      emitter: '#360',
      reportText:
        '`capacity` kept for Effect behaviour (unbounded-capacity): replace it with the size the workload needs.',
      decisions: Object.freeze(['DL-109', 'SP-27', 'DV-44']),
    }),
  ),
  Object.freeze(
    piece({
      id: 'unbounded-retry',
      written: 'times: Infinity',
      message:
        "`times: Infinity` keeps Effect's endless retry; replace it with a bounded number of tries.",
      emitter: '#357',
      reportText:
        '`times: Infinity` kept for Effect behaviour (unbounded-retry): replace it with a bounded number of tries.',
      decisions: Object.freeze(['DL-242']),
    }),
  ),
]);

export const compatTable = (): readonly CompatPiece[] => ROWS;

export const compatDeprecatedText = (): string => DEPRECATED_TEXT;

export const compatMarker = (id: string): string | undefined => {
  const row = ROWS.find((candidate) => candidate.id === id);
  return row === undefined ? undefined : `@deprecated ${DEPRECATED_TEXT} (compat: ${row.id})`;
};
