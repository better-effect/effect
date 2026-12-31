# RuleID

The id of a migration rule.

```dts
export type RuleID = 'migrate-imports' | 'migrate-pipe' | 'migrate-tagged-error' | 'migrate-gen' | 'migrate-promise-interop' | 'migrate-combinators' | 'migrate-error-handling' | 'migrate-time' | 'migrate-concurrency' | 'migrate-schedule' | 'migrate-cache' | 'migrate-services' | 'migrate-run' | 'migrate-resources' | 'migrate-logging' | 'migrate-rational' | 'migrate-option' | 'migrate-schema';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { rowOf } from '@better-effect/lint';
import type { RuleID } from '@better-effect/lint';

const id: RuleID = 'migrate-imports';

assert.equal(rowOf(id)?.kind, 'migrate');
```
