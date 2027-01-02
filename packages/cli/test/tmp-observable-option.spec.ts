import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/state.ts';
const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

const TYPES = lines(
  "declare module 'effect' {",
  '  export interface Some<out A> { readonly value: A }',
  '  export interface None<out A> { readonly none: (_: never) => A }',
  '  export namespace Option {',
  '    type Option<A> = None<A> | Some<A>;',
  '    function some<A>(value: A): Option<A>;',
  '    function none<A = never>(): Option<A>;',
  '  }',
  '}',
);
const IMPORTS = "import { Effect, Option, SubscriptionRef } from 'effect';";
const program = (...rows: string[]): string =>
  lines(
    IMPORTS,
    'export const program = Effect.gen(function* () {',
    ...rows.map((row) => `  ${row}`),
    '});',
  );

const CASES: ReadonlyArray<readonly [string, string]> = [
  [
    'made in a generator',
    program(
      'const cell = yield* SubscriptionRef.make(Option.some(1));',
      'yield* SubscriptionRef.set(cell, Option.none());',
    ),
  ],
  [
    'made at module level',
    lines(
      IMPORTS,
      'const cell = Effect.runSync(SubscriptionRef.make(Option.some(1)));',
      'export const program = Effect.gen(function* () {',
      '  yield* SubscriptionRef.set(cell, Option.none());',
      '});',
    ),
  ],
  [
    'only a written value is an Option',
    program(
      'const cell = yield* SubscriptionRef.make(1);',
      'yield* SubscriptionRef.set(cell, Option.none());',
    ),
  ],
  [
    'only an updater returns an Option',
    program(
      'const cell = yield* SubscriptionRef.make(1);',
      'yield* SubscriptionRef.update(cell, () => Option.none());',
    ),
  ],
];

async function migrate(source: string) {
  const dir = await makeProject({ [FILE]: source, 'src/effect.d.ts': TYPES });
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  const done = await valueOfOp(runCodemod(options, realPorts));
  const residual = done.residual.map((site) => `${site.rule}/${site.messageID}`);
  return { residual, text: await readFileText(dir, FILE) };
}

describe('temporary check of the review finding', () => {
  it.each(CASES)(
    '%s is refused',
    async (_name, source) => {
      const { residual, text } = await migrate(source);
      const manual = residual.filter((id) => id === 'migrate-concurrency/manualObservable');
      expect(manual, `${residual.join(' ')}\n${text}`).toHaveLength(1);
      expect(text).not.toContain('tryPublish');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    'a comment in a result pattern is kept once',
    async () => {
      const { text } = await migrate(
        program(
          'const cell = yield* SubscriptionRef.make({ x: 1 });',
          'const { x /* old */ } = yield* SubscriptionRef.getAndSet(cell, { x: 2 });',
          'return x;',
        ),
      );
      expect(text.split('/* old */'), text).toHaveLength(2);
      expect(text).toContain('tryPublish');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
