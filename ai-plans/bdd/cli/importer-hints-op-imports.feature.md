# Feature: importer scan lists imported names whose definition is an op now (T-1410)

The scan reads the current text of every file, so it runs before each codemod pass. Only a definition that is an `op(...)` today is listed (an `Effect.gen` / `Effect.fn` marker is not: migrate-gen may turn it into a plain function, and the `op(...)` marker it leaves behind does not disappear again).

Scenario: an exported function that returns `op(...)(...)` is listed for its importer
  Given `key.ts` exports `const requireKey = (v: string) => op<...>('requireKey')(async () => ...)` and `key.test.ts` imports it
  Then `key.test.ts` lists `requireKey`

Scenario: block bodies, function declarations and aliased imports of the builder are read
  Given an exported function declaration with `return op('n')(...)` and a file that imports `op as opOp`
  Then both are listed, and the importer lists the local alias of the import

Scenario: a definition that is still an Effect.gen / Effect.fn, or a plain function, is not listed (invalid)
  Given exports built with `Effect.fn('x')(function* ...)`, `Effect.gen` or an ordinary function
  Then the scan is empty

Scenario: a function that only builds an op in a nested callback is not listed (invalid)
  Given an exported function whose `op(...)` call sits inside a nested function it does not return
  Then the scan is empty

Scenario: re-exports are followed, unparsable files and package imports are ignored (exceptional)
  Given `index.ts` re-exporting `requireKey`, an importer with a syntax error, and an import from a package
  Then the re-export importer is listed and the others give nothing

Scenario: the result changes when the definition changes (re-read per pass)
  Given the same project scanned before and after the exporting file is migrated
  Then the first scan is empty and the second lists the importer
