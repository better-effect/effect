import { describe, expect, it } from '@rstest/core';
import { KNOWN_NAMES } from '../src/mapping.ts';
import { checked } from './support/hostile-lint.ts';
import { insideClassField, insideDecoratedMethod } from './support/hostile-variants.ts';
import { SAMPLE_TYPES } from './support/sample-types.ts';
import { keyOf } from './support/site-case.ts';
import type { SiteCase } from './support/site-case.ts';
import { FIX_CASES } from './support/site-cases.ts';
import { exportsOf, typeProblems } from './support/typed-snippets.ts';
import type { TypeProblem, TypedSource } from './support/typed-snippets.ts';

const SCOPE = '@better-effect/';
const WRITTEN_BY_THE_CODEMOD = "Cannot find module './migrated/";
const ONLY_AT_THE_TOP: ReadonlySet<string> = new Set(['migrate-imports/fallbackReExport']);
const MODULE_MARK = 'export {};';

const IMPORTS: SiteCase = { rule: 'migrate-imports', messageId: 'autoAddImport', code: '' };

function withImports({ rule }: SiteCase, code: string): string {
  return rule.startsWith('migrate-') ? checked(IMPORTS, code).output : code;
}

function plannedExports(): readonly string[] {
  const packages = [...new Set(KNOWN_NAMES.map(({ from }) => from))];
  const shipped = new Map(packages.map((from) => [from, exportsOf(from.slice(SCOPE.length))]));
  return KNOWN_NAMES.filter(({ name, from }) => shipped.get(from)?.has(name) !== true).map(
    ({ name, from }) => `Module '"${from}"' has no exported member '${name}'.`,
  );
}

const sourceOf = (sample: SiteCase, name: string, code: string): TypedSource => ({
  name,
  text: [withImports(sample, code), SAMPLE_TYPES[keyOf(sample)] ?? '', MODULE_MARK].join('\n'),
});

function newProblems(samples: readonly SiteCase[], fixOf = checked): readonly string[] {
  const planned = new Set(plannedExports());
  const files = samples.map((sample, index) => ({
    key: keyOf(sample),
    before: sourceOf(sample, `before-${String(index)}.ts`, sample.code),
    after: sourceOf(sample, `after-${String(index)}.ts`, fixOf(sample, sample.code).output),
  }));
  const found = Map.groupBy(
    typeProblems(files.flatMap(({ before, after }) => [before, after])),
    ({ name }) => name,
  );
  const problemsOf = (file: TypedSource): readonly TypeProblem[] => found.get(file.name) ?? [];
  return files.flatMap(({ key, before, after }) => {
    const known = new Set(problemsOf(before).map(({ text }) => text));
    return problemsOf(after)
      .filter(({ text }) => !known.has(text) && !planned.has(text))
      .filter(({ text }) => !text.startsWith(WRITTEN_BY_THE_CODEMOD))
      .map(({ text }) => `${key}: ${text}`);
  });
}

const succeedSample: SiteCase = {
  rule: 'migrate-error-handling',
  messageId: 'autoOrElse',
  code: "import { orElse } from '@better-effect/core';\norElse(x, fallback);",
};

const replacedBy =
  (output: string): typeof checked =>
  () => ({ reports: [], output, fatal: [] });

describe('the code that a fix writes', () => {
  it('[FOC-01] each output adds no type error to the errors of its sample', () => {
    expect(FIX_CASES.length).toBeGreaterThan(100);
    expect(newProblems(FIX_CASES)).toStrictEqual([]);
  });

  it('[FOC-04] inside a decorated method and inside a class field each output adds no type error', () => {
    const wrapped = [insideDecoratedMethod, insideClassField].flatMap((wrap) =>
      FIX_CASES.filter((sample) => !ONLY_AT_THE_TOP.has(keyOf(sample))).map((sample) => ({
        ...sample,
        code: wrap(sample.code),
      })),
    );

    expect(newProblems(wrapped)).toStrictEqual([]);
  });

  it('[FOC-02] a handler that returns a plain value, a name with no import and broken code are errors with their sample (invalid)', () => {
    const head = "import { orElse } from '@better-effect/core';\n";

    expect(newProblems([succeedSample], replacedBy(`${head}orElse(x, () => 0);`))).toStrictEqual([
      "migrate-error-handling/autoOrElse: Type 'number' is not assignable to type 'AnyOp'.",
    ]);
    expect(newProblems([succeedSample], replacedBy(`${head}orElse(x, made);`))).toStrictEqual([
      "migrate-error-handling/autoOrElse: Cannot find name 'made'.",
    ]);
    expect(newProblems([succeedSample], replacedBy(`${head}orElse(x, fallback;`))).toStrictEqual([
      "migrate-error-handling/autoOrElse: ')' expected.",
    ]);
  });

  it('[FOC-03] no sample and an output that repeats an error of the sample give no error (exceptional)', () => {
    expect(newProblems([])).toStrictEqual([]);
    expect(newProblems([succeedSample], replacedBy(succeedSample.code))).toStrictEqual([]);
  });
});
