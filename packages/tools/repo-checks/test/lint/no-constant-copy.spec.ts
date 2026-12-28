import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { SHARED_CONSTANTS } from '../../../../../tools/lint-local/shared-constants.ts';
import { lintRule } from '../../../../../tools/scripts/test/support/local-rule-lint.ts';
import { expectedTagOf, projectFolders } from '../support/ze-factory-tags.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const MODEL = '@better-effect/zf-model';
const PICK = '@better-effect/tools-pick/model';
const CLAIMS = 'ze-factory/domain/claims/src/sample.ts';
const RUN_TIME_COPY = String.raw`const START_STAMP = Object.freeze(/@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u);`;

const messagesOf = (code: string, file = CLAIMS): readonly string[] =>
  lintRule('no-constant-copy', code, file).map(({ message }) => message);

const copyOf = (name: string, shared: string, from: string): string =>
  [
    `"${name}" copies ${shared}: delete it and write import { ${shared} } from '${from}'`,
    'Guide: ai-sdlc/repository/knowledge/code.md',
  ].join('\n');

function allowedTags(tag: string): readonly unknown[] {
  const parsed: unknown = JSON.parse(
    readFileSync(path.join(ROOT, 'tools/scripts/boundaries.json'), 'utf8'),
  );
  const rules: unknown = Reflect.get(Object(parsed), 'rules');
  const found: unknown = Array.isArray(rules)
    ? rules.find((rule: unknown) => Reflect.get(Object(rule), 'sourceTag') === tag)
    : undefined;
  const tags: unknown = Reflect.get(Object(found), 'allowTags');
  return Array.isArray(tags) ? tags : [];
}

describe('no-constant-copy', () => {
  it('[NCC-01] a time unit whose name and value match is reported with the import to write', () => {
    expect(messagesOf('const MINUTE_MS = 60_000;')).toStrictEqual([
      copyOf('MINUTE_MS', 'MINUTE_MS', MODEL),
    ]);
    expect(messagesOf('export const MS_PER_MINUTE = 60 * 1000;')).toStrictEqual([
      copyOf('MS_PER_MINUTE', 'MINUTE_MS', MODEL),
    ]);
    expect(messagesOf('const MILLIS_IN_SECOND = 1000;')).toStrictEqual([
      copyOf('MILLIS_IN_SECOND', 'SECOND_MS', MODEL),
    ]);
    expect(messagesOf('const DAY = 24 * 60 * 60 * 1000;')).toStrictEqual([
      copyOf('DAY', 'DAY_MS', MODEL),
    ]);
    expect(messagesOf('const MS_A_SECOND = 1000;')).toStrictEqual([
      copyOf('MS_A_SECOND', 'SECOND_MS', MODEL),
    ]);
    const files = ['ze-factory/adapters/git/src/sample.ts', 'ze-factory/apps/cli/src/sample.ts'];
    expect(files.flatMap((file) => messagesOf('const MINUTE_MS = 60_000;', file))).toStrictEqual([
      copyOf('MINUTE_MS', 'MINUTE_MS', MODEL),
      copyOf('MINUTE_MS', 'MINUTE_MS', MODEL),
    ]);
  });

  it('[NCC-02] a label word and a git word are reported whatever the name of the constant is', () => {
    expect(messagesOf("const OWNER_WAIT = 'wait:owner';")).toStrictEqual([
      copyOf('OWNER_WAIT', 'WAIT_LABEL', PICK),
    ]);
    expect(messagesOf("const STAGE = 'stage:';")).toStrictEqual([
      copyOf('STAGE', 'STAGE_PREFIX', PICK),
    ]);
    expect(messagesOf("const LOST = 'push-tracking-failed';")).toStrictEqual([
      copyOf('LOST', 'PUSH_TRACKING_FAILED', MODEL),
    ]);
    expect(messagesOf("const REFUSED = 'push-content-refused';")).toStrictEqual([
      copyOf('REFUSED', 'PUSH_CONTENT_REFUSED', MODEL),
    ]);
  });

  it('[NCC-03] the frozen run id time pattern is reported', () => {
    expect(messagesOf(RUN_TIME_COPY)).toStrictEqual([
      copyOf('START_STAMP', 'RUN_ID_TIME_PATTERN', MODEL),
    ]);
  });

  it('[NCC-04] a policy value, another unit and another label are silent', () => {
    const sources = [
      'const LEASE_MS = 60_000;',
      'const GIT_LIMIT_MS = 60_000;',
      'const MINUTE_S = 60;',
      "const LABEL = 'wait:review';",
      'const HOUR_MS = 60_000;',
    ];
    expect(sources.flatMap((code) => messagesOf(code))).toStrictEqual([]);
  });

  it('[NCC-05] the home file is silent for its own constant and not for another one', () => {
    const home = 'ze-factory/contracts/model/src/time-units.ts';
    const unit = 'export const MINUTE_MS = 60_000;';
    expect(messagesOf(unit, home)).toStrictEqual([]);
    expect(messagesOf(unit, path.join(process.cwd(), home))).toStrictEqual([]);
    expect(messagesOf("const REFUSED = 'push-content-refused';", home)).toStrictEqual([
      copyOf('REFUSED', 'PUSH_CONTENT_REFUSED', './push-words.ts'),
    ]);
  });

  it('[NCC-06] a file that may not import the home is silent for that constant', () => {
    const pricing = 'ze-factory/support/pricing/src/price-table.ts';
    const ports = 'ze-factory/contracts/ports/src/sample.ts';
    expect(messagesOf('const DAY_MS = 86_400_000;', pricing)).toStrictEqual([]);
    expect(messagesOf("const OWNER_WAIT = 'wait:owner';", ports)).toStrictEqual([]);
    expect(messagesOf('const DAY_MS = 86_400_000;', 'packages/core/src/a.ts')).toStrictEqual([]);
  });

  it('[NCC-07] a copy inside the package of the home gets a relative import', () => {
    const file = 'ze-factory/contracts/model/src/director-fault.ts';
    expect(messagesOf('const MINUTE_MS = 60_000;', file)).toStrictEqual([
      copyOf('MINUTE_MS', 'MINUTE_MS', './time-units.ts'),
    ]);
  });

  it('[NCC-08] only a plain const at module level with a literal value is read', () => {
    const sources = [
      'let MINUTE_MS = 60_000;',
      'function wait() { const MINUTE_MS = 60_000; }',
      'const { MINUTE_MS } = units;',
      'const MINUTE_MS = 60 * SECOND;',
      'const MINUTE_MS = freeze(60_000);',
      'declare const MINUTE_MS: number;',
    ];
    expect(sources.flatMap((code) => messagesOf(code))).toStrictEqual([]);
  });

  it('[NCC-09] each registry entry equals the export of its home', async () => {
    expect(SHARED_CONSTANTS.map(({ name }) => name)).toStrictEqual([
      'SECOND_MS',
      'MINUTE_MS',
      'HOUR_MS',
      'DAY_MS',
      'WAIT_LABEL',
      'STAGE_PREFIX',
      'PUSH_TRACKING_FAILED',
      'PUSH_CONTENT_REFUSED',
      'RUN_ID_TIME_PATTERN',
    ]);
    for (const { home, name, value } of SHARED_CONSTANTS) {
      const loaded: unknown = await import(pathToFileURL(path.join(ROOT, home)).href);
      const real: unknown = Reflect.get(Object(loaded), name);
      expect(String(real), name).toBe(String(value));
    }
  });

  it('[NCC-10] each folder of a registry entry may import the home by the layer rules', () => {
    expect(SHARED_CONSTANTS).toHaveLength(9);
    const refused = SHARED_CONSTANTS.flatMap(({ folders, home, name }) => {
      const homeTag = expectedTagOf(home.split('/').slice(1, 3).join('/'));
      return projectFolders()
        .filter((folder) => folders.some((start) => `ze-factory/${folder}/`.startsWith(start)))
        .filter((folder) => !allowedTags(expectedTagOf(folder) ?? '').includes(homeTag))
        .map((folder) => `${name}: ${folder}`);
    });
    expect(refused).toStrictEqual([]);
  });

  it('[NCC-11] a typed const and each declarator of one const are read, and a wrapped value is silent', () => {
    expect(messagesOf("const OWNER_WAIT: string = 'wait:owner';")).toStrictEqual([
      copyOf('OWNER_WAIT', 'WAIT_LABEL', PICK),
    ]);
    expect(messagesOf('const MINUTE_MS = 60_000, HOUR_MS = 3_600_000;')).toStrictEqual([
      copyOf('MINUTE_MS', 'MINUTE_MS', MODEL),
      copyOf('HOUR_MS', 'HOUR_MS', MODEL),
    ]);
    const sources = [
      "const OWNER_WAIT = 'wait:owner' as const;",
      'const OWNER_WAIT = `wait:owner`;',
      'const OWNER_WAIT = Object.freeze();',
      "const OWNER_WAIT = Object.freeze('wait:owner', 1);",
      "const OWNER_WAIT = Object['freeze']('wait:owner');",
      "const WORDS = { owner: 'wait:owner' };",
    ];
    expect(sources.flatMap((code) => messagesOf(code))).toStrictEqual([]);
  });

  it('[NCC-12] the limits of the process rules hold no copy of a time unit', () => {
    const file = 'ze-factory/domain/process-rules/src/limits.ts';
    expect(messagesOf(readFileSync(path.join(ROOT, file), 'utf8'), file)).toStrictEqual([]);
  });

  it('[NCC-13] a declaration of a value that lives elsewhere is silent, and a plain const beside it is reported', () => {
    const sources = [
      'declare const MINUTE_MS = 60_000;',
      'export declare const MINUTE_MS = 60_000;',
      "declare const OWNER_WAIT = 'wait:owner';",
      "export declare const OWNER_WAIT = 'wait:owner';",
      "declare module 'external-clock' { export const MINUTE_MS = 60_000; }",
      "declare module 'external-clock' { const MINUTE_MS = 60_000; }",
      'declare global { const MINUTE_MS = 60_000; }',
      'namespace Clock { export const MINUTE_MS = 60_000; }',
    ];
    expect(sources.flatMap((code) => messagesOf(code))).toStrictEqual([]);
    const types = 'ze-factory/domain/claims/src/clock.d.ts';
    expect(messagesOf('export const MINUTE_MS = 60_000;', types)).toStrictEqual([]);
    expect(
      messagesOf('declare const DAY_MS = 86_400_000; const MINUTE_MS = 60_000;'),
    ).toStrictEqual([copyOf('MINUTE_MS', 'MINUTE_MS', MODEL)]);
  });

  it('[NCC-14] a string with the text of the run id pattern is silent, and the pattern itself is reported', () => {
    const text = String.raw`'/@(\\d{4})(\\d{2})(\\d{2})T(\\d{2})(\\d{2})(\\d{2})Z$/u'`;
    const pattern = String.raw`/@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/`;
    const silent = [
      `const EXAMPLE: string = ${text};`,
      `export const EXAMPLE = ${text};`,
      `const EXAMPLE = Object.freeze(${text});`,
      `const STAMP = ${pattern}gu;`,
    ];
    expect(silent.flatMap((code) => messagesOf(code))).toStrictEqual([]);
    expect(messagesOf(`const STAMP = ${pattern}u;`)).toStrictEqual([
      copyOf('STAMP', 'RUN_ID_TIME_PATTERN', MODEL),
    ]);
  });

  it('[NCC-15] a value from a local Object is silent, and a value that the global Object freezes is reported', () => {
    const minute = 'const MINUTE_MS = Object.freeze(60_000);';
    const owner = "const OWNER_WAIT = Object.freeze('wait:owner');";
    const silent = [
      "const Object = { freeze: (word: string) => word.length }; const LENGTH = Object.freeze('wait:owner');",
      `import { clock as Object } from './clock.ts'; export ${minute}`,
      `import Object from './clock.ts'; ${minute}`,
      `class Object { static freeze() { return 1; } } ${minute}`,
      `declare const Object: Clock; ${minute}`,
      `{ var Object = clock; } ${minute}`,
      'const globalThis = clock; const MINUTE_MS = globalThis.Object.freeze(60_000);',
    ];
    expect(silent.flatMap((code) => messagesOf(code))).toStrictEqual([]);
    const reported = [
      `export ${owner}`,
      `interface Object { readonly word: string } ${owner}`,
      `{ const Object = clock; } ${owner}`,
      "const OWNER_WAIT = globalThis.Object.freeze('wait:owner');",
    ];
    const copy = copyOf('OWNER_WAIT', 'WAIT_LABEL', PICK);
    expect(reported.map((code) => messagesOf(code))).toStrictEqual(reported.map(() => [copy]));
  });
});
