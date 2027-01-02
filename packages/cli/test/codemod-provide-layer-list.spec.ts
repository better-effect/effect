import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const file = 'src/layers.ts';
const input = `import { Effect, pipe } from 'effect';
declare const program: Job;
declare const one: LayerInput;
declare const two: LayerInput;
export const a = Effect.runPromise(Effect.provide(program, [one, two]));
export const b = Effect.provide(program, [one, two]);
export const c = pipe(program, Effect.provide([one, two]));
export const d = program.pipe(Effect.provide([one, two]));
const layers = [one, two] as const;
export const e = Effect.provide(program, layers);
declare const flag: boolean;
export const f = Effect.provide(program, flag ? [one] : [two]);
const choice = flag ? layers : ([two] as const);
export const g = Effect.provide(program, choice);
export const h = Effect.provide([one, two], { local: true });
export const i = Effect.provide(program, [one, two], { local: true });
export const j = Effect.runPromise(Effect.provide(program, [one, two], { local: true }));
export const k = pipe(program, Effect.provide([one, two], { local: true }));
export const l = program.pipe(Effect.provide([one, two], { local: true }));
declare const possible: readonly LayerInput[] | undefined;
export const m = Effect.provide(program, possible ?? [one]);
`;

const declarations = `interface Job { pipe(step: (value: Job) => Job): Job }
interface LayerInput { readonly service: string }
declare module 'effect' {
  export const Effect: {
    runPromise(job: Job): Promise<void>;
    provide(job: Job, layers: readonly LayerInput[], options?: { local: boolean }): Job;
    provide(layers: readonly LayerInput[], options?: { local: boolean }): (job: Job) => Job;
  };
  export function pipe(job: Job, step: (job: Job) => Job): Job;
}
`;

const manual = `import { provide, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
declare const program: Op<number, never, { db: string; log: number }>;
declare const db: string;
declare const log: number;
export const built = provide(program, { db, log });
export const result = run(program, { db, log });
`;

describe('codemod with layer lists', () => {
  it(
    '[LPL-44] keeps each call, reports it once and type-checks before repair',
    async () => {
      const dir = await makeProject({
        [file]: input,
        'src/effect.d.ts': declarations,
        'src/manual.test.ts': manual,
        'package.json': '{"type":"module"}',
      });
      await linkWorkspace(dir, ['core']);
      const options = { cwd: dir, files: [file], plugin: await loadRealPlugin() };
      const first = await valueOfOp(runCodemod(options, realPorts));
      const text = await readFileText(dir, file);
      const checked = await realPorts.exec.run(
        process.execPath,
        [tscPath, '--noEmit', '-p', 'tsconfig.json'],
        dir,
      );
      const second = await valueOfOp(runCodemod(options, realPorts));
      expect(first.errors).toStrictEqual([]);
      expect(text).toBe(input);
      const sites = first.residual.map(({ rule, messageID, key, line }) => [
        rule,
        messageID,
        key,
        line,
      ]);
      expect(sites).toStrictEqual([
        ['migrate-imports', 'fallbackModule', 'pipe', 1],
        ...[5, 6, 7, 8, 10, 12, 14, 15, 16, 17, 18, 19, 21].map((line) => [
          'migrate-run',
          'fallbackLayerList',
          'Effect.provide',
          line,
        ]),
      ]);
      expect(checked.stdout + checked.stderr).toBe('');
      expect(checked.code).toBe(0);
      expect(second.errors).toStrictEqual([]);
      expect(second.changedFiles).toStrictEqual([]);
      expect(second.residual).toStrictEqual(first.residual);
      expect(await readFileText(dir, file)).toBe(input);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
