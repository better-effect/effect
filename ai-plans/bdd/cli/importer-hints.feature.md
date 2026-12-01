Feature: importer scan (per-file rule hints from the modules that import a file)
  As the migration CLI
  I want to read how other modules use the exports of a module before the per-file rules run
  So that a rule that sees only one file still knows whether a layer factory is passed as plain deps or a memo is read elsewhere

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And the scan returns a map from the exporting module to its hints
    And a hint holds two sorted lists without duplicates: providedDepsExports and memoExports
    And a module without any hint is absent from the result

  @DL-T1000 @SP-T1000
  Scenario: an export called inside the deps argument of provide is a provided-deps export
    Given store.ts exports makeStoreLayer and app.ts calls provide(program, makeStoreLayer(fetchItem))
    When the importers are scanned
    Then store.ts has providedDepsExports ["makeStoreLayer"] and no memoExports

  @DL-T1000
  Scenario: the pipe form and the run argument count as providing too
    Given importers that call program.pipe(provide(makeStoreLayer(f))), run(program, makeStoreLayer(f)) and runPromise(provide(program, makeStoreLayer(f)))
    When the importers are scanned
    Then makeStoreLayer is a provided-deps export of its module

  @DL-T1000
  Scenario: a call result kept in a local constant and then provided counts
    Given test.ts has const okStore = makeStoreLayer(f) and later provide(program, okStore)
    When the importers are scanned
    Then makeStoreLayer is a provided-deps export of its module

  @DL-T1000
  Scenario: an export that is only called but never provided is not hinted
    Given an importer calls makeStoreLayer(f) and logs the result
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: the factory itself (not called) passed as deps is not hinted
    Given an importer passes makeStoreLayer without calling it as the deps argument
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: a cache export read with yield* in an importer is a memo export
    Given lookup.ts has export const makeItemCache = Cache.make({ ... }) and use.ts has const cache = yield* makeItemCache
    When the importers are scanned
    Then lookup.ts has memoExports ["makeItemCache"]

  @DL-T1000
  Scenario: a cache constructor variant also counts
    Given lookup.ts exports a result of Cache.makeWith (or of memo(...) in migrated code) and an importer reads it with yield* (or await use)
    When the importers are scanned
    Then the export is a memo export

  @DL-T1000
  Scenario: a cache export that is not read with yield* is not hinted
    Given an importer references makeItemCache without yield* (passed on, or only imported)
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: an export that is read with yield* but is not a cache is not hinted
    Given lookup.ts exports a plain constant and an importer reads it with yield*
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: both kinds in one module
    Given store.ts exports a layer factory used as provided deps and a cache read with yield* elsewhere
    When the importers are scanned
    Then the module has both lists filled

  @DL-T1000
  Scenario: several importers are merged, sorted and deduplicated
    Given three importers that use the same two exports in different order
    When the importers are scanned
    Then each list holds each name once in alphabetical order

  @DL-T1000
  Scenario: an import alias does not hide the export
    Given an importer writes import { makeStoreLayer as mk } and provides mk(f)
    When the importers are scanned
    Then the hint names makeStoreLayer, the exported name

  @DL-T1000
  Scenario: a namespace import is followed through member access
    Given an importer imports the module as a namespace and provides ns.makeStoreLayer(f)
    When the importers are scanned
    Then makeStoreLayer is a provided-deps export of its module

  @DL-T1000
  Scenario: a re-export chain attributes the hint to the defining module
    Given index.ts re-exports makeStoreLayer from store.ts and app.ts imports it from index.ts
    When the importers are scanned
    Then the hint is on store.ts and index.ts has none

  @DL-T1000
  Scenario: imports without extension and with a .js suffix resolve to the source file
    Given importers that write './store', './store.ts' and './store.js'
    When the importers are scanned
    Then all three count for store.ts

  @DL-T1000
  Scenario: a dynamic import is ignored
    Given an importer loads the module with await import('./store.ts') and provides the result's export
    When the importers are scanned
    Then the module has no hint

  @DL-T1000
  Scenario: package imports are ignored
    Given an importer provides makeStoreLayer imported from a bare package name
    When the importers are scanned
    Then the result is empty

  @DL-T1000
  Scenario: an importer that does not parse yields no hint and does not stop the scan
    Given one importer with a syntax error that mentions makeStoreLayer and another valid importer of a different export
    When the importers are scanned
    Then the valid importer's hint is present and nothing is thrown
    And the broken importer contributes nothing

  @DL-T1000
  Scenario: an empty project and a project without imports give an empty result
    Given no files, or files that import nothing
    When the importers are scanned
    Then the result has no entries

  @DL-T1000
  Scenario: the result does not depend on the order of the input
    Given the same files inserted in two different orders
    When the importers are scanned
    Then both results are equal, including the order of the entries

  @DL-T1000
  Scenario: the real sample case (already migrated form: memo construction, await use)
    Given store.ts with makeStoreLayer, lookup.ts with makeItemCache = memo(...), and test/sample.test.ts that passes makeStoreLayer(f) results as the run deps and reads makeItemCache with await use
    When the importers are scanned
    Then store.ts has providedDepsExports ["makeStoreLayer"] and lookup.ts has memoExports ["makeItemCache"]
