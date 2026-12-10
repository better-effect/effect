# Feature: user presets enforce type-only imports with consistent-type-imports (DL-166)

Issue #736, owner decision Q83 (DL-166; it reverses DL-90 and amends DL-136). The inferred helper types stay in the root entry of the core package, so a name that is used only as a type must come from an `import type` statement. Our own repository already enforces that. This feature gives the same rule to the users of the presets `recommended`, `strict` and `migrate-from-effect`. The rule is borrowed, not written by us (DL-85). There is no ledger row and no upstream behaviour behind these scenarios.

The two rule keys, both with the same value:

- flat configs (ESLint and rslint): `@typescript-eslint/consistent-type-imports`
- oxlint JSON presets: `typescript/consistent-type-imports`, oxlint's own id for its built-in rule
- value: level `error` with the options `{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }`

What each host does with such a key, as measured while planning:

| Host and config | Result on a value import that is used only as a type |
|---|---|
| oxlint with its default plugins | reported; no plugin to install, the rule is built in |
| oxlint whose config sets an empty `plugins` list | silent, exit status 0 |
| rslint with `@typescript-eslint` named in `plugins` | reported |
| rslint without it | silent, no rule runs and nothing warns |
| ESLint with the typescript-eslint plugin registered for the file | reported and fixable |
| ESLint without that plugin for the file | config error that names the missing plugin |

In the flat configs the rule sits in a second entry that is limited to `.ts` files by the exported constant `BORROWED_TYPESCRIPT_FILES`. ESLint also lints `.js`, `.mjs` and `.cjs` files, where users usually register no typescript-eslint plugin, so a rule in the first entry (which has no file filter) would stop those users with a config error. A file filter in ESLint also adds the matched files to the run, so other TypeScript extensions are left for the user to add.

The lint parity script does not change: its ESLint and rslint host configs read only the first entry of a preset, and its oxlint host config sets an empty `plugins` list, so its findings stay as they are.

The existing specs, the lint parity script, the lint run of the command line package, the generated migration guide and api map, and the repository gates are verification steps, not scenarios.

```gherkin
@lint @DL-166 @Q83 @DL-85
Feature: user presets enforce type-only imports with consistent-type-imports (DL-166)

  Scenario: the borrowed recommended list carries the type import rule
    Given the borrowed lists
    Then borrowed.recommended holds "@typescript-eslint/consistent-type-imports" with the value above
    And its note is non-empty and names "import type"
    And its options equal those of the borrowed.repo entry with the same id
    And borrowed.typed does not hold it

  Scenario: the catalogue has a built borrowed row for the rule
    Given the catalogue
    Then there is a row "consistent-type-imports" with kind borrowed, status built, severity error, needs syntax, fix fix, engine L1
    And its presets are exactly recommended, strict and migrate-from-effect
    And its docRow is "lint-and-tooling-plan §4.1"
    And it has exactly one message "found" whose what says that a type is imported as a value, with no trailing full stop
    And whose fix names "import type"

  Scenario: the user presets and the repository preset gain a second entry for TypeScript files
    Given the flat configs recommended, strict and migrate-from-effect, and the repository config internal
    Then each has exactly two entries
    And the first entry holds the rules of the preset map plus the core borrowed rules: "no-empty" in all four, "no-eval" and "no-new-func" in recommended, strict and internal
    And the first entry has no file filter, so its rules keep applying to JavaScript files
    And the second entry is named "@better-effect/<preset>/typescript", is limited to ".ts" files and registers the plugin under "@better-effect"
    And its only rule is "@typescript-eslint/consistent-type-imports" with the value above
    And no flat config has the key "@typescript-eslint/no-namespace"

  Scenario: [regression] the typed preset gets no TypeScript entry
    Given the flat config typed
    Then it has one entry whose rules are the typed preset map
    And no rule key of it starts with "@typescript-eslint/"

  Scenario: the oxlint presets switch the rule on under oxlint's own id
    Given the rendered oxlint presets and the shipped files under presets/oxlint, recommended and migrate-from-effect
    Then each sets "typescript/consistent-type-imports" to the value above
    And none has a key that starts with "@typescript-eslint/" or names "no-namespace"
    And recommended has 51 rule entries and migrate-from-effect has 67

  Scenario: ESLint reports and fixes a value import that is used only as a type
    Given ESLint in memory with the typescript-eslint parser and plugin registered for ".ts" files, followed by the flat config recommended
    When a file imports a name with a plain import and uses it only as a type
    Then exactly one "@typescript-eslint/consistent-type-imports" report comes back
    And the fixed text starts with "import type"
    When a file uses its imported name as a value, or already uses "import type"
    Then no such report comes back

  Scenario: oxlint reports the same import with the shipped recommended preset
    Given a folder with a file that imports a type with a plain import and a file that uses "import type"
    When oxlint lints the first file with presets/oxlint/recommended.json as its config
    Then exactly one diagnostic has the code "typescript(consistent-type-imports)" and the exit status is not zero
    When oxlint lints the second file
    Then no diagnostic has that code

  Scenario: rslint reports the same import with the exported preset array
    Given a consumer folder whose rslint config names the "@typescript-eslint" plugin for ".ts" files and spreads the flat config recommended, with no rule of its own
    When rslint lints the file with the plain type import and the file with "import type"
    Then exactly one "@typescript-eslint/consistent-type-imports" line comes back, for the first file
    And the exit status is 1

  Scenario: exceptional: ESLint without the typescript-eslint plugin names it, and JavaScript files stay usable
    Given ESLint in memory with the flat config recommended and no typescript-eslint plugin registered
    When it lints a ".ts" file
    Then it fails with a message that names the plugin "@typescript-eslint"
    When it lints a ".js" file that calls "eval"
    Then it does not fail, and the only report comes from the rule "no-eval" of the first entry

  Scenario: the package entry exports the file filter
    Given the package entry of the lint package
    Then it exports "BORROWED_TYPESCRIPT_FILES", the list that holds the one pattern for ".ts" files
```
