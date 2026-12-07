@tools @PC-056 @EA-14
Feature: conformance PC-056: importing an entry changes no global
  As a maintainer
  I want every package entry imported in a fresh process and compared before and after
  So that a change to a global or a built-in fails CI by name

  Background:
    Given a "probe" is one fresh Node process with the source condition
    And it takes one warm-up snapshot, then a snapshot before the import, the import, and a snapshot after it
    And after the import it uses only built-ins that it kept from before the import
    And the "watched" objects are globalThis, every object or function it holds in a data property or reads through an accessor, their "prototype" objects and [[Prototype]] chains, and the iterator and generator seeds
    And for each watched object the own string and symbol keys are compared, the full descriptor by identity, the value that a global with a setter reads, and the object's own [[Prototype]] link and extensibility

  Scenario: [PC-056:1] a module that only declares exports changes nothing
    Given the fixture "clean.ts", which only exports a constant
    When it is probed
    Then the result is an empty list

  Scenario: [PC-056:2] a module that adds a global is reported by name
    Given the fixture "adds-global.ts", which sets globalThis.leakedByFixture
    When it is probed
    Then the result is exactly "added globalThis.leakedByFixture"

  Scenario: [PC-056:3] a module that replaces a built-in prototype method is reported by name
    Given the fixture "patches-prototype.ts", which replaces Array.prototype.at
    When it is probed
    Then the result is exactly "changed Array.prototype.at"

  Scenario: [PC-056:4] a module that patches a prototype no global names is reported by name
    Given the fixture "patches-typed-array.ts", which replaces "at" on the prototype of Uint8Array.prototype
    When it is probed
    Then the result is exactly "changed TypedArray.prototype.at"

  Scenario: [PC-056:5] two symbol keys with the same description are told apart
    Given an object labelled "owner" with two own properties keyed by two different symbols that are both described "twin"
    And a snapshot of it
    When the value under the first symbol changes and a second snapshot is compared with the first
    Then the result is exactly "changed owner[Symbol(twin)]"

  Scenario: [PC-056:6] a module that throws while loading is never reported clean
    Given the fixture "throws.ts", whose top level throws "fixture refuses to load"
    When it is probed
    Then an error named "GlobalProbeError" is thrown
    And its message says "cannot probe" with the file "throws.ts" and contains "fixture refuses to load"

  Scenario: [PC-056:7] exports without the source condition are found, JSON exports are not
    Given the packages directory "packages-valid" whose package "plain" exports "." with the source condition and "import", "./extra" with "import" and "default" only, "./plain" as a string, a JSON pattern and "./package.json"
    When its entries are listed
    Then, relative to that directory, they are exactly "plain/lib/extra.js", "plain/lib/plain.js" and "plain/src/index.ts"

  Scenario: [PC-056:8] a pattern export that is not JSON is refused
    Given the packages directory "packages-pattern" whose package "pattern" exports "./features/*" as source files
    When its entries are listed
    Then an error named "GlobalProbeError" is thrown whose message names "pattern" and "./features/*"

  Scenario: [PC-056:9] an export with no JavaScript target is refused
    Given the packages directory "packages-types-only" whose package "types-only" exports "." with "types" only
    When its entries are listed
    Then an error named "GlobalProbeError" is thrown whose message names "types-only" and the export "."

  Scenario: [PC-056:10] every JavaScript entry of every package is found from the manifests
    Given the packages directory of this repository
    When its entries are listed
    Then they contain the source index of cache, cli, core, lint, schedule, schema, test and wire
    And none of them ends in ".json"

  Scenario: [PC-056:11] importing any package entry changes no global or built-in
    Given every entry listed for the packages directory of this repository
    And no allow-list, because the planned dispose fallback installs a symbol only where it is missing and every supported Node version has it
    When each one is probed in its own fresh process
    Then no entry has a change, and a failure names the entry and every changed key

  Scenario: [PC-056:12] a module that patches a constructor inside a namespace object is reported by name
    Given the fixture "patches-intl.ts", which replaces "resolvedOptions" on Intl.Collator.prototype, reached only through the namespace "Intl"
    When it is probed
    Then the result is exactly "changed Intl.Collator.prototype.resolvedOptions"

  Scenario: [PC-056:13] a module whose import never finishes fails the probe after its timeout
    Given the fixture "hangs.ts", whose import never settles while a timer keeps the process alive
    When it is probed with a timeout of 2000 ms
    Then an error named "GlobalProbeError" is thrown
    And its message says "cannot probe" with the file "hangs.ts" and "no result within 2000 ms"
    And the call returns within 15000 ms, so the requested bound was used and not the default of 30000 ms

  Scenario: [PC-056:14] a module that only keeps a timer alive is probed and reported clean
    Given the fixture "keeps-alive.ts", which only starts a repeating timer
    When it is probed with the default timeout
    Then the result is an empty list

  Scenario: [PC-056:15] a module that relinks a built-in prototype without touching its properties is reported by name
    Given the fixture "relinks-prototype.ts", which gives Map.prototype a new [[Prototype]] and changes no own property, so only the link comparison can catch it
    When it is probed
    Then the result is exactly "changed Map.prototype.[[Prototype]]"

  Scenario: [PC-056:16] a module that stops a built-in prototype from taking new properties is reported by name
    Given the fixture "seals-prototype.ts", which prevents extensions of Map.prototype and changes no property and no link
    When it is probed
    Then the result is exactly "changed Map.prototype.[[Extensible]]"

  Scenario: [PC-056:17] a module that replaces the comparison function is still reported
    Given the fixture "replaces-object-is.ts", which replaces Object.is with a function that always answers true
    When it is probed
    Then the result is exactly "changed Object.is"

  Scenario: [PC-056:18] a module that replaces the tools of the probe is still reported
    Given the fixture "replaces-probe-tools.ts", which adds Array.prototype.toJSON and replaces Reflect.ownKeys, Map.prototype.forEach, Object.is and JSON.stringify with functions that hide differences
    When it is probed
    Then the result is exactly "added Array.prototype.toJSON", "changed JSON.stringify", "changed Map.prototype.forEach", "changed Object.is" and "changed Reflect.ownKeys"

  Scenario: [PC-056:19] a module that reassigns a global through its setter is reported by name
    Given the fixture "reassigns-global.ts", which assigns a new value to the global Buffer while its descriptor stays the same
    When it is probed
    Then the result is exactly "changed globalThis.Buffer"

  Scenario: [PC-056:20] a module that patches a prototype behind an accessor global is reported by name
    Given the fixture "patches-buffer.ts", which sets "toJSON" on Buffer.prototype, reached only through the accessor global Buffer
    When it is probed
    Then the result is exactly "changed Buffer.prototype.toJSON"

  Scenario: [PC-056:21] a module that replaces a member of process is reported by name
    Given the fixture "patches-process.ts", which replaces process.emitWarning
    When it is probed
    Then the result is exactly "changed process.emitWarning"

  Scenario: [PC-056:22] a module that ends the process while loading is never reported clean
    Given the fixture "exits-early.ts", which ends the process with status 0 while loading
    When it is probed
    Then an error named "GlobalProbeError" is thrown
    And its message says "cannot probe" with the file "exits-early.ts" and "bad probe output"

  Scenario Outline: [PC-056:23] a deadline that cannot bound the probe is refused
    Given the fixture "clean.ts"
    When it is probed with a timeout of <value> ms
    Then an error named "GlobalProbeError" is thrown
    And its message says "cannot probe" with the file "clean.ts" and "timeoutMs must be a positive whole number of milliseconds, got <value>"
    Examples: 0, -1, 1.5, NaN, Infinity, 9007199254740992 (one past the largest safe integer)

  Scenario: [PC-056:24] a module that patches Object.prototype is reported under that name
    Given the fixture "adds-object-prototype.ts", which sets "leakedOnObjectPrototype" on Object.prototype
    When it is probed
    Then the result is exactly "added Object.prototype.leakedOnObjectPrototype"
