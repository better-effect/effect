import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noFloatingOpRule } from '../../src/rules/no-floating-op.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const PREAMBLE: readonly string[] = [
  "import * as core from '@better-effect/core';",
  "import { airlock, asResult, op, run, settle } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  'declare const ready: boolean;',
  'declare const job: Parameters<typeof run>[0];',
  'declare function done(value: number): void;',
  'declare const replacement: { use: (n: number) => Promise<void> };',
  'declare const fallback: (n: number) => Promise<void>;',
  'declare const pair: unknown[];',
  'declare function save(x: number): Promise<void>;',
  'declare function classify(value: unknown): boolean;',
  'declare const make: () => Op<number, never, never>;',
  'type Builder = (name: string) => (body: (c: { use: (n: number) => Promise<void> }) => Promise<void>) => void;',
  'type Runner = (body: () => Promise<void>) => unknown;',
  'type Wrapped = (name: string) => (body: () => Promise<void>) => unknown;',
  'export const sub = op()(async () => 1);',
];

const source = (...rows: readonly string[]): string => lines(...PREAMBLE, ...rows);

const call = (line: number, column: number): ExpectedReport =>
  reportAt('floatingCall', line, column);
const op = (line: number, column: number): ExpectedReport => reportAt('floatingOp', line, column);
const orphan = (line: number, column: number): ExpectedReport =>
  reportAt('orphanPromise', line, column);

const opReport = (
  line: number,
  column: number,
  suggestions: readonly { readonly messageId: string; readonly output: string }[] = [],
): ExpectedReport => ({ ...reportWithSuggestions('floatingOp', suggestions), line, column });

const SHADOW_SOURCE = source(
  'export const main = op()(async ({ use }) => {',
  '  use(sub);',
  '  const first = op()((use: (n: number) => Promise<void>) => {',
  '    use(1);',
  '  });',
  '  const secondOp = op()((run: (n: number) => Promise<void>) => {',
  '    run(2);',
  '  });',
  '  const third = op()((settle: (n: number) => number) => {',
  '    settle(3);',
  '  });',
  '  const fourth = op()((use: (n: number) => Promise<number>) => {',
  '    use(4).then(done);',
  '  });',
  '  const fifth = op()((core: { run: (n: number) => Promise<void> }) => {',
  '    core.run(5);',
  '  });',
  '  const sixth = op()((op: Builder) => {',
  "    op('w')(async ({ use }) => {",
  '      use(6);',
  '    });',
  '  });',
  '});',
);

const SHADOW_SOURCE_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  await use(sub);',
  '  const first = op()((use: (n: number) => Promise<void>) => {',
  '    use(1);',
  '  });',
  '  const secondOp = op()((run: (n: number) => Promise<void>) => {',
  '    run(2);',
  '  });',
  '  const third = op()((settle: (n: number) => number) => {',
  '    settle(3);',
  '  });',
  '  const fourth = op()((use: (n: number) => Promise<number>) => {',
  '    use(4).then(done);',
  '  });',
  '  const fifth = op()((core: { run: (n: number) => Promise<void> }) => {',
  '    core.run(5);',
  '  });',
  '  const sixth = op()((op: Builder) => {',
  "    op('w')(async ({ use }) => {",
  '      use(6);',
  '    });',
  '  });',
  '});',
);

const BOUND_AND_CTX = source(
  'export const main = op()(async ({ use }) => {',
  '  use(sub);',
  '  settle(sub);',
  '  void asResult(sub);',
  '  run(job, {});',
  "  op('x')(async () => 1);",
  '});',
  "export const other = op('c')(async (ctx) => {",
  '  ctx.use(sub);',
  '  settle(sub);',
  '});',
);

const BOUND_AND_CTX_FIXED = source(
  'export const main = op()(async ({ use }) => {',
  '  await use(sub);',
  '  await use(settle(sub));',
  '  await use(asResult(sub));',
  '  await run(job, {});',
  "  op('x')(async () => 1);",
  '});',
  "export const other = op('c')(async (ctx) => {",
  '  await ctx.use(sub);',
  '  await ctx.use(settle(sub));',
  '});',
);

const DEFAULTED_ACCESS = source(
  "export const main = op('read')(async ({ use = fallback }) => {",
  '  settle(sub);',
  '  ready && settle(sub);',
  '});',
  "export const second = op('step')(async ({ use: step = fallback }) => {",
  '  settle(sub);',
  '});',
);

const DEFAULTED_ACCESS_FIXED = source(
  "export const main = op('read')(async ({ use = fallback }) => {",
  '  await use(settle(sub));',
  '  ready && await use(settle(sub));',
  '});',
  "export const second = op('step')(async ({ use: step = fallback }) => {",
  '  await step(settle(sub));',
  '});',
);

const NO_REAL_OP = source(
  'export function helper(op: Builder) {',
  "  op('w')(async ({ use }) => {",
  '    use(9);',
  '    ready && use(10);',
  '  });',
  '}',
);

const untypedValid: ValidCase[] = [
  {
    name: '[no-floating-op] [FP-01] plain statements through shadowing parameters of an op body are not claimed',
    code: source(
      'export const main = op()((use) => {',
      '  use(1);',
      '});',
      'export const second = op()((run) => {',
      '  run(2);',
      '});',
      'export const third = op()((settle) => {',
      '  settle(3);',
      '});',
      'export const fourth = op()((asResult) => {',
      '  asResult(4);',
      '});',
      "export const fifth = op('m')(async (ctx) => {",
      '  const inner = (ctx: unknown) => {',
      '    ctx.use(6);',
      '  };',
      '  return inner;',
      '});',
    ),
  },
  {
    name: '[no-floating-op] [FP-02] a shadowed builder in an op body is claimed nowhere',
    code: source(
      'export const main = op()((op: Builder) => {',
      "  op('w')(async ({ use }) => {",
      '    use(5);',
      '  });',
      '});',
      'export const second = op()((airlock: Builder) => {',
      "  airlock('x')(async () => {});",
      '});',
    ),
  },
];

const untypedInvalid: InvalidCase[] = [
  {
    name: '[no-floating-op] [FP-03][regression] the bound plain statements are reported and fixed as before',
    code: BOUND_AND_CTX,
    errors: [
      call(18, 3),
      call(19, 3),
      call(20, 3),
      call(21, 3),
      op(22, 3),
      call(25, 3),
      call(26, 3),
    ],
    output: BOUND_AND_CTX_FIXED,
    followUp: true,
  },
  {
    name: '[no-floating-op] [FP-04] a plain settle in a nested callback whose parameter shadows the context access has no fix',
    code: source(
      'export const main = op()(async ({ use }) => {',
      '  const later = async (use: (n: number) => Promise<void>): Promise<void> => {',
      '    settle(sub);',
      '  };',
      '  return later(sub);',
      '});',
      "export const second = op('c')(async (ctx) => {",
      '  const deeper = async (ctx: unknown): Promise<void> => {',
      '    settle(sub);',
      '  };',
      '  return deeper(sub);',
      '});',
    ),
    errors: [call(19, 5), call(25, 5)],
    output: null,
  },
  {
    name: '[no-floating-op] [FP-05] a plain settle after a write to the context or the access has no fix',
    code: source(
      'export const main = op()(async (ctx) => {',
      '  ctx = replacement;',
      '  settle(sub);',
      '});',
      'export const second = op()(async ({ use }) => {',
      '  use = replacement.use;',
      '  settle(sub);',
      '});',
      'export const third = op()(async (ctx) => {',
      '  ctx.use = replacement.use;',
      '  settle(sub);',
      '});',
    ),
    errors: [call(19, 3), call(23, 3), call(27, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] [FP-06][regression] a plain use after a write to the access is still fixed to await use',
    code: source(
      'export const main = op()(async ({ use }) => {',
      '  use = replacement.use;',
      '  use(sub);',
      '});',
    ),
    errors: [call(19, 3)],
    output: source(
      'export const main = op()(async ({ use }) => {',
      '  use = replacement.use;',
      '  await use(sub);',
      '});',
    ),
  },
  {
    name: '[no-floating-op] [FP-14] a defaulted access still gets the wrapping fix',
    code: DEFAULTED_ACCESS,
    errors: [call(18, 3), call(19, 12), call(22, 3)],
    output: DEFAULTED_ACCESS_FIXED,
  },
  {
    name: '[no-floating-op] [FP-15] a write in another parameter default or a destructuring write withholds the fix',
    code: source(
      "export const main = op('w')(async ({ use, signal = (use = fallback) }) => {",
      '  settle(sub);',
      '});',
      "export const second = op('w')(async ({ use = fallback }) => {",
      '  [use = fallback] = pair;',
      '  settle(sub);',
      '});',
    ),
    errors: [call(18, 3), call(22, 3)],
    output: null,
  },
];

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-floating-op] [FP-07][regression] a dropped call whose type is an op keeps the awaitUse suggestion',
    code: source('export const main = op()(async ({ use }) => {', '  make();', '});'),
    errors: [
      opReport(18, 3, [
        {
          messageId: 'awaitUse',
          output: source(
            'export const main = op()(async ({ use }) => {',
            '  await use(make());',
            '});',
          ),
        },
      ]),
    ],
    output: null,
  },
  {
    name: '[no-floating-op] [FP-08] a dropped op behind a shadowed access or after a write has no suggestion',
    code: source(
      'export const main = op()(async ({ use }) => {',
      '  const later = async (use: unknown): Promise<void> => {',
      '    make();',
      '  };',
      '  return later(sub);',
      '});',
      'export const second = op()(async (ctx) => {',
      '  ctx = replacement;',
      '  make();',
      '});',
    ),
    errors: [opReport(19, 5), opReport(25, 3)],
    output: null,
  },
  {
    name: '[no-floating-op] [FP-10] no-floating-op claims only the bound use of the shadowing source',
    code: SHADOW_SOURCE,
    errors: [call(18, 3)],
    output: SHADOW_SOURCE_FIXED,
  },
];

const orphanValid: ValidCase[] = [
  {
    name: '[no-orphan-promise] [FP-11][regression] a namespace call and a chain stay unreported, as today',
    code: source(
      'export const main = op()(async ({ use }) => {',
      '  core.run(job, {});',
      '  run(job, {}).then(done);',
      '  use(sub).then(done);',
      '});',
    ),
  },
  {
    name: '[no-orphan-promise] [FP-12] a shadowed builder with no real op around is judged by neither rule',
    code: NO_REAL_OP,
  },
];

const orphanInvalid: InvalidCase[] = [
  {
    name: '[no-orphan-promise] [FP-09] a call that no-floating-op stops claiming is still an orphan',
    code: SHADOW_SOURCE,
    errors: [orphan(20, 5), orphan(23, 5), orphan(29, 5), orphan(32, 5), orphan(36, 7)],
  },
  {
    name: '[no-orphan-promise] [FP-13] a shadowed airlock is no boundary and a real one still is',
    code: source(
      'const guard = airlock({ classify });',
      'export const main = op()(async ({ use }) => {',
      '  const wrap = (airlock: Wrapped) => {',
      "    airlock('x')(async () => {",
      '      save(1);',
      '    });',
      '  };',
      '  const second = (guard: Runner) => {',
      '    guard(async () => {',
      '      save(2);',
      '    });',
      '  };',
      '  await guard(async () => {',
      '    save(3);',
      '  });',
      '  await airlock({ classify })(async () => {',
      '    save(4);',
      '  });',
      '});',
    ),
    errors: [orphan(21, 7), orphan(26, 7)],
  },
];

runRuleCases(
  'no-floating-op',
  noFloatingOpRule,
  { valid: untypedValid, invalid: untypedInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-floating-op (plain, typed)',
  noFloatingOpRule,
  {
    valid: [
      {
        name: '[no-floating-op] [FP-12] a shadowed builder with no real op around is judged by neither rule',
        code: NO_REAL_OP,
      },
    ],
    invalid: typedInvalid,
  },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  'no-orphan-promise (plain)',
  noOrphanPromiseRule,
  { valid: orphanValid, invalid: orphanInvalid },
  { hosts: ['eslint'], typed: true },
);
