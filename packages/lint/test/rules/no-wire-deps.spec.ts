import { noWireDepsRule } from '../../src/rules/no-wire-deps.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const WIRE = "import { wire } from '@better-effect/wire';";
const WIRED = 'const app = wire(map);';
const TYPE = "import type { Wiring } from '@better-effect/wire';";

type WireDepsMessage = 'wireDepsRun' | 'wireDepsUse' | 'wireDepsRead';

function reported(
  name: string,
  messageId: WireDepsMessage,
  before: string,
  after: string,
  head: string = WIRE,
): InvalidCase {
  return {
    name: `[no-wire-deps] ${name}`,
    code: lines(head, before),
    errors: [{ messageId }],
    output: lines(head, after),
  };
}

function silent(name: string, ...rows: readonly string[]): ValidCase {
  return { name: `[no-wire-deps] ${name}`, code: lines(...rows) };
}

runRuleCases(
  'no-wire-deps',
  noWireDepsRule,
  {
    valid: [
      silent('the wiring itself is passed on', WIRE, WIRED, 'await run(app);', 'use(app);'),
      silent('deps of another object is not a wiring', WIRE, 'run(ctx.deps);', 'use(x.deps);'),
      silent(
        'deps of the built dependencies is not a wiring',
        WIRE,
        WIRED,
        'const built = await use(app);',
        'built.deps;',
      ),
      silent(
        'a wire from another package',
        "import { wire } from 'other';",
        WIRED,
        'run(app.deps);',
      ),
      silent('a local function named wire', 'const wire = (value) => value;', WIRED, 'app.deps;'),
      silent('a parameter with no type', WIRE, 'export const read = (app) => app.deps;'),
      silent('an imported value with no type', "import { app } from './app.ts';", 'run(app.deps);'),
      silent('a write to deps', WIRE, WIRED, 'app.deps = 1;', 'wire(map).deps = 1;'),
      silent('a delete of deps', WIRE, WIRED, 'delete app.deps;'),
      silent('deps of a run result is not a wiring', WIRE, WIRED, 'run(app).deps;'),
      silent('a let binding', WIRE, 'let app = wire(map);', 'run(app.deps);'),
      silent(
        'a parameter that shadows the wired constant',
        WIRE,
        WIRED,
        'export const read = (app) => app.deps;',
      ),
    ],
    invalid: [
      reported(
        'deps of a wired constant is removed',
        'wireDepsRun',
        lines(WIRED, 'await run(app.deps);'),
        lines(WIRED, 'await run(app);'),
      ),
      reported(
        'deps of a wire call is removed',
        'wireDepsUse',
        'use(wire(map).deps);',
        'use(wire(map));',
      ),
      reported(
        'an optional read of a wired constant is removed',
        'wireDepsUse',
        lines(WIRED, 'use(app?.deps);'),
        lines(WIRED, 'use(app);'),
      ),
      reported(
        'parentheses around the call stay',
        'wireDepsUse',
        'use((wire(map)).deps);',
        'use((wire(map)));',
      ),
      reported(
        'a wire imported under another name',
        'wireDepsUse',
        'use(wired(map).deps);',
        'use(wired(map));',
        "import { wire as wired } from '@better-effect/wire';",
      ),
      reported(
        'a wire imported from the kit',
        'wireDepsUse',
        'use(wire(map).deps);',
        'use(wire(map));',
        "import { wire } from '@better-effect/kit/wire';",
      ),
      reported(
        'a read that no call receives gets the read message',
        'wireDepsRead',
        lines(WIRED, 'export const built = app.deps;'),
        lines(WIRED, 'export const built = app;'),
      ),
      reported(
        'an argument of another call gets the read message',
        'wireDepsRead',
        lines(WIRED, 'start(app.deps);'),
        lines(WIRED, 'start(app);'),
      ),
      reported(
        'an argument of a member use call gets the use message',
        'wireDepsUse',
        lines(WIRED, 'ctx.use(app.deps);'),
        lines(WIRED, 'ctx.use(app);'),
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-wire-deps (typed)',
  noWireDepsRule,
  {
    valid: [
      silent(
        'typed: a receiver of type any',
        'declare const app: any;',
        'export const d = app.deps;',
      ),
      silent(
        'typed: deps of an op context',
        "import type { OpContext } from '@better-effect/core';",
        'export const read = (context: OpContext<string>) => context.deps;',
      ),
      silent(
        'typed: a local interface that is only named Wiring',
        'interface Wiring { readonly deps: number }',
        'export const read = (app: Wiring) => app.deps;',
      ),
    ],
    invalid: [
      reported(
        'typed: a parameter of the wiring type',
        'wireDepsRead',
        'export const read = (app: Wiring<string>) => app.deps;',
        'export const read = (app: Wiring<string>) => app;',
        TYPE,
      ),
      reported(
        'typed: an optional read of a wiring that may be absent',
        'wireDepsRead',
        'export const read = (app: Wiring<string> | undefined) => app?.deps;',
        'export const read = (app: Wiring<string> | undefined) => app;',
        TYPE,
      ),
      reported(
        'typed: an imported value of the wiring type',
        'wireDepsRead',
        'export const read = () => shared.deps;',
        'export const read = () => shared;',
        "import { shared } from 'wiring-fixture';",
      ),
    ],
  },
  { hosts: ['eslint'], typed: true },
);
