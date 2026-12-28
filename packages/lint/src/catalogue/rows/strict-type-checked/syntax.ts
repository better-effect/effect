import { deepFreeze } from '../../freeze.ts';
import type { StrictTypeCheckedRule } from './rule.ts';

export const SYNTAX_RULES: readonly StrictTypeCheckedRule[] = Object.freeze(
  deepFreeze<StrictTypeCheckedRule[]>([
    [
      'ban-ts-comment',
      'A `@ts-ignore` comment or a `@ts-expect-error` comment without a reason hides a type error',
      'Remove the comment and correct the type; a directive that must stay is `@ts-expect-error` with a reason of 10 characters',
      { minimumDescriptionLength: 10 },
    ],
    [
      'no-array-constructor',
      '`new Array(...)` is ambiguous, because one number sets the length and other values become items',
      'Write an array literal, as in `[a, b]`',
    ],
    [
      'no-duplicate-enum-values',
      'Two members of an enum have the same value',
      'Give each member its own value, as in `Open = 1, Closed = 2`',
    ],
    [
      'no-dynamic-delete',
      '`delete` with a computed key removes a property that the type still lists',
      'Use a `Map` and call `map.delete(key)`',
    ],
    [
      'no-empty-object-type',
      'The type `{}` accepts every value except `null` and `undefined`',
      'Replace `{}` with the type you mean, as in `Record<string, never>` for an object with no keys',
    ],
    [
      'no-explicit-any',
      '`any` turns the type checker off for this value',
      'Use `unknown` and narrow the value before you read it',
    ],
    [
      'no-extra-non-null-assertion',
      'Two `!` assertions stand in a row, and the second one does nothing',
      'Remove both `!` and narrow the value',
    ],
    [
      'no-extraneous-class',
      'A class is empty, or holds only static members, so it is used as a namespace',
      'Replace the class with functions and constants of the module, as in `export const parse = ...`',
    ],
    [
      'no-invalid-void-type',
      '`void` stands outside a return type, where it says nothing about the value',
      'Use `undefined` instead of `void`',
    ],
    [
      'no-misused-new',
      'An interface declares `constructor`, or a class declares `new`, and neither one builds an object',
      'Declare a class with a `constructor`',
    ],
    [
      'no-non-null-asserted-nullish-coalescing',
      'A `!` before `??` says that the value is never missing, so the fallback looks dead',
      'Remove the `!` before `??`',
    ],
    [
      'no-non-null-asserted-optional-chain',
      'A `!` after an optional chain claims that the chain is never `undefined`',
      'Remove the `!` and handle the `undefined` case',
    ],
    [
      'no-non-null-assertion',
      'A `!` tells the compiler that a value is present, and nothing checks it',
      'Check the value with `if (value === undefined)` before you use it',
    ],
    [
      'no-require-imports',
      '`require()` loads a module in a way that an ES module cannot use',
      'Use an `import` statement',
    ],
    [
      'no-shadow',
      'A variable hides a variable of an outer scope that has the same name',
      'Rename the inner variable, as in `innerCount` inside the scope of `count`',
    ],
    [
      'no-this-alias',
      '`this` is stored in a variable to reach it from a nested function',
      'Use an arrow function, as in `() => this.value`',
    ],
    [
      'no-unnecessary-type-constraint',
      'A type parameter extends `any` or `unknown`, which every type already does',
      'Write `<T>` without the constraint',
    ],
    [
      'no-unsafe-declaration-merging',
      'A class and an interface share one name, so the compiler merges them and does not check that the fields are set',
      'Rename the interface and write `implements` on the class',
    ],
    [
      'no-unsafe-function-type',
      'The type `Function` accepts every callable, so the arguments and the result are not checked',
      'Write the signature, as in `(id: string) => number`',
    ],
    [
      'no-unused-expressions',
      'An expression statement computes a value that nothing uses',
      'Remove the statement; a lone `use(op)` needs `await` in front of it',
    ],
    [
      'no-unused-vars',
      'A variable, an import or a parameter is never used',
      'Remove the unused name, as in `import { used }` instead of `import { used, unused }`',
    ],
    [
      'no-useless-constructor',
      'A constructor does nothing that the class does not do without it',
      'Delete the `constructor`',
    ],
    [
      'no-wrapper-object-types',
      '`String`, `Number` and `Boolean` name wrapper objects and not the primitive values',
      'Use the lowercase type, as in `string`',
    ],
    [
      'prefer-as-const',
      'A literal type repeats the literal value',
      'Write `as const` instead of the literal type',
    ],
    [
      'prefer-literal-enum-member',
      'An enum member is computed from an expression, so its value cannot be read from the source',
      'Write a literal value, as in `Read = 1`',
    ],
    [
      'prefer-namespace-keyword',
      'A namespace is declared with the old `module` keyword',
      'Move the code into a file of its own and use `export`',
    ],
    [
      'triple-slash-reference',
      'A triple-slash reference loads types outside the import graph',
      'Use an `import type` statement',
    ],
    [
      'unified-signatures',
      'Two overloads differ in one parameter only',
      'Write one signature with a union parameter, as in `(id: string | number) => void`',
    ],
  ]),
);
