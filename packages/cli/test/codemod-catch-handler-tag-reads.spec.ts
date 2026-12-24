import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const FILE = 'src/handlers.ts';

async function migrate(body: string): Promise<string> {
  const text = `import { Effect } from 'effect';\n\nexport const r = ${body};\n`;
  const dir = await makeProject({ [FILE]: text });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return readFileText(dir, FILE);
}

interface Row {
  readonly name: string;
  readonly body: string;
}

const rows: readonly Row[] = [
  {
    name: '[TEC-01] a data-first catchAll handler reads name',
    body: "Effect.catchAll(load, (e) => (e._tag === 'A' ? one : two))",
  },
  {
    name: '[TEC-02] a data-last catchAll handler inside a pipe reads name',
    body: "load.pipe(Effect.catchAll((e) => (e._tag === 'A' ? one : two)))",
  },
  {
    name: '[TEC-03] a catchAll handler that fails again with the value reads name',
    body: "Effect.catchAll(load, (e) => (e._tag === 'A' ? Effect.succeed(1) : Effect.fail(e)))",
  },
  {
    name: '[TEC-04] a catchAll handler inside a generator reads name',
    body: "Effect.gen(function* () { return yield* Effect.catchAll(load, (e) => (e._tag === 'A' ? one : two)); })",
  },
  {
    name: '[TEC-05][regression] a catchTag handler that is one succeed call still reads name',
    body: "Effect.catchTag(load, 'A', 'B', (e) => Effect.succeed(e._tag === 'A'))",
  },
  {
    name: '[TEC-06] a catchTag handler for two tags that the codemod rewrites reads name',
    body: "Effect.catchTag(load, 'A', 'B', (e) => (e._tag === 'A' ? one : two))",
  },
  {
    name: '[TEC-07] a catchTags handler that the codemod rewrites reads name',
    body: "Effect.catchTags(load, { A: (e) => (e._tag === 'A' ? one : two) })",
  },
  {
    name: '[TEC-08] a data-last catchTag handler inside a pipe reads name',
    body: "load.pipe(Effect.catchTag('A', 'B', (e) => (e._tag === 'A' ? one : two)))",
  },
  {
    name: '[TEC-09] a catchAll handler that is one succeed call reads name',
    body: "Effect.catchAll(load, (e) => Effect.succeed(e._tag === 'A'))",
  },
  {
    name: '[TEC-10] a catchAll handler that is a generator reads name',
    body: "Effect.catchAll(load, (e) => Effect.gen(function* () { if (e._tag === 'A') return 1; return yield* other; }))",
  },
  {
    name: '[TEC-11] a catchTag handler that is a generator reads name',
    body: "Effect.catchTag(load, 'A', 'B', (e) => Effect.gen(function* () { if (e._tag === 'A') return 1; return yield* other; }))",
  },
  {
    name: '[TEC-12] each handler of a catchTags object reads name',
    body: "Effect.catchTags(load, { A: (e) => { switch (e._tag) { case 'A': return one; } }, B: (e) => (e._tag === 'B' ? one : two) })",
  },
  {
    name: '[TEC-13] a catchTag handler nested in a catchTag handler reads name in both',
    body: "Effect.catchTag(load, 'A', 'B', (e) => Effect.catchTag(other, 'C', 'D', (f) => (e._tag === 'A' && f._tag === 'C' ? one : two)))",
  },
  {
    name: '[TEC-14] a catchAll handler with a sync callback reads name',
    body: "Effect.catchAll(load, (e) => Effect.sync(() => e._tag === 'A'))",
  },
  {
    name: '[TEC-15] a catchAll handler that is wrapped by a map reads name',
    body: "Effect.map(Effect.catchAll(load, (e) => (e._tag === 'A' ? one : two)), (n) => n + 1)",
  },
];

describe('full codemod renames the tag reads of catch handlers', () => {
  for (const row of rows) {
    it(
      row.name,
      async () => {
        const output = await migrate(row.body);
        expect(output).not.toContain('_tag');
        expect(output).toContain('.name ===');
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }
});
