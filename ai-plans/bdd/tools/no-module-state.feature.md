Feature: tools/lint-local/no-module-state, module-level values are immutable (QG-04.2, owner decision Q24)

  A module-level value is shared by every caller of the module. The local rule `local/no-module-state` reports each module-level value that is not immutable. It reads syntax only and has no options.

  Terms. A "module-level value" is the initializer of each declarator of a top-level `VariableStatement`, including an exported one, the expression of an `export default` that is not a function or class declaration, and the initializer of each `static` field or `static accessor` of a "module-level class". A module-level class is a class declared at the top level, or a class expression that the walk of step 2 reaches in a module-level value: the value itself, an operand of a unary, binary, logical or conditional expression, or a property value or element of a literal, each also inside `Object.freeze` and read through wrappers. A static initializer of a module-level class is itself a module-level value, so a class expression there is a module-level class too. In step 2f, "declarator" includes such a static field or static accessor and its type annotation. A "module-scoped `var`" is a `var` declaration at any depth of the module's statements that is not inside a function, arrow, method, class (including its static blocks) or `declare namespace`/`declare global` body.

  0. Built-in names. The names are `Object`, `Symbol`, `Map`, `Set`, `WeakMap`, `WeakSet` and the qualifier `globalThis`. A name is "bound" for a module-level value when the module binds it, or when it is the name of a named class expression whose static initializer holds the value, at any depth (inside `class Object { … }` the name `Object` is that class). A "built-in reference" to one of the first six names `N` is, read through parentheses, `as`, `satisfies` and `<T>`, either (i) the identifier `N`, when `N` is not bound, or (ii) the qualified form `globalThis.N` (also `globalThis['N']` with a string-literal key), when `globalThis` is not bound. For the qualified form, a binding of `N` itself does not matter. Every later step that says "with the built-in name" means a built-in reference. A "module binding" is any top-level `import` specifier, value or type, default or namespace, any top-level `const`, `let`, `function`, `class` or `declare` name, every module-scoped `var` name at any depth, destructured names included, and any `import x = …`. A form whose reference is not built-in never gives an accepted form: `Object.freeze(…)` with a bound `Object`, `Symbol(…)` and a read-only `new Map(…)` fall to `opaqueValue`, and a `new WeakMap(…)` with a bound `WeakMap` is `opaqueValue` too. A "collection-named construction" is a `new` whose callee, read through the same wrappers, is an identifier named `Map`, `Set`, `WeakMap` or `WeakSet`, or a member access whose last property is one of these four names (written as a name or as a string-literal key). When it is not a built-in reference, it is `opaqueValue`, inside or outside `Object.freeze` (step 2e.1). Every other `new`, such as `new TextEncoder()`, is not collection-named.
  1. No `let` or `var`. Each declarator of a top-level `let`, and of every module-scoped `var` at any depth, is reported as `moduleLet`, whatever it holds. That is its only report: its initializer is not judged again. The search for module-scoped `var` goes through block, `if`, `for`, `for…in`, `for…of`, `while`, `do…while`, `switch`, `try`/`catch`/`finally` and labelled statements, their heads included, and through export declarations. A `let` or `const` inside one of these statements is block-scoped and is not reported.
  2. Accepted forms. A module-level value is accepted only when it is one of the following, looking through `as`, `satisfies`, `<T>` and parentheses:
     a. a literal primitive (string, number, bigint, boolean, `null`), an untagged template literal (its interpolations are not walked), or a unary, binary, logical or conditional expression whose operands are accepted forms. A tagged template is a call and is never a primitive here;
     b. a reference: an identifier or a non-call member access. The referenced binding is checked where it is declared;
     c. a function, arrow function or class expression;
     d. `Symbol(...)` or `Symbol.for(...)` with the built-in `Symbol`;
     e. `Object.freeze(<x>)` with the built-in `Object` and exactly one argument that is not a spread (any other shape of the call is `opaqueValue`). `<x>` is read through the same wrappers, and these checks run in this order; the first one that matches decides:
        1. `<x>` is a collection-named construction: the freeze does not count, and the value is judged as `<x>` alone. A built-in `Map` or `Set` is accepted only by step 2f (the declarator has the read-only annotation and the freeze is its whole initializer). Every other built-in case is `mutableCollection`, and a `WeakMap`/`WeakSet` is always reported;
        2. `<x>` is a regular-expression literal: with `g` or `y` it is `statefulRegex`; without them it is accepted;
        3. `<x>` is an object or array literal: every property value, element and spread inside it must itself be an accepted form, so a nested literal must be frozen as well. Steps 2e.1 and 2e.2 apply to each nested value too;
        4. `<x>` is any other call, tagged template or `new`: the freeze is accepted as written.
     f. `new Map(...)` or `new Set(...)` with a built-in reference, as the whole initializer of a declarator whose type annotation is `ReadonlyMap<…>` or `ReadonlySet<…>`, or wrapped in `Object.freeze` there. A static field counts only when it is `static readonly`: a writable static field and a `static accessor`, which has a setter, can be replaced, so they are reported even when the type is a read-only collection (#903).
  3. Reports for everything else. One report per value, on the smallest offending node:
     - `unfrozenLiteral`: an object or array literal outside `Object.freeze`, `as const` included, and a nested literal inside a frozen one;
     - `mutableCollection`: `new Map` or `new Set` with a built-in reference without the read-only annotation or in a writable static slot, or nested inside a literal, frozen or not; any `new WeakMap` or `new WeakSet` with a built-in reference, frozen or not;
     - `statefulRegex`: a regular-expression literal with the `g` or `y` flag, frozen or not;
     - `unfrozenRegex`: a regular-expression literal without `g` or `y` that is not inside `Object.freeze`;
     - `opaqueValue`: any other call, tagged template or `new`, or any other expression, that is not frozen; every form whose built-in name is shadowed; and every collection-named construction that is not a built-in reference, frozen or not.
  4. The two exceptions (the core `depth` counter and the development registry, DL-183) are written in the code with a disable comment, not in the rule. The rule has no allow-list.

  Background:
    Given a TypeScript module linted with only the rule `local/no-module-state` at severity error

  Scenario: [MS-01] a top-level let or var is reported once, at its declarator
    Given `let depth = 0`, `var cache = {}` or `export let first = [], second = /a/g` at the top of a module
    Then the rule reports `moduleLet` at each declarator, and nothing else for it

  Scenario: [MS-02] a module-scoped var is reported at any depth, a scoped one is not
    Given `if (ready) { var cache = new Map(); }`, `for (var index = 0; index < 1; index += 1) {}` or `try { var handle = open(); } catch {}`
    And a `var` in the head of `for…in` and `for…of`, in `while`, `do…while`, `switch`, `catch`, `finally`, a labelled statement or an export declaration
    Then `moduleLet` is reported at each declarator
    Given `function load() { if (ready) { var local = []; } }`, `{ let scoped = []; }`, `for (let index = 0; index < 1; index += 1) {}`, `class Loader { static { var seen = []; } }` or a `var` in a `declare namespace` or `declare global` body
    Then nothing is reported

  Scenario: [MS-03] an object or array literal must be frozen, deeply
    Given `export const DEFAULTS = { retries: 3 }`, `const NAMES = ['a', 'b'] as const`, `const LIMITS = Object.freeze({ inner: { a: 1 } })`, `const COPY = Object.freeze([...[1]])` or `const SHAPE = ({ a: 1 } as const) satisfies object`
    Then `unfrozenLiteral` is reported on the unfrozen literal
    Given `Object.freeze({ inner: Object.freeze({ a: 1 }), list: Object.freeze([1, 2]) })` or `Object.freeze({ a: 1 } as const)`
    Then nothing is reported

  Scenario: [MS-04] a Map or Set needs its read-only annotation
    Given `const seen: ReadonlySet<string> = new Set(['a'])` or `const byKey: ReadonlyMap<string, number> = new Map()`
    Then nothing is reported
    Given `const seen = new Set<string>()`, `const owners = new WeakMap<object, string>()` or `Object.freeze({ table: new Set() })`
    Then `mutableCollection` is reported

  Scenario: [MS-05] a freeze never makes a collection acceptable
    Given `Object.freeze` around `new Map()`, `new Set()`, `new WeakMap()` or `new WeakSet()` without a read-only annotation
    And `Object.freeze(new globalThis.WeakMap<object, string>())`, `Object.freeze(new globalThis.Map<string, number>())` or `globalThis.Object.freeze(new globalThis['Set']())`
    Then `mutableCollection` is reported on the construction
    Given `const byKey: ReadonlyMap<string, number> = Object.freeze(new Map())` or `const byKey: ReadonlyMap<string, number> = new globalThis.Map()`
    Then nothing is reported
    Given `const owners = Object.freeze(new registry.WeakMap())`
    Then `opaqueValue` is reported on the construction

  Scenario: [MS-06] regular expressions
    Given `const word = /a+/gu`, `Object.freeze(/x/y)` or `Object.freeze({ pattern: /a+/g })`
    Then `statefulRegex` is reported on the literal
    Given `const word = /a+/u`
    Then `unfrozenRegex` is reported
    Given `const word = Object.freeze(/a+/u)`
    Then nothing is reported

  Scenario: [MS-07] a call, a new or a tagged template must be frozen
    Given `export const rule = defineRule({})`, `const hash = createHash('sha256')`, `const encoder = new TextEncoder()` or the tagged template `` const text = tag`value` ``
    Then `opaqueValue` is reported
    Given `` Object.freeze(tag`value`) ``, `Object.freeze(defineRule({}))`, `Object.freeze(new TextEncoder())`, `Symbol('id')` or `Symbol.for('x')`
    Then nothing is reported
    Given `Object.freeze(...parts)`, `const copy = Object.freeze({}, {})` or `const none = Object.freeze()`: any call without exactly one argument that is not a spread
    Then `opaqueValue` is reported on the call, once

  Scenario: [MS-08] a shadowed built-in name is not accepted
    Given a module that imports `Object` with `export const LIMITS = Object.freeze({ max: 3 })`, a `const Symbol` with `export const ID = Symbol('id')`, or a `class Map` with `const byKey: ReadonlyMap<string, number> = new Map()`
    Then each reports `opaqueValue`, and the same source without the local binding reports nothing
    Given a module that imports `globalThis` with `const owners = Object.freeze(new globalThis.WeakMap())`
    Then it reports `opaqueValue`, and without the import `mutableCollection`
    Given a module that imports `Object` with `export const LIMITS = globalThis.Object.freeze({ max: 3 })`
    Then nothing is reported
    Given `if (ready) { var Object = fake; }` followed by `export const LIMITS = Object.freeze({ max: 3 })`
    Then `moduleLet` is reported on the `var` and `opaqueValue` on `LIMITS`
    Given `const Registry = class Object { static freeze(value: unknown) { return value; } static cache = Object.freeze({ hits: 0 }); }`
    Then `opaqueValue` is reported on the initializer of `cache`
    Given `const Outer = class Symbol { static Inner = class { static id = Symbol('id'); }; }`
    Then `opaqueValue` is reported on the initializer of `id`
    Given `const Registry = class Object { static cache = globalThis.Object.freeze({ hits: 0 }); }`
    Then nothing is reported

  Scenario: [MS-09] accepted forms, locals and static fields of module-level classes
    Given primitives, untagged templates, `const ALIAS = OTHER`, `const sep = path.sep`, unary, binary and conditional primitives, arrows, functions, classes, `export default function`, a named re-export, or code inside a function body
    And `class Registry { static readonly seen: ReadonlySet<string> = new Set(); }`
    Then nothing is reported
    Given `export default { a: 1 }`, a class with `static cache = new Map()`, `export const Registry = class { static seen = new Set() }`, `const Loader = enabled ? class { static cache = new Map() } : undefined` or `export default class { static accessor items = [] }`
    Then the same reports as for a top-level `const` apply

  Scenario: [MS-10] a disable comment silences its line
    Given `let depth = 0` under `// eslint-disable-next-line local/no-module-state -- reason`
    Then the rule does not report that line
    And without the comment it reports `moduleLet`

  Scenario: [MS-11] every message says what is wrong and how to fix it
    Given a module that raises `moduleLet`, `unfrozenLiteral`, `mutableCollection`, `statefulRegex`, `unfrozenRegex` and `opaqueValue`
    Then every message contains "Fix:"
    And the `moduleLet` message names `let` and `var`

  Scenario: [MS-12] a writable static field with a read-only collection type is reported (#903)
    Given `class Registry { static seen: ReadonlySet<string> = new Set(); }`, the same field with `Object.freeze(new Set())`, or `const Registry = class { static byKey: ReadonlyMap<string, number> = new Map(); }`
    Then `mutableCollection` is reported on the construction

  Scenario: [MS-13] a static readonly field with a read-only collection type is accepted (#903)
    Given `class Registry { static readonly seen: ReadonlySet<string> = new Set(); }` or the same field with `Object.freeze(new Set())`
    Then nothing is reported

  Scenario: [MS-14] a static accessor over a read-only collection has a setter and is reported (#903)
    Given `class Registry { static accessor seen: ReadonlySet<string> = new Set(); }`
    Then `mutableCollection` is reported on the construction
