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
import type { MappingEntry } from '@better-effect/lint';

type Replacement = Pick<MappingEntry, 'key' | 'replacement' | 'target'>;

const entry: Replacement = {
  key: 'Effect.mapError',
  replacement: 'mapError(op, f)',
  target: '@better-effect/core',
};
const labelOf = ({ key, replacement, target }: Replacement): string =>
  `${key}: ${replacement} from ${target}`;

assert.equal(labelOf(entry), 'Effect.mapError: mapError(op, f) from @better-effect/core');
```
