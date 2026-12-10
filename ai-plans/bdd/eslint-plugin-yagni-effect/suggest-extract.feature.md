# Feature: suggest-extract (packages/lint, src/rules/suggest-extract.ts)

Task T-946 (lint backlog batch C, REPLAN-lint-backlog-2026-11-30). Catalogue row #46 `suggest-extract` (QG-11; voice decision: warn; DL-42), severity warn, needs syntax-subset, fix none, engine L1 + L3, preset S (strict only). Rule name in configs: `@better-effect/suggest-extract`. Unit tests are generated from this BDD description.

The same wrapper combination copied three times is a policy that deserves a name, and the same raw library call repeated three times is an airlock that was never made. DL-42: policies live in one module the user owns (`policies.ts`). The rule counts repeats and points at the place to extract to. It is a lint rule for editor feedback; the authority is the whole-program check `better-effect check` (L3, task T-993 reserved), because a parallel, cached lint run cannot be trusted to see every file (plan section 1, risk 6; Q-LT-19 for the clone detector).

Rule contract:
- Message `repeatedPolicy` (report): "The wrapper combination `{{combination}}` appears {{count}} times. Fix: move it into a named policy in `policies.ts` and use that policy."
- Message `repeatedRawCall` (report): "The library call `{{callee}}` appears {{count}} times outside an airlock. Fix: create an airlock for the library: copy the recipe for that library from the agent guide into `airlocks/` (in a monorepo, into the workspace library of airlocks), and call that airlock. The rule reads names, not types: a call named `is` plus a capital letter on the `typescript` package, such as `ts.isIdentifier`, and a member listed in the `pureMembers` option are not counted".
- Options: `minRepeats: number` (default `DEFAULT_MIN_REPEATS = 3`; integer of at least 2); `policyFiles: string[]` (default `DEFAULT_POLICY_FILES = ['policies']`; non-empty strings); `pureMembers: string[]` (default `DEFAULT_PURE_MEMBERS = ['forEachChild', 'getNameOfDeclaration', 'getCombinedModifierFlags']`; non-empty strings). Schema: an object with these optional properties, no other properties.
- Wrapper combination (kit `wrapperChain`, the same wrapper recognition and chain walk as `max-wrapper-depth`): the chain of wrapper calls imported from `@better-effect/*` packages. It is policy-like when every argument of every wrapper on the chain, except the argument that continues the chain or ends it (the wrapped op), is a literal (number, string, boolean, null, or an object or array literal made only of literals) and at least one literal argument exists. The wrapped op at the end of the chain is replaced by `·`. Normalised text: the chain with whitespace removed, numeric separators removed (`5_000` equals `5000`), and the wrapped op replaced by `·`; for example `retry(timeout(·,5000),{times:3,delay:100})`. Chains with a function argument, an identifier option, or no literal at all (a bare `shield(op)`) are not policy-like and are never counted.
- Raw library call: a call whose callee is a member chain (`a.b.c`) whose root identifier is a binding imported from a package that is not `@better-effect/*`, not relative (`./`, `../`) and not a `node:` builtin. Counted per normalised callee text (`stripe.charges.create`). Files in an `airlocks` directory are not judged (raw calls belong there). The rule has no type checker (it must give the same answer in every host), so it is not counted when the callee is imported from the `typescript` package and its last member name matches `is` plus a capital letter (the TypeScript naming of type predicates, for example `ts.isIdentifier`), or when the last member name is listed in `pureMembers`. In a test file (`isTestFile`) a call rooted at a binding imported from `@rstest/core` (`rs.spyOn`, `it.each`, `expect.*`) is not counted either.
- Counting: occurrences are counted in lint order across all files linted by one process (kit program-registry; the registry is reset between test cases), in source order within a file. Both messages are reported on every occurrence from the `minRepeats`-th on (the third, the fourth, ...), with `{{count}}` the running number; the earlier ones stay silent. `repeatedPolicy` is reported on the outermost wrapper call, `repeatedRawCall` on the callee member expression, each covering its text.
- Policy files are exempt: a file is a policy file when its base name without extension, or one of its directory names, equals an entry of `policyFiles`. Occurrences there are neither reported nor counted (they are the extracted home).
- Hosts: oxlint and rslint may lint files in separate workers, so the cross-file count there can be lower than in ESLint; the in-file count is identical everywhere. `better-effect check` gives the same answer in all cases.
- No fix, no suggestion.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source; several blocks in a scenario with several files are numbered in the gherkin). Positions are 1-based line:column of the reported node; `covering "text"` names the text the node starts with.

Background:
```gherkin
Background:
  Given the rule `@better-effect/suggest-extract` is enabled at severity warn
  And the file under lint is `src/sample.ts` unless a scenario names another
  And the options have their defaults unless a scenario sets them
  And the cross-file registry is empty at the start of every scenario
  And the host is any of oxlint, ESLint 10 or rslint
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: the third copy of the same wrapper combination is reported
  Given the source below
  When the rule runs
  Then it reports `repeatedPolicy` once, at 8:22 covering "retry(timeout(c, 5_000), { times: 3, delay: 100 })"
  And the first two copies are not reported
  And the message data are `combination` "retry(timeout(·,5000),{times:3,delay:100})" and `count` 3
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const a = op()(async () => 1);
const b = op()(async () => 2);
const c = op()(async () => 3);
export const one = retry(timeout(a, 5_000), { times: 3, delay: 100 });
export const two = retry(timeout(b, 5000), { times: 3, delay: 100 });
export const three = retry(timeout(c, 5_000), { times: 3, delay: 100 });
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: from the threshold on every further copy is reported with a running count
  Given the source below
  When the rule runs
  Then it reports `repeatedPolicy` at 6:19 covering "timeout(b, 1_000)" with `count` 3
  And it reports `repeatedPolicy` at 7:19 covering "timeout(a, 1_000)" with `count` 4
```
```ts
import { op, timeout } from '@better-effect/core';
const a = op()(async () => 1);
const b = op()(async () => 2);
export const p1 = timeout(a, 1_000);
export const p2 = timeout(b, 1_000);
export const p3 = timeout(b, 1_000);
export const p4 = timeout(a, 1_000);
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: valid, two copies are below the default threshold
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const a = op()(async () => 1);
export const one = retry(timeout(a, 7_000), { times: 2 });
export const two = retry(timeout(a, 7_000), { times: 2 });
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: valid, three combinations that differ in a literal are different combinations
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const a = op()(async () => 1);
export const one = retry(timeout(a, 1_000), { times: 2 });
export const two = retry(timeout(a, 1_000), { times: 3 });
export const three = retry(timeout(a, 2_000), { times: 2 });
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: valid, chains that are not policy-like are never counted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, map, shield } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const a = op()(async () => 1);
const policy = { times: 3 };
export const p1 = shield(a);
export const p2 = shield(a);
export const p3 = shield(a);
export const m1 = map(a, (x) => x + 1);
export const m2 = map(a, (x) => x + 1);
export const m3 = map(a, (x) => x + 1);
export const r1 = retry(a, policy);
export const r2 = retry(a, policy);
export const r3 = retry(a, policy);
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: cross-file, copies split over two files are counted together and reported in the later file
  Given the registry is empty and `src/a.ts` (first block) is linted before `src/b.ts` (second block) in one process
  When the rule runs on both
  Then `src/a.ts` reports nothing
  And `src/b.ts` reports `repeatedPolicy` at 3:22 covering "timeout(op2, 9_000)" with `count` 3
```
```ts
import { timeout } from '@better-effect/core';
declare const op1: never;
export const first = timeout(op1, 9_000);
export const second = timeout(op1, 9_000);
```
```ts
import { timeout } from '@better-effect/core';
declare const op2: never;
export const third = timeout(op2, 9_000);
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: a raw library call repeated three times outside an airlock is reported on the third
  Given the source below
  When the rule runs
  Then it reports `repeatedRawCall` once, at 6:10 covering "stripe.charges.create"
  And the message data are `callee` "stripe.charges.create" and `count` 3
```
```ts
import stripe from 'stripe-client';
declare const amount: number;
export async function a() {
  await stripe.charges.create({ amount });
  await stripe.charges.create({ amount: 1 });
  return stripe.charges.create({ amount: 2 });
}
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: valid, different callees, relative imports, `node:` builtins and better-effect calls are not counted
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import fs from 'node:fs';
import { clients } from './clients';
import { run } from '@better-effect/core';
import stripe from 'stripe-client';
declare const deps: object;
export function many() {
  fs.readFileSync('a');
  fs.readFileSync('b');
  fs.readFileSync('c');
  clients.http.get('a');
  clients.http.get('b');
  clients.http.get('c');
  stripe.charges.create({});
  stripe.charges.refund({});
  stripe.customers.create({});
  return run.name + String(deps);
}
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42 @DL-16
Scenario: valid, the same raw calls inside an airlock file are not judged
  Given the file under lint is `src/airlocks/stripe.ts` and the source below
  When the rule runs
  Then it reports nothing
```
```ts
import stripe from 'stripe-client';
export function charges() {
  stripe.charges.create({});
  stripe.charges.create({});
  stripe.charges.create({});
  stripe.charges.create({});
}
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: valid, repeats inside the policies module are exempt and not counted
  Given the file under lint is `src/policies.ts` and the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { op, timeout } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
const a = op()(async () => 1);
export const p1 = retry(timeout(a, 4_000), { times: 2 });
export const p2 = retry(timeout(a, 4_000), { times: 2 });
export const p3 = retry(timeout(a, 4_000), { times: 2 });
export const p4 = retry(timeout(a, 4_000), { times: 2 });
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: option `minRepeats: 2` reports the second copy
  Given the option `minRepeats: 2` and the source below
  When the rule runs
  Then it reports `repeatedPolicy` at 4:20 covering "timeout(a, 3_000)" with `count` 2
```
```ts
import { op, timeout } from '@better-effect/core';
const a = op()(async () => 1);
export const one = timeout(a, 3_000);
export const two = timeout(a, 3_000);
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: option `policyFiles` names another exempt module
  Given the option `policyFiles: ['presets']`, the file `src/presets/net.ts` and the source below
  When the rule runs
  Then it reports nothing
  And the same source in `src/policies.ts` is no longer exempt and reports `repeatedPolicy` at 5:22 covering "timeout(a, 6_000)" with `count` 3
```
```ts
import { op, timeout } from '@better-effect/core';
const a = op()(async () => 1);
export const one = timeout(a, 6_000);
export const two = timeout(a, 6_000);
export const three = timeout(a, 6_000);
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: invalid option values are rejected by the schema
  Given the option objects `{ minRepeats: 1 }`, `{ minRepeats: 2.5 }`, `{ policyFiles: [''] }` and `{ other: true }`
  Then each is rejected, and `{ minRepeats: 4, policyFiles: ['policies', 'presets'] }` and no option are accepted
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: same output in all hosts
  Given the source below
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `repeatedPolicy` at 5:19 covering "shield(timeout(x, 800))" with `count` 3 and the same message text
```
```ts
import { shield, timeout } from '@better-effect/core';
declare const x: never;
export const s1 = shield(timeout(x, 800));
export const s2 = shield(timeout(x, 800));
export const s3 = shield(timeout(x, 800));
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: valid, type predicate calls and listed pure members are not counted
  Given three `ts.isIdentifier(node)` calls, three `ts.forEachChild(node, visit)` calls, or three calls of a member named in the `pureMembers` option
  Then nothing is reported, and three `ts.createSourceFile(...)` calls are still reported on the third
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: rstest calls are not counted in a test file
  Given three `rs.spyOn(...)` calls and three `rs.restoreAllMocks()` calls in `src/x.spec.ts`
  Then nothing is reported; the same calls in `src/x.ts` are reported on the third, and a call of another library in a test file is reported on the third
```

```gherkin
@rule:suggest-extract @phase3 @catalogue:46 @fix:none @QG-11 @DL-42
Scenario: invalid pureMembers values are rejected by the schema
  Given the option objects `{ pureMembers: [''] }` and `{ pureMembers: 'forEachChild' }`
  Then each is rejected, and `{ pureMembers: ['forEachChild'] }` is accepted
```
