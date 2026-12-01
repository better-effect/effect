Feature: codemod passes per-file cross-file hints as rule options (T-1189, T-1000 part 4)
  As the migration CLI
  I want each file to get the rule options that the importer scan derives for that file
  So that migrate-services, migrate-cache and migrate-gen, which see one file only, fix the file that needs the fix

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And hintRuleOptions returns a map from a file to its options per rule name (without plugin prefix)
    And a file without any option is absent from the result

  @DL-T1000 @SP-T1000
  Scenario: a provided-deps export gives the exporting file a migrate-services option
    Given store.ts exports makeStoreLayer and app.ts provides makeStoreLayer(f) as deps
    When the hint options are built
    Then store.ts has migrate-services { providedDepsExports: ["makeStoreLayer"] } and app.ts has no option

  @DL-T1000 @SP-T1000
  Scenario: a memo read gives the reading file a migrate-cache option with its local name
    Given lookup.ts exports makeItemCache = Cache.make(...) and use.ts reads it with yield* makeItemCache
    When the hint options are built
    Then use.ts has migrate-cache { memoExports: ["makeItemCache"] } and migrate-gen with the same list (T-1261)
    And lookup.ts, the exporting file, has no migrate-cache and no migrate-gen option

  @DL-T1000
  Scenario: a renamed import gives the local name, not the exported one
    Given use.ts writes import { makeItemCache as items } and reads yield* items
    When the hint options are built
    Then use.ts has migrate-cache { memoExports: ["items"] } and migrate-gen with the same list (T-1261)

  @DL-T1000
  Scenario: the migrated read through use counts too
    Given lookup.ts exports makeItemCache = memo(...) and use.ts reads await use(makeItemCache)
    When the hint options are built
    Then use.ts has migrate-cache { memoExports: ["makeItemCache"] } and migrate-gen with the same list (T-1261)

  @DL-T1000
  Scenario: a read through a namespace member gives no migrate-cache option
    Given use.ts imports lookup.ts as a namespace and reads yield* ns.makeItemCache
    When the hint options are built
    Then use.ts has no option, because the rule matches a bare local name only

  @DL-T1000
  Scenario: a cache that is imported but not read, or a read of a non-cache, gives no option
    Given use.ts imports makeItemCache and only passes it on, and reads yield* of a plain exported constant
    When the hint options are built
    Then the result is empty

  @DL-T1000
  Scenario: one file can get both options, and lists are sorted without duplicates
    Given store.ts exports a provided layer factory and also reads two imported caches, one of them twice
    When the hint options are built
    Then store.ts has migrate-services, migrate-cache and migrate-gen options, each list sorted and without duplicates

  @DL-T1000
  Scenario: an empty project, a project without imports and an unparsable file give no option and nothing is thrown
    Given no files, files that import nothing, or an importer with a syntax error
    When the hint options are built
    Then the result is empty and nothing is thrown

  @DL-T1000
  Scenario: the result does not depend on the order of the input
    Given the same files inserted in two different orders
    When the hint options are built
    Then both results are equal, including the order of the entries

  @DL-T1000 @SP-T1000
  Scenario: the codemod hands the provided-deps hint to the exporting file
    Given a real project where store.ts returns Layer.succeed(Store)(...) from makeStoreLayer and app.ts provides makeStoreLayer(f)
    When the codemod runs over both files
    Then store.ts declares makeStoreLayer as returning the plain deps value { store: Store } and holds no thunk

  @DL-T1000
  Scenario: the hints come from every file even when --only limits rewriting
    Given the same project and --only matching store.ts only
    When the codemod runs
    Then store.ts gets the plain deps value and app.ts is not rewritten

  @DL-T1000
  Scenario: without an importer that provides it the factory keeps the thunk
    Given store.ts alone, with nothing that provides makeStoreLayer
    When the codemod runs
    Then store.ts keeps the factory thunk { store: () => Store }

  @DL-T1000
  Scenario: a missing file in the list does not stop the hints for the other files
    Given the project plus a listed file that does not exist
    When the codemod runs
    Then the missing file is a codemod error and store.ts still gets the plain deps value
