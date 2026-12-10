Feature: Lowered using declarations
  As a user of a published package
  I want a `using` or `await using` declaration lowered by our build to keep working when two disposals fail
  So that I get both failures, not a `ReferenceError` from the build helper

  The probe is a source file with `using` and `await using` declarations, built with the `rslib.config.ts` of a package into a temporary workspace outside the repository.
  The workspace links the `node_modules` of the repository and holds copies of `tsconfig.base.json`, of the `tsconfig.lib.json` of `packages/core` and, when it exists, of the definition file `tools/rslib/lowered-using.json`.
  Every call runs the built file in a child Node process.
  The probe has two kinds of resource. A failing resource throws an `Error` with its label as the message from `[Symbol.dispose]`, or rejects with it from `[Symbol.asyncDispose]`. A passing resource does nothing.
  In a nested pair the resource declared last is disposed first.
  The probe functions are:
  `twoDisposals`: `using` a failing resource labelled "first", then `using` a failing resource labelled "last";
  `twoAsyncDisposals`: the same two with `await using`;
  `bodyAndDisposal`: `using` a failing resource labelled "disposal", then the body throws an `Error` "body";
  `oneDisposal`: `using` a resource whose disposal throws the exported `Error` `disposalFailure` (message "disposal"), and nothing else fails;
  `bodyOnly`: `using` a passing resource, then the body throws the exported `Error` `bodyFailure` (message "body").
  A call "throws" when the invocation itself throws, and "rejects" when the invocation returns a promise that then rejects.

  @tools @build @PC-113 @DL-37
  Scenario: [LU-01] two failing disposals of `using` give both failures (valid)
    Given the probe built with the config of `packages/core`
    When `twoDisposals` is called
    Then the call throws an instance of the host `SuppressedError` whose `error` is the failure "first" and whose `suppressed` is the failure "last"

  @tools @build @PC-113 @DL-37
  Scenario: [LU-02] two failing disposals of `await using` give both failures (valid)
    Given the probe built with the config of `packages/core`
    When `twoAsyncDisposals` is called
    Then the call returns a promise that rejects with an instance of the host `SuppressedError` whose `error` is the failure "first" and whose `suppressed` is the failure "last"

  @tools @build @PC-113
  Scenario: [LU-03] a failing body and a failing disposal give both failures (valid)
    Given the probe built with the config of `packages/core`
    When `bodyAndDisposal` is called
    Then the call throws an instance of the host `SuppressedError` whose `error` is the failure "disposal" and whose `suppressed` is the failure "body"

  @tools @build @PC-113 @Q86
  Scenario: [LU-04] [regression] a single failure stays the original error (edge)
    Given the probe built with the config of `packages/core`
    When `oneDisposal` is called, and separately `bodyOnly`
    Then the first call throws the object `disposalFailure` itself and the second the object `bodyFailure` itself, neither wrapped in nor replaced by another error

  @tools @build @PC-046
  Scenario: [LU-05] a runtime without a global `SuppressedError` gets a plain error of the same shape (exceptional)
    Given the probe built with the config of `packages/core`
    And a child process that deletes the global `SuppressedError` before it imports the built file
    When `twoDisposals` is called, and separately `twoAsyncDisposals`
    Then the first call throws and the second returns a promise that rejects
    And each failure is an `Error` whose `name` is "SuppressedError", whose `error` is the failure "first" and whose `suppressed` is the failure "last"
    And `Object.keys` of it is empty and `JSON.stringify` of it is "{}"
    And `error`, `suppressed` and `name` are own properties that are writable, configurable and not enumerable

  @tools @build @PC-113
  Scenario: [LU-06] a generated package lowers `using` the same way (valid)
    Given the probe built with the `rslib.config.ts` that the package generator renders for a new package of kind "package"
    When `twoDisposals` is called
    Then the call throws an instance of the host `SuppressedError` whose `error` is the failure "first" and whose `suppressed` is the failure "last"

  @tools @build
  Scenario: [LU-07] every package config uses the one definition file (valid)
    Given every directory of `packages` that holds an `rslib.config.ts`, found at run time, among them `core`
    And the definition file `tools/rslib/lowered-using.json` exists
    When each config is imported
    Then its `source.define` equals the content of the definition file

  @tools @build
  Scenario: [LU-08] a change of the definition file invalidates cached results (valid)
    Given `nx.json`
    Then its `namedInputs.sharedGlobals` lists the definition file, named from the workspace root
