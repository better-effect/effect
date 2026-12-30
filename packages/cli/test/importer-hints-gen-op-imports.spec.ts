import { afterAll, describe, expect, it } from '@rstest/core';
import { readFactoryHints } from '../src/codemod-rules.ts';
import { scanGenOpImports } from '../src/compose/importers.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  realPorts,
} from './support/project.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const EFFECT = "import { Effect } from 'effect';";
const OP = "import { op } from '@better-effect/core';";

const listedFor = (files: Readonly<Record<string, string>>): readonly string[] | undefined =>
  scanGenOpImports(new Map(Object.entries(files))).get('/p/route.ts');

afterAll(cleanupProjects);

describe('scanGenOpImports', () => {
  it(
    '[GOI-01] [regression] does not list a default function that returns Effect.fail',
    () => {
      const found = listedFor({
        '/p/decode.ts': lines(EFFECT, 'export default (text: string) => Effect.fail(text);'),
        '/p/route.ts': "import decode from './decode.ts';",
      });
      expect(found).toBeUndefined();
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[GOI-02] [regression] lists a default function that returns op(...)(...)', () => {
    const found = listedFor({
      '/p/decode.ts': lines(OP, "export default (text: string) => op('decode')(async () => text);"),
      '/p/route.ts': "import decode from './decode.ts';",
    });
    expect(found).toStrictEqual(['decode']);
  });

  it('[GOI-03] [regression] does not list an aliased import annotated as an Effect', () => {
    const found = listedFor({
      '/p/decode.ts': lines(
        EFFECT,
        'export const decode = (text: string): Effect.Effect<string> => load(text);',
      ),
      '/p/route.ts': "import { decode as read } from './decode.ts';",
    });
    expect(found).toBeUndefined();
  });

  it('[GOI-04] [regression] does not list unannotated arrows that return an Effect call', () => {
    const found = listedFor({
      '/p/decode.ts': lines(
        EFFECT,
        'export const now = (text: string) => Effect.succeed(text);',
        'export const later = (text: string) => Effect.gen(function* () { return text; });',
      ),
      '/p/route.ts': "import { now, later } from './decode.ts';",
    });
    expect(found).toBeUndefined();
  });

  it('[GOI-05] [regression] lists an op value and an op function by their local names', () => {
    const found = listedFor({
      '/p/decode.ts': lines(
        OP,
        "export const value = op('value')(async () => 1);",
        "export const build = (text: string) => op('build')(async () => text);",
      ),
      '/p/route.ts': "import { value, build as make } from './decode.ts';",
    });
    expect(found).toStrictEqual(['make', 'value']);
  });

  it('[GOI-06] [regression] lists an import of a file outside the run', () => {
    const found = listedFor({
      '/p/route.ts': "import { decode } from './outside.ts';",
    });
    expect(found).toStrictEqual(['decode']);
  });

  it('[GOI-07] [regression] finds the ts file behind a js specifier', () => {
    const found = listedFor({
      '/p/decode.ts': lines(EFFECT, 'export const decode = () => Effect.succeed(1);'),
      '/p/route.ts': "import { decode } from './decode.js';",
    });
    expect(found).toBeUndefined();
  });

  it('[GOI-08] [regression] lists a conditional result, as only plain Effect functions wait', () => {
    const found = listedFor({
      '/p/decode.ts': lines(
        OP,
        "export const either = (c: boolean) => (c ? op('a')(async () => 1) : op('b')(async () => 2));",
        "export const maybe = (c: boolean) => (c ? op('c')(async () => 1) : undefined);",
      ),
      '/p/route.ts': "import { either, maybe } from './decode.ts';",
    });
    expect(found).toStrictEqual(['either', 'maybe']);
  });

  it('[GOI-09] [regression] does not list namespace, package or type imports', () => {
    const found = listedFor({
      '/p/decode.ts': 'export type Decode = () => void;',
      '/p/route.ts': lines(
        "import * as codec from './decode.ts';",
        "import { decode } from 'validation-package';",
        "import type { Decode } from './decode.ts';",
        "import { type Decode as Other } from './decode.ts';",
      ),
    });
    expect(found).toBeUndefined();
  });
});

const decodeListed = (...rows: string[]): readonly string[] | undefined =>
  listedFor({
    '/p/decode.ts': lines(...rows),
    '/p/route.ts': "import { decode } from './decode.ts';",
  });

describe('scanGenOpImports reads the Effect import of the defining module', () => {
  it('[GOI-11] lists a function annotated with the Effect type of another module', () => {
    const found = decodeListed(
      "import type * as Other from './other.ts';",
      'export const decode = (text: string): Other.Effect<string> => load(text);',
    );
    expect(found).toStrictEqual(['decode']);
  });

  it('[GOI-12] does not list a function that returns a call on an aliased Effect import', () => {
    const found = decodeListed(
      "import { Effect as Fx } from 'effect';",
      'export const decode = (text: string) => Fx.succeed(text);',
    );
    expect(found).toBeUndefined();
  });

  it('[GOI-13] does not list a function that returns a call on the effect/Effect namespace', () => {
    const found = decodeListed(
      "import * as Fx from 'effect/Effect';",
      'export const decode = (text: string) => Fx.succeed(text);',
    );
    expect(found).toBeUndefined();
  });

  it('[GOI-14] does not list a function that calls a member imported from effect/Effect', () => {
    const found = decodeListed(
      "import { succeed as done } from 'effect/Effect';",
      'export const decode = (text: string) => done(text);',
    );
    expect(found).toBeUndefined();
  });

  it('[GOI-15] does not list a function that calls Effect through the root namespace', () => {
    const found = decodeListed(
      "import * as Root from 'effect';",
      'export const decode = (text: string) => Root.Effect.succeed(text);',
    );
    expect(found).toBeUndefined();
  });

  it('[GOI-16] lists a function annotated through the root namespace, as migrate-gen does', () => {
    const found = decodeListed(
      "import type * as Root from 'effect';",
      'export const decode = (text: string): Root.Effect.Effect<string> => load(text);',
    );
    expect(found).toStrictEqual(['decode']);
  });

  it('[GOI-17] lists a function that calls an Effect imported from a local module', () => {
    const found = decodeListed(
      "import { Effect } from './own-effect.ts';",
      'export const decode = (text: string) => Effect.succeed(text);',
    );
    expect(found).toStrictEqual(['decode']);
  });

  it('[GOI-18] [regression] does not list a function annotated with an aliased Effect type', () => {
    const found = decodeListed(
      "import type { Effect as Fx } from 'effect';",
      'export const decode = (text: string): Fx.Effect<string> => load(text);',
    );
    expect(found).toBeUndefined();
  });
});

describe('readFactoryHints', () => {
  it(
    '[GOI-10] [regression] keeps memoExports and opImports of one file',
    async () => {
      const dir = await makeProject({
        'src/make.ts': lines(OP, "export const build = () => op('build')(async () => 1);"),
        'src/route.ts': "import { build } from './make.ts';",
      });
      const base = new Map([['src/route.ts', { 'migrate-gen': { memoExports: ['lookup'] } }]]);
      const hints = await valueOfOp(
        readFactoryHints(dir, ['src/make.ts', 'src/route.ts'], realPorts, base),
      );
      expect(hints.get('src/route.ts')?.['migrate-gen']).toStrictEqual({
        memoExports: ['lookup'],
        opImports: ['build'],
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
