# Feature: wire/retry-failed-build (packages/wire, src/wire.ts)

`wire(map, { onBuildFailure })` decides what happens after a build ended in a typed failure or a defect. `'retry'` (the default, `WIRE_DEFAULTS.onBuildFailure`): nothing is kept and the next run builds again. `'keep'`: the failed result is kept and every later run gets the same failure or defect without running a factory, until the wiring is disposed. A build that was abandoned (every caller left) is never kept (DL-61, DV-34, D-08). Any other value is a `TypeError` at the call (DL-388). No ledger row exists; scenarios are tagged @DL-61, @DV-34 and @DL-388.
Background:
  Given a factory `config` that fails `RetryConfigInvalid` on its first attempt and succeeds on later ones, and a counter of attempts

@DL-61 @new
Scenario: by default a run after a typed failure builds again
  Given `wire({ config })` without options
  When deps runs twice in sequence
  Then the first outcome is a failure RetryConfigInvalid, the second is ok, and the factory ran twice

@DL-61 @new
Scenario: by default a run after a defect builds again
  Given a factory that throws 'boom' on its first attempt, with `onBuildFailure: 'retry'` written out
  When deps runs twice in sequence
  Then the first outcome is a defect 'boom', the second is ok, and the factory ran twice

@DL-61 @DV-34 @new
Scenario: with keep a typed failure is kept and re-reported without running a factory
  Given `wire({ config }, { onBuildFailure: 'keep' })`
  When deps runs twice in sequence
  Then both outcomes are failures carrying the identical RetryConfigInvalid object, and the factory ran once

@DL-61 @DV-34 @new
Scenario: with keep a defect is kept and re-reported
  Given a factory that throws 'boom' on its first attempt, with `onBuildFailure: 'keep'`
  When deps runs twice in sequence
  Then both outcomes are defects carrying the identical thrown value, and the factory ran once

@DL-61 @DV-34 @new
Scenario: with keep the entries built before the failure are released once and the kept failure releases nothing more
  Given `a` with a logging disposer and `config` that fails, with `onBuildFailure: 'keep'`
  When deps runs twice, then the wiring is disposed
  Then the log is acquire a, release a, and nothing is acquired or released after that

@DL-61 @DV-34 @new
Scenario: with keep a disposed wiring reports the disposal, not the kept failure
  Given a wiring with `onBuildFailure: 'keep'` whose build failed
  When it is disposed and deps runs again
  Then the outcome is aborted with the disposal reason

@DL-61 @DV-34 @new
Scenario: with keep a successful build is still kept as usual
  Given `onBuildFailure: 'keep'` and factories that all succeed
  When deps runs twice
  Then both outcomes are ok with the identical deps object, and each factory ran once

@DL-61 @new
Scenario: concurrent first runs share one build in both modes
  Given a slow factory that fails, and two runs of deps started before it settles
  When the factory fails, for `onBuildFailure` `'retry'` and for `'keep'`
  Then both runs get the same failure and the factory ran once

@DL-61 @DV-34 @new
Scenario: an abandoned build is never kept, even with keep
  Given a factory that waits on its build signal, with `onBuildFailure: 'keep'`
  When the only caller aborts its run while the build is pending, and deps runs again
  Then the first run is aborted, and the second run builds again and is ok

@DL-61 @DV-34 @new
Scenario: the defaults are named
  Then `WIRE_DEFAULTS.onBuildFailure` is `'retry'`, and a wiring built with empty options behaves like the default

@DL-61 @new
Scenario: the option type is the two strings only
  Then `onBuildFailure: 'retry'` and `onBuildFailure: 'keep'` compile, and `onBuildFailure: 'no'` and `onBuildFailure: false` are type errors (type test)

@DL-388 @new
Scenario: another value is refused at the call
  Given untyped code that passes `onBuildFailure` as an unknown string, a boolean, a number, null or an object
  When `wire` is called
  Then it throws a TypeError naming the option, both values and what came in, before any run and before any factory runs, and never calls `String()` on an object

Unit tests are generated from this BDD description.
