import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

const DECODE = 'src/decode.ts';
const ROUTE = 'src/route.ts';
const DERIVED =
  'op<{ errors: ErrorOf<ReturnType<typeof decode>>; deps: Deps<ReturnType<typeof decode>> }>';
const WAITS_ON_DECODE =
  'The spec of this op waits on a callee that is not an op yet: `decode`. Fix: Run `better-effect check --fix` again; a callee that this report still names after that run never becomes an op, so write it as an `op` by hand and give a callback parameter its `Op` type; see `#generators`';

const lines = (...rows: string[]): string => rows.join('\n');
const EFFECT = "import { Effect } from 'effect';";

const BODY = [
  '  Effect.gen(function* () {',
  '    const first = yield* decode(body);',
  '    const second = yield* decode(body);',
  '    return [first, second];',
  '  });',
];
const IMPORTING_ROUTE = lines(
  EFFECT,
  "import { decode } from './decode.ts';",
  'export const handle = (body: string) =>',
  ...BODY,
);
const PARAMETER_ROUTE = lines(EFFECT, 'export const make = (decode) => (body: string) =>', ...BODY);

afterAll(cleanupProjects);

async function migrateTwice(decode: string, route: string) {
  const dir = await makeProject({
    [DECODE]: decode,
    [ROUTE]: route,
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core']);
  const options = { cwd: dir, files: [DECODE, ROUTE], plugin: await loadRealPlugin() };
  const run = async () => {
    const result = await valueOfOp(runCodemod(options, realPorts));
    return {
      passes: result.passes,
      residual: result.residual,
      decode: await readFileText(dir, DECODE),
      route: await readFileText(dir, ROUTE),
    };
  };
  const first = await run();
  const second = await run();
  return { first, second };
}

const pendingRows = <Row extends { readonly messageID: string }>(rows: readonly Row[]): Row[] =>
  rows.filter((row) => row.messageID === 'pendingCalleeSpec');

describe('a codemod run over a caller that waits on a callee', () => {
  it(
    '[NOC-01] [regression] derives the spec once a declared callee is converted',
    async () => {
      const { first } = await migrateTwice(
        lines(
          EFFECT,
          'class Empty {}',
          'export const decode = (text: string): Effect.Effect<string, Empty> =>',
          "  text === '' ? Effect.fail(new Empty()) : Effect.succeed(text);",
        ),
        IMPORTING_ROUTE,
      );
      expect(first.passes).toBe(3);
      expect(first.residual).toStrictEqual([]);
      expect(first.route).toContain(DERIVED);
      expect(first.route).not.toContain('unknown');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[NOC-02] names a callee that no rule converts and keeps its row in a second run',
    async () => {
      const { first, second } = await migrateTwice(
        lines(
          "import { Effect, Option } from 'effect';",
          'export const decode = (text: Option.Option<Effect.Effect<string>>) =>',
          '  Effect.transposeOption(text);',
        ),
        IMPORTING_ROUTE,
      );
      const rows = pendingRows(first.residual);
      expect(rows.map((row) => row.file)).toStrictEqual([ROUTE]);
      expect(second.residual).toStrictEqual(first.residual);
      expect([second.decode, second.route]).toStrictEqual([first.decode, first.route]);
      expect(rows[0]?.message).toBe(WAITS_ON_DECODE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[NOC-03] says how to type an untyped parameter that is the callee',
    async () => {
      const { first, second } = await migrateTwice('export const unused = 1;', PARAMETER_ROUTE);
      const rows = pendingRows(first.residual);
      expect(rows.map((row) => row.file)).toStrictEqual([ROUTE]);
      expect(second.residual).toStrictEqual(first.residual);
      expect([second.decode, second.route]).toStrictEqual([first.decode, first.route]);
      expect(rows[0]?.message).toBe(WAITS_ON_DECODE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[NOC-04] [regression] derives the spec once an unannotated callee is converted',
    async () => {
      const { first } = await migrateTwice(
        lines(EFFECT, 'export const decode = (text: string) => Effect.succeed(text);'),
        IMPORTING_ROUTE,
      );
      expect(first.passes).toBe(3);
      expect(first.residual).toStrictEqual([]);
      expect(first.route).toContain(DERIVED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[NOC-05] names a callee that calls an aliased Effect import and that no rule converts',
    async () => {
      const { first } = await migrateTwice(
        lines(
          "import { Effect as Fx, Option } from 'effect';",
          'export const decode = (text: Option.Option<Fx.Effect<string>>) =>',
          '  Fx.transposeOption(text);',
        ),
        IMPORTING_ROUTE,
      );
      const rows = pendingRows(first.residual);
      expect(rows.map((row) => row.file)).toStrictEqual([ROUTE]);
      expect(rows[0]?.message).toBe(WAITS_ON_DECODE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[NOC-06] derives the spec of a callee annotated with the Effect type of another module',
    async () => {
      const { first } = await migrateTwice(
        lines(
          "import type * as Other from './other.ts';",
          'export const decode = (text: string): Other.Effect<string> => load(text);',
        ),
        IMPORTING_ROUTE,
      );
      expect(pendingRows(first.residual)).toStrictEqual([]);
      expect(first.route).toContain(DERIVED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
