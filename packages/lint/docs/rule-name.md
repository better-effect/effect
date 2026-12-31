# RuleName

The name of a rule that the plugin ships, without the plugin prefix.

```dts
export type RuleName = 'airlock-needs-library-call' | 'no-unsafe-transient' | 'core-mcwa-only' | 'explicit-return-type' | 'explicit-scope-exit' | 'fallible-returns-result' | 'forward-signal' | 'check-signal-in-loops' | 'max-wrapper-depth' | 'migrate-cache' | 'migrate-combinators' | 'migrate-concurrency' | 'migrate-error-handling' | 'migrate-gen' | 'migrate-imports' | 'migrate-logging' | 'migrate-option' | 'migrate-pipe' | 'migrate-promise-interop' | 'migrate-rational' | 'migrate-resources' | 'migrate-run' | 'migrate-schedule' | 'migrate-schema' | 'migrate-services' | 'migrate-tagged-error' | 'migrate-time' | 'name-your-ops' | 'no-ambient-clock' | 'no-ambient-deps' | 'no-catch-all-in-op' | 'no-comments' | 'no-wildcard-module-syntax' | 'no-detached-work' | 'no-duration-string' | 'no-dynamic-span-name' | 'no-traced-single-op' | 'no-effect-data-shape' | 'no-effect-import' | 'no-escaping-lease-value' | 'no-fail-without-return' | 'no-floating-op' | 'no-foreign-fail' | 'no-floating-spawn' | 'no-generator-ops' | 'no-generic-airlock' | 'no-generic-error' | 'no-hand-rolled-cache' | 'no-handle-in-op-body' | 'no-ignored-outcome' | 'no-instanceof-failure' | 'no-instant-network-retry' | 'no-leaked-secret' | 'no-leaky-failure-body' | 'no-magic-option-values' | 'no-manual-cause' | 'no-manual-release' | 'no-mixed-breakers' | 'no-mixed-rate-limiters' | 'no-nested-run' | 'no-nonexhaustive-switch' | 'no-ok-flag-union' | 'no-orphan-promise' | 'no-pipe-chains' | 'no-platform-duplicate' | 'no-promise-all-in-op' | 'no-raw-library-call' | 'no-raw-throw' | 'no-unchecked-path' | 'no-renamed-api' | 'no-result-in-factory' | 'no-retry-if' | 'no-runtime-sniffing' | 'no-settled-as-catch' | 'airlock-at-edges' | 'no-shared-op-state' | 'no-signal-swallow' | 'no-suspicious-duration' | 'no-name-class-mismatch' | 'no-tag-on-data' | 'no-throw-in-op' | 'no-throwing-parse' | 'no-top-level-await' | 'kernel-boundary' | 'no-io-outside-op' | 'no-repo-paths' | 'no-weakmap-side-table' | 'no-zod-classic-in-mini' | 'no-unannotated-factory' | 'no-unbounded-capacity' | 'no-unbounded-repeat' | 'no-underscore-tag' | 'no-unfiltered-retry' | 'no-unlisted-secret' | 'no-undeclared-use' | 'no-unmapped-failure' | 'no-error-reporting-fields' | 'no-untyped-failure' | 'no-unused-deps' | 'no-unwrap-as-throw' | 'no-use-in-stream-callback' | 'no-wire-deps' | 'prefer-zod-mini' | 'race-semantics' | 'no-race-with-sleep' | 'bound-hard-deadlines' | 'no-undisposed-handle' | 'see-link-resolves' | 'suggest-extract' | 'no-duplicate-error-name' | 'unwrap-at-edges' | 'transient-flag';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { rowOf } from '@better-effect/lint';
import type { RuleName } from '@better-effect/lint';

const name: RuleName = 'no-unchecked-path';

assert.equal(rowOf(name)?.id, name);
```

```ts
import { strict as assert } from 'node:assert';
import type { RuleName } from '@better-effect/lint';

const name: RuleName = 'no-error-reporting-fields';
assert.equal(name, 'no-error-reporting-fields');
```
