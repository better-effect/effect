import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { lines, missing } from '../support/forward-signal.ts';

const valid: ValidCase[] = [
  {
    name: '[forward-signal] valid, the signal is already passed',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const a = (url: string) => io(({ signal }) => fetch(url, { signal }));',
      'export const b = (url: string) => io(({ signal }) => fetch(url, { signal: signal }));',
      "export const c = (url: string) => io(({ signal }) => fetch(url, { method: 'GET', signal }));",
    ),
  },
  {
    name: '[forward-signal] valid, an options argument that is an identifier or has a spread cannot be judged',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'declare const init: RequestInit;',
      'export const a = (url: string) => io(({ signal }) => fetch(url, init));',
      "export const b = (url: string) => io(({ signal }) => fetch(url, { ...init, method: 'GET' }));",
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
      'export const get = (url: string) => io(({ signal }) => download(url));',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[forward-signal] `fetch(url)` in an airlock callback gets `{ signal }`',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io(({ signal }) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        57,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io(({ signal }) => fetch(url, { signal }));',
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
      "export const post = (url: string) => io(({ signal }) => fetch(url, { method: 'POST' }));",
    ),
    errors: [
      missing(
        3,
        57,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "export const post = (url: string) => io(({ signal }) => fetch(url, { method: 'POST', signal }));",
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
      'export const post = (url: string) => io(({ signal }) =>',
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
          'export const post = (url: string) => io(({ signal }) =>',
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
      'export const call = (cmd: object) => io(({ signal: sig }) => client.send(cmd));',
    ),
    errors: [
      missing(
        4,
        62,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'declare const client: { send(cmd: object, options?: { abortSignal?: AbortSignal }): Promise<unknown> };',
          'export const call = (cmd: object) => io(({ signal: sig }) => client.send(cmd, { abortSignal: sig }));',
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
      "export const ping = (cb: () => void) => io(({ signal }) => request({ host: 'example.test' }, cb));",
    ),
    errors: [
      missing(
        4,
        60,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "import { request } from 'node:http';",
          "export const ping = (cb: () => void) => io(({ signal }) => request({ host: 'example.test', signal }, cb));",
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
      'export const ping = (url: string, cb: () => void) => io(({ signal }) => http.request(url, cb));',
    ),
    errors: [
      missing(
        4,
        73,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "import http from 'node:http';",
          'export const ping = (url: string, cb: () => void) => io(({ signal }) => http.request(url, { signal }, cb));',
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
      'export const wait = () => io(({ signal }) => setTimeout(100));',
    ),
    errors: [
      missing(
        4,
        46,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          "import { setTimeout } from 'node:timers/promises';",
          'export const wait = () => io(({ signal }) => setTimeout(100, undefined, { signal }));',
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
    name: '[forward-signal] [AS-08] an airlock callback with no parameter gets `({ signal })`',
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
          'export const load = (url: string) => io(({ signal }) => fetch(url, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] [AS-05] an airlock callback that renames the signal in its pattern uses the new name',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io(({ signal: abort }) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        64,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io(({ signal: abort }) => fetch(url, { signal: abort }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] [AS-06] an airlock callback that takes the whole context uses `context.signal`',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io((context) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        54,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io((context) => fetch(url, { signal: context.signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] [AS-07] an airlock callback with an empty pattern gets `signal` added to it',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io(({}) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        49,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io(({ signal }) => fetch(url, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] [AS-07] an airlock callback with another key in its pattern gets `signal` added after it',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io(({ other }) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        56,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io(({ other, signal }) => fetch(url, { signal }));',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[forward-signal] [AS-09] [regression] an airlock callback with a rest parameter gets a report without a suggestion',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io((...args) => fetch(url));',
    ),
    errors: [reportAt('missingSignal', 3, 54)],
    output: null,
  },
  {
    name: '[forward-signal] [AS-09] [regression] an airlock callback with a default parameter gets a report without a suggestion',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io(({ signal } = { signal: AbortSignal.abort() }) => fetch(url));',
    ),
    errors: [reportAt('missingSignal', 3, 91)],
    output: null,
  },
  {
    name: '[forward-signal] [AS-06] an airlock callback parameter named signal is the context, so the signal is read from it',
    code: lines(
      "import { airlock, op } from '@better-effect/core';",
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = (url: string) => io((signal: AbortSignal) => fetch(url));',
    ),
    errors: [
      missing(
        3,
        66,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'export const load = (url: string) => io((signal: AbortSignal) => fetch(url, { signal: signal.signal }));',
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
      'export const q = (sql: string) => io(({ signal }) => queryDb(sql));',
      'export const f = (url: string) => io(({ signal }) => fetch(url));',
    ),
    options: [{ functions: [{ name: 'queryDb', argIndex: 1 }] }],
    errors: [
      missing(
        4,
        54,
        lines(
          "import { airlock, op } from '@better-effect/core';",
          'const io = airlock({ classify: (e: unknown) => e });',
          'declare function queryDb(sql: string, options?: { signal?: AbortSignal }): Promise<unknown>;',
          'export const q = (sql: string) => io(({ signal }) => queryDb(sql, { signal }));',
          'export const f = (url: string) => io(({ signal }) => fetch(url));',
        ),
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
