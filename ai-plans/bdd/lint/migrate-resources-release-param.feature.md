Feature: migrate-resources gives a release parameter that would shadow its resource binding a fresh name (T-1391)
  As the migrate-resources rule
  I want `await using x = await use(resource(acquire, (x) => ...))` never to declare the release parameter under the binding's own name
  So that the migrated code passes the project's own `no-shadow` (router `src/cli/aws-secrets.ts:87`, two sibling `(directory) =>` callbacks)

  Background:
    Given a file that imports `Effect` from `effect`

  Scenario: a release parameter named like the binding becomes `<name>2` and the release body reads it
    Given `Effect.acquireUseRelease(open, (f) => read(f), (f) => Effect.sync(() => f.close()))`
    When the rule runs with --fix
    Then the resource line is `await using f = await use(resource(open, (f2) => { f2.close(); }));`

  Scenario: a shorthand read of the parameter keeps its property name
    Given a release `(f) => Effect.sync(() => log({ f }))`
    When the rule runs with --fix
    Then the release is `(f2) => { log({ f: f2 }); }`

  Scenario: the fresh name skips a name the file already declares
    Given the file declares `const f2 = 0;` and the release is `(f) => Effect.sync(() => f.close())`
    When the rule runs with --fix
    Then the release is `(f3) => { f3.close(); }`

  Scenario: acquireRelease bound inside an op body renames the release parameter the same way
    Given `const conn = await use(Effect.acquireRelease(open, (conn) => Effect.sync(() => conn.end())))` inside an op body
    When the rule runs with --fix
    Then the line is `await using conn = await use(resource(open, (conn2) => { conn2.end(); }));`

  Scenario: a release parameter with another name is kept (invalid)
    Given `Effect.acquireUseRelease(open, (f) => read(f), (handle) => Effect.sync(() => handle.close()))`
    When the rule runs with --fix
    Then the release is `(handle) => { handle.close(); }`

  Scenario: a release body that declares the parameter name again stays a fallback (exceptional)
    Given a release `(f) => Effect.sync(() => { const f = 1; use(f); })`
    When the rule runs
    Then it reports `fallbackRelease` and leaves the call
