import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';

export const SPEC = '{ errors: Boom; deps: { db: Db } }';
export const CORE = "import { op } from '@better-effect/core';";

export const lines = (...rows: string[]): string => rows.join('\n');

export const inner = (builder: string): string => `${builder}<${SPEC}>('inner')(async () => 1)`;

export const site = (builder: string): string =>
  `Effect.fn('outer')(function* () { return yield* ${inner(builder)}; })`;

export const outer = (builder = 'op'): string => `const outer = ${site(builder)};`;

export const source = (...rows: string[]): string =>
  lines("import { Effect } from 'effect';", ...rows);

export const lookAlike = (id: string, title: string, ...rows: string[]): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code: source(...rows),
  errors: [report('fallbackYield')],
  output: null,
});

export const converted = (
  id: string,
  title: string,
  [builder, written]: readonly [string, string],
  ...rows: string[]
): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code: source(...rows, outer(builder)),
  errors: [report('autoGen')],
  output: source(
    ...rows,
    `const outer = () => ${written}<${SPEC}>('outer')(async ({ use }) => { return await use(${inner(builder)}); });`,
  ),
});

export const realAndLookAlike = `const outer = Effect.fn('outer')(function* () { yield* ${inner('op')}; return yield* ${inner('opOp')}; });`;

export const around = (open: string, statement: string): string =>
  `function build${open} ${statement} return outer; }`;

export const writtenOuter = `const outer = () => op<${SPEC}>('outer')(async ({ use }) => { return await use(${inner('op')}); });`;

export const convertedInside = (id: string, title: string, open: string): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code: source(CORE, around(open, outer())),
  errors: [report('autoGen')],
  output: source(CORE, around(open, writtenOuter)),
});

export const renamed = (name: string): string =>
  `import { op as ${name} } from '@better-effect/core';`;
export const MAKE = renamed('make');
export const TWO = "import { op as other, op as make } from '@better-effect/core';";
export const TYPE_FIRST = "import type { op as TypeOp } from '@better-effect/core';";
export const TYPE_OP = "import type { op } from '@better-effect/core';";
export const KIT_MAKE = "import { op as make } from '@better-effect/kit/core';";

export const rewrite = (id: string, title: string, code: string, output: string): InvalidCase => ({
  name: `[migrate-gen][T-5241-${id}] ${title}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('autoGen')],
  output,
});

export const written = (builder: string, context: string, body: string): string =>
  `const outer = () => ${builder}<${SPEC}>('outer')(async ({ ${context} }) => { ${body} });`;

export function collision(
  id: string,
  builder: string,
  local: string,
  alias: string,
  header = renamed(builder),
): InvalidCase {
  const before = `${local}return yield* ${inner(builder)};`;
  const after = `${local}return await ${alias}(${inner(builder)});`;
  return rewrite(
    id,
    `the context uses ${alias} beside the builder ${builder}`,
    source(header, `const outer = Effect.fn('outer')(function* () { ${before} });`),
    source(header, written(builder, `use: ${alias}`, after)),
  );
}

export const made = written('make', 'use', `return await use(${inner('make')});`);

export function hidden(id: string, open: string): InvalidCase {
  return rewrite(
    id,
    `the first import is hidden in ${open}`,
    source(TWO, around(open, outer('make'))),
    source(TWO, around(open, made)),
  );
}

export const CLOCK = lines("import { Clock, Effect } from 'effect';", renamed('now'));
export const PAIR = "import { op as use, op as ctxUse } from '@better-effect/core';";

export function blockAlias(id: string, local: string): InvalidCase {
  const block = (statement: string): string => `{ ${local} return ${statement}; }`;
  const header = renamed('use');
  return rewrite(
    id,
    `a nested block holds ${local}`,
    source(
      header,
      `const outer = Effect.fn('outer')(function* () { ${block(`yield* ${inner('use')}`)} });`,
    ),
    source(header, written('use', 'use: ctxUse2', block(`await ctxUse2(${inner('use')})`))),
  );
}
