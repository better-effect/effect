import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-services] [T-1310] an imported class that is still used as a value stays a value import',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: withHeader(
      lines("import { RouterConfig } from './config.ts';", 'export const tag = RouterConfig;'),
    ),
  },
  {
    name: '[migrate-services] [T-1310] type imports, unlisted imports and a file without hints are left alone',
    code: withHeader(
      lines(
        "import type { RouterConfig } from './config.ts';",
        "import { type Secrets } from './secrets.ts';",
        "import { Delivery } from './delivery.ts';",
        'export const live = Delivery.alb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a listed type import and an unlisted value import are not touched',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: withHeader(
      lines(
        "import { type RouterConfig } from './config.ts';",
        "import { Secrets } from './secrets.ts';",
        'export const s = (c: RouterConfig) => Secrets.of(c);',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a declared constant name, a computed member, an unlisted member and a default import are left alone',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery', 'Fallback.alb:Fallback'] }],
    code: withHeader(
      lines(
        "import { Delivery } from './delivery.ts';",
        "import Fallback from './fallback.ts';",
        'const deliveryAlb = mine;',
        'export const a = Delivery.alb;',
        "export const b = Delivery['alb'];",
        'export const c = Delivery.other;',
        'export const d = Fallback.alb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a parameter that hides a listed class keeps its member read',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery } from './delivery.ts';",
        'export const read = (Delivery: Local) => Delivery.alb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] malformed hint entries are ignored',
    options: [
      {
        staticLayerImports: [
          'Delivery',
          'Delivery.alb',
          ':Delivery',
          'Delivery.alb:',
          'alb:Delivery',
        ],
        serviceImports: [''],
      },
    ],
    code: withHeader(
      lines("import { Delivery } from './delivery.ts';", 'export const live = Delivery.alb;'),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1310] a use of a static layer in the class file becomes the factory constant',
    code: withHeader(
      lines(
        "class Delivery extends Context.Service<Delivery, { readonly send: (r: Req) => Out }>()('k') {",
        '  static readonly alb = Layer.sync(this, makeAlb);',
        '}',
        'export const live = Delivery.alb;',
      ),
    ),
    errors: [report('autoServiceFactory'), reportAt('autoStaticLayerUse', 5, 21)],
    output: withHeader(
      lines(
        'interface Delivery { readonly send: (r: Req) => Out }',
        'export const deliveryAlb = {',
        '  delivery: makeAlb,',
        '};',
        'export const live = deliveryAlb;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] every static layer of the class gets its own constant name and every use is rewritten',
    code: withHeader(
      lines(
        "class Discovery extends Context.Service<Discovery, DiscoveryShape>()('k') {",
        '  static readonly layer = Layer.sync(this, makeDiscovery);',
        '  static readonly fake = Layer.succeed(this, stub);',
        '}',
        'export const prod = [Discovery.layer];',
        'export const test = [Discovery.fake, Discovery.layer];',
      ),
    ),
    errors: [
      report('autoServiceFactory'),
      reportAt('autoStaticLayerUse', 6, 22),
      reportAt('autoStaticLayerUse', 7, 22),
      reportAt('autoStaticLayerUse', 7, 38),
    ],
    output: withHeader(
      lines(
        'type Discovery = DiscoveryShape;',
        'export const discoveryLayer = {',
        '  discovery: makeDiscovery,',
        '};',
        'export const discoveryFake = {',
        '  discovery: () => stub,',
        '};',
        'export const prod = [discoveryLayer];',
        'export const test = [discoveryFake, discoveryLayer];',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] an imported static layer becomes the constant, the import gets it and the class import becomes a type',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery, makeRequest } from './delivery.ts';",
        'export const live = Delivery.alb;',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery, makeRequest, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] a renamed import is read through its alias and keeps the alias in the type specifier',
    options: [{ staticLayerImports: ['Post.alb:Delivery'], serviceImports: ['Post'] }],
    code: withHeader(
      lines("import { Delivery as Post } from './delivery.ts';", 'export const live = Post.alb;'),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery as Post, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] two classes of one import are both handled in one edit of the declaration',
    options: [
      {
        staticLayerImports: ['Delivery.alb:Delivery', 'Discovery.layer:Discovery'],
        serviceImports: ['Delivery', 'Discovery'],
      },
    ],
    code: withHeader(
      lines(
        "import { Delivery, Discovery } from './services.ts';",
        'export const live = [Delivery.alb, Discovery.layer];',
      ),
    ),
    errors: [
      reportAt('autoServiceImport', 2, 1),
      reportAt('autoStaticLayerUse', 3, 22),
      reportAt('autoStaticLayerUse', 3, 36),
    ],
    output: withHeader(
      lines(
        "import { type Delivery, type Discovery, deliveryAlb, discoveryLayer } from './services.ts';",
        'export const live = [deliveryAlb, discoveryLayer];',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] the constant is already imported, so only the use and the type specifier change',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = Delivery.alb;',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] a class that is still read as a value keeps its value import and only gains the constant',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines(
        "import { Delivery } from './delivery.ts';",
        'export const live = Delivery.alb;',
        'export const tag = Delivery.tag;',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
        'export const tag = Delivery.tag;',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] an earlier pass already wrote the type specifier, the use is still rewritten and the constant added',
    options: [{ staticLayerImports: ['Delivery.alb:Delivery'], serviceImports: ['Delivery'] }],
    code: withHeader(
      lines("import { type Delivery } from './delivery.ts';", 'export const live = Delivery.alb;'),
    ),
    errors: [reportAt('autoServiceImport', 2, 1), reportAt('autoStaticLayerUse', 3, 21)],
    output: withHeader(
      lines(
        "import { type Delivery, deliveryAlb } from './delivery.ts';",
        'export const live = deliveryAlb;',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-services] [T-1310] an imported service class that is only named in types becomes a type import',
    options: [{ serviceImports: ['RouterConfig'] }],
    code: withHeader(
      lines(
        "import { RouterConfig, text } from './config.ts';",
        'export const read = (c: RouterConfig) => text(c);',
      ),
    ),
    errors: [reportAt('autoServiceImport', 2, 1)],
    output: withHeader(
      lines(
        "import { type RouterConfig, text } from './config.ts';",
        'export const read = (c: RouterConfig) => text(c);',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1310] a class that cannot be rewritten keeps its static uses',
    code: withHeader(
      lines(
        "class Clockwork extends Context.Service<Clockwork, ClockShape>()('k') {",
        '  static readonly zero = 0;',
        '}',
        'export const z = Clockwork.zero;',
      ),
    ),
    errors: [report('fallbackServiceMember')],
    output: null,
  },
  {
    name: '[migrate-services] a runPromise that cannot be hoisted is named in its then form too',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export function start(ids: string[]) {',
        '  return rt.runPromise(handler(ids));',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        'export function start(ids: string[]) {',
        "  return run(((effect) => op('sample_L4')(async ({ use }) => use(provide(effect, await use(rt)))))(handler(ids)), {}).then(unwrap);",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] an operand with the name of the site is captured and the op keeps the site name',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export const handler = (e: Ev) => rt.runPromise(sample_L3);',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        "export const handler = (e: Ev) => run(((effect) => op('sample_L3')(async ({ use }) => use(provide(effect, await use(rt)))))(sample_L3), {}).then(unwrap);",
      ),
    ),
  },
  {
    name: '[migrate-services] an operand that uses this keeps the arrow and is named (exceptional)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rt = ManagedRuntime.make(layer);',
        'export const handler = (e: Ev) => rt.runPromise(this.route(e));',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        "const rt = wire(layer, { onBuildFailure: 'keep' });",
        "export const handler = (e: Ev) => run(((effect) => op('sample_L3')(async ({ use }) => use(provide(effect, await use(rt)))))(this.route(e)), {}).then(unwrap);",
      ),
    ),
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-services static member options', () => {
  const NAME = 'migrate-services';
  it('[T-1310] accepts lists of strings for both hint options and an empty list', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [
        { staticLayerImports: ['Delivery.alb:Delivery'] },
      ]),
    ).toBe(true);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ serviceImports: ['Delivery'] }])).toBe(
      true,
    );
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ staticLayerImports: [], serviceImports: [] }]),
    ).toBe(true);
  });
  it('[T-1310] rejects a string, a non-string entry and an unknown key', () => {
    expect(
      acceptsOptions(NAME, migrateServicesRule, [{ staticLayerImports: 'Delivery.alb:Delivery' }]),
    ).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ staticLayerImports: [1] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ serviceImports: 'Delivery' }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ serviceImports: [null] }])).toBe(false);
    expect(acceptsOptions(NAME, migrateServicesRule, [{ services: [] }])).toBe(false);
  });
});
