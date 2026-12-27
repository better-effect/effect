import { expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { lines } from '../support/forward-signal.ts';
import { messagesOf } from '../../src/catalogue.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';

const H = "import { op } from '@better-effect/core';";
const A = [
  "import { airlock } from '@better-effect/core';",
  'const io = airlock({ classify: (e: unknown) => e });',
];
const ID = 'unlinkedControllerSignal';
const CONSUME = 'declare function consume(signal: AbortSignal): void;';
const FETCH_CONTROLLER = '    return fetch(url, { signal: controller.signal });';
const linked = (run: string, name = 'controller'): string =>
  `AbortSignal.any([${run}, ${name}.signal])`;

const opLoad = (head: string, ...body: string[]): string =>
  lines(
    H,
    'export const load = (url: string) =>',
    `  op('load')(${head} => {`,
    '    const controller = new AbortController();',
    ...body,
    '  });',
  );

const loadWith = (head: string, call: string): string =>
  opLoad(head, `    return fetch(url, { signal: ${call} });`);

const loadCode = (head: string): string => opLoad(head, FETCH_CONTROLLER);

const invalidLoad = (name: string, head: string, run: string, signalHead: string): InvalidCase => ({
  name,
  code: loadCode(head),
  errors: [reportAt(ID, 5, 33, { controller: 'controller', run })],
  output: lines(
    H,
    'export const load = (url: string) =>',
    `  op('load')(${signalHead} => {`,
    '    const controller = new AbortController();',
    `    return fetch(url, { signal: ${linked(run)} });`,
    '  });',
  ),
});

const validLoad = (name: string, code: string): ValidCase => ({
  name: `[forward-signal] [regression] ${name}`,
  code,
});

const ctxHead = 'async (ctx)';
const LINKED_TO = 'declare function linkedTo(signal: AbortSignal): AbortController;';
const declaredBy = (keyword: 'let' | 'var', code: string): string =>
  code.replace('const controller', `${keyword} controller`);
const WORKER_BODY = [
  H,
  CONSUME,
  "export const worker = op('consume')(async (ctx) => {",
  '  const controller = new AbortController();',
];

const invalid: InvalidCase[] = [
  invalidLoad(
    '[forward-signal] a controller signal in an op body is linked to the context signal',
    ctxHead,
    'ctx.signal',
    ctxHead,
  ),
  invalidLoad(
    '[forward-signal] a destructured run signal is used as the linked signal',
    'async ({ signal })',
    'signal',
    'async ({ signal })',
  ),
  invalidLoad(
    '[forward-signal] a renamed run signal is used by its new name',
    'async ({ signal: stop })',
    'stop',
    'async ({ signal: stop })',
  ),
  invalidLoad(
    '[forward-signal] an op that destructures other names gets `signal` added',
    'async ({ use })',
    'signal',
    'async ({ use, signal })',
  ),
  invalidLoad(
    '[forward-signal] an op without a parameter gets a `{ signal }` parameter',
    'async ()',
    'signal',
    'async ({ signal })',
  ),
  {
    name: '[forward-signal] a controller signal passed as a plain argument is reported',
    code: lines(...WORKER_BODY, '  consume(controller.signal);', '});'),
    errors: [reportAt(ID, 5, 11, { controller: 'controller', run: 'ctx.signal' })],
    output: lines(...WORKER_BODY, `  consume(${linked('ctx.signal')});`, '});'),
  },
  {
    name: '[forward-signal] a controller signal in an airlock callback is linked to the callback signal',
    code: lines(
      ...A,
      'export const load = (url: string) =>',
      '  io((signal) => {',
      '    const stopper = new AbortController();',
      '    return fetch(url, { signal: stopper.signal });',
      '  });',
    ),
    errors: [reportAt(ID, 6, 33, { controller: 'stopper', run: 'signal' })],
    output: lines(
      ...A,
      'export const load = (url: string) =>',
      '  io((signal) => {',
      '    const stopper = new AbortController();',
      `    return fetch(url, { signal: ${linked('signal', 'stopper')} });`,
      '  });',
    ),
  },
  {
    name: '[forward-signal] a controller declared outside the op is judged the same way',
    code: lines(
      H,
      'const shared = new AbortController();',
      'export const load = (url: string) =>',
      "  op('load')(async (ctx) => fetch(url, { signal: shared.signal }));",
    ),
    errors: [reportAt(ID, 4, 50, { controller: 'shared', run: 'ctx.signal' })],
    output: lines(
      H,
      'const shared = new AbortController();',
      'export const load = (url: string) =>',
      `  op('load')(async (ctx) => fetch(url, { signal: ${linked('ctx.signal', 'shared')} }));`,
    ),
  },
  {
    name: '[forward-signal] a controller signal given to `new` is reported',
    code: opLoad(ctxHead, '    return new Request(url, { signal: controller.signal });'),
    errors: [reportAt(ID, 5, 39, { controller: 'controller', run: 'ctx.signal' })],
    output: opLoad(ctxHead, `    return new Request(url, { signal: ${linked('ctx.signal')} });`),
  },
  {
    name: '[forward-signal] a controller signal in `AbortSignal.any` without the run signal gets the run signal first',
    code: lines(
      H,
      'declare const other: AbortSignal;',
      'export const load = (url: string) =>',
      "  op('load')(async (ctx) => {",
      '    const controller = new AbortController();',
      '    return fetch(url, { signal: AbortSignal.any([controller.signal, other]) });',
      '  });',
    ),
    errors: [reportAt(ID, 6, 50, { controller: 'controller', run: 'ctx.signal' })],
    output: lines(
      H,
      'declare const other: AbortSignal;',
      'export const load = (url: string) =>',
      "  op('load')(async (ctx) => {",
      '    const controller = new AbortController();',
      '    return fetch(url, { signal: AbortSignal.any([ctx.signal, controller.signal, other]) });',
      '  });',
    ),
  },
  {
    name: '[forward-signal] a lone controller signal in `AbortSignal.any` gets the run signal added',
    code: loadWith(ctxHead, 'AbortSignal.any([controller.signal])'),
    errors: [reportAt(ID, 5, 50, { controller: 'controller', run: 'ctx.signal' })],
    output: loadWith(ctxHead, linked('ctx.signal')),
  },
  {
    name: '[forward-signal] two controllers in one op give two reports in source order',
    code: lines(
      ...WORKER_BODY.slice(0, 3),
      '  const first = new AbortController();',
      '  const second = new AbortController();',
      '  consume(first.signal);',
      '  consume(second.signal);',
      '});',
    ),
    errors: [
      reportAt(ID, 6, 11, { controller: 'first', run: 'ctx.signal' }),
      reportAt(ID, 7, 11, { controller: 'second', run: 'ctx.signal' }),
    ],
    output: lines(
      ...WORKER_BODY.slice(0, 3),
      '  const first = new AbortController();',
      '  const second = new AbortController();',
      `  consume(${linked('ctx.signal', 'first')});`,
      `  consume(${linked('ctx.signal', 'second')});`,
      '});',
    ),
  },
  {
    name: '[forward-signal] a controller signal inside a callback nested in the op body is reported',
    code: lines(
      H,
      'export const load = (urls: string[]) =>',
      "  op('load')(async (ctx) => {",
      '    const controller = new AbortController();',
      '    return urls.map((url) => fetch(url, { signal: controller.signal }));',
      '  });',
    ),
    errors: [reportAt(ID, 5, 51, { controller: 'controller', run: 'ctx.signal' })],
    output: lines(
      H,
      'export const load = (urls: string[]) =>',
      "  op('load')(async (ctx) => {",
      '    const controller = new AbortController();',
      `    return urls.map((url) => fetch(url, { signal: ${linked('ctx.signal')} }));`,
      '  });',
    ),
  },
  {
    name: '[forward-signal] a local `signal` that hides the new binding leaves the report without a fix',
    code: lines(
      H,
      'export const load = (url: string) =>',
      "  op('load')(async ({ use }) => {",
      '    const signal = 1;',
      '    const controller = new AbortController();',
      '    return fetch(url, { signal: controller.signal, retries: signal });',
      '  });',
    ),
    errors: [reportAt(ID, 6, 33, { controller: 'controller', run: 'signal' })],
    output: null,
  },
  {
    name: '[forward-signal] [UCS-01] [regression] a `let` controller that is never assigned again is reported',
    code: declaredBy('let', loadCode(ctxHead)),
    errors: [reportAt(ID, 5, 33, { controller: 'controller', run: 'ctx.signal' })],
    output: declaredBy('let', loadWith(ctxHead, linked('ctx.signal'))),
  },
  {
    name: '[forward-signal] [UCS-02] [regression] a `var` controller that is never assigned again is reported',
    code: declaredBy('var', loadCode(ctxHead)),
    errors: [reportAt(ID, 5, 33, { controller: 'controller', run: 'ctx.signal' })],
    output: declaredBy('var', loadWith(ctxHead, linked('ctx.signal'))),
  },
];

const BASE_ARGS = 'async (ctx)';
const valid: ValidCase[] = [
  validLoad(
    'the run signal listed after the controller signal is linked',
    loadWith(BASE_ARGS, linked('ctx.signal')),
  ),
  validLoad(
    'the run signal listed before the controller signal is linked',
    loadWith(BASE_ARGS, 'AbortSignal.any([controller.signal, ctx.signal])'),
  ),
  validLoad(
    'a destructured run signal in the list is linked',
    loadWith('async ({ signal })', linked('signal')),
  ),
  validLoad(
    'an airlock callback signal in the list is linked',
    lines(
      ...A,
      'export const load = (url: string) =>',
      '  io((signal) => {',
      '    const stopper = new AbortController();',
      `    return fetch(url, { signal: ${linked('signal', 'stopper')} });`,
      '  });',
    ),
  ),
  validLoad(
    'code outside an op and an airlock callback is not judged',
    lines(
      'export async function plain(url: string): Promise<Response> {',
      '  const controller = new AbortController();',
      '  return fetch(url, { signal: controller.signal });',
      '}',
    ),
  ),
  validLoad(
    'a controller that is a parameter is not judged',
    lines(
      H,
      'export const load = (controller: AbortController, url: string) =>',
      "  op('load')(async (ctx) => fetch(url, { signal: controller.signal }));",
    ),
  ),
  validLoad(
    'a local class named AbortController hides the global one',
    lines(
      H,
      'class AbortController {',
      '  readonly signal = AbortSignal.abort();',
      '}',
      'export const load = (url: string) =>',
      "  op('load')(async (ctx) => {",
      '    const controller = new AbortController();',
      '    return fetch(url, { signal: controller.signal });',
      '  });',
    ),
  ),
  validLoad(
    'a signal stored in a variable first is not judged',
    opLoad(
      BASE_ARGS,
      '    const stop = controller.signal;',
      '    return fetch(url, { signal: stop });',
    ),
  ),
  validLoad(
    'a controller signal that is not an argument is not judged',
    opLoad(
      BASE_ARGS,
      "    controller.signal.addEventListener('abort', () => undefined);",
      '    return 1;',
    ),
  ),
  validLoad('a computed signal member is not judged', loadWith(BASE_ARGS, "controller['signal']")),
  validLoad(
    'a signal read through a property chain is not judged',
    lines(
      H,
      'declare const state: { controller: AbortController };',
      'export const load = (url: string) =>',
      "  op('load')(async (ctx) => fetch(url, { signal: state.controller.signal }));",
    ),
  ),
  validLoad('the run signal itself is not a controller signal', loadWith(BASE_ARGS, 'ctx.signal')),
  {
    name: '[forward-signal] [UCS-03] a controller that is assigned again in the op body is not judged',
    code: lines(
      LINKED_TO,
      declaredBy(
        'let',
        opLoad(BASE_ARGS, '    controller = linkedTo(ctx.signal);', FETCH_CONTROLLER),
      ),
    ),
  },
  {
    name: '[forward-signal] [UCS-04] a controller that another function assigns again is not judged',
    code: lines(
      H,
      'let shared = new AbortController();',
      'export const relink = (next: AbortController) => {',
      '  shared = next;',
      '};',
      'export const load = (url: string) =>',
      "  op('load')(async (ctx) => fetch(url, { signal: shared.signal }));",
    ),
  },
];

runRuleCases(
  'forward-signal (unlinked controller signal)',
  forwardSignalRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

it('[forward-signal] the rule has the ids missingSignal, addSignal and unlinkedControllerSignal and no others', () => {
  expect(Object.keys(forwardSignalRule.meta?.messages ?? {}).toSorted()).toStrictEqual([
    'addSignal',
    'missingSignal',
    'unlinkedControllerSignal',
  ]);
});

it('[forward-signal] the rule declares code fixes and suggestions', () => {
  expect(forwardSignalRule.meta?.fixable).toBe('code');
  expect(forwardSignalRule.meta?.hasSuggestions).toBe(true);
});

it('[forward-signal] the message for an unlinked controller signal follows DL-456', () => {
  const text = messagesOf('forward-signal')[ID] ?? '';
  expect(text.replaceAll('{{controller}}', 'controller').replaceAll('{{run}}', 'ctx.signal')).toBe(
    '`controller.signal` is not linked to the run signal, so cancelling the op does not stop this work. Fix: Replace `controller.signal` with `AbortSignal.any([ctx.signal, controller.signal])`',
  );
});
