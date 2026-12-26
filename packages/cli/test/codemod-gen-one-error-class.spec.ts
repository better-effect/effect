import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { repairLoop } from '../src/repair.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const FAN = 'ReturnType<typeof fanOut>';
const HANDLED = `Exclude<ErrorOf<${FAN}>, { readonly name: 'Boom' }>`;
const HANDLER = 'ErrorOf<ReturnType<typeof onBoom>>';
const DEPS = '{ fan: { go: number } }';

const EFFECT = "import { Effect } from 'effect';";
const CLEAN = { errors: [], tsc: '', rounds: 0, changedFiles: [], repairKeepsText: true };
const EFFECT_TYPES = [
  "declare module 'effect' {",
  '  export namespace Effect {',
  '    interface Effect<A, E = never, R = never> { readonly run: (services: R) => A | E; }',
  '  }',
  '}',
  '',
].join('\n');

interface Sample {
  readonly imports: readonly string[];
  readonly returned: string;
  readonly yielded: string;
  readonly types?: string;
}

async function migrate({ imports, returned, yielded, types }: Sample) {
  const source = [
    ...imports,
    "import type { Op } from '@better-effect/core';",
    "export class Boom { readonly name = 'Boom'; }",
    "export class Missing { readonly name = 'Missing'; }",
    'export type Fan<E, R> = Op<number, E, R>;',
    `declare const fanOut: (e: string) => ${returned};`,
    'declare const onBoom: (e: Boom) => Op<number>;',
    'export const job = (e: string) =>',
    '  Effect.gen(function* () {',
    `    return yield* ${yielded};`,
    '  });',
    '',
  ];
  const dir = await makeProject({
    'src/a.ts': source.join('\n'),
    'package.json': '{"type":"module"}',
    ...(types === undefined ? {} : { 'src/effect.d.ts': types }),
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
  const { errors } = await valueOfOp(runCodemod(options, realPorts));
  const text = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  const repaired = await valueOfOp(repairLoop(await projectInfo(dir), realPorts));
  const outcome = {
    errors,
    tsc: checked.stdout + checked.stderr,
    rounds: repaired.rounds,
    changedFiles: repaired.changedFiles,
    repairKeepsText: (await readFileText(dir, 'src/a.ts')) === text,
  };
  return { text, outcome };
}

describe('migrate-gen spec over one error class, before the repair loop', () => {
  it(
    '[OEC-01] a data-first pipe over one error class type-checks',
    async () => {
      const { text, outcome } = await migrate({
        imports: ["import { Effect, pipe } from 'effect';"],
        returned: `Op<number, Boom, ${DEPS}>`,
        yielded: "pipe(fanOut(e), Effect.catchTag('Boom', onBoom))",
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`${HANDLER} | ErrorOf<${FAN}>; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-02] a method pipe over one error class type-checks',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT],
        returned: `Op<number, Boom, ${DEPS}>`,
        yielded: "fanOut(e).pipe(Effect.catchTag('Boom', onBoom))",
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`${HANDLER} | ErrorOf<${FAN}>; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-03] Effect.catchTags over one error class type-checks',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT],
        returned: `Op<number, Boom, ${DEPS}>`,
        yielded: 'Effect.catchTags(fanOut(e), { Boom: onBoom })',
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`${HANDLER} | ErrorOf<${FAN}>; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-04] [regression] a union of error classes keeps the spec',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT],
        returned: `Op<number, Boom | Missing, ${DEPS}>`,
        yielded: "fanOut(e).pipe(Effect.catchTag('Boom', onBoom))",
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`errors: ${HANDLED} | ${HANDLER}; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-05] [regression] recover with a value handler over one error class keeps the spec',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT, "import { recover } from '@better-effect/core';"],
        returned: `Op<number, Boom, ${DEPS}>`,
        yielded: 'recover(fanOut(e), { Boom: () => 0 })',
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain(`errors: ${HANDLED}; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-06] an alias of Op over one error class type-checks',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT],
        returned: `Fan<Boom, ${DEPS}>`,
        yielded: "Effect.catchTag(fanOut(e), 'Boom', onBoom)",
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`${HANDLER} | ErrorOf<${FAN}>; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-07] [regression] an alias of Op over a union, with a dep called name, keeps the spec',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT],
        returned: 'Fan<Boom | Missing, { name: string }>',
        yielded: "Effect.catchTag(fanOut(e), 'Boom', onBoom)",
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`errors: ${HANDLED} | ${HANDLER}; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[OEC-08] an operand still typed as Effect over one error class type-checks',
    async () => {
      const { text, outcome } = await migrate({
        imports: [EFFECT],
        returned: 'Effect.Effect<number, Boom>',
        yielded: "Effect.catchTag(fanOut(e), 'Boom', onBoom)",
        types: EFFECT_TYPES,
      });
      expect(outcome).toStrictEqual(CLEAN);
      expect(text).toContain('orElse(');
      expect(text).toContain(`${HANDLER} | ErrorOf<${FAN}>; deps:`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
