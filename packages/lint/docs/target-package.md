# TargetPackage

The package that a replacement comes from, or the platform.

```dts
export type TargetPackage = '@better-effect/core' | '@better-effect/schedule' | '@better-effect/cache' | '@better-effect/wire' | '@better-effect/test' | '@better-effect/schema' | '@better-effect/sync' | 'platform';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import type { TargetPackage } from '@better-effect/lint';

const targets: readonly TargetPackage[] = ['@better-effect/sync', 'platform'];
const packages = targets.filter((target) => target !== 'platform');

assert.deepEqual(packages, ['@better-effect/sync']);
```
