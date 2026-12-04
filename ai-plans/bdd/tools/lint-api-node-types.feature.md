@tools @ci
Feature: lint:api reads Node-typed public positions as their types
  The shared reader of the CI API check builds one TypeScript program over every published entry. A public
  position typed with a Node name is read as that type and not as "any". Neither the folder the check is run
  from nor what the checked root has installed makes a difference. This is repository tooling with no
  upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  "The diagnostics" of a public API are the global and the semantic diagnostics of its program; option
  diagnostics are not part of them. "The Node fixture" is a temporary root without a node_modules folder,
  holding the repository's tsconfig.base.json and one package "demo" whose src/index.ts is
    """
    import type { Readable } from 'node:stream';
    export declare function raw(): Buffer;
    export declare function pipe(input: Readable): Readable;
    export function pad(chunk = Buffer.alloc(0)): void {
      void chunk;
    }
    """

  Scenario: [NT-01] the program over the repository has no diagnostic (valid)
    Given the repository
    When the public API of its published entries is read
    Then the diagnostics are an empty list, and a failure shows the file, code and message of each

  Scenario: [NT-02] a written Node type is read as that type (valid)
    Given the Node fixture
    When its public API is read
    Then the checker gives "raw" a return type named "Buffer" and "pipe" a return type named "Readable"
    And neither of the two is "any"
    And the diagnostics are an empty list

  Scenario: [NT-03] a parameter inferred from a Node value keeps its type (invalid)
    Given the Node fixture
    When its public API is read
    Then the signature "pad" has exactly one parameter, and the text of its type starts with "Buffer"

  Scenario: [NT-04] a root outside the repository is read the same way (exceptional)
    Given the Node fixture
    When a separate Node process whose working directory is that root reads its public API
    Then the type text of the parameter of "pad" starts with "Buffer"
    And the diagnostics are an empty list
