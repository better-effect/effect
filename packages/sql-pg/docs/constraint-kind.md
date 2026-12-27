# ConstraintKind

Which rule of the database a ConstraintViolation broke.

```dts
export type ConstraintKind = 'foreign-key' | 'not-null' | 'check' | 'exclusion' | 'trigger' | 'other';
```

## Examples

A `Record` over `ConstraintKind` makes the compiler ask for a message for each kind.

```ts
import { strict as assert } from 'node:assert';
import { ConstraintViolation, toDatabaseFailure } from '@better-effect/sql-pg';
import type { ConstraintKind } from '@better-effect/sql-pg';

const MESSAGES: Record<ConstraintKind, string> = {
  'foreign-key': 'The referenced row does not exist.',
  'not-null': 'A required value is missing.',
  check: 'A value is not allowed.',
  exclusion: 'The value overlaps another row.',
  trigger: 'The database refused the change.',
  other: 'The change breaks a rule of the database.',
};

const failure = toDatabaseFailure({ code: '23503', message: 'violates foreign key constraint' });

assert.ok(failure instanceof ConstraintViolation);
assert.equal(MESSAGES[failure.kind], 'The referenced row does not exist.');
```
