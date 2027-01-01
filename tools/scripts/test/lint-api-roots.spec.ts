import { afterEach, describe, expect, it } from '@rstest/core';
import { checkRepository } from '../lint-api.ts';
import {
  BROKEN_ROOTS,
  CHECK_TIMEOUT_MS,
  FACTORY_FILE,
  FACTORY_LINES,
  INDEX_FILE,
  TYPE_ONLY_EXPORTS,
  TYPE_WILDCARD_ROUTES,
  VALUE_WILDCARD_ROUTES,
  brief,
  emittedFunctions,
  lines,
  parameterView,
  required,
} from './support/lint-api-spec-helpers.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { reportOk } from './support/lint-api-entries.ts';

describe('lint-api roots and routes', () => {
  afterEach(removeFixtureRoots);

  for (const { name, build, fragments } of BROKEN_ROOTS) {
    it(
      `[LA-08] a root that cannot be checked gives an ApiCheckError failure: ${name} (exceptional)`,
      () => {
        const root = build();
        const result = checkRepository(root, [], SOURCES);
        expect(result.kind).toBe('failure');
        const error = result.kind === 'failure' ? result.error : undefined;
        expect(error?.name).toBe('ApiCheckError');
        for (const fragment of fragments) expect(error?.message).toContain(fragment);
      },
      CHECK_TIMEOUT_MS,
    );
  }

  for (const [form, exportLine] of TYPE_ONLY_EXPORTS) {
    it(
      `[LA-10] a type-only export is not callable: ${form} (invalid)`,
      () => {
        const root = createFixtureRoot({
          demo: {
            files: {
              'src/index.ts': lines(exportLine),
              'src/factory.ts': lines(
                'export class Factory { constructor(seed: number) {} build(): void {} }',
                'export function make(name: string): void {}',
              ),
            },
          },
        });
        const report = reportOk(root, [], SOURCES);
        expect(
          report.signatures.map(({ name, kind, file, line }) => ({ name, kind, file, line })),
        ).toStrictEqual([
          { name: 'Factory.build', kind: 'method', file: 'packages/demo/src/factory.ts', line: 1 },
        ]);
      },
      CHECK_TIMEOUT_MS,
    );
  }

  it(
    '[LA-11] [regression] a signature a library gives is placed at our declaration (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export class Derived extends Error {}',
          'export const parse: typeof parseInt = parseInt;',
        ),
      });
      const report = reportOk(root, [], SOURCES);
      const shared = { packageName: '@better-effect/demo', file: INDEX_FILE };
      const inherited = { ...shared, name: 'Derived.constructor', kind: 'constructor', line: 1 };
      const message = { name: 'message', typeText: 'string', optional: true, rest: false };
      const sorted = report.signatures.toSorted((left, right) => {
        const nameOrder = left.name.localeCompare(right.name);
        return nameOrder !== 0 ? nameOrder : left.parameters.length - right.parameters.length;
      });
      expect(sorted.map(brief)).toStrictEqual([
        { ...inherited, parameters: [message] },
        {
          ...inherited,
          parameters: [
            message,
            { name: 'options', typeText: 'ErrorOptions', optional: true, rest: false },
          ],
        },
        {
          ...shared,
          name: 'parse',
          kind: 'function',
          line: 2,
          parameters: [
            required('string', 'string'),
            { name: 'radix', typeText: 'number', optional: true, rest: false },
          ],
        },
      ]);
      expect(report.findings).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-12] [regression] a private or protected constructor is not public (valid)',
    () => {
      const root = createFixtureRoot({
        demo: lines(
          'export class Locked { private constructor() {} }',
          'export class Guarded { protected constructor(seed: number) {} }',
          'export function open(): void {}',
        ),
      });
      const report = reportOk(root, [], SOURCES);
      expect(report.signatures.map(({ name, kind, line }) => ({ name, kind, line }))).toStrictEqual(
        [{ name: 'open', kind: 'function', line: 3 }],
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LA-13] [regression] a leading default with a function type is written as the declaration emit writes it (valid)',
    () => {
      const source = lines(
        'export function after(callback: () => void = () => {}, label: string): void {}',
      );
      const report = reportOk(createFixtureRoot({ demo: source }), [], SOURCES);
      expect(report.signatures.map(parameterView)).toStrictEqual([
        {
          name: 'after',
          parameters: [
            { name: 'callback', typeText: '(() => void) | undefined', optional: false },
            { name: 'label', typeText: 'string', optional: false },
          ],
        },
      ]);
      expect(emittedFunctions(source)).toStrictEqual([
        'export declare function after(callback: (() => void) | undefined, label: string): void;',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  for (const [route, files] of TYPE_WILDCARD_ROUTES) {
    it(
      `[LA-14] a name that only a type-only wildcard carries is not callable: ${route} (invalid)`,
      () => {
        const root = createFixtureRoot({
          demo: { files: { ...files, 'src/factory.ts': FACTORY_LINES } },
        });
        const report = reportOk(root, [], SOURCES);
        expect(
          report.signatures.map(({ name, file, line }) => ({ name, file, line })),
        ).toStrictEqual([{ name: 'Factory.build', file: FACTORY_FILE, line: 1 }]);
      },
      CHECK_TIMEOUT_MS,
    );
  }

  for (const [route, files] of VALUE_WILDCARD_ROUTES) {
    it(
      `[LA-15] [regression] a name that a value wildcard carries is callable: ${route} (valid)`,
      () => {
        const root = createFixtureRoot({
          demo: { files: { ...files, 'src/factory.ts': FACTORY_LINES } },
        });
        const report = reportOk(root, [], SOURCES);
        expect(
          report.signatures.map(({ name, file, line }) => ({ name, file, line })),
        ).toStrictEqual([
          { name: 'Factory.build', file: FACTORY_FILE, line: 1 },
          { name: 'Factory.constructor', file: FACTORY_FILE, line: 1 },
          { name: 'make', file: FACTORY_FILE, line: 2 },
        ]);
      },
      CHECK_TIMEOUT_MS,
    );
  }
});
