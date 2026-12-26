import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';

interface Rewrite {
  readonly name: string;
  readonly before: readonly string[];
  readonly after: readonly string[];
}

const IMPORTS = "import { Effect, Fiber } from 'effect';";
const HEAD = 'const watcher = op()(async ({ use }) => {';

const forked = (rows: readonly string[]): string =>
  [IMPORTS, HEAD, '  const f = await use(Effect.fork(poll));', ...rows, '});'].join('\n');

const scoped = (rows: readonly string[]): string =>
  [
    IMPORTS,
    HEAD,
    '  await use(scope(async (s) => {',
    '    const f = s.spawn(poll);',
    ...rows,
    "  }, { onExit: 'abort' }));",
    '});',
  ].join('\n');

const REWRITES: readonly Rewrite[] = [
  {
    name: '[IU-01] the body of an if with no braces becomes a block',
    before: ['  if (ready) await use(Fiber.interrupt(f));'],
    after: ['    if (ready) {', '      f.abort();', '      await f.done;', '    }'],
  },
  {
    name: '[IU-02] the body of an else with no braces becomes a block before the next statement',
    before: [
      '  if (ready) await use(step);',
      '  else await use(Fiber.interrupt(f));',
      '  await use(last);',
    ],
    after: [
      '    if (ready) await use(step);',
      '    else {',
      '      f.abort();',
      '      await f.done;',
      '    }',
      '    await use(last);',
    ],
  },
  {
    name: '[IU-03] both branches of one if become blocks',
    before: [
      '  if (ready) await use(Fiber.interrupt(f));',
      '  else await use(Fiber.interrupt(f));',
    ],
    after: [
      '    if (ready) {',
      '      f.abort();',
      '      await f.done;',
      '    }',
      '    else {',
      '      f.abort();',
      '      await f.done;',
      '    }',
    ],
  },
  {
    name: '[IU-04] the body of a loop with no braces becomes a block',
    before: ['  for (const job of jobs) await use(Fiber.interrupt(f));'],
    after: ['    for (const job of jobs) {', '      f.abort();', '      await f.done;', '    }'],
  },
  {
    name: '[IU-05] a body in parentheses directly after do stays apart from the keyword',
    before: ['  do(await use(Fiber.interrupt(f))); while (busy());'],
    after: ['    do {', '      f.abort();', '      await f.done;', '    } while (busy());'],
  },
  {
    name: '[IU-06] a body on its own line becomes a block at its own indent',
    before: ['  if (ready)', '    await use(Fiber.interrupt(f));'],
    after: ['    if (ready)', '      {', '        f.abort();', '        await f.done;', '      }'],
  },
  {
    name: '[IU-07] [regression] a statement of a nested block gets no second block',
    before: ['  if (ready) {', '    await use(Fiber.interrupt(f));', '  }'],
    after: ['    if (ready) {', '      f.abort();', '      await f.done;', '    }'],
  },
  {
    name: '[IU-08] [regression] a statement of a switch case gets no block',
    before: [
      '  switch (state) {',
      "    case 'done':",
      '      await use(Fiber.interrupt(f));',
      '  }',
    ],
    after: [
      '    switch (state) {',
      "      case 'done':",
      '        f.abort();',
      '        await f.done;',
      '    }',
    ],
  },
];

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  {
    valid: [],
    invalid: REWRITES.map(({ name, before, after }) => ({
      name,
      code: forked(before),
      errors: [report('autoScope')],
      output: scoped(after),
    })),
  },
  { hosts: ['eslint', 'oxlint'] },
);
