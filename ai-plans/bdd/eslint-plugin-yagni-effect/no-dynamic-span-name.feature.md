# Feature: yagni-effect/no-dynamic-span-name (packages/lint, src/rules/no-dynamic-span-name.ts)

Task T-974 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #29 `no-dynamic-span-name` (QG-02; S-otel-01, D-42, DL-50), severity warn, needs syntax, fix none, engine L1, letter S (strict only). Rule name in configs: `@better-effect/no-dynamic-span-name`. Unit tests are generated from this BDD description.

A span name is a grouping key in the tracing backend: when it is built from a run-time value (an id, a user name, a URL), every request creates a new name and the backend's cardinality explodes. The name must be a constant; the varying parts belong in `attributes`. Since DL-50 an op is named at its definition, `op<Spec>('name')(body)`, and that name feeds the span, so the same holds for it. No autofix: the author chooses the constant name and which values become attributes.

Message id and text ("what is wrong. Fix: how"):
- `dynamicSpanName`: "A span name is built at run time, so cardinality explodes in the tracing backend. Fix: use a literal name and put ids in `attributes`." Reported on the name argument.

Rule contract:
- Judged calls: (a) `traced(name, op, options?)` where `traced` is a named import (also renamed) from `@better-effect/otel` or `@better-effect/core`; (b) `op<Spec>(name)(body)` or `op(name)(body)`: a call of `op` imported from `@better-effect/core` that has at least one argument and is itself the callee of another call (the curried definition form of DL-50). A call `op(body)` that is not curried, or `op()`, is not judged.
- The name is the FIRST argument. It is reported when it is: a template literal with at least one substitution; a `+` binary expression in which at least one operand is neither a string literal nor a template literal without substitutions; or a call expression (`nameOf(x)`, `String(id)`, `` `a`.concat(x) ``).
- Not reported: a string literal; a template literal without substitutions; a `+` of two literals; an identifier (a syntax rule cannot tell a module constant from a value, so no false positive); a member access (`NAMES.load`); a conditional expression; a spread argument.
- Other libraries' `traced` / `op` (any other module specifier, or no import) are not judged.
- Syntax only; `@typed` does not apply. No fix, no suggestion, so no idempotency scenario. Same output in oxlint, ESLint 10 and rslint. Dormant until `@better-effect/otel` ships (matched by import name, precedent T-805).

How to read this file: each scenario is a gherkin block followed by a fenced `ts` block (source). Positions are 1-based line:column of the reported name argument. Sources carry their own import lines.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/no-dynamic-span-name` is enabled at severity warn
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the rule has no options
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @S-otel-01
Scenario: a template literal with a substitution in `traced` is reported
  Given the source below
  When the rule runs
  Then it reports `dynamicSpanName` at 4:44 covering "`load-${id}`"
  And it offers no fix and no suggestion
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
export const load = (id: string) => traced(`load-${id}`, work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @S-otel-01
Scenario: a string concatenation with a run-time operand is reported
  Given the source below
  When the rule runs
  Then it reports `dynamicSpanName` at 4:45 covering "'load-' + id"
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
export const load2 = (id: string) => traced('load-' + id, work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @S-otel-01
Scenario: a call that builds the name is reported
  Given the source below
  When the rule runs
  Then it reports `dynamicSpanName` at 5:40 covering "nameOf(x)"
  And it reports `dynamicSpanName` at 6:40 covering "String(x)"
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
declare function nameOf(x: number): string;
export const a = (x: number) => traced(nameOf(x), work);
export const b = (x: number) => traced(String(x), work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @S-otel-01
Scenario: a renamed import of `traced` is recognised
  Given the source below
  When the rule runs
  Then it reports `dynamicSpanName` at 4:41 covering "`step-${n}`"
```
```ts
import { traced as span } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
export const step = (n: number) => span(`step-${n}`, work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @DL-50
Scenario: a dynamic op name in the curried definition form is reported
  Given the source below
  When the rule runs
  Then it reports `dynamicSpanName` at 2:58 covering "`run-${n}`"
```
```ts
import { op } from '@better-effect/core';
export const make = (n: number) => op<{ errors: never }>(`run-${n}`)(async () => n);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @DL-50
Scenario: a concatenation in the curried definition form is reported
  Given the source below
  When the rule runs
  Then it reports `dynamicSpanName` at 3:40 covering "prefix + n"
```
```ts
import { op } from '@better-effect/core';
declare const prefix: string;
export const make2 = (n: string) => op(prefix + n)(async () => 1);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @S-otel-01
Scenario: valid, a literal name
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
export const load3 = () => traced('load', work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02
Scenario: valid, a constant identifier or a member access is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
  And no false positive is made for a name the rule cannot see through
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
declare const NAMES: { readonly load: string };
const NAME = 'load';
export const a2 = () => traced(NAME, work);
export const b2 = () => traced(NAMES.load, work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02
Scenario: valid, a template literal without substitution and a concatenation of literals are constants
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
export const a3 = () => traced(`load`, work);
export const b3 = () => traced('load' + '-all', work);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02
Scenario: valid, a `traced` of another library is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { traced } from 'some-tracing-lib';
export const load4 = (id: string) => traced(`load-${id}`, () => id);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @DL-50
Scenario: valid, an `op` call that is not curried or has no name is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op } from '@better-effect/core';
declare function buildBody(): () => Promise<number>;
export const a4 = op(buildBody());
export const b4 = op()(async () => 1);
export const c4 = op<{ errors: never }>('load')(async () => 1);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02
Scenario: exceptional, a conditional or a spread name is not reported
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
declare const flag: boolean;
declare const args: [string, Op<string>];
export const a5 = () => traced(flag ? 'fast' : 'slow', work);
export const b5 = () => traced(...args);
```

```gherkin
@rule:no-dynamic-span-name @phase3 @catalogue:29 @fix:none @QG-02 @S-otel-01
Scenario: same diagnostics in every host
  Given a source that differs from the earlier scenarios
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `dynamicSpanName` at 4:57 covering "`user-${user.id}`" with the same message text
  And positions are identical in all hosts
```
```ts
import { traced } from '@better-effect/otel';
import type { Op } from '@better-effect/core';
declare const work: Op<string>;
export const profile = (user: { id: string }) => traced(`user-${user.id}`, work);
```
