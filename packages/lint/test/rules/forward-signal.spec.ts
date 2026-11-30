/*
# Feature: yagni-effect/forward-signal (packages/lint, src/rules/forward-signal.ts)

Task T-797 (phase 3 re-plan, REPLAN §3.3 row 2; rewrites the earlier auto-fix feature; catalogue id kept, earlier draft name `no-dropped-signal`). Catalogue row: #2 `forward-signal` (QG-10 G3, DL-15; DV-06 cooperative cancellation), severity error, needs syntax-subset (a syntactic list works everywhere, a typed part only adds reports), fix suggestion, letter R. Rule name in configs: `@better-effect/forward-signal` (until PT-01 the prefix is `yagni-effect/`). Unit tests are generated from this BDD description.

Core hands every op body a `signal` (`ctx.signal`) and every `airlock` callback its signal as first argument; cancelling a run only stops I/O that was given that signal. The rule finds calls of cancellable functions made inside those places without the signal.

Message id and suggestion (catalogue text, "what is wrong. Fix: how"):
- `missingSignal`: "This call can be cancelled but the run signal is not passed, so cancelling will not stop it. Fix: add `{ signal }` to the call options (options go last)." Data `{ name }` (the callee). Reported on the call expression.
- Suggestion `addSignal` ("Pass the run signal in the call options"): inserts the signal following the shapes below. NOT an autofix (`@fix:suggest`): adding an options argument can change overload resolution or hide a deliberate choice, so the author confirms. The report stays without suggestion when no safe insertion exists.

Rule contract:
- Where: inside the body function of an `op()(...)` call imported from `@better-effect/core` (signal name: the context binding `signal`, written `ctx.signal` when the parameter is an identifier), or inside the callback of an `airlock(...)(...)` call or of a call of an airlock wrapper constant of the same file (signal name: the callback's first parameter, whatever it is called). Nested functions inside those places count (the signal is in the closure). Outside them nothing is judged. `fromPromise` is gone from core and not recognised.
- Option `functions`: array of `{ name: string; module?: string; option?: 'signal' | 'abortSignal'; argIndex?: number }`; `argIndex` is the index of the options object, `option` the key (default `signal`). Exported default constant `DEFAULT_FUNCTIONS`: `fetch` (argIndex 1, `signal`); `setTimeout` from `node:timers/promises` (argIndex 2, `signal`); `request` of `node:http` and `node:https`, as a named import or `http.request` (the options object is argument 0 when that is an object literal, else argument 1 after a URL; `signal`); any member call `.send(cmd)` (AWS SDK client style: argIndex 1, `abortSignal`; judged only inside the places above). A custom list REPLACES the default.
- Insertion shapes: the options argument is absent, append `{ signal }` (padding earlier missing optional arguments with `undefined` up to `argIndex`); the options argument is an object literal without the key and without a spread, append the property (shorthand when the binding name equals the key, `abortSignal: sig` otherwise); an options argument that is an identifier, a call or any other expression, or a literal with a spread, is not judged (cannot see inside, valid); a literal that already has the key (any value) is valid.
- Signal not in scope: in an op body that does not destructure `signal`, the suggestion also adds `signal` to the destructured context parameter (`({ use })` becomes `({ use, signal })`, `()` becomes `({ signal })`, `ctx` identifier uses `ctx.signal`); in an airlock callback with no parameter, it adds the parameter (`() =>` becomes `(signal) =>`). A local binding named `signal` that is not the context signal shadows it: report only.
- `@typed`: with `parserServices.program` the rule also treats a callee whose last parameter accepts an object type with an optional property `signal` (or `abortSignal`) of type `AbortSignal` as signal-taking, with the same insertion rules. Without type information (oxlint, or ESLint without a type-aware parser) only the syntactic list applies, unknown callees are not reported, and nothing crashes (D-YE-01, D-YE-11: only `TypeChecker` calls, no runtime `typescript` import).
- Syntactic reports and suggestions are identical in oxlint, ESLint 10 and rslint. Idempotent: after the suggestion the call passes the key and is no longer reported.

How to read this file: each scenario is a gherkin block followed by fenced `ts` blocks (source, then the output of applying the suggestion). Positions are 1-based line:column of the reported call.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/forward-signal` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint unless a scenario says otherwise
  And `op` and `airlock` are imported from `@better-effect/core`
  And no type information is used unless a scenario is tagged @typed
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10 @DL-15 @DV-06
Scenario: `fetch(url)` in an airlock callback gets `{ signal }`
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 3:53 with data name `fetch`
  And it offers suggestion `addSignal` and no autofix
  And applying the suggestion gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const load = (url: string) => io((signal) => fetch(url));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const load = (url: string) => io((signal) => fetch(url, { signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10 @DL-15
Scenario: `fetch(url)` in an op body gets the context signal
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 2:65
  And applying suggestion `addSignal` gives the second block
```
```ts
import { op } from '@better-effect/core';
export const load = (url: string) => op()(async ({ signal }) => fetch(url));
```
```ts
import { op } from '@better-effect/core';
export const load = (url: string) => op()(async ({ signal }) => fetch(url, { signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: `fetch` with an options literal lacking the key gets a merged property
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 3:53
  And applying suggestion `addSignal` gives the second block
  And trailing commas, comments and line breaks inside the object are preserved
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const post = (url: string) => io((signal) => fetch(url, { method: 'POST' }));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const post = (url: string) => io((signal) => fetch(url, { method: 'POST', signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: a multi-line options literal keeps its layout when the property is appended
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 4:3
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const post = (url: string) => io((signal) =>
  fetch(url, {
    method: 'POST', // verb
  }),
);
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const post = (url: string) => io((signal) =>
  fetch(url, {
    method: 'POST', // verb
    signal,
  }),
);
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10 @pr55
Scenario: SDK `client.send(cmd)` uses `abortSignal` and the callback parameter name
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 4:50 with data name `send`
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare const client: { send(cmd: object, options?: { abortSignal?: AbortSignal }): Promise<unknown> };
export const call = (cmd: object) => io((sig) => client.send(cmd));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare const client: { send(cmd: object, options?: { abortSignal?: AbortSignal }): Promise<unknown> };
export const call = (cmd: object) => io((sig) => client.send(cmd, { abortSignal: sig }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10 @pr55
Scenario: `http.request(options, cb)` with an options literal gets the property merged
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 4:56 with data name `request`
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
import { request } from 'node:http';
export const ping = (cb: () => void) => io((signal) => request({ host: 'example.test' }, cb));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
import { request } from 'node:http';
export const ping = (cb: () => void) => io((signal) => request({ host: 'example.test', signal }, cb));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: `http.request(url, cb)` with a URL first gets the options inserted after the URL
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 4:69
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
import http from 'node:http';
export const ping = (url: string, cb: () => void) => io((signal) => http.request(url, cb));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
import http from 'node:http';
export const ping = (url: string, cb: () => void) => io((signal) => http.request(url, { signal }, cb));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: `setTimeout` from `node:timers/promises` pads the missing value argument
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 4:42
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
import { setTimeout } from 'node:timers/promises';
export const wait = () => io((signal) => setTimeout(100));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
import { setTimeout } from 'node:timers/promises';
export const wait = () => io((signal) => setTimeout(100, undefined, { signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:none @QG-10
Scenario: valid, the signal is already passed
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const a = (url: string) => io((signal) => fetch(url, { signal }));
export const b = (url: string) => io((signal) => fetch(url, { signal: signal }));
export const c = (url: string) => io((signal) => fetch(url, { method: 'GET', signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:none @QG-10
Scenario: valid, an options argument that is an identifier or has a spread cannot be judged
  Given the source below
  When the rule runs
  Then it reports nothing and does not crash
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare const init: RequestInit;
export const a = (url: string) => io((signal) => fetch(url, init));
export const b = (url: string) => io((signal) => fetch(url, { ...init, method: 'GET' }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:none @QG-10
Scenario: valid, a call outside an op body or airlock callback is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
export async function plain(url: string): Promise<Response> {
  return fetch(url);
}
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:none @QG-10
Scenario: valid, a same-named function that is not a listed one is not judged
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare function request(path: string): string;
export const a = () => io(() => request('/x'));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: the suggestion adds `signal` to the context destructuring when it is missing
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 2:62
  And applying suggestion `addSignal` gives the second block
```
```ts
import { op } from '@better-effect/core';
export const load = (url: string) => op()(async ({ use }) => fetch(url));
```
```ts
import { op } from '@better-effect/core';
export const load = (url: string) => op()(async ({ use, signal }) => fetch(url, { signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: an op body with no parameter gets a destructured one, a context identifier uses `ctx.signal`
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 2:52 and at 3:55
  And applying suggestion `addSignal` to the first call gives the second block's line 2
  And applying it to the second call gives the second block's line 3
```
```ts
import { op } from '@better-effect/core';
export const a = (url: string) => op()(async () => fetch(url));
export const b = (url: string) => op()(async (ctx) => fetch(url));
```
```ts
import { op } from '@better-effect/core';
export const a = (url: string) => op()(async ({ signal }) => fetch(url, { signal }));
export const b = (url: string) => op()(async (ctx) => fetch(url, { signal: ctx.signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: an airlock callback with no parameter gets the parameter added
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 3:47
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const load = (url: string) => io(() => fetch(url));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
export const load = (url: string) => io((signal) => fetch(url, { signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:none @QG-10
Scenario: a local binding named `signal` that shadows the context signal gets a report without suggestion
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 3:37
  And no suggestion is offered
```
```ts
import { op } from '@better-effect/core';
export const load = (url: string) => op()(async ({ signal }) => {
  const other = (signal: number) => fetch(`${url}/${signal}`);
  return other(1);
});
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: a call in a nested callback of the op body still uses the closure signal
  Given the source below
  When the rule runs
  Then it reports `missingSignal` at 2:95
  And applying suggestion `addSignal` gives the second block
```
```ts
import { op } from '@better-effect/core';
export const all = (urls: string[]) => op()(async ({ signal }) => Promise.all(urls.map((u) => fetch(u))));
```
```ts
import { op } from '@better-effect/core';
export const all = (urls: string[]) => op()(async ({ signal }) => Promise.all(urls.map((u) => fetch(u, { signal }))));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: a custom `functions` list replaces the default list
  Given the option `{ functions: [{ name: 'queryDb', argIndex: 1 }] }` and the source below
  When the rule runs
  Then it reports `missingSignal` at 4:50 for `queryDb` only
  And `fetch` on the next line is not reported, because the custom list replaced the defaults
  And applying suggestion `addSignal` to `queryDb` gives the second block's line 3
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare function queryDb(sql: string, options?: { signal?: AbortSignal }): Promise<unknown>;
export const q = (sql: string) => io((signal) => queryDb(sql));
export const f = (url: string) => io((signal) => fetch(url));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare function queryDb(sql: string, options?: { signal?: AbortSignal }): Promise<unknown>;
export const q = (sql: string) => io((signal) => queryDb(sql, { signal }));
export const f = (url: string) => io((signal) => fetch(url));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @typed @D-YE-01 @D-YE-11
Scenario: typed: a callee whose last parameter accepts an optional `signal` is treated as signal-taking
  Given type information is available (ESLint with a type-aware parser, or rslint) and the source below
  When the rule runs
  Then it reports `missingSignal` at 4:52 with data name `download`
  And applying suggestion `addSignal` gives the second block
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;
export const get = (url: string) => io((signal) => download(url));
```
```ts
import { airlock, op } from '@better-effect/core';
const io = airlock({ classify: (e: unknown) => e });
declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;
export const get = (url: string) => io((signal) => download(url, { signal }));
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:none @typed @D-YE-01 @D-YE-11
Scenario: without type information the typed detection stays silent and nothing crashes
  Given the host is oxlint (no `parserServices.program`) and the source of the previous scenario
  When the rule runs
  Then it reports nothing
  And it does not crash
  And the listed functions (`fetch`, `send`, `request`, `setTimeout`) are still reported as in the syntactic scenarios
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: same output in all hosts
  Given the source of the first scenario
  When the rule runs
  Then the rule runs in oxlint, ESLint 10 and rslint without type information
  And every host reports `missingSignal` at 3:53 with the same message text
  And every host offers `addSignal` with the same output
```

```gherkin
@rule:forward-signal @phase3 @catalogue:2 @fix:suggest @QG-10
Scenario: idempotent second pass
  Given the output of the first scenario
  When the rule runs
  Then the rule runs again on the output
  And it reports nothing
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';

// The rule has no autofix (`output: null`): the fix is the editor suggestion `addSignal`, whose output is
// checked per report. Reports without a safe insertion omit the `suggestions` key. The first table runs in
// every host without type information (the typed scenario's source is a valid case there: unknown callees are
// not reported and nothing crashes); the typed table is ESLint only (projectService against the typed fixture).
const lines = (...rows: string[]): string => rows.join('\n');

/** Expected `missingSignal` report at a 1-based position with the `addSignal` suggestion (and the callee name when stated). */
function missing(line: number, column: number, output: string, name?: string): ExpectedReport {
  return {
    messageId: 'missingSignal',
    ...(name === undefined ? {} : { data: { name } }),
    line,
    column,
    suggestions: [{ messageId: 'addSignal', output }],
  };
}

const valid: ValidCase[] = [
  {
    name: '[forward-signal] valid, the signal is already passed',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const a = (url: string) => io((signal) => fetch(url, { signal }));',
      'export const b = (url: string) => io((signal) => fetch(url, { signal: signal }));',
      "export const c = (url: string) => io((signal) => fetch(url, { method: 'GET', signal }));",
    ),
  },
  {
    name: '[forward-signal] valid, an options argument that is an identifier or has a spread cannot be judged',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare const init: RequestInit;',
      'export const a = (url: string) => io((signal) => fetch(url, init));',
      "export const b = (url: string) => io((signal) => fetch(url, { ...init, method: 'GET' }));",
    ),
  },
  {
    name: '[forward-signal] valid, a call outside an op body or airlock callback is not judged',
    code: lines(
      'export async function plain(url: string): Promise<Response> {',
      '  return fetch(url);',
      '}',
    ),
  },
  {
    name: '[forward-signal] valid, a same-named function that is not a listed one is not judged',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function request(path: string): string;',
      "export const a = () => io(() => request('/x'));",
    ),
  },
  {
    name: '[forward-signal] without type information the typed detection stays silent and nothing crashes',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
      'export const get = (url: string) => io((signal) => download(url));',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[forward-signal] `fetch(url)` in an airlock callback gets `{ signal }`',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io((signal) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        53,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io((signal) => fetch(url, { signal }));',
        ),
        'fetch',
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] `fetch(url)` in an op body gets the context signal',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (url: string) => op()(async ({ signal }) => fetch(url));',
    ),
    errors: [
      missing(
        2,
        65,
        lines(
          "import { op } from '@better-effect/core';",
          'export const load = (url: string) => op()(async ({ signal }) => fetch(url, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] `fetch` with an options literal lacking the key gets a merged property',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      "export const post = (url: string) => io((signal) => fetch(url, { method: 'POST' }));",
    ),
    errors: [
      missing(
        3,
        53,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "export const post = (url: string) => io((signal) => fetch(url, { method: 'POST', signal }));",
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] a multi-line options literal keeps its layout when the property is appended',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const post = (url: string) => io((signal) =>',
      '  fetch(url, {',
      "    method: 'POST', // verb",
      '  }),',
      ');',
    ),
    errors: [
      missing(
        4,
        3,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const post = (url: string) => io((signal) =>',
          '  fetch(url, {',
          "    method: 'POST', // verb",
          '    signal,',
          '  }),',
          ');',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] SDK `client.send(cmd)` uses `abortSignal` and the callback parameter name',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare const client: { send(cmd: object, options?: { abortSignal?: AbortSignal }): Promise<unknown> };',
      'export const call = (cmd: object) => io((sig) => client.send(cmd));',
    ),
    errors: [
      missing(
        4,
        50,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'declare const client: { send(cmd: object, options?: { abortSignal?: AbortSignal }): Promise<unknown> };',
          'export const call = (cmd: object) => io((sig) => client.send(cmd, { abortSignal: sig }));',
        ),
        'send',
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] `http.request(options, cb)` with an options literal gets the property merged',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      "import { request } from 'node:http';",
      "export const ping = (cb: () => void) => io((signal) => request({ host: 'example.test' }, cb));",
    ),
    errors: [
      missing(
        4,
        56,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "import { request } from 'node:http';",
          "export const ping = (cb: () => void) => io((signal) => request({ host: 'example.test', signal }, cb));",
        ),
        'request',
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] `http.request(url, cb)` with a URL first gets the options inserted after the URL',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      "import http from 'node:http';",
      'export const ping = (url: string, cb: () => void) => io((signal) => http.request(url, cb));',
    ),
    errors: [
      missing(
        4,
        69,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "import http from 'node:http';",
          'export const ping = (url: string, cb: () => void) => io((signal) => http.request(url, { signal }, cb));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] `setTimeout` from `node:timers/promises` pads the missing value argument',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      "import { setTimeout } from 'node:timers/promises';",
      'export const wait = () => io((signal) => setTimeout(100));',
    ),
    errors: [
      missing(
        4,
        42,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "import { setTimeout } from 'node:timers/promises';",
          'export const wait = () => io((signal) => setTimeout(100, undefined, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] the suggestion adds `signal` to the context destructuring when it is missing',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (url: string) => op()(async ({ use }) => fetch(url));',
    ),
    errors: [
      missing(
        2,
        62,
        lines(
          "import { op } from '@better-effect/core';",
          'export const load = (url: string) => op()(async ({ use, signal }) => fetch(url, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] an op body with no parameter gets a destructured one, a context identifier uses `ctx.signal`',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const a = (url: string) => op()(async () => fetch(url));',
      'export const b = (url: string) => op()(async (ctx) => fetch(url));',
    ),
    errors: [
      missing(
        2,
        52,
        lines(
          "import { op } from '@better-effect/core';",
          'export const a = (url: string) => op()(async ({ signal }) => fetch(url, { signal }));',
          'export const b = (url: string) => op()(async (ctx) => fetch(url));',
        ),
      ),
      missing(
        3,
        55,
        lines(
          "import { op } from '@better-effect/core';",
          'export const a = (url: string) => op()(async () => fetch(url));',
          'export const b = (url: string) => op()(async (ctx) => fetch(url, { signal: ctx.signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] an airlock callback with no parameter gets the parameter added',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io(() => fetch(url));',
    ),
    errors: [
      missing(
        3,
        47,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io((signal) => fetch(url, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] a local binding named `signal` that shadows the context signal gets a report without suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (url: string) => op()(async ({ signal }) => {',
      '  const other = (signal: number) => fetch(`${url}/${signal}`);',
      '  return other(1);',
      '});',
    ),
    errors: [reportAt('missingSignal', 3, 37)],
    output: null,
  },
  {
    name: '[forward-signal] a call in a nested callback of the op body still uses the closure signal',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const all = (urls: string[]) => op()(async ({ signal }) => Promise.all(urls.map((u) => fetch(u))));',
    ),
    errors: [
      missing(
        2,
        95,
        lines(
          "import { op } from '@better-effect/core';",
          'export const all = (urls: string[]) => op()(async ({ signal }) => Promise.all(urls.map((u) => fetch(u, { signal }))));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] a custom `functions` list replaces the default list',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function queryDb(sql: string, options?: { signal?: AbortSignal }): Promise<unknown>;',
      'export const q = (sql: string) => io((signal) => queryDb(sql));',
      'export const f = (url: string) => io((signal) => fetch(url));',
    ),
    options: [{ functions: [{ name: 'queryDb', argIndex: 1 }] }],
    errors: [
      missing(
        4,
        50,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'declare function queryDb(sql: string, options?: { signal?: AbortSignal }): Promise<unknown>;',
          'export const q = (sql: string) => io((signal) => queryDb(sql, { signal }));',
          'export const f = (url: string) => io((signal) => fetch(url));',
        ),
      ),
    ],
    output: null,
  },
];

const typedInvalid: InvalidCase[] = [
  {
    name: '[forward-signal] typed: a callee whose last parameter accepts an optional signal is treated as signal-taking',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
      'export const get = (url: string) => io((signal) => download(url));',
    ),
    errors: [
      missing(
        4,
        52,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
          'export const get = (url: string) => io((signal) => download(url, { signal }));',
        ),
        'download',
      ),
    ],
    output: null,
  },
];

runRuleCases(
  'forward-signal',
  forwardSignalRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'forward-signal (typed)',
  forwardSignalRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
