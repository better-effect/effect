import { expect } from '@rstest/core';
import { runCodemod } from '../../src/codemod.ts';
import type { CodemodResult } from '../../src/codemod.ts';
import { valueOfOp } from './op-value.ts';
import { linkWorkspace, loadRealPlugin, makeProject, readFileText, realPorts } from './project.ts';

const FILE = 'src/sample.ts';
const LAYER = 'Layer.succeed(Store, { get: (id: string) => id.length })';

export const CREATED = `ManagedRuntime.make(${LAYER})`;
export const FACTORY = `const build = () => ${CREATED};`;
export const HOLDER = 'const rt = build();';
export const HEAD = `import { Context, Data, Effect, Exit, Layer, ManagedRuntime } from 'effect';
class Boom extends Data.TaggedError('Boom')<{ readonly id: string }> {}
class Store extends Context.Tag('Store')<Store, { readonly get: (id: string) => number }>() {}
const load = (id: string) => Effect.gen(function* () {
  const store = yield* Store;
  if (id === 'bad') return yield* Effect.fail(new Boom({ id }));
  return store.get(id);
});
`;

export interface Migrated {
  readonly dir: string;
  readonly text: string;
  readonly result: CodemodResult;
}

export async function migrate(
  source: string,
  others: Readonly<Record<string, string>> = {},
): Promise<Migrated> {
  const dir = await makeProject({
    [FILE]: source,
    'package.json': '{"type":"module"}',
    ...others,
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  const result = await valueOfOp(runCodemod(options, realPorts));
  expect(result.errors).toStrictEqual([]);
  const text = await readFileText(dir, FILE);
  const again = await valueOfOp(runCodemod(options, realPorts));
  expect(again.errors).toStrictEqual([]);
  expect(again.changedFiles).toStrictEqual([]);
  return { dir, text, result };
}

export const findingsOf = (result: CodemodResult): readonly string[] =>
  result.residual.map((site) => `${site.rule}/${site.messageID}`);
