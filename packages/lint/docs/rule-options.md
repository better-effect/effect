# RuleOptions

The options of each rule that takes options: `flagConcurrency` (default: `false`) for `no-unbounded-capacity`, and `anywhere` (default: `false`) for `unwrap-at-edges`.

```dts
export interface RuleOptions {
    'airlock-at-edges': {
        readonly airlockDirs?: readonly string[];
        readonly allowDirs?: readonly string[];
        readonly airlockModules?: readonly string[];
    };
    'fallible-returns-result': {
        readonly airlockDirs?: readonly string[];
        readonly airlockModules?: readonly string[];
    };
    'no-generic-airlock': {
        readonly airlockDirs?: readonly string[];
        readonly airlockModules?: readonly string[];
    };
    'no-suspicious-duration': {
        readonly minimum?: number;
    };
    'no-ambient-clock': {
        readonly sources?: readonly ('Date.now' | 'new Date' | 'setTimeout' | 'setInterval' | 'Math.random' | 'crypto.randomUUID' | 'crypto.getRandomValues')[];
    };
    'no-handle-in-op-body': {
        readonly names?: readonly string[];
    };
    'no-unbounded-capacity': {
        readonly flagConcurrency?: boolean;
    };
    'no-leaked-secret': {
        readonly allowRevealIn?: readonly string[];
        readonly sinks?: readonly string[];
    };
    'no-leaky-failure-body': {
        readonly sensitiveFields?: readonly string[];
    };
    'explicit-scope-exit': {
        readonly fixWith?: 'abort' | 'join';
    };
    'no-instant-network-retry': {
        readonly networkCallees?: readonly string[];
    };
    'no-error-reporting-fields': {
        readonly fieldNames?: readonly string[];
    };
    'no-duplicate-error-name': {
        readonly scope?: 'package' | 'workspace';
        readonly platformNames?: 'errors' | 'all';
        readonly namedErrorModules?: readonly string[];
    };
    'unwrap-at-edges': {
        readonly edgeDirs?: readonly string[];
        readonly anywhere?: boolean;
        readonly airlockDirs?: readonly string[];
        readonly allowDirs?: readonly string[];
        readonly unwrapModules?: readonly string[];
    };
    'no-unused-deps': {
        readonly allow?: readonly string[];
    };
}
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import type { RuleOptions } from '@better-effect/lint';

const options: RuleOptions['no-error-reporting-fields'] = { fieldNames: ['retryable'] };
assert.deepEqual(options.fieldNames, ['retryable']);
```
