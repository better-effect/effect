# Severity

The level at which a config reports a rule.

```dts
export type Severity = 'error' | 'warn' | 'off';
```

## Examples

`Severity` is the level of one rule in a preset or in a configuration: `'error'`, `'warn'` or `'off'`. Every value of a preset has this type.

```ts
import { strict as assert } from 'node:assert';
import { presets } from '@better-effect/lint';
import type { Severity } from '@better-effect/lint';

const levels: readonly Severity[] = Object.values(presets.recommended);

assert.ok(levels.length > 0);
assert.ok(levels.every((level) => level === 'error' || level === 'warn' || level === 'off'));
```
