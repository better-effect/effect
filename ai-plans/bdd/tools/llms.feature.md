@tools @DL-126 @QS-39 @CC-15
Feature: llms.txt and the API manifest are generated per version
  Channels are AI-first (DL-126): every release version gets a list of every public export of every published
  package, once as JSON ("api-manifest.json") and once as an llms.txt file for agents (https://llmstxt.org).
  The manifest names every default with its value (CC-15), and a re-run gives the same bytes (PC-049).
  The generator is "tools/scripts/llms.ts". It reads the public surface with the reader of the API check, so
  "public" means one thing, and it takes values from the declared syntax without running package code.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  "A fixture" means a temporary root with the repository's tsconfig.base.json whose packages have the export
  shape of a real package. The package "alpha" is published as "@better-effect/alpha". Its "version" and
  "description" are the top-level fields the fixture sets; a package without them has no version.

  The main fixture is "alpha" at version "0.1.0" with the description "Alpha tools.". Its src/errors.ts holds
    export class Example extends Error {}
  and its src/index.ts holds, in this order, these declarations:
    export class Late extends Error {}
    export type { Example } from './errors.ts';
    export function retry(): number, whose doc comment is "Runs it. Then more."
    export const RETRY_TIMES = 3, whose doc comment is "Tries."
    export const DEFAULTS = { times: 3, label: 'x' } as const;
    export const handler: () => number = retry;
    export interface Options { readonly times: number }
    export type Mode = 'a' | 'b';

  The value fixture is "alpha" at version "0.1.0" whose src/index.ts holds these declarations:
    const BASE = { start: 2 } as const;
    const WRITES = { set: (): boolean => false };
    export const LIMITS: { readonly size: number } = Object.freeze({ size: 10 });
    export const STEPS = [...[1, 2], BASE.start, -1] satisfies readonly number[];
    export const SEALED = new Proxy(Object.freeze({ size: 1 }), WRITES);
    export const VIEW = new Proxy({ size: 1 }, { get: (): number => 2 });
    export const DEFAULT_HOOKS = { run: (): number => 1 };
    export const STAMP = Date.now();
    export { DOUBLED } from './shadow.ts';
    export { FAKE } from './proxy.ts';
  Its src/shadow.ts holds
    const Object = { freeze: (value: { readonly size: number }) => ({ size: value.size * 2 }) };
    export const DOUBLED = Object.freeze({ size: 3 });
  and its src/proxy.ts holds
    const Proxy = class { readonly size = 4; constructor(_target: object, _handler: object) {} };
    export const FAKE = new Proxy({ size: 1 }, { set: (): boolean => false });

  The example manifest has the format 1 and the release "0.1.0". Its package "@better-effect/alpha", with the
  description "Alpha tools.", has the entry "." with the function "retry" (summary "Runs it.") and the entry
  "./extra" with the class "Extra" (no summary). Its package "@better-effect/beta", with no description, has
  the entry "." with the type "Mode" (no summary). The llms.txt of the example manifest is, line for line:
    """
    # better-effect

    > Typed errors, typed dependencies, structured concurrency and cancellation on native async/await. Release 0.1.0.

    Every package is published under `@better-effect/*` and shares one version. `api-manifest.json` next to this file lists every export as JSON, with the value of each constant.

    **@better-effect/alpha**: Alpha tools.

    - `retry` (function): Runs it.
    - `Extra` (class, from `@better-effect/alpha/extra`)

    **@better-effect/beta**

    - `Mode` (type)

    ## Optional

    - [Migrating from Effect](llms-migration.txt): the upgrade and check commands, their exit codes and the migrate-from-effect rules
    """

  Scenario: [LL-01] the manifest lists every export of a package with its kind, summary and value (valid)
    Given the main fixture
    When the manifest is built
    Then it has the format 1, the release "0.1.0" and one package "@better-effect/alpha" with the version "0.1.0",
    the description "Alpha tools." and one entry "."
    And its exports, sorted by name in code-unit order, are:
      DEFAULTS, a constant with the value {"times":3,"label":"x"} as JSON text
      Example, a type, because its binding is type-only
      Late, a class
      Mode, a type
      Options, an interface
      RETRY_TIMES, a constant with the summary "Tries." and the value 3 as JSON text
      handler, a constant marked computed, with no value
      retry, a function with the summary "Runs it."
    And an export without a doc comment has an empty summary
    And an export that is not a constant has neither a value nor a computed mark

  Scenario: [LL-02] packages are sorted by name, private ones are left out and each entry has its own exports (valid)
    Given packages "beta" and "alpha" at version "0.1.0", where "alpha" ships the keys "." and "./extra", and a
    private package "gamma"
    When the manifest is built
    Then the packages are "@better-effect/alpha" and "@better-effect/beta", without "gamma"
    And the entries of "alpha" are "." and then "./extra", each with its own exports

  Scenario Outline: [LL-03] one release has one valid version (valid and invalid)
    Given <packages>
    When the manifest is built
    Then <outcome>

    Examples:
      | packages                                   | outcome                                          |
      | "alpha" alone at "0.1.0-alpha.3"           | the release is "0.1.0-alpha.3"                   |
      | "alpha" without a version                  | a ManifestError says that it found none          |
      | "alpha" at ""                              | a ManifestError says that it found ""            |
      | "alpha" at "1.0"                           | a ManifestError says that it found "1.0"         |
      | "alpha" at "00.1.0"                        | a ManifestError says that it found "00.1.0"      |
      | "alpha" at "0.1.0-alpha.03"                | a ManifestError says that it found "0.1.0-alpha.03" |
      | "alpha" at "0.1.0" and "beta" at "0.2.0"   | a ManifestError says that the versions differ    |

    And the message for one bad version is "@better-effect/alpha: package.json has no valid release version
    (found <found>); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3", where
    <found> is "none" or the version in double quotes
    And the message for two versions is "published packages have different versions: @better-effect/alpha 0.1.0,
    @better-effect/beta 0.2.0; one release has one version (Q93.2)"

  Scenario: [LL-04] llms.txt lists every package and export with no heading in its body (valid)
    Given the example manifest
    When llms.txt is rendered
    Then the text is the llms.txt of the example manifest and ends with one newline

  Scenario: [LL-05] the output is the same for every run and for any order of declarations (valid)
    Given the main fixture, built twice, and once more with the declarations of its src/index.ts in reverse order
    Then the manifest as JSON with two-space indentation is identical all three times
    And the rendered llms.txt is identical all three times

  Scenario: [LL-06] the command writes the three files of a release and prints their paths (valid)
    Given the value fixture, which also holds "docs/agent-guide/llms-migration.txt"
    When the command runs with "--out" and a temporary folder
    Then it exits 0 and the folder "0.1.0" under it holds exactly "api-manifest.json", "llms.txt" and
    "llms-migration.txt"
    And the JSON parses to the built manifest, llms.txt is its rendering and the guide is byte-equal to the source
    And standard output is the three paths, one per line, then
    "note: @better-effect/alpha DEFAULT_HOOKS has no static value; the manifest marks it computed"
    When the command runs with no argument
    Then it exits 0 and the same three files are under "dist/llms/0.1.0" of the root

  Scenario Outline: [LL-07] a wrong argument or version writes nothing (invalid)
    Given <fixture>
    When the command runs <arguments>
    Then it exits 2 and the message <message>
    And nothing is written: neither the "--out" folder nor "dist" of the root exists

    Examples:
      | fixture                              | arguments                    | message                              |
      | a valid fixture                      | with "--out" and no value    | names "--out" and lists "--out <dir>" |
      | a valid fixture                      | with "--fast"                | names "--fast" and lists "--out <dir>" |
      | two packages with different versions | with "--out" and a folder    | is the one of LL-03                  |
      | "alpha" without a version            | with "--out" and a folder    | is the one of LL-03                  |
      | "alpha" at "00.1.0"                  | with "--out" and a folder    | is the one of LL-03                  |
      | "alpha" at "0.1.0-alpha.03"          | with "--out" and a folder    | is the one of LL-03                  |

  Scenario: [LL-08] a missing migration guide writes nothing (exceptional)
    Given a valid fixture without "docs/agent-guide/llms-migration.txt"
    When the command runs with "--out" and a folder
    Then it exits 2 with "docs/agent-guide/llms-migration.txt not found: llms.txt links to it"
    And the folder does not exist

  Scenario: [LL-09] on the repository the manifest lists the whole public surface with the shipped values (valid)
    Given the repository
    When the manifest is built
    Then its packages are the packages of the entries that the reader of the API check finds
    And for each entry the export names are those the TypeScript checker lists for its file, asked independently
    And "@better-effect/core" lists "run" as a function
    And every constant with a value has the value equal to JSON.stringify of the same export loaded at run time
    And CHECK_DEFAULTS of lint, RUNTIME_DEFAULTS and MIGRATION_DEFAULTS of cli, WIRE_DEFAULTS of wire and
    DEFAULT_MEMO_CAPACITY of cache have a value and no computed mark
    And DEFAULT_STAGES of cli is marked computed

  Scenario: [LL-10] the generator is a release step and not a gate (valid)
    Given "tools/project.json" and the root "package.json"
    Then the target "llms" runs "node tools/scripts/llms.ts" with the cache off
    And the "check" script does not run it

  Scenario: [LL-11] values are read from the declaration, and only real built-ins are looked through (valid and invalid)
    Given the value fixture
    When the manifest is built
    Then LIMITS has the value {"size":10}, STEPS has the value [1,2,2,-1] and SEALED has the value {"size":1}
    And VIEW, DEFAULT_HOOKS, STAMP, DOUBLED and FAKE are marked computed, with no value
    Given the value fixture with "size: 11" in LIMITS
    Then LIMITS has the value {"size":11} and nothing else in the manifest differs

  Scenario: [LL-12] the llms.txt summary is the description of the core package (valid)
    Given "packages/core/package.json" and the example manifest
    Then the description of the core package is "Typed errors, typed dependencies, structured concurrency and cancellation on native async/await."
    And the third line of the rendered llms.txt is "> " followed by that description and " Release 0.1.0."
