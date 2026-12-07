Feature: codemod tells a file that merges an imported plain deps factory into a layer how to wrap it (T-1270, e2e re-run #7)
  As the migration CLI
  I want a file that merges an imported layer function into Layer.merge* or ManagedRuntime.make to know that T-1187 turns that function into plain deps
  So that migrate-services wraps the plain value as a wire factory instead of spreading it (wire: factories must be functions)

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And store.ts exports makeStoreLayer, a function that returns Layer.succeed(Store)(...)
    And provide.ts provides makeStoreLayer(f) as deps, so store.ts gets providedDepsExports (T-1189)
    And hintRuleOptions returns a map from a file to its options per rule name (without plugin prefix)

  @DL-T1000 @SP-T1000 @T-1270
  Scenario: a runtime file that merges the provided factory gets plainDepsImports with the service name
    Given app.ts writes ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(f)))
    When the hint options are built
    Then app.ts has migrate-services { plainDepsImports: ["makeStoreLayer:Store"] }
    And store.ts keeps exactly { providedDepsExports: ["makeStoreLayer"] } and provide.ts has only { serviceImports: ["Store"] } (T-1310: it imports the class Store)

  @DL-T1000 @T-1270
  Scenario: a renamed import gives the local name, and a direct runtime layer and the two-argument succeed count too
    Given app.ts writes import { makeStoreLayer as mk } and ManagedRuntime.make(mk(f)), and store.ts returns Layer.succeed(Store, impl)
    When the hint options are built
    Then app.ts has migrate-services { plainDepsImports: ["mk:Store"] }

  @DL-T1000 @T-1270
  Scenario: no hint when nothing provides the factory, when it is not built by Layer.succeed, or when the file only provides it
    Given app.ts merges makeStoreLayer(f) but nothing provides it; or store.ts builds it with Layer.effect; or app.ts only passes it to provide
    When the hint options are built
    Then app.ts has no plainDepsImports in each case (T-1310: a file that only provides it, and imports the class Store, still gets serviceImports ["Store"])

  @DL-T1000 @T-1270
  Scenario: an unparsable importer gives no hint and nothing is thrown
    Given app.ts has a syntax error
    When the hint options are built
    Then app.ts has no option and nothing is thrown

  @DL-T1000 @SP-T1000 @T-1270 @e2e:e2e-sample/src/app.ts:9
  Scenario: the codemod wraps the plain deps of the exporter in the runtime file
    Given a real project with store.ts, provide.ts that provides makeStoreLayer(f) and app.ts with ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(f)))
    When the codemod runs over the three files
    Then store.ts returns the plain deps value { store: Store }
    And app.ts holds wire({ store: () => makeStoreLayer((id) => id).store }) and no spread of makeStoreLayer
