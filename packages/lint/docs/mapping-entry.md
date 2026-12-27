# MappingEntry

How one Effect export maps to its better-effect replacement.

```dts
export interface MappingEntry {
    readonly key: string;
    readonly module: string;
    readonly member: string;
    readonly kind: 'value' | 'type';
    readonly replacement: string;
    readonly target: TargetPackage;
    readonly introduces: readonly string[];
    readonly fix: FixKind;
    readonly rule: RuleID;
    readonly anchor: GuideAnchor;
    readonly dual: boolean;
    readonly ownsCallbackReturns: boolean;
    readonly group: GroupID;
    readonly outcome: SiteOutcome;
    readonly confidence: Confidence;
    readonly deviations: readonly string[];
    readonly semantics: readonly string[];
    readonly decisions: readonly string[];
    readonly testOnlyIntroduces: readonly string[];
    readonly source: string;
}
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { MAPPING } from '@better-effect/lint';
import type { MappingEntry } from '@better-effect/lint';

const entry: MappingEntry | undefined = MAPPING.find(({ key }) => key === 'Effect.mapError');

assert.equal(entry?.replacement, 'mapError(op, f)');
assert.equal(entry?.target, '@better-effect/core');
```
