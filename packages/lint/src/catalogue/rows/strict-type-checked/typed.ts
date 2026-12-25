import { deepFreeze } from '../../freeze.ts';
import type { StrictTypeCheckedRule } from './rule.ts';

export const TYPED_RULES: readonly StrictTypeCheckedRule[] = Object.freeze(
  deepFreeze<StrictTypeCheckedRule[]>([
    [
      'no-array-delete',
      '`delete` on an array item leaves a hole and keeps the length',
      'Use `items.splice(index, 1)`',
    ],
    [
      'no-base-to-string',
      'A value without its own `toString` becomes `[object Object]` in a string',
      'Write the fields you need, as in `user.name`',
    ],
    [
      'no-confusing-void-expression',
      'A call that returns nothing is used as a value',
      'Move the call into a statement of its own, as in `log(message);`',
      { ignoreArrowShorthand: true },
    ],
    [
      'no-deprecated',
      'The code uses an API that is marked `@deprecated`',
      'Use the replacement that the `@deprecated` note names',
    ],
    [
      'no-duplicate-type-constituents',
      'A union or an intersection lists the same type twice',
      'Remove the second copy, as in `A | B` instead of `A | B | A`',
    ],
    [
      'no-for-in-array',
      '`for...in` over an array walks the keys as strings, and not the items',
      'Use `for (const item of items)`',
    ],
    [
      'no-generated-empty-object-type',
      'A type operation resolves to `{}`, which accepts almost every value',
      'Write the intended type, as in `Record<string, never>`',
    ],
    [
      'no-meaningless-void-operator',
      'The `void` operator is applied to a value that is already `undefined`',
      'Remove the `void` operator',
    ],
    [
      'no-misused-spread',
      'A spread of a string, a promise, a `Map` or a class instance does not copy what it seems to copy',
      'Convert the value first, as in `Object.fromEntries(map)`',
    ],
    [
      'no-mixed-enums',
      'An enum mixes number members and string members',
      'Give every member a value of one type, as in `Low = 1, High = 2`',
    ],
    [
      'no-redundant-type-constituents',
      'A member of a union or an intersection has no effect, because another member covers it',
      'Remove the member that has no effect, as in `unknown` instead of `unknown | string`',
    ],
    [
      'no-unnecessary-boolean-literal-compare',
      'A boolean is compared with `true` or `false`',
      'Use the boolean itself, as in `if (ready)`',
    ],
    [
      'no-unnecessary-condition',
      'The types say that this check always has the same result',
      'Remove the check; when the value can be missing, add `undefined` to its type',
    ],
    [
      'no-unnecessary-template-expression',
      'A template literal adds nothing to the string inside it',
      'Use the value itself, as in `name`',
    ],
    [
      'no-unnecessary-type-arguments',
      'A type argument is equal to the default of its type parameter',
      'Remove the type argument, as in `load()` instead of `load<string>()`',
    ],
    [
      'no-unnecessary-type-assertion',
      'An assertion does not change the type of the value',
      'Remove the assertion, as in `value` instead of `value as string`',
    ],
    [
      'no-unnecessary-type-conversion',
      'A value is converted to the type that it already has',
      'Remove the conversion, as in `name` instead of `String(name)`',
    ],
    [
      'no-unnecessary-type-parameters',
      'A type parameter is used only once, so it links nothing',
      'Replace the type parameter with its constraint, as in `unknown`',
    ],
    [
      'no-unsafe-argument',
      'A value of type `any` is passed as an argument, so the parameter type is not checked',
      'Check the value first with `decode(schema)(input)`',
    ],
    [
      'no-unsafe-assignment',
      'A value of type `any` is assigned to a variable, so the type checker stops there',
      'Declare the variable as `unknown` and narrow it',
    ],
    [
      'no-unsafe-call',
      'A value of type `any` is called, so the arguments and the result are not checked',
      'Give the function a type, as in `(id: string) => number`',
    ],
    [
      'no-unsafe-class-instance-assignment',
      'A value that the constructor of the class did not create is used as an instance of that class',
      'Create the value with `new`, as in `new User(name)`',
    ],
    [
      'no-unsafe-enum-assignment',
      'A value that is not a member of the enum is used where the enum type is expected',
      'Use a member of the enum, as in `Status.Open`',
    ],
    [
      'no-unsafe-enum-comparison',
      'An enum value is compared with a value that is not of that enum',
      'Compare with a member of the enum, as in `Status.Open`',
    ],
    [
      'no-unsafe-member-access',
      'A property is read from a value of type `any`, so a wrong name is not reported',
      'Check the value first with `decode(schema)(input)`',
    ],
    [
      'no-unsafe-return',
      'A function returns a value of type `any`, so its callers are not checked',
      'Check the value before the `return`',
    ],
    [
      'no-unsafe-unary-minus',
      'A minus sign is applied to a value that is not a number or a `bigint`',
      'Convert the value first, as in `-Number(text)`',
    ],
    [
      'no-useless-default-assignment',
      'A default value is never used, because the value is never `undefined`',
      'Remove the default value, as in `{ size }` instead of `{ size = 1 }`',
    ],
    [
      'prefer-readonly',
      'A private member is never assigned again after the constructor',
      'Add `readonly` to the member',
    ],
    [
      'prefer-reduce-type-parameter',
      'The result type of `reduce` is set with an assertion on the initial value',
      'Pass the type as a type argument, as in `reduce<Totals>(...)`',
    ],
    [
      'prefer-return-this-type',
      'A method returns `this` but declares the class as its return type, so a subclass loses its own type',
      'Declare the return type as `this`',
    ],
    [
      'promise-function-async',
      'A function returns a promise and is not `async`, so it can also throw before it returns',
      'Add `async` to the function',
    ],
    [
      'related-getter-setter-pairs',
      'A getter returns a type that its setter does not accept',
      'Make the getter and the setter use one type, as in `get size(): number` and `set size(value: number)`',
    ],
    [
      'require-await',
      'An `async` function has no `await`',
      'Remove `async`; inside an op body, add the missing `await` before `use(...)`',
    ],
    [
      'restrict-plus-operands',
      '`+` joins two values of different types',
      'Convert the values to one type first, as in `String(count)`',
      {
        allowAny: false,
        allowBoolean: false,
        allowNullish: false,
        allowNumberAndString: false,
        allowRegExp: false,
      },
    ],
    [
      'restrict-template-expressions',
      'A template literal holds a value that is not a string',
      'Convert the value first, as in `String(count)`',
      {
        allowAny: false,
        allowBoolean: false,
        allowNever: false,
        allowNullish: false,
        allowNumber: false,
        allowRegExp: false,
      },
    ],
    [
      'unbound-method',
      'A method is read without its object, so `this` is lost when it is called',
      'Call the method on its object, as in `() => user.save()`',
    ],
  ]),
);
