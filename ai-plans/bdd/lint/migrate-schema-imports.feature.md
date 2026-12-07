# Feature: yagni-effect/migrate-imports for the schema names (packages/lint, src/rules/migrate-imports.ts)

Task T-1505 (session 4; gap G3; DL-104, DL-106, D-32). This extends `migrate-imports` (D-YE-06: the only owner of import declarations) for the names that `migrate-schema` introduces. It adds scenarios; no existing scenario changes.

Rules:
- `KNOWN_NAMES` gains `decode`, `encode`, `formatIssues` (values) and `ParseError` (a class: imported as a type when it is used only in type positions) from `@better-effect/schema`.
- `@better-effect/schema` is a package declaration: it comes after the test package in the added block (core, schedule, cache, wire, test, schema).
- An unbound identifier `z` that is used as the object of a member access (`z.object`, `z.string`, `z.infer` in a type) gets `import * as z from 'zod/mini'` (DL-104, the user-code convention). The declaration is added once, after the better-effect package declarations. A file that already binds `z` gets no second import.
- `effect/Schema` and `effect/SchemaIssue` namespace imports, and the `Schema` and `SchemaIssue` specifiers of an `effect` import, are removed when no reference is left.

Background:
```gherkin
Background:
  Given the rule `@better-effect/migrate-imports` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the option `importStyle` is `packages`
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06 @DL-104
Scenario: the zod/mini namespace is imported once for an unbound z
  Given the source below, where `z` is used and has no binding
  When the rule runs with --fix
  Then it reports `autoAddImport` with data name `z` and source `zod/mini`
  And the output is the second block
```
```ts
export const Req = z.object({ id: z.string() });
export type Req = z.infer<typeof Req>;
```
```ts
import * as z from 'zod/mini';
export const Req = z.object({ id: z.string() });
export type Req = z.infer<typeof Req>;
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06 @DL-104
Scenario: a file that already binds z gets no second import
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import * as z from 'zod/mini';
export const Req = z.object({ id: z.string() });
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06 @DL-106
Scenario: decode is imported from the schema package and the dead effect declaration is dropped
  Given the source below, where `decode` was written by an earlier rule and `Schema` has no references
  When the rule runs with --fix
  Then it reports `autoAddImport` with data name `decode` and source `@better-effect/schema`
  And it reports `autoRemoveSpecifier` with data name `Schema`
  And the output is the second block
```
```ts
import { Schema } from 'effect';
export const decodeReq = decode(Req);
```
```ts
import { decode } from '@better-effect/schema';
export const decodeReq = decode(Req);
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06 @D-32
Scenario: ParseError used only as a type is a type import, value and type names are separate declarations
  Given the source below, where the namespace imports of `effect/Schema` and `effect/SchemaIssue` have no references
  When the rule runs with --fix
  Then it reports `autoAddImport` for `ParseError` and `formatIssues` and `autoRemoveSpecifier` for `Schema` and `SchemaIssue`
  And the added declarations replace the first removed declaration: type declaration first, then value declaration
```
```ts
import * as Schema from 'effect/Schema';
import * as SchemaIssue from 'effect/SchemaIssue';
export const show = (error: ParseError) => formatIssues(error.issues, { includeInput: true });
```
```ts
import type { ParseError } from '@better-effect/schema';
import { formatIssues } from '@better-effect/schema';
export const show = (error: ParseError) => formatIssues(error.issues, { includeInput: true });
```

```gherkin
@rule:migrate-imports @fix:auto @D-YE-06 @DL-104 @DL-106
Scenario: package declarations come first, the zod namespace last
  Given the source below, which uses `op`, `decode` and `z` without bindings
  When the rule runs with --fix
  Then the added declarations are core, schema and the zod namespace in that order
```
```ts
import { Effect } from 'effect';
export const load = op<{ errors: ParseError }>('load')(async ({ use }) => await use(decode(z.string())(input)));
```
```ts
import { op } from '@better-effect/core';
import type { ParseError } from '@better-effect/schema';
import { decode } from '@better-effect/schema';
import * as z from 'zod/mini';
export const load = op<{ errors: ParseError }>('load')(async ({ use }) => await use(decode(z.string())(input)));
```
