/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method, @typescript-eslint/no-empty-object-type, @typescript-eslint/no-meaningless-void-operator, @typescript-eslint/no-unsafe-class-instance-assignment -- compile-time fixture: the ops are byte copies of the rule outputs, checked by the type checker only */
/*
# core/declared-errors (type scenarios)

Source: DL-119, D-30. The quick-fix of the lint rule `no-throw-in-op` writes these ops; this fixture proves that the
code it writes compiles against the core types, and that the code it refuses to write would not. Compiled by the
package typecheck (test/tsconfig.spec.json); nothing here runs.

```gherkin
@core @DL-119 @regression
Feature: core/declared-errors (compile time)
  As an author of ops
  I want the declaring quick-fix to write code that type-checks
  So that one suggestion leaves no new type error behind

  @DL-119 @regression
  Scenario: the declared outputs compile
    When an op declares the failure in a new spec, in a spec without errors, in a union, behind a quoted key,
      behind an inferred context parameter, or beside an outer fail that its body never reads
    Then each compiles

  @DL-119 @regression @invalid
  Scenario: a fail without a declaration does not compile
    When an op without a spec returns fail with a failure
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a fail declared through an optional errors member does not compile
    When the spec declares errors as an optional member and the body returns fail with the failure
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a fail through an annotated narrower context does not compile
    When the body annotates its context with the old errors and calls ctx.fail with the new failure
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a fail through a shadowing local does not compile
    When a local named ctx or fail hides the failure access where the op fails
    Then the compiler reports an error

  @DL-119 @regression @invalid
  Scenario: a new fail parameter that captures an outer fail does not compile
    When the body calls an outer fail without arguments and gets a fail parameter of its own
    Then the compiler reports an error on that call
```

Unit tests are generated from this BDD description.
*/
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import type { OpContext } from '../src/types.ts';
import { typeOnly } from './support/expect-type.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
class Lost extends NamedError('Lost')<{ id: string }> {}
interface Db {
  get(id: string): string;
}
declare const id: string;
declare const local: { fail(code: number): never };

// [regression] [DL-119] the declared outputs compile
typeOnly(() => {
  op<{ errors: NotFound }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ errors: NotFound; deps: { db: Db } }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ errors: Gone | Lost | NotFound }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  // The quoted key is the output under test, so the formatter must not remove the quotes.
  // prettier-ignore
  op<{ 'errors': Gone | NotFound }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ errors: Gone | NotFound }>('l')(async (ctx) => {
    return ctx.fail(new NotFound({ id }));
  });
});

// [regression] [DL-119] the declared outputs compile: beside an outer fail that the body never reads
typeOnly(() => {
  const fail = (): string => 'missing';
  fail();
  op<{ errors: NotFound }>('t')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
});

// [regression] [DL-119] a fail without a declaration does not compile
typeOnly(() => {
  op('find')(async ({ fail }) => {
    // @ts-expect-error the op declares no errors
    return fail(new NotFound({ id }));
  });
});

// [regression] [DL-119] a fail declared through an optional errors member does not compile
typeOnly(() => {
  op<{ errors?: Gone | NotFound }>('c')(async ({ fail }) => {
    // @ts-expect-error an optional errors member declares nothing
    return fail(new NotFound({ id }));
  });
});

// [regression] [DL-119] a fail through an annotated narrower context does not compile
typeOnly(() => {
  op<{ errors: Gone | NotFound }>('k')(async (ctx: OpContext<Gone, {}>) => {
    // @ts-expect-error the annotated context still takes Gone only
    return ctx.fail(new NotFound({ id }));
  });
});

// [regression] [DL-119] a fail through a shadowing local does not compile
typeOnly(() => {
  op<{ errors: Gone | NotFound }>('n')(async (ctx) => {
    void ctx;
    {
      const ctx = local;
      // @ts-expect-error the local ctx takes a number
      return ctx.fail(new NotFound({ id }));
    }
  });
  op<{ errors: Gone | NotFound }>('o')(async ({ fail }) => {
    void fail;
    {
      const fail = local.fail;
      // @ts-expect-error the local fail takes a number
      return fail(new NotFound({ id }));
    }
  });
});

// [regression] [DL-119] a new fail parameter that captures an outer fail does not compile
typeOnly(() => {
  op<{ errors: NotFound }>('x')(async ({ fail }) => {
    // @ts-expect-error fail is now the parameter, which needs a failure
    fail();
    return fail(new NotFound({ id }));
  });
});
