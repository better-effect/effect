/*
# Feature: yagni-effect/core-mcwa-only (packages/lint, src/rules/core-mcwa-only.ts)

Task T-980 (lint backlog batch E, REPLAN-lint-backlog-2026-11-30). Catalogue row: #54 `core-mcwa-only` (C-03, DL-36, G8 PC-111, runtime matrix CK-01), severity error, needs syntax, fix none, engine L1, letter I (preset `internal` only: repository rule, never in a user preset, plan BP 18). Rule name in configs: `@better-effect/core-mcwa-only`. Unit tests are generated from this BDD description.

Core runs on every target of the runtime matrix (Node 24, Bun, Deno, browsers, Workers, Lambda, edge runtimes), so it may use only the language and the web APIs of the WinterTC (Ecma TC55) Minimum Common Web API (ECMA-429, 1st edition, December 2025). The rule reports a value reference to a global outside that list (`process`, `Buffer`, `setImmediate`, `require`, `__dirname`, `global`, and every other name a runtime may lack) and an import of a Node module. The repository configures it for `packages/core/src/**` only; the rule itself judges every file it is given. No fix: the author uses the listed web API or moves the code out of core.

Message ids and texts ("what is wrong. Fix: how"; `{{name}}` and `{{source}}` are data):
- `nonMcwaGlobal`: "`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it. Fix: use the listed web API, or move the code out of core." Reported on the identifier of the reference. Data `{ name }`. One report per reference.
- `nonMcwaImport`: "`{{source}}` is a Node module, which core must not import. Fix: use a web API, or move the code out of core." Reported on the module specifier string of the import. Data `{ source }`.

Rule contract:
- Globals: an identifier reference (read, call, member object, assignment target) that resolves to NO binding in any scope of the file, and whose name is not in the allow-list. The allow-list is the rule-local data file `src/rules/core-mcwa-only/mcwa-globals.ts`: exported `MCWA_EDITION` (the edition stamp, a non-empty string naming ECMA-429 and its edition) and `MCWA_GLOBALS` (the ECMAScript global names plus the MCWA interfaces and functions: `Promise`, `Map`, `Set`, `Symbol`, `JSON`, `Math`, `Date`, `Intl`, `globalThis`, `AbortController`, `AbortSignal`, `EventTarget`, `Event`, `DOMException`, `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, `queueMicrotask`, `structuredClone`, `TextEncoder`, `TextDecoder`, `URL`, `URLSearchParams`, `crypto`, `performance`, `console`, `fetch`, `Headers`, `Request`, `Response`, `ReadableStream`, `WritableStream`, `TransformStream`, `atob`, `btoa`, and the rest of the edition). ⚑ LB-14: the list is transcribed once with the edition pinned; a generator from the ECMA-429 index is the follow-up T-995, regenerated on purpose, never as a side effect.
- Not references: an object property key, a member property (`obj.process`), a method or class member name, an import or export name, a label.
- A local binding shadows the global: `let process = 1; process++` is fine. A function parameter, a class, a function or an import named like a global shadow it the same way.
- Type-only positions are ignored: `import type ...`, a type reference (`NodeJS.Timeout`), a type query (`typeof process` in a type), `declare` global types.
- A reference that is only the operand of `typeof` (`typeof process !== 'undefined'`) is not reported: probing for a feature is not using it. The next use (`process.env`) is reported.
- Imports: an `import`, `export ... from`, `export * from` or a dynamic `import('...')` with a string-literal source that starts with `node:` or names a Node built-in module (`fs`, `fs/promises`, `path`, `os`, `events`, `crypto`, `buffer`, `util`, `timers/promises`, ... rule-local list `NODE_BUILTIN_MODULES`, with sub-paths such as `fs/promises`). An import where every specifier is type-only (`import type`, `import { type A }`) or an `export type ... from` is ignored. A package whose name merely starts like a built-in (`path-to-regexp`, `fs-extra`) is NOT a Node module.
- Option `allow` (array of strings, default exported constant `DEFAULT_ALLOW = []`): extra global names that are allowed in addition to the allow-list. A non-array or non-string element is a configuration error.
- Syntax and scope analysis only; `@typed` does not apply. No fix, no suggestion. Same output in oxlint, ESLint 10 and rslint.

How to read this file: each scenario is a gherkin block followed by a fenced `ts` block (source). Positions are 1-based line:column of the reported identifier or module specifier. Message ids are in the scenario text.

Background:
```gherkin
Background:
  Given the rule `yagni-effect/core-mcwa-only` is enabled at severity error
  And the file under lint is `src/sample.ts`
  And the host is any of oxlint, ESLint 10 or rslint
  And the option `allow` is empty unless a scenario says otherwise
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: `process` is reported as a non-MCWA global
  Given the source below
  When the rule runs
  Then it reports `nonMcwaGlobal` at 1:21 covering "process" with data name `process`
  And it offers no fix and no suggestion
```
```ts
export const home = process.env['HOME'];
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: several Node and browser globals are each reported on their own reference
  Given the source below
  When the rule runs
  Then it reports `nonMcwaGlobal` at 1:1 covering "setImmediate"
  And it reports `nonMcwaGlobal` at 2:22 covering "Buffer"
  And it reports `nonMcwaGlobal` at 3:20 covering "require"
  And it reports `nonMcwaGlobal` at 4:20 covering "__dirname"
  And it reports `nonMcwaGlobal` at 5:21 covering "global"
  And it reports `nonMcwaGlobal` at 6:21 covering "window"
```
```ts
setImmediate(() => {});
export const bytes = Buffer.alloc(1);
export const lib = require('x');
export const dir = __dirname;
export const root = global;
export const view = window;
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: a second reference of the same global is reported again
  Given the source below
  When the rule runs
  Then it reports `nonMcwaGlobal` at 1:18 covering "process"
  And it reports `nonMcwaGlobal` at 2:18 covering "process"
```
```ts
export const a = process.pid;
export const b = process.platform;
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: imports of `node:` modules and bare Node built-ins are reported on the specifier
  Given the source below
  When the rule runs
  Then it reports `nonMcwaImport` at 1:26 covering "'node:fs/promises'" with data source `node:fs/promises`
  And it reports `nonMcwaImport` at 2:16 covering "'fs'" with data source `fs`
  And it reports `nonMcwaImport` at 3:36 covering "'timers/promises'" with data source `timers/promises`
```
```ts
import { readFile } from 'node:fs/promises';
import fs from 'fs';
import { setTimeout as wait } from 'timers/promises';
export const all = [readFile, fs, wait];
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: re-exports and dynamic imports of Node modules are reported
  Given the source below
  When the rule runs
  Then it reports `nonMcwaImport` at 1:22 covering "'node:path'"
  And it reports `nonMcwaImport` at 2:36 covering "'os'"
```
```ts
export { join } from 'node:path';
export const loadOs = () => import('os');
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: valid, language built-ins and Minimum Common Web API globals
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
export const controller = new AbortController();
export const timer = setTimeout(() => {}, 1);
queueMicrotask(() => {});
export const copy = structuredClone({ a: 1 });
export const bytes = new TextEncoder().encode('a');
export const id = crypto.randomUUID();
export const now = performance.now();
export const when = Date.now();
export const total = Promise.all([Promise.resolve(Math.max(1, 2))]);
export const dispose = Symbol.asyncDispose;
export const same = globalThis === globalThis;
export const url = new URL('https://example.test');
console.log(JSON.stringify(new Map([[1, 2]])));
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: valid, a local binding shadows a non-MCWA name
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
let process = 1;
process++;
export const value = process;
export function make(Buffer: number): number {
  return Buffer + 1;
}
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: valid, property keys and member names are not references
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
declare const holder: { process: number; Buffer: number };
export const a = { process: 1, global: 2 };
export const b = holder.process + holder.Buffer;
export class Box {
  window = 1;
  require(): number {
    return this.window;
  }
}
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: valid, type-only imports and type positions are ignored
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import type { EventEmitter } from 'node:events';
import { type Stats } from 'node:fs';
export type Handle = NodeJS.Timeout;
export type Proc = typeof process;
export type Emitter = EventEmitter;
export type Info = Stats;
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: a `typeof` probe is allowed, the use after it is reported
  Given the source below
  When the rule runs
  Then it reports `nonMcwaGlobal` at 2:53 covering "process.env"
  And it does not report the `typeof process` operands
```
```ts
export const hasProcess = typeof process !== 'undefined';
export const env = typeof process !== 'undefined' ? process.env : {};
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: valid, a package that only starts like a built-in name is not a Node module
  Given the source below
  When the rule runs
  Then it reports nothing
```
```ts
import { pathToRegexp } from 'path-to-regexp';
import extra from 'fs-extra';
export const all2 = [pathToRegexp, extra];
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: the option `allow` adds a global to the allow-list
  Given the option `allow: ['Buffer']`
  And the source below
  When the rule runs
  Then it reports `nonMcwaGlobal` at 2:1 covering "setImmediate"
  And it does not report `Buffer`
```
```ts
export const bytes2 = Buffer.alloc(1);
setImmediate(() => {});
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: without the option the same `Buffer` use is reported
  Given no options
  And the source below
  When the rule runs
  Then it reports `nonMcwaGlobal` at 1:23 covering "Buffer"
```
```ts
export const bytes3 = Buffer.from('a');
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36
Scenario: invalid options are configuration errors
  Given the option objects `{ allow: 'Buffer' }`, `{ allow: [1] }` and `{ unknown: [] }`
  When the options are checked against the rule schema
  Then each of them is rejected
  And `{}` and `{ allow: ['Buffer'] }` are accepted
```
```ts
export const optionExamples = [{}, { allow: ['Buffer'] }];
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @⚑LB-14
Scenario: the allow-list data file carries its edition stamp and the names the contract promises
  Given the module `src/rules/core-mcwa-only/mcwa-globals.ts`
  When its exports are read
  Then `MCWA_EDITION` is a non-empty string that names ECMA-429 and its edition
  And `MCWA_GLOBALS` contains `AbortController`, `AbortSignal`, `setTimeout`, `queueMicrotask`, `structuredClone`, `TextEncoder`, `crypto`, `performance`, `fetch`, `ReadableStream`, `Promise` and `globalThis`
  And `MCWA_GLOBALS` contains none of `process`, `Buffer`, `setImmediate`, `require`, `__dirname`, `__filename`, `global`, `window`, `document`
```

```gherkin
@rule:core-mcwa-only @phase3 @catalogue:54 @fix:none @C-03 @DL-36 @PC-111
Scenario: same diagnostics in every host
  Given a source that differs from the earlier scenarios
  When the rule runs in oxlint, ESLint 10 and rslint
  Then every host reports `nonMcwaImport` at 1:22 covering "'node:os'" with the same message text
  And every host reports `nonMcwaGlobal` at 2:29 covering "process" with the same message text
  And positions are identical in all hosts
```
```ts
import { cpus } from 'node:os';
export const cores = [cpus, process.arch];
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { coreMcwaOnlyRule } from '../../src/rules/core-mcwa-only.ts';
import { MCWA_EDITION, MCWA_GLOBALS } from '../../src/rules/core-mcwa-only/mcwa-globals.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'core-mcwa-only';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[core-mcwa-only] valid, language built-ins and Minimum Common Web API globals',
    code: lines(
      'export const controller = new AbortController();',
      'export const timer = setTimeout(() => {}, 1);',
      'queueMicrotask(() => {});',
      'export const copy = structuredClone({ a: 1 });',
      "export const bytes = new TextEncoder().encode('a');",
      'export const id = crypto.randomUUID();',
      'export const now = performance.now();',
      'export const when = Date.now();',
      'export const total = Promise.all([Promise.resolve(Math.max(1, 2))]);',
      'export const dispose = Symbol.asyncDispose;',
      'export const same = globalThis === globalThis;',
      "export const url = new URL('https://example.test');",
      'console.log(JSON.stringify(new Map([[1, 2]])));',
    ),
  },
  {
    name: '[core-mcwa-only] valid, a local binding shadows a non-MCWA name',
    code: lines(
      'let process = 1;',
      'process++;',
      'export const value = process;',
      'export function make(Buffer: number): number {',
      '  return Buffer + 1;',
      '}',
    ),
  },
  {
    name: '[core-mcwa-only] valid, property keys and member names are not references',
    code: lines(
      'declare const holder: { process: number; Buffer: number };',
      'export const a = { process: 1, global: 2 };',
      'export const b = holder.process + holder.Buffer;',
      'export class Box {',
      '  window = 1;',
      '  require(): number {',
      '    return this.window;',
      '  }',
      '}',
    ),
  },
  {
    name: '[core-mcwa-only] valid, type-only imports and type positions are ignored',
    code: lines(
      "import type { EventEmitter } from 'node:events';",
      "import { type Stats } from 'node:fs';",
      'export type Handle = NodeJS.Timeout;',
      'export type Proc = typeof process;',
      'export type Emitter = EventEmitter;',
      'export type Info = Stats;',
    ),
  },
  {
    name: '[core-mcwa-only] valid, a package that only starts like a built-in name is not a Node module',
    code: lines(
      "import { pathToRegexp } from 'path-to-regexp';",
      "import extra from 'fs-extra';",
      'export const all2 = [pathToRegexp, extra];',
    ),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    '`process` is reported as a non-MCWA global',
    lines("export const home = process.env['HOME'];"),
    [at('nonMcwaGlobal', 1, 21, 'process', { name: 'process' })],
    null,
    {},
  ),
  invalid1(
    'several Node and browser globals are each reported on their own reference',
    lines(
      'setImmediate(() => {});',
      'export const bytes = Buffer.alloc(1);',
      "export const lib = require('x');",
      'export const dir = __dirname;',
      'export const root = global;',
      'export const view = window;',
    ),
    [
      at('nonMcwaGlobal', 1, 1, 'setImmediate', { name: 'setImmediate' }),
      at('nonMcwaGlobal', 2, 22, 'Buffer', { name: 'Buffer' }),
      at('nonMcwaGlobal', 3, 20, 'require', { name: 'require' }),
      at('nonMcwaGlobal', 4, 20, '__dirname', { name: '__dirname' }),
      at('nonMcwaGlobal', 5, 21, 'global', { name: 'global' }),
      at('nonMcwaGlobal', 6, 21, 'window', { name: 'window' }),
    ],
    null,
    {},
  ),
  invalid1(
    'a second reference of the same global is reported again',
    lines('export const a = process.pid;', 'export const b = process.platform;'),
    [
      at('nonMcwaGlobal', 1, 18, 'process', { name: 'process' }),
      at('nonMcwaGlobal', 2, 18, 'process', { name: 'process' }),
    ],
    null,
    {},
  ),
  invalid1(
    'imports of `node:` modules and bare Node built-ins are reported on the specifier',
    lines(
      "import { readFile } from 'node:fs/promises';",
      "import fs from 'fs';",
      "import { setTimeout as wait } from 'timers/promises';",
      'export const all = [readFile, fs, wait];',
    ),
    [
      at('nonMcwaImport', 1, 26, "'node:fs/promises'", { source: 'node:fs/promises' }),
      at('nonMcwaImport', 2, 16, "'fs'", { source: 'fs' }),
      at('nonMcwaImport', 3, 36, "'timers/promises'", { source: 'timers/promises' }),
    ],
    null,
    {},
  ),
  invalid1(
    're-exports and dynamic imports of Node modules are reported',
    lines("export { join } from 'node:path';", "export const loadOs = () => import('os');"),
    [
      at('nonMcwaImport', 1, 22, "'node:path'", { source: 'node:path' }),
      at('nonMcwaImport', 2, 36, "'os'", { source: 'os' }),
    ],
    null,
    {},
  ),
  invalid1(
    'a `typeof` probe is allowed, the use after it is reported',
    lines(
      "export const hasProcess = typeof process !== 'undefined';",
      "export const env = typeof process !== 'undefined' ? process.env : {};",
    ),
    [at('nonMcwaGlobal', 2, 53, 'process.env', { name: 'process' })],
    null,
    {},
  ),
  invalid1(
    'the option `allow` adds a global to the allow-list',
    lines('export const bytes2 = Buffer.alloc(1);', 'setImmediate(() => {});'),
    [at('nonMcwaGlobal', 2, 1, 'setImmediate', { name: 'setImmediate' })],
    null,
    { options: [{ allow: ['Buffer'] }] },
  ),
  invalid1(
    'without the option the same `Buffer` use is reported',
    lines("export const bytes3 = Buffer.from('a');"),
    [at('nonMcwaGlobal', 1, 23, 'Buffer', { name: 'Buffer' })],
    null,
    {},
  ),
  invalid1(
    'same diagnostics in every host',
    lines("import { cpus } from 'node:os';", 'export const cores = [cpus, process.arch];'),
    [
      at('nonMcwaImport', 1, 22, "'node:os'", { source: 'node:os' }),
      at('nonMcwaGlobal', 2, 29, 'process', { name: 'process' }),
    ],
    null,
    {},
  ),
];

runRuleCases(NAME, coreMcwaOnlyRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('core-mcwa-only options', () => {
  it('[core-mcwa-only] invalid options are configuration errors', () => {
    for (const accepted of [{}, { allow: ['Buffer'] }]) {
      expect(acceptsOptions(NAME, coreMcwaOnlyRule, [accepted])).toBe(true);
    }
    for (const rejected of [{ allow: 'Buffer' }, { allow: [1] }, { unknown: [] }] as unknown[]) {
      expect(acceptsOptions(NAME, coreMcwaOnlyRule, [rejected])).toBe(false);
    }
  });
});

describe('core-mcwa-only allow-list data', () => {
  it('[core-mcwa-only] the allow-list data file carries its edition stamp and the names the contract promises', () => {
    expect(MCWA_EDITION).toMatch(/ECMA-429/);
    expect(MCWA_EDITION).toMatch(/edition/i);
    for (const name of [
      'AbortController',
      'AbortSignal',
      'setTimeout',
      'queueMicrotask',
      'structuredClone',
      'TextEncoder',
      'crypto',
      'performance',
      'fetch',
      'ReadableStream',
      'Promise',
      'globalThis',
    ]) {
      expect(MCWA_GLOBALS).toContain(name);
    }
    for (const name of [
      'process',
      'Buffer',
      'setImmediate',
      'require',
      '__dirname',
      '__filename',
      'global',
      'window',
      'document',
    ]) {
      expect(MCWA_GLOBALS).not.toContain(name);
    }
  });
});
