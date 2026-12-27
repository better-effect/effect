import { describe, expect, it } from '@rstest/core';
import { parseJsonObject } from '../../kernel/test/support/files.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';

function urlOf(relative: string): string {
  return JSON.stringify(new URL(relative, import.meta.url).href);
}

const LOAD_SHIM = `await import(${urlOf('../src/shim.ts')});`;
const LOAD_SHIM_AGAIN = `await import(${urlOf('../../kernel/src/shim.ts?again')});`;
const LOAD_CORE = `const core = await import(${urlOf('../src/index.ts')});`;

const DROP_CLASSES = ['delete globalThis.AbortController;', 'delete globalThis.AbortSignal;'];
const DROP_ANY = 'delete AbortSignal.any;';
const DROP_THROW = 'delete AbortSignal.prototype.throwIfAborted;';

const TOLD = 'const told = (error) => ({ name: error?.name, message: error?.message });';
const MEMBERS = [
  'const members = () => [',
  '  globalThis.AbortController,',
  '  globalThis.AbortSignal,',
  '  globalThis.AbortSignal?.abort,',
  '  globalThis.AbortSignal?.any,',
  '  globalThis.AbortSignal?.timeout,',
  '  globalThis.AbortSignal?.prototype.throwIfAborted,',
  '];',
];
const THROWN_BY = [
  'const thrownBy = (act) => {',
  '  try {',
  '    act();',
  "    return 'nothing';",
  '  } catch (error) {',
  '    return error?.name ?? error;',
  '  }',
  '};',
];
const IMPORT_CORE_AND_TELL = [
  TOLD,
  'let out;',
  'try {',
  `  ${LOAD_CORE}`,
  '  out = { loaded: true };',
  '} catch (error) {',
  '  out = { isTypeError: error instanceof TypeError, ...told(error) };',
  '}',
];

function child(lines: readonly string[]) {
  const script = [...lines, 'process.stdout.write(JSON.stringify(out));'].join('\n');
  const result = runNode([
    '--conditions=@better-effect/source',
    '--input-type=module',
    '-e',
    script,
  ]);
  return {
    stderr: result.stderr,
    output: result.stdout === '' ? {} : parseJsonObject(result.stdout),
  };
}

function printed(output: Readonly<Record<string, unknown>>) {
  return { stderr: '', output };
}

function missing(neededBy: string, feature: string): string {
  return `${neededBy} needs ${feature}, which this platform does not have. Fix: add import '@better-effect/core/shim' as the first import of the entry file`;
}

const SIX_TIMES_TRUE = [true, true, true, true, true, true];
const SIX_FUNCTIONS = ['function', 'function', 'function', 'function', 'function', 'function'];
const HIDDEN = { writable: true, enumerable: false, configurable: true };

describe('core/shim', () => {
  it('[SHIM-01] a host without the two classes gets both, with every member core needs', () => {
    const seen = child([
      ...DROP_CLASSES,
      LOAD_SHIM,
      ...MEMBERS,
      ...THROWN_BY,
      'const flags = (owner, name) => {',
      '  const { value, ...rest } = Object.getOwnPropertyDescriptor(owner, name) ?? {};',
      '  return rest;',
      '};',
      'const out = { types: members().map((member) => typeof member) };',
      "if (out.types.every((type) => type === 'function')) {",
      '  out.flags = [',
      "    flags(globalThis, 'AbortController'),",
      "    flags(globalThis, 'AbortSignal'),",
      "    flags(AbortSignal, 'abort'),",
      "    flags(AbortSignal, 'any'),",
      "    flags(AbortSignal, 'timeout'),",
      "    flags(AbortSignal.prototype, 'throwIfAborted'),",
      '  ];',
      '  out.pair = new AbortController().signal instanceof AbortSignal;',
      "  const given = AbortSignal.abort('why');",
      '  out.given = [given.aborted, given.reason, thrownBy(() => given.throwIfAborted())];',
      '  const plain = AbortSignal.abort().reason;',
      '  out.plain = [plain instanceof DOMException, plain.name];',
      '  out.nothing = AbortSignal.abort(null).reason;',
      '  out.live = thrownBy(() => new AbortController().signal.throwIfAborted());',
      '  out.bare = thrownBy(() => new AbortSignal());',
      '}',
    ]);
    expect(seen).toStrictEqual(
      printed({
        types: SIX_FUNCTIONS,
        flags: [HIDDEN, HIDDEN, HIDDEN, HIDDEN, HIDDEN, HIDDEN],
        pair: true,
        given: [true, 'why', 'why'],
        plain: [true, 'AbortError'],
        nothing: null,
        live: 'nothing',
        bare: 'TypeError',
      }),
    );
  });

  it('[SHIM-02] a host that lacks only `AbortSignal.any` keeps its classes and gets `any`', () => {
    const absent = child([
      ...MEMBERS,
      ...THROWN_BY,
      DROP_ANY,
      'const before = members();',
      LOAD_SHIM,
      'const after = members();',
      'const out = { kept: [0, 1, 2, 4, 5].map((at) => after[at] === before[at]) };',
      "if (typeof AbortSignal.any === 'function') {",
      '  const first = new AbortController();',
      '  const second = new AbortController();',
      '  const joined = AbortSignal.any([first.signal, second.signal]);',
      '  out.live = joined.aborted;',
      "  second.abort('second');",
      "  first.abort('first');",
      '  out.joined = [joined.aborted, joined.reason];',
      '  const late = AbortSignal.any([',
      '    new AbortController().signal,',
      "    AbortSignal.abort('early'),",
      "    AbortSignal.abort('later'),",
      '  ]);',
      '  out.late = [late.aborted, late.reason];',
      '  out.invalid = [',
      '    thrownBy(() => AbortSignal.any(5)),',
      '    thrownBy(() => AbortSignal.any([null])),',
      '  ];',
      '}',
    ]);
    const notCallable = child([
      "Object.defineProperty(AbortSignal, 'any', { value: 'no' });",
      LOAD_SHIM,
      'const out = { any: typeof AbortSignal.any };',
    ]);
    const failingGetter = child([
      TOLD,
      "Object.defineProperty(AbortSignal, 'any', {",
      '  get() {',
      "    throw new Error('host getter');",
      '  },',
      '});',
      'let out = { loaded: true };',
      'try {',
      `  ${LOAD_SHIM}`,
      '} catch (error) {',
      '  out = told(error);',
      '}',
    ]);
    expect([absent, notCallable, failingGetter]).toStrictEqual([
      printed({
        kept: [true, true, true, true, true],
        live: false,
        joined: [true, 'second'],
        late: [true, 'early'],
        invalid: ['TypeError', 'TypeError'],
      }),
      printed({ any: 'function' }),
      printed({ name: 'Error', message: 'host getter' }),
    ]);
  });

  it('[SHIM-03] [regression] a host that has every member keeps each one', () => {
    const seen = child([
      ...MEMBERS,
      'const before = members();',
      LOAD_SHIM,
      'const out = {',
      '  types: before.map((member) => typeof member),',
      '  kept: members().map((member, at) => member === before[at]),',
      '};',
    ]);
    expect(seen).toStrictEqual(printed({ types: SIX_FUNCTIONS, kept: SIX_TIMES_TRUE }));
  });

  it('[SHIM-04] core without the shim names the missing class and the shim', () => {
    const seen = child([...DROP_CLASSES, ...IMPORT_CORE_AND_TELL]);
    expect(seen).toStrictEqual(
      printed({
        isTypeError: true,
        name: 'TypeError',
        message: missing('@better-effect/core', 'AbortController'),
      }),
    );
  });

  it('[SHIM-05] `scope` without `AbortSignal.any` names the member and the shim', () => {
    const seen = child([
      TOLD,
      DROP_ANY,
      LOAD_CORE,
      'const result = await core.run(core.scope(async () => 1));',
      'const out = { kind: result.kind, ...told(result.defect) };',
    ]);
    expect(seen).toStrictEqual(
      printed({ kind: 'defect', name: 'TypeError', message: missing('scope', 'AbortSignal.any') }),
    );
  });

  it('[SHIM-06] a scope on the shim aborts a sleeping child when its body returns', () => {
    const seen = child([
      TOLD,
      ...DROP_CLASSES,
      LOAD_SHIM,
      LOAD_CORE,
      "const sleeper = core.op('sleeper')(async ({ sleep }) => {",
      '  await sleep(60000);',
      '  return 2;',
      '});',
      'let task;',
      'const result = await core.run(',
      '  core.scope(async (s) => {',
      '    task = s.spawn(sleeper);',
      '    return 1;',
      '  }),',
      ');',
      'const ended = await task.done;',
      'const out = { result, child: { kind: ended.kind, ...told(ended.reason) } };',
    ]);
    expect(seen).toStrictEqual(
      printed({
        result: { kind: 'ok', value: 1 },
        child: { kind: 'aborted', name: 'AbortError', message: 'the scope body has returned' },
      }),
    );
  });

  it('[SHIM-07] a timeout signal of the shim aborts with a `TimeoutError`', () => {
    const seen = child([
      ...DROP_CLASSES,
      LOAD_SHIM,
      'const order = [];',
      'const long = AbortSignal.timeout(200);',
      'const short = AbortSignal.timeout(1);',
      'const before = [long.aborted, short.aborted];',
      'const ended = (signal, label) =>',
      '  new Promise((resolve) => {',
      "    signal.addEventListener('abort', () => {",
      '      order.push(label);',
      '      resolve();',
      '    });',
      '  });',
      "await Promise.all([ended(long, 'long'), ended(short, 'short')]);",
      'const out = {',
      '  before,',
      '  order,',
      '  aborted: short.aborted,',
      '  isDOMException: short.reason instanceof DOMException,',
      '  name: short.reason.name,',
      '};',
    ]);
    expect(seen).toStrictEqual(
      printed({
        before: [false, false],
        order: ['short', 'long'],
        aborted: true,
        isDOMException: true,
        name: 'TimeoutError',
      }),
    );
  });

  it('[SHIM-08] a throwing listener does not stop the next one, and its error is uncaught', () => {
    const seen = child([
      ...DROP_CLASSES,
      LOAD_SHIM,
      'const calls = [];',
      'const errors = [];',
      "process.on('uncaughtException', (error) => errors.push(error));",
      'const controller = new AbortController();',
      "controller.signal.onabort = () => calls.push('onabort');",
      "controller.signal.addEventListener('abort', () => {",
      "  calls.push('first');",
      "  throw new Error('boom');",
      '});',
      "controller.signal.addEventListener('abort', {});",
      "controller.signal.addEventListener('abort', {",
      '  handleEvent(event) {',
      '    calls.push([event.type, event.target === controller.signal]);',
      '  },',
      '});',
      'controller.abort();',
      'const during = errors.length;',
      'await new Promise((resolve) => setImmediate(resolve));',
      'const out = {',
      '  calls,',
      '  during,',
      '  errors: errors.map((error) => error.name),',
      '  message: errors[0]?.message,',
      '};',
    ]);
    expect(seen).toStrictEqual(
      printed({
        calls: ['first', ['abort', true], 'onabort'],
        during: 0,
        errors: ['Error', 'TypeError'],
        message: 'boom',
      }),
    );
  });

  it('[SHIM-09] a listener runs once, and not after its removal or the abort of its signal', () => {
    const seen = child([
      ...DROP_CLASSES,
      LOAD_SHIM,
      'const calls = [];',
      'const say = (label) => () => calls.push(label);',
      'const controller = new AbortController();',
      'const { signal } = controller;',
      'const owner = new AbortController();',
      'const gone = new AbortController();',
      'gone.abort();',
      "const kept = say('kept');",
      "const removed = say('removed');",
      "const skipped = say('skipped');",
      'const filled = {};',
      "signal.addEventListener('abort', kept);",
      "signal.addEventListener('abort', kept);",
      "signal.addEventListener('abort', removed);",
      "signal.removeEventListener('abort', removed);",
      "signal.removeEventListener('change', kept);",
      "signal.addEventListener('abort', say('owned'), { signal: owner.signal });",
      'owner.abort();',
      "signal.addEventListener('abort', say('dead'), { signal: gone.signal });",
      "signal.addEventListener('change', say('change'));",
      "signal.addEventListener('abort', null);",
      "signal.addEventListener('abort', undefined);",
      "signal.addEventListener('abort', say('boolean'), true);",
      "signal.addEventListener('abort', say('null'), null);",
      "signal.addEventListener('abort', filled);",
      "filled.handleEvent = say('filled');",
      "signal.addEventListener('abort', () => {",
      "  calls.push('remover');",
      "  signal.removeEventListener('abort', skipped);",
      '});',
      "signal.addEventListener('abort', skipped);",
      "controller.abort('first');",
      "controller.abort('second');",
      "signal.addEventListener('abort', say('late'));",
      "controller.abort('third');",
      'const out = { calls, aborted: signal.aborted, reason: signal.reason };',
    ]);
    expect(seen).toStrictEqual(
      printed({
        calls: ['kept', 'boolean', 'null', 'filled', 'remover'],
        aborted: true,
        reason: 'first',
      }),
    );
  });

  it('[SHIM-10] a host without `DOMException` gets an `Error` named `AbortError`', () => {
    const seen = child([
      ...DROP_CLASSES,
      'delete globalThis.DOMException;',
      LOAD_SHIM,
      'const controller = new AbortController();',
      'controller.abort(undefined);',
      'const late = AbortSignal.timeout(1);',
      "await new Promise((resolve) => late.addEventListener('abort', resolve));",
      'const reasons = [controller.signal.reason, AbortSignal.abort().reason, late.reason];',
      'const out = {',
      '  errors: reasons.map((reason) => reason instanceof TypeError),',
      '  names: reasons.map((reason) => reason.name),',
      '};',
    ]);
    expect(seen).toStrictEqual(
      printed({ errors: [true, true, true], names: ['AbortError', 'AbortError', 'TimeoutError'] }),
    );
  });

  it('[SHIM-11] a second load of the shim changes nothing', () => {
    const seen = child([
      ...DROP_CLASSES,
      ...MEMBERS,
      LOAD_SHIM,
      'const before = members();',
      LOAD_SHIM_AGAIN,
      'const out = {',
      '  types: before.map((member) => typeof member),',
      '  kept: members().map((member, at) => member === before[at]),',
      '};',
    ]);
    expect(seen).toStrictEqual(printed({ types: SIX_FUNCTIONS, kept: SIX_TIMES_TRUE }));
  });

  it('[SHIM-12] `waitUntil` without `AbortSignal.any` names the member and the shim', () => {
    const seen = child([
      TOLD,
      DROP_ANY,
      LOAD_CORE,
      "const later = core.op('later')(async () => 2);",
      "const parent = core.op('parent')(async ({ waitUntil }) => {",
      '  waitUntil(later);',
      '  return 1;',
      '});',
      'const ctx = { signal: new AbortController().signal };',
      'const result = await core.run(parent, {}, ctx);',
      'const out = { kind: result.kind, ...told(result.defect) };',
    ]);
    expect(seen).toStrictEqual(
      printed({
        kind: 'defect',
        name: 'TypeError',
        message: missing('waitUntil', 'AbortSignal.any'),
      }),
    );
  });

  it('[SHIM-13] core names `throwIfAborted` when it is missing, and the shim adds it', () => {
    const without = child([DROP_THROW, ...IMPORT_CORE_AND_TELL]);
    const shimmed = child([
      ...MEMBERS,
      ...THROWN_BY,
      DROP_THROW,
      'const before = members();',
      LOAD_SHIM,
      LOAD_CORE,
      'const after = members();',
      'const controller = new AbortController();',
      'const out = { kept: [0, 1, 2, 3, 4].map((at) => after[at] === before[at]) };',
      'out.live = thrownBy(() => controller.signal.throwIfAborted());',
      "controller.abort('why');",
      'out.after = thrownBy(() => controller.signal.throwIfAborted());',
    ]);
    expect([without, shimmed]).toStrictEqual([
      printed({
        isTypeError: true,
        name: 'TypeError',
        message: missing('@better-effect/core', 'AbortSignal.prototype.throwIfAborted'),
      }),
      printed({ kept: [true, true, true, true, true], live: 'nothing', after: 'why' }),
    ]);
  });

  it('[SHIM-14] a host that lacks only the global `AbortSignal` gets the class of its own signals', () => {
    const seen = child([
      'const Controller = AbortController;',
      'const Signal = AbortSignal;',
      'delete globalThis.AbortSignal;',
      LOAD_SHIM,
      'const out = {',
      '  controllerKept: AbortController === Controller,',
      '  signalRestored: globalThis.AbortSignal === Signal,',
      '};',
    ]);
    expect(seen).toStrictEqual(printed({ controllerKept: true, signalRestored: true }));
  });

  it('[SHIM-15] a host that lacks only `AbortController` gets both classes as a pair', () => {
    const seen = child([
      'const Signal = AbortSignal;',
      'delete globalThis.AbortController;',
      LOAD_SHIM,
      ...MEMBERS,
      'const out = {',
      '  types: members().map((member) => typeof member),',
      '  replaced: AbortSignal !== Signal,',
      '};',
      "if (typeof globalThis.AbortController === 'function') {",
      '  const controller = new AbortController();',
      '  const joined = AbortSignal.any([controller.signal]);',
      "  controller.abort('why');",
      '  out.pair = controller.signal instanceof AbortSignal;',
      '  out.joined = [joined.aborted, joined.reason];',
      '}',
    ]);
    expect(seen).toStrictEqual(
      printed({ types: SIX_FUNCTIONS, replaced: true, pair: true, joined: [true, 'why'] }),
    );
  });
});
