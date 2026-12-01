# @better-effect/no-throwing-parse

Enforcer rule, backlog batch D (plan row #26, QG-10 guarantee G1, S-schema-15, S-schema-17, D-10; task T-968). A schema library parse such as valibot's `parse` throws a library error when the input is bad. Inside an op that throw is a defect (an unexpected bug), not a typed failure: the caller cannot handle it by tag, the failure is not in the op's declared errors, and bad user input is reported as a crash. The better-effect schema package turns the same check into a value: `decode(schema)(input)` gives a typed `ParseError` that the op declares and a caller can map (for example to a 400).

Status of the API: the schema package with `decode` is a later wave (S-schema-15). The suggestion is matched by the import of `decode` and stays dormant until the export exists; the report itself needs only the valibot import (precedent T-805, T-811). Spec fixtures are text only.

Rule contract:
- Severity `warn` (catalogue row `no-throwing-parse`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`, never autofix: `decode` adds a typed failure that the op must declare.
- Message id `throwingParse`, reported on the call expression (start at the callee, `v.parse(...)` from `v`). Text (catalogue): "`v.parse` throws, so bad input becomes a defect. Fix: Use `await use(decode(schema)(input))` to get a typed `ParseError`".
- Recognised call: the callee is an export named in `THROWING_PARSE_NAMES = ['parse', 'parseAsync', 'parser']` of a module listed in the option `modules`, reached as a named import (aliases followed by their exported name) or as a member of a namespace import (`v.parse`). The call is lexically inside the body function of an `op(...)(...)` call (`op` from `@better-effect/core`, aliases followed), including nested functions of that body; a nested op reports once. `parser(schema)` returns a throwing function, so the call of `parser` is the reported expression.
- Suggestion id `useDecode`, text: what "A typed `ParseError` replaces the thrown library error", fix "Use `await use(decode(schema)(input))`". Offered only for a `parse(schema, input)` call with exactly two arguments, no spread, that is not already the operand of `await`, when `decode` is imported from `@better-effect/schema` (the local name is used) AND `use` is reachable: a destructured `use` binding of the op body parameter (`({ use })`), or a whole-context parameter (`ctx`, which gives `await ctx.use(...)`). The call is replaced by `await use(decode(schema)(input))` with the argument texts copied. `parseAsync` (the operand shape differs), `parser`, a third config argument and an op body without `use` are reported without a suggestion; the rule never adds `use` to the pattern (the added typed failure makes the author review the op anyway).
- Options: `{ modules?: string[] }`, default constant `DEFAULT_PARSE_MODULES = ['valibot']`. A custom array replaces the default; entries are non-empty strings; no other keys.
- Not reported: `safeParse` and other names, a `parse` outside an op body, a `parse` imported from a module not in `modules` (`node:path`), a locally bound `parse`, a method call on a value (`schema.parse(x)`, the receiver is not an import).

```gherkin
@rule:no-throwing-parse @phase3 @catalogue:26 @enforcer
Feature: @better-effect/no-throwing-parse

  Background:
    Given the rule "@better-effect/no-throwing-parse" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op" is imported from "@better-effect/core"
    And "v" is imported as a namespace from "valibot"

  @fix:suggest @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: v.parse inside an op with decode imported and use destructured
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        const user = v.parse(User, body)
        return user
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:16 covering "v.parse(User, body)"
    And applying suggestion useDecode gives
      """ts
      op()(async ({ use }) => {
        const user = await use(decode(User)(body))
        return user
      })
      """

  @fix:suggest @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a whole context parameter uses ctx.use
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async (ctx) => {
        return v.parse(Order, input)
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:10 covering "v.parse(Order, input)"
    And applying suggestion useDecode gives
      """ts
      op()(async (ctx) => {
        return await ctx.use(decode(Order)(input))
      })
      """

  @fix:suggest @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: an aliased decode keeps its local name
    Given "decode" is imported as "decodeWith" from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        const item = v.parse(Item, raw)
        return item
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:16 covering "v.parse(Item, raw)"
    And applying suggestion useDecode gives
      """ts
      op()(async ({ use }) => {
        const item = await use(decodeWith(Item)(raw))
        return item
      })
      """

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a named parse import without decode is reported without a suggestion
    Given "parse" is imported from "valibot"
    And the source
      """ts
      op()(async ({ use }) => {
        const user = parse(User, body)
        return user
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:16 covering "parse(User, body)"
    And the report has no suggestions

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: an aliased parse import is followed by its exported name
    Given "parse" is imported as "readInput" from "valibot"
    And the source
      """ts
      op()(async () => {
        return readInput(Payload, data)
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:10 covering "readInput(Payload, data)"
    And the report has no suggestions

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: decode imported but use not reachable gives no suggestion
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ signal }) => {
        return v.parse(User, body)
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:10 covering "v.parse(User, body)"
    And the report has no suggestions

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: parseAsync and parser are reported without a suggestion
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        const a = await v.parseAsync(User, body)
        const check = v.parser(User)
        return [a, check]
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:19 covering "v.parseAsync(User, body)"
    And it reports throwingParse at 3:17 covering "v.parser(User)"
    And the reports have no suggestions

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a parse with a config argument gets no suggestion
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        return v.parse(User, body, { abortEarly: true })
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:10 covering "v.parse(User, body, { abortEarly: true })"
    And the report has no suggestions
    And decode takes no config argument, so the output would change the meaning

  @fix:suggest @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a parse in a callback inside the op body is still inside the op
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        return rows.map(async (row) => v.parse(Row, row))
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:34 covering "v.parse(Row, row)"
    And applying suggestion useDecode gives
      """ts
      op()(async ({ use }) => {
        return rows.map(async (row) => await use(decode(Row)(row)))
      })
      """

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: an op nested in an op reports the call once
    Given the source
      """ts
      op()(async ({ use }) => {
        const inner = op()(async () => {
          return v.parse(Mail, raw)
        })
        return await use(inner)
      })
      """
    When the rule runs
    Then it reports throwingParse at 3:12 covering "v.parse(Mail, raw)"
    And there is exactly one report

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: safeParse and a parse outside an op are valid
    Given the source
      """ts
      const config = v.parse(ConfigSchema, process.env)
      op()(async () => {
        const result = v.safeParse(User, body)
        return result
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a parse of another module is valid
    Given "parse" is imported from "node:path"
    And the source
      """ts
      op()(async () => {
        return parse(file)
      })
      """
    When the rule runs
    Then it reports nothing
    And "node:path" is not in the modules option

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a method named parse on a value is valid
    Given the source
      """ts
      op()(async () => {
        const user = UserSchema.parse(body)
        const doc = JSON.parse(text)
        return [user, doc]
      })
      """
    When the rule runs
    Then it reports nothing
    And the receivers are not namespace imports of a listed module

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: a local binding named parse shadows the import
    Given "parse" is imported from "valibot"
    And the source
      """ts
      op()(async () => {
        const parse = (x) => x
        return parse(body)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: the modules option replaces the default list
    Given the rule option { modules: ['./schema.ts'] }
    And "s" is imported as a namespace from "./schema.ts"
    And the source
      """ts
      op()(async () => {
        const a = s.parse(User, body)
        const b = v.parse(User, body)
        return [a, b]
      })
      """
    When the rule runs
    Then it reports throwingParse at 2:13 covering "s.parse(User, body)"
    And the valibot call on line 3 is not reported

  @fix:none @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { modules: 'valibot' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And { modules: [''] } and the unknown key { packages: [] } are rejected the same way

  @fix:suggest @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: applying the suggestion makes a second pass clean
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        const cart = v.parse(Cart, payload)
        return cart
      })
      """
    When the rule runs and suggestion useDecode is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-throwing-parse @phase3 @catalogue:26
  Scenario: identical reports on all hosts, no type information
    Given "decode" is imported from "@better-effect/schema"
    And the source
      """ts
      op()(async ({ use }) => {
        const form = v.parse(Form, fields)
        return form
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports throwingParse at 2:16 covering "v.parse(Form, fields)" with the same message text
    And hosts that apply suggestions offer useDecode with the same output
    And no host crashes or needs type information
```
