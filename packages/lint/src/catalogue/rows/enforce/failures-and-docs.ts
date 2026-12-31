import type { CatalogueRow } from '../../row-types.ts';
import { plan } from '../factory.ts';

export const FAILURE_AND_DOC_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'no-untyped-failure',
      docRow: 'D1 DL-452',
      goal: 'An op declares its failures as classes, not unknown or any (DL-452)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'S',
      messages: {
        untypedFailure: [
          "The op '{{name}}' declares its failures as `{{declared}}`, so callers cannot handle each failure by name",
          // oxlint-disable-next-line @better-effect/no-repo-paths -- the docs site does not publish this page yet, so the public link points at the file on GitHub
          'Replace `{{declared}}` with a union of failure classes in the op spec, written as `errors: NotFound | Timeout`. Guide: https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md#no-untyped-failure',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-undeclared-use',
      goal: 'A use() of an op with an undeclared failure or dep names what to declare (G1, DL-309)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'R',
      messages: {
        undeclaredError: [
          'use: error not declared: {{name}}',
          "declare it in the `errors` of the op's spec",
        ],
        undeclaredDep: [
          'use: dep not declared: {{name}}',
          "declare it in the `deps` of the op's spec",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-leaky-failure-body',
      goal: 'HTTP failure bodies expose public fields only',
      severity: 'warn',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'S',
      messages: {
        leakyFailureBody: [
          'A numeric status shorthand sends every field of `{{tag}}`, which has the sensitive field `{{field}}`',
          'write a mapper that picks only the public fields of `{{tag}}`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-ambient-deps',
      goal: 'Ops declare every dependency they read (G2)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2 #32',
      messages: {
        ambientDep: [
          'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency',
          "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-orphan-promise',
      goal: 'Started promises have an owner (G3)',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      engine: 'L2',
      letter: 'R',
      messages: {
        orphanPromise: [
          'A promise is started inside an op and not awaited, returned or given to a scope, so cancel cannot reach it (`void p` and `.catch(() => {})` do not count)',
          'Put `await` in front of it',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'bound-hard-deadlines',
      renamedFrom: 'require-abandon-after',
      goal: 'Hard-deadline edges cannot hang (G3)',
      severity: 'error',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        missingAbandonAfter: [
          'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
          'Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does',
        ],
        addAbandonAfter: [
          'Bound the wait of this scope',
          'Add `abandonAfter` with the suggested milliseconds to the scope options',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-manual-release',
      goal: 'Scopes release handles (G4)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        manualRelease: [
          '`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped',
          'Declare it with `await using` and let the scope release it',
        ],
        removeManualRelease: [
          'The block that declares the binding already releases it',
          'Delete the manual `release()` call',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-floating-spawn',
      goal: 'Spawned children have an owner (G5)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        escapingScope: [
          '`s.spawn(...)` is used on a scope handle that outlives the scope body (stored, returned, used in a timer or callback), so the child has no owner to wait for it',
          'Spawn only inside the `scope` callback and keep `s` local',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-detached-work',
      goal: 'Work runs inside a structured scope (G5)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'R',
      messages: {
        detachedWork: [
          'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it',
          'Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'check-signal-in-loops',
      renamedFrom: 'loop-checks-signal',
      goal: 'Long loops can be cancelled (G5)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        loopIgnoresSignal: [
          'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
          'Add `signal.throwIfAborted()` in the loop body',
        ],
        throwIfAborted: [
          'Check the run signal at the start of each pass',
          'Add `<signal>.throwIfAborted();` as the first statement of the loop body',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-generic-error',
      docRow: 'lint-and-tooling-plan §3.2 #39',
      goal: 'A created error carries a name to recover by (G1, DL-122)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        genericError: [
          'A bare `new Error(...)` in app code has no name to recover by and no typed fields',
          "Declare `class X extends NamedError('X')<{ ... }> {}` in the same file, under a short name that says what went wrong, and `fail(new X(...))`; `new TypeError(...)` / `new AggregateError(...)` stay allowed, and tests are exempt",
        ],
        platformErrorSubclass: [
          '`class {{name}} extends {{base}}` has no literal `name` and no typed fields, so callers cannot match it exhaustively',
          "Replace `extends {{base}}` with `extends NamedError('{{name}}')<{ ... }>` and put the class fields in the type argument. Import `NamedError` from `@better-effect/core`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-comments',
      docRow: 'D1 DL-216 and DL-217',
      goal: 'Our own code carries no comments except workaround links, tool directives with a reason and DL-217 doc blocks on public exports (DL-216, DL-217)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'flag',
      messages: {
        comment: [
          'This comment is not a workaround link or a tool directive, and our code carries no other comments',
          'Delete the comment and put what it says into a name, as in `const retryDelay = 100`',
        ],
        workaroundTarget: [
          'This workaround comment is not exactly "workaround: <https URL or #issue>"',
          'Write `// workaround: #<issue>` and nothing else on the line',
        ],
        directiveReason: [
          'This tool directive gives no reason',
          'Add `-- <why the directive applies here>` after it',
        ],
        docNotPublic: [
          'This doc comment is not on an exported declaration of the public entry',
          'Delete the `/** */` block; internal code, members and bodies carry no doc comments (DL-217)',
        ],
        docShape: [
          'This doc comment of a public export does not have its allowed shape, which is one summary sentence, optional @deprecated or @internal, and one @see link, with the summary and the link optional next to `@mirrors <target>`: {{problem}}',
          'Write one summary sentence and `@see <https link to the doc page>`, which a block with `@mirrors <target>` does not need; move examples and other prose to the doc page',
        ],
        mirrorsShape: [
          'The @mirrors tag of this doc comment is not one `@mirrors <target>` with no text after the target: {{problem}}',
          'Write `@mirrors <target>` once with no text after the target, as in `@mirrors @standard-schema/spec`; a block with this tag needs no summary and no `@see`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-wildcard-module-syntax',
      docRow: 'D1 DL-264',
      goal: 'Imports and re-exports name what they take, with no wildcard form (DL-264)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        wildcardImport: [
          "`{{kind}} ... from '{{source}}'` takes a whole module under one name, so a reader cannot see which names this file uses",
          "Import the names you use, as in `import { name } from '{{source}}'`, for example `import { z } from 'zod/mini'`",
        ],
        wildcardReExport: [
          "`{{kind}} from '{{source}}'` re-exports a whole module, so a reader cannot see which names this file exports",
          "Replace the wildcard with the names you mean, as in `export { name } from '{{source}}'`",
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'see-link-resolves',
      docRow: 'D1 DL-217',
      goal: 'A @see link of a public export points to a doc page that exists (DL-217)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      messages: {
        seeLinkMalformed: [
          'This @see link is not a page URL of the docs site: {{link}}',
          'Write `@see {{origin}}/api/<package>/<export>` with https, that origin, no query, no fragment and no trailing slash',
        ],
        seeLinkDead: [
          'This @see link points to a doc page that does not exist: {{link}}',
          'Create the page with `pnpm nx run tools:doc-pages -- --package <folder>`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-catch-all-in-op',
      docRow: 'lint-and-tooling-plan §3.2 #40',
      goal: 'Defects stay defects (G6)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      messages: {
        catchAllToFailure: [
          'A bare `catch` turns every error, including defects, into a typed failure',
          'use `recover` and list the error names you handle; let defects pass through',
        ],
        narrowByName: [
          'This catch handles every error',
          'add a check on `name` and rethrow the rest',
        ],
      },
      status: 'built',
    }),
  ),
]);
