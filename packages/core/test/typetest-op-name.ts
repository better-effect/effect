/* eslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
/*
# core/op-name (type scenarios)

Source: T-1105 (DL-50, SP-15). Compiled by the package typecheck (test/tsconfig.spec.json); nothing here runs.

```gherkin
@core @op-name @DL-50
Feature: core/op-name (compile time)
  As an application author
  I want the compiler to refuse an op that has no name
  So that every op is named where it is defined

  @DL-50 @SP-15
  Scenario: a named op compiles
    When I write op('loadUser') or op<Spec>('loadUser')
    Then both compile and build the same op type as before

  @DL-50 @invalid
  Scenario: an op without a name does not compile
    When I write op() or op<Spec>()
    Then the compiler reports an error on each call

  @DL-50 @invalid
  Scenario: the name must be a string
    When I write op(42) or op(undefined)
    Then the compiler reports an error on each call
```

Unit tests are generated from this BDD description.
*/
import { op } from '../src/op.ts';
import type { Op } from '../src/types.ts';
import { expectAssignable, expectEqual, typeOnly } from './support/expect-type.ts';

interface Spec {
  errors: string;
}

typeOnly(() => {
  const plain = op('loadUser')(async () => Promise.resolve(1));
  const other = op('other')(async () => Promise.resolve(2));
  expectEqual<typeof plain, typeof other>();
  const typed = op<Spec>('loadUser')(async () => Promise.resolve(1));
  expectAssignable<Op<number, string, never>, typeof typed>();

  // @ts-expect-error an op needs a name
  op();
  // @ts-expect-error an op needs a name
  op<Spec>();
  // @ts-expect-error the name is a string
  op(42);
  // @ts-expect-error the name cannot be undefined
  op(undefined);
});
