import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { migrateTimeRule } from '../../src/rules/migrate-time.ts';

type Row = readonly [id: string, source: string, text: string];

const HEADER = "import { Effect, Random } from 'effect';\n";
const TEST_FILE = 'src/dice.spec.ts';
const TO_MAX = 'Math.floor(random() * (max - 1 + 1)) + 1';
const withHeader = (code: string): string => `${HEADER}${code}`;

const DRAWS: readonly Row[] = [
  ['01', 'Random.next', 'random()'],
  ['02', 'Random.nextBoolean', 'random() > 0.5'],
  ['03', 'Random.nextInt', 'Math.floor(random() * Number.MAX_SAFE_INTEGER)'],
  ['04', 'Random.nextBetween(2, 5)', '2 + random() * 3'],
  ['05', 'Random.nextBetween(min, max)', 'min + random() * (max - min)'],
  ['06', 'Random.nextIntBetween(1, 6)', 'Math.floor(random() * 6) + 1'],
  ['07', 'Random.nextIntBetween(min, max)', 'Math.floor(random() * (max - min + 1)) + min'],
  ['08', 'Random.nextIntBetween(3, 3)', 'Math.floor(random() * 1) + 3'],
  ['09', 'Random.nextBetween(0, 10)', 'random() * 10'],
  ['10', 'Random.nextIntBetween(0, 9)', 'Math.floor(random() * 10)'],
  ['11', 'Random.nextIntBetween(-3, 3)', 'Math.floor(random() * 7) + -3'],
  [
    '12',
    'Random.nextIntBetween(0, 9_007_199_254_740_990)',
    'Math.floor(random() * 9007199254740991)',
  ],
  ['13', "Random['next']", 'random()'],
  ['14', 'Random.nextIntBetween((1), 6)', 'Math.floor(random() * 6) + 1'],
];

const NO_FIX: readonly (readonly [id: string, code: string])[] = [
  ['20', 'const draw = Random.nextIntBetween(6, 1);'],
  ['21', 'const draw = Random.nextIntBetween(10.5, 20.5);'],
  ['22', 'const draw = Random.nextIntBetween(1, 6, options);'],
  ['23', 'const draw = Random.nextBetween(low(), high);'],
  ['24', 'const draw = Random.nextBetween(random, high);'],
  ['25', 'const draw = Random.nextBetween(5, 5);'],
  ['26', 'const draw = Random.nextIntBetween(0, 9_007_199_254_740_991);'],
  ['27', 'const draw = Random.nextIntBetween(min!, 6);'],
  ['28', 'const draw = Random.nextIntBetween(...bounds);'],
  ['29', 'const Math = lib; const draw = Random.nextInt;'],
  ['30', "keep(Random.nextBetween(op('dice_L2')(async ({ random }) => random()), 5));"],
  ['31', 'let max = 6; const draw = Random.nextIntBetween(1, max); max = 100;'],
  ['32', 'const roll = (max: number) => [Random.nextBetween(0, max), (max += 1)];'],
  ['33', 'for (const side of sides) { var max = side; keep(Random.nextBetween(0, max)); }'],
  ['34', 'for (let max = 2; max < 9; max += 1) keep(Random.nextBetween(0, max));'],
  ['35', "const roll = op('roll')(async ({ use }) => use(Random.nextIntBetween(1, 6, options)));"],
  ['36', 'let max = 6; const draw = Random.nextIntBetween(1, max); [max] = [100];'],
  ['37', 'let max = 6; const draw = Random.nextIntBetween(1, max); const up = () => (max = 9);'],
];

const SEEDS: readonly Row[] = [
  [
    '40',
    'run(Random.withSeed(program, 42), {});',
    'run(program, {}, { random: fakeRandom({ seed: 42 }) });',
  ],
  [
    '41',
    "run(Random.withSeed(program, 'a'), deps, { signal });",
    "run(program, deps, { signal, random: fakeRandom({ seed: 'a' }) });",
  ],
  [
    '42',
    'run(Random.withSeed(program, 42));',
    'run(program, {}, { random: fakeRandom({ seed: 42 }) });',
  ],
  [
    '43',
    'run(Random.withSeed(program, 42), {}, options);',
    'run(program, {}, { ...options, random: fakeRandom({ seed: 42 }) });',
  ],
];

const SILENT: readonly (readonly [id: string, filename: string, code: string])[] = [
  ['50', 'src/dice.ts', 'const a = Random.shuffle(items);'],
  ['51', 'src/dice.ts', 'run(Random.withSeed(program, 42), {});'],
  ['52', TEST_FILE, 'Effect.runPromise(Random.withSeed(program, 42));'],
  ['53', TEST_FILE, 'run(Random.withSeed(program, 42), {}, { random: draw });'],
  ['54', TEST_FILE, 'collect(Random.withSeed(program, 42));'],
  ['55', 'src/dice.ts', 'const a = Effect.gen(function* () { return yield* Random.next; });'],
  ['56', 'src/dice.ts', 'const pick = (Random: Dice) => Random.next;'],
  ['57', 'src/dice.ts', "const label = 'Random.next';"],
  ['58', 'src/dice.ts', "const draw = op('draw')(async ({ random }) => random() > 0.5);"],
];

const FORMS: readonly Row[] = [
  ['60', "import { Random as Dice } from 'effect';", 'Dice.next'],
  ['61', "import * as Effect from 'effect';", 'Effect.Random.next'],
  ['62', "import * as Random from 'effect/Random';", 'Random.next'],
  ['63', "import { Random } from 'effect';\nconst Math = lib;", 'Random.next'],
];

const GENERATORS: readonly Row[] = [
  ['80', 'return !(yield* Random.nextBoolean);', 'return !(random() > 0.5);'],
  [
    '81',
    'return 2 * (yield* Random.nextIntBetween(1, 6)) + (yield* Random.next);',
    'return 2 * (Math.floor(random() * 6) + 1) + (random());',
  ],
  [
    '84',
    'let max = 6; const a = yield* Random.nextIntBetween(1, max); max = 9; return a + max;',
    `let max = 6; const a = ${TO_MAX}; max = 9; return a + max;`,
  ],
];

const valid: ValidCase[] = [
  ...SILENT.map(([id, filename, code]) => ({
    name: `[RND-${id}] [regression] ${filename}: ${code} is left alone`,
    filename,
    code: withHeader(code),
  })),
  {
    name: '[RND-59] [regression] Random of another library is left alone',
    code: "import { Random } from 'random-js';\nconst a = Random.next;",
  },
];

const drawnOp = (text: string): string => `const draw = op('draw')(async ({ random }) => ${text});`;

const siteOp = (text: string): string => `op('dice_L2')(async ({ random }) => ${text})`;
const SITE_DRAW = siteOp('random()');

type Shape = readonly [id: string, code: string, reports: readonly string[], output: string];

const SHAPES: readonly Shape[] = [
  ['64', 'keep(Random?.next);', ['autoRandom'], `keep(${SITE_DRAW});`],
  ['65', 'keep((Random.next));', ['autoRandom'], `keep((${SITE_DRAW}));`],
  ['66', 'keep(Random.next as Draw);', ['autoRandom'], `keep(${SITE_DRAW} as Draw);`],
  ['67', 'keep(Random.next!);', ['autoRandom'], `keep(${SITE_DRAW}!);`],
  ['68', 'keep(Random.next satisfies Draw);', ['autoRandom'], `keep(${SITE_DRAW} satisfies Draw);`],
  ['69', 'void Random.next;', ['autoRandom'], `void ${SITE_DRAW};`],
  [
    '70',
    'keep(Random.next, Random.nextBoolean);',
    ['autoRandom', 'autoRandom'],
    `keep(${SITE_DRAW}, ${siteOp('random() > 0.5')});`,
  ],
  [
    '71',
    'keep(Random.nextBetween(Random.next, 5));',
    ['fallbackRandom', 'autoRandom'],
    `keep(Random.nextBetween(${SITE_DRAW}, 5));`,
  ],
  [
    '72',
    'const max = 6; const draw = Random.nextIntBetween(1, max);',
    ['autoRandom'],
    `const max = 6; ${drawnOp(TO_MAX)}`,
  ],
  [
    '73',
    'const roll = (max: number) => { const draw = Random.nextIntBetween(1, max); return draw; };',
    ['autoRandom'],
    `const roll = (max: number) => { ${drawnOp(TO_MAX)} return draw; };`,
  ],
  [
    '74',
    'let max = 6; const draw = Random.nextIntBetween(1, max);',
    ['autoRandom'],
    `let max = 6; ${drawnOp(TO_MAX)}`,
  ],
  [
    '75',
    'const max = 6; const draw = Random.nextIntBetween(1, max); const up = (max: number) => (max += 1);',
    ['autoRandom'],
    `const max = 6; ${drawnOp(TO_MAX)} const up = (max: number) => (max += 1);`,
  ],
  [
    '76',
    'export const dice = Random.next;',
    ['autoRandom'],
    "export const dice = op('dice')(async ({ random }) => random());",
  ],
];

const timeCases: InvalidCase[] = [
  ...DRAWS.map(([id, source, text]) => ({
    name: `[RND-${id}] ${source} is drawn from random()`,
    code: withHeader(`const draw = ${source};`),
    errors: [report('autoRandom')],
    output: withHeader(drawnOp(text)),
  })),
  ...FORMS.map(([id, header, source]) => ({
    name: `[RND-${id}] ${source} with ${header}`,
    code: `${header}\nconst draw = ${source};`,
    errors: [report('autoRandom')],
    output: `${header}\n${drawnOp('random()')}`,
  })),
  ...SHAPES.map(([id, code, reports, output]) => ({
    name: `[RND-${id}] ${code} keeps the code around each draw`,
    filename: 'src/dice.ts',
    code: withHeader(code),
    errors: reports.map((messageId) => report(messageId)),
    output: withHeader(output),
    followUp: reports.includes('fallbackRandom'),
  })),
  ...NO_FIX.map(([id, code]) => ({
    name: `[RND-${id}] ${code} is reported with no fix`,
    code: withHeader(code),
    errors: [report('fallbackRandom')],
    output: null,
  })),
  ...SEEDS.map(([id, source, text]) => ({
    name: `[RND-${id}] ${source} passes a fake random to the run`,
    filename: TEST_FILE,
    code: withHeader(source),
    errors: [report('autoFakeRandom')],
    output: withHeader(text),
  })),
];

const generatorCode = (body: string): string =>
  withHeader(`const roll = Effect.gen(function* () { ${body} });`);
const rolledOp = (body: string, member = 'random'): string =>
  withHeader(`const roll = op('roll')(async ({ ${member} }) => { ${body} });`);

const generatorRows: readonly Row[] = [
  ...DRAWS.map(([id, source, text]): Row => [
    id,
    `const a = yield* ${source}; return a;`,
    `const a = ${text}; return a;`,
  ]),
  ...GENERATORS,
];

const genCases: InvalidCase[] = [
  ...generatorRows.map(([id, body, text]) => ({
    name: `[RNDG-${id}] ${body} draws from random()`,
    code: generatorCode(body),
    errors: [report('autoGen')],
    output: rolledOp(text),
  })),
  {
    name: '[RNDG-82] a local named random gets the alias ctxRandom',
    code: generatorCode('const random = yield* Random.next; return random;'),
    errors: [report('autoGen')],
    output: rolledOp('const random = ctxRandom(); return random;', 'random: ctxRandom'),
  },
  {
    name: '[RNDG-83] [regression] a draw with no fix keeps its call inside the op',
    code: generatorCode('return yield* Random.nextIntBetween(1, 6, options);'),
    errors: [report('autoGen')],
    output: rolledOp('return await use(Random.nextIntBetween(1, 6, options));', 'use'),
  },
];

const importCases: InvalidCase[] = ['Random.shuffle(items)', 'Random.withSeed(program, 42)'].map(
  (source, index) => ({
    name: `[RND-${String(90 + index)}] ${source} is reported with its replacement`,
    code: `import { Random } from 'effect';\nconst a = ${source};`,
    errors: [report('fallbackMemberWithReplacement')],
    output: null,
  }),
);

runRuleCases(
  'migrate-time',
  migrateTimeRule,
  { valid, invalid: timeCases },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'migrate-gen',
  migrateGenRule,
  { valid: [], invalid: genCases },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'migrate-imports',
  migrateImportsRule,
  { valid: [], invalid: importCases },
  { hosts: ['eslint', 'oxlint'] },
);
