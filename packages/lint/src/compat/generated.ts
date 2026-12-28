import type { CatalogueRow } from '../catalogue/row-types.ts';

/**
 * The name of a rule that reports a kept Effect behaviour.
 * @see https://better-effect.dev/api/lint/CompatRuleName
 */
export type CompatRuleName =
  | 'no-legacy-sequential-concurrency'
  | 'no-legacy-airlock-no-retry'
  | 'no-legacy-build-not-retried'
  | 'no-legacy-fixed-window'
  | 'no-legacy-wire-tag'
  | 'no-legacy-tag-kind-codec'
  | 'no-legacy-unbounded-capacity'
  | 'no-legacy-unbounded-retry';

const SHARED: Omit<CatalogueRow, 'id' | 'messages'> = Object.freeze({
  kind: 'enforce',
  goal: 'A kept Effect behaviour is reported until it is removed (DL-236)',
  severity: 'warn',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  presets: Object.freeze(['migrate-from-effect'] as const),
  host: Object.freeze(['oxlint'] as const),
  status: 'built',
  docRow: 'compat table (DL-236)',
});

export const COMPAT_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-sequential-concurrency',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "`concurrency: 1` keeps Effect's one-at-a-time default here",
        fix: 'remove `concurrency: 1` when these calls may run in parallel',
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-airlock-no-retry',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "`retryOnError: false` keeps Effect's no-retry behaviour for this airlock",
        fix: 'remove `retryOnError: false` to retry the failures marked transient',
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-build-not-retried',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "`onBuildFailure: 'keep'` keeps Effect's rule that a failed build is never tried again",
        fix: "remove `onBuildFailure: 'keep'` to build again on the next use",
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-fixed-window',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "`algorithm: 'fixed-window'` keeps Effect's rate-limit counting",
        fix: "remove `algorithm: 'fixed-window'` to use the token bucket",
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-wire-tag',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "This `_tag` field keeps Effect's wire shape for errors",
        fix: 'replace `_tag` with `name` once every receiver reads `name`',
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-tag-kind-codec',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "This `z.codec` maps Effect's `_tag` to `kind` at the edge",
        fix: 'remove `z.codec` once both sides use `kind`',
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-unbounded-capacity',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "This large `capacity` stands in for Effect's unbounded size",
        fix: 'replace `capacity` with the size the workload needs',
      }),
    }),
  }),
  Object.freeze({
    ...SHARED,
    id: 'no-legacy-unbounded-retry',
    messages: Object.freeze({
      compat: Object.freeze({
        what: "`times: Infinity` keeps Effect's endless retry",
        fix: 'replace `times: Infinity` with a bounded number of tries',
      }),
    }),
  }),
]);

export const COMPAT_RULE_MARKERS: Readonly<Record<CompatRuleName, string>> = Object.freeze({
  'no-legacy-sequential-concurrency':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: sequential-concurrency)',
  'no-legacy-airlock-no-retry':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: airlock-no-retry)',
  'no-legacy-build-not-retried':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: build-not-retried)',
  'no-legacy-fixed-window':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: fixed-window)',
  'no-legacy-wire-tag':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: wire-tag)',
  'no-legacy-tag-kind-codec':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: tag-kind-codec)',
  'no-legacy-unbounded-capacity':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: unbounded-capacity)',
  'no-legacy-unbounded-retry':
    '@deprecated kept for Effect behaviour; remove when no longer needed (compat: unbounded-retry)',
});
