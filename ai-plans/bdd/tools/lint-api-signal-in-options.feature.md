@tools @PC-102 @PC-029 @QS-34 @DL-174
Feature: lint:api/signal-in-options keeps a signal that users pass inside the options object
  A function users call takes "signal" only as "options.signal" (PC-102, PC-029). The one exception is a call
  whose subject is the signal: "abortWhen(signal)" of "@better-effect/stream" (DL-174).
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  The signature sites of a public API are read like this:
  1. The walk starts at every export of every shipped entry and reads our own declarations behind it. Each
     start has a binding: the package name, the entry subpath and the export name. Sites are named from it.
  2. Every declaration of ours that a type refers to is read too. An exported one keeps its own binding. Any
     other one is read once for each binding that reaches it and is named from its declaration. Cycles end.
  3. Private and protected members, bodies, initializer expressions, set accessors and the implementation
     of an overload set are not read.
  4. A callable site is something users call: a function declaration, a public constructor, a member written
     as a method (static ones too), a call signature of the declared type of an annotated variable, and a
     function written as the value of a variable or class property that has no type annotation.
  5. Every other written function type, constructor type, call signature or construct signature is a callback
     site: something we call. Names grow through properties ("Owner.property") and parameters
     ("owner(parameter)").
  6. A parameter is a signal when its type, without null and undefined and with a type parameter replaced by
     its constraint, is the AbortSignal of the TypeScript default library, or has it as a member of a union or
     an intersection at any depth. Each signal has its name, its 0-based index (a "this" parameter is not
     counted), whether it is optional and whether it is the last parameter. A list of signals is not a signal.
  7. Sites are sorted by file, line and name.

  The rule reports every signal of a callable site and every optional signal of a callback site, except the
  one named subject. A finding is compared by its rule, file, line and name, and by its message where a step
  names words. A fixture package is named "demo" unless a step says otherwise, its file is
  "packages/demo/src/index.ts" and the fixture "stream" is the package "@better-effect/stream".

  Scenario: [SO-01] a positional signal of a function is reported (invalid)
    Given src/index.ts is "export function wait(ms: number, signal: AbortSignal): void {}"
    When the rule runs
    Then there is exactly one finding, at line 1, named "wait"
    And its message contains the quoted word "signal", "options.signal" and "PC-102"
    And it prints starting with "packages/demo/src/index.ts:1: lint:api/signal-in-options wait:"

  Scenario: [SO-02] only the named subject signal of the stream entry is accepted (valid and invalid)
    Given a "stream" root whose line 1 is "export function abortWhen(signal: AbortSignal): (source: AsyncIterable<number>) => AsyncIterable<number> { return (source) => source; }"
    And line 2 is "export function takeUntil(source: AsyncIterable<number>, signal: AbortSignal): void {}"
    And line 3 is "export interface Feed { abortWhen(signal: AbortSignal): void }"
    Then the findings are exactly "takeUntil" at line 2 and "Feed.abortWhen" at line 3, each naming the quoted "signal"
    And the callable site "abortWhen" has exactly one signal "signal" at index 0, required and last
    Given a "stream" root with "export function abortWhen(reason: string, signal: AbortSignal): void {}"
    Then there is exactly one finding "abortWhen" at line 1 naming "signal", and that signal has index 1
    Given a "stream" root with "export function abortWhen(signal: AbortSignal, cancelCall: AbortSignal): void {}"
    Then there is exactly one finding "abortWhen" at line 1, naming "cancelCall"
    Given a "demo" root with "export function abortWhen(signal: AbortSignal): void {}"
    Then there is exactly one finding "abortWhen" at line 1
    Given a "stream" root that publishes "." from src/index.ts, holding line 1 of the first root, and "./extra"
    from src/extra.ts, holding "export function abortWhen(cancelCall: AbortSignal): void {}"
    Then there is exactly one finding, "abortWhen" at line 1 of "packages/stream/src/extra.ts", naming "cancelCall"
    And the site behind it has the subpath "./extra"

  Scenario: [SO-03] aliases, unions, constraints and intersections are still signals (invalid)
    Given line 1 is "export type Stop = AbortSignal;"
    And line 2 is "export function a(signal?: AbortSignal): void {}"
    And line 3 is "export function b(stop: Stop | null): void {}"
    And line 4 is "export function c<S extends AbortSignal>(inner: S): void {}"
    And line 5 is "export function d(stop: AbortSignal & { readonly trace: string }): void {}"
    When the rule runs
    Then the findings are exactly "a" at line 2, "b" at line 3, "c" at line 4 and "d" at line 5

  Scenario: [SO-04] every way users call is reported (invalid)
    Given line 1 is "export interface Sender { send(value: number, signal?: AbortSignal): void }"
    And line 2 is "export class Pool {"
    And line 3 is "constructor(signal: AbortSignal) {}"
    And line 4 is "static open(signal: AbortSignal): void {}"
    And line 5 is "private close(signal: AbortSignal): void {}"
    And line 6 is "}"
    And line 7 is "export const flush = (signal: AbortSignal): void => {};"
    And line 8 is "export const drain: (signal: AbortSignal) => void = () => {};"
    And line 9 is "export type Waiter = (ms: number, signal: AbortSignal) => void;"
    And line 10 is "export const wait: Waiter = () => {};"
    And line 11 is "export const files: { read(path: string, signal: AbortSignal): void } = { read: () => {} };"
    When the rule runs
    Then the findings are exactly "Sender.send" (1), "Pool.constructor" (3), "Pool.open" (4), "flush" (7),
    "drain" (8), "wait" (9, where its signature is written) and "files.read" (11)

  Scenario: [SO-05] referenced declarations are read once for each binding that exposes them (invalid)
    Given line 1 is "interface Hidden { stop(signal: AbortSignal): void }"
    And line 2 is "export interface Port { read(signal: AbortSignal): void }"
    And line 3 is "export function use(hidden: Hidden, port: Port): void {}"
    And line 4 is "interface Local { go(signal: AbortSignal): void }"
    And line 5 is "export type { Local as Remote };"
    And line 6 is "export interface Holder { readonly hidden: Hidden }"
    When the rule runs
    Then the findings are exactly "Hidden.stop" (1) twice, "Port.read" (2) once and "Remote.go" (4) once
    And the sites with a signal pair "Hidden.stop" with the exports "Holder" and "use", "Port.read" with "Port"
    and "Remote.go" with "Remote", all with the subpath "." and the package "@better-effect/demo"

  Scenario: [SO-06] an optional signal of a callback is the caller's (invalid)
    Given src/index.ts is "export interface Lazy { (signal?: AbortSignal): void; readonly lease: (signal?: AbortSignal) => void }"
    When the rule runs
    Then the findings are "Lazy" and "Lazy.lease", both at line 1

  Scenario: [SO-07] options objects, callbacks, process signals and lists are accepted (valid)
    Given line 1 is "export interface Options { readonly signal?: AbortSignal }"
    And line 2 is "export function wait(ms: number, options?: Options): void {}"
    And line 3 is "export function run(body: (signal: AbortSignal) => void): void {}"
    And line 4 is "export function kill(signal: 'SIGINT' | 'SIGTERM'): void {}"
    And line 5 is "export function all(signals: readonly AbortSignal[]): void {}"
    When the rule runs
    Then there is no finding
    And the callback site "run(body)" has exactly one signal, which is last

  Scenario: [SO-08] the implementation of an overload set is not read (exceptional)
    Given line 1 is "export function pick(value: number): void;"
    And line 2 is "export function pick(value: string): void;"
    And line 3 is "export function pick(value: number | string, signal?: AbortSignal): void {}"
    And line 4 is "export function both(a: number, signal: AbortSignal): void;"
    And line 5 is "export function both(a: string, signal: AbortSignal): void;"
    And line 6 is "export function both(a: number | string, signal: AbortSignal): void {}"
    When the rule runs
    Then the findings are exactly "both" at line 4 and "both" at line 5

  Scenario: [SO-09] library declarations are not read and cycles end (exceptional)
    Given an installed library "fake-host" under the node_modules of "demo", whose index.d.ts is "export interface Host { stop(signal: AbortSignal): void }"
    And src/index.ts imports the type "Host" from it and declares "export function use(host: Host): void {}"
    When the rule runs
    Then the library is loaded, there is no finding and the only site name is "use"
    Given line 1 is "interface A { next(b: B): void }"
    And line 2 is "interface B { back(a: A, signal?: AbortSignal): void }"
    And line 3 is "export function start(a: A): void {}"
    When the rule runs
    Then the walk ends and the only finding is "B.back" at line 2

  Scenario: [SO-10] the repository has no positional signal (valid)
    Given the repository at the head of the branch
    When the rule runs on it
    Then there is no finding
    And there are at least 100 sites, among them "run", "retry", "memo", "wire", "airlock", "Clock.sleep",
    "Scope.spawn" and "Airlock(call)"
    And "Airlock(call)" has exactly one signal, which is last

  Scenario: [SO-11] the rule is registered (valid)
    Then the default rules of the check contain this rule
    And its id is "signal-in-options"
