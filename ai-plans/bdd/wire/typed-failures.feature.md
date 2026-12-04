# Feature: wire/typed-failures (packages/wire, src/wire.ts)

A factory may return a value, a promise (a throw or rejection is a defect) or an op `Op<V, E>`. The op is run with the build signal and the deps built so far; its typed failure `E` becomes part of the error type of `app.deps`, so `Wired<D, E>` carries the union of the factory errors (DL-32 closes Q-C09-04 as "yes", DV-18, CF-11; ⚑ Q-RP-02). No ledger row exists; every scenario is tagged @DL-32. Build, sharing and disposal rules are in build.feature.md.
Background:
  Given tagged failures ConfigInvalid (with `field`) and TlsUnavailable, and a virtual fake clock

@DL-32 @CF-11 @Q-RP-02 @new
Scenario: a factory op failing typed ends the run of deps with that failure
  Given `app = wire({ config: () => parseConfig(env) })` where `parseConfig` is an op failing `ConfigInvalid({ field: 'URL' })`
  When `run(use(app.deps), {})` runs
  Then the outcome kind is failure and its error is the identical ConfigInvalid object
  And the type of `app.deps` is `Op<D, ConfigInvalid>` (type test)

@DL-32 @new
Scenario: a factory op that succeeds yields its value in deps
  Given the same op now succeeding with `{ url: 'https://x' }`
  When deps runs
  Then the outcome is ok and `deps.config` is that value, and the op ran once across two runs of deps

@DL-32 @B-05 @new
Scenario: entries built before the typed failure are disposed in reverse order and the failure is not cached
  Given `a` and `b` (reads a) with logging disposers, then `c` (reads b) that is an op failing `ConfigInvalid` the first time and succeeding the second
  When deps runs twice in sequence
  Then the first outcome is a failure ConfigInvalid and the log is acquire a, acquire b, release b, release a
  And the second run builds everything again and is ok (acquire a, acquire b, then c ok)

@DL-32 @new
Scenario: a typed failure and a defect are told apart
  Given one factory op failing `ConfigInvalid` and another factory that throws Error 'boom' inside a plain function
  When each map is built on its own
  Then the first outcome is a failure with ConfigInvalid and the second is a defect with 'boom'

@DL-32 @Q-RP-02 @new
Scenario: a factory op receives the build signal
  Given a factory op that waits on `signal` and records the reason when it aborts
  When the run of deps is aborted with reason R while the op is pending
  Then the op saw the aborted signal with R, the outcome is aborted with R, and every entry built earlier was disposed

@DL-32 @new
Scenario: a factory op reads the deps built so far
  Given `config` (a plain value) and `client` as an op that reads `deps.config.url` and fails `TlsUnavailable` when the url does not start with 'https'
  When deps runs with url 'http://x'
  Then the outcome is a failure TlsUnavailable, and with url 'https://x' it is ok

@DL-32 @new
Scenario: two failing factories built in parallel report the first failure and keep the other
  Given independent factory ops `a` failing `ConfigInvalid` after 10 ms and `b` failing `TlsUnavailable` after 20 ms
  When deps runs and the clock advances 20 ms
  Then the outcome is a failure with ConfigInvalid, the TlsUnavailable failure is listed in `errors`, and the unrelated built entries are disposed
  And a slower sibling that is still pending when the first failure arrives has its signal aborted

@DL-32 @new
Scenario: the union of errors across factories
  Given factory ops failing `ConfigInvalid` and `TlsUnavailable` in one map
  Then `app.deps` has error type `ConfigInvalid | TlsUnavailable` (type test), and `recover(app.deps, { ConfigInvalid, TlsUnavailable })` handles both exhaustively

@DL-32 @new
Scenario: a typed failure whose cleanup throws becomes a defect with the failure errors
  Given `a` whose disposer throws 'cleanup bad' and a later factory op failing ConfigInvalid
  When deps runs
  Then the outcome is a defect with 'cleanup bad' and the ConfigInvalid failure in `errors`

@DL-32 @pr55 @new
Scenario: router config from the environment as an inline op
  Given `config` as an op that reads `env` and fails `ConfigInvalid({ field: 'STRIPE_SECRET' })` when a variable is missing, and `secrets` and `targets` factories that read `deps.config`
  When invocation 1 runs with the variable missing and invocation 2 runs after it is set
  Then invocation 1 ends with the ConfigInvalid failure and `secrets` and `targets` never started
  And invocation 2 builds all three and is ok, and invocation 3 reuses them (config op ran twice in total)

@DL-32 @new
Scenario: [regression] a factory op that needs deps not in the map is refused where the wiring is used
  Given a factory op typed as needing `{ clock: Clock }` while the map has no `clock` key
  Then `wire` returns a `WireInputError` naming the key and using it is a type error (checked by wire-inputs), and an op needing only keys of the map compiles and runs

@DL-32 @new
Scenario: a factory op returning a rejected promise or throwing synchronously is a defect
  Given one factory returning a rejected promise and one throwing before returning
  When each map is built
  Then both outcomes are defects carrying the thrown values, not failures
