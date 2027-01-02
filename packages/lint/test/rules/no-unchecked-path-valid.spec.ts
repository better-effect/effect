import { FILE } from '../support/unchecked-path-cases.ts';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { eslintPluginOf, runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
import {
  lines,
  silent,
  ID,
  PLUGIN,
  READ_FILE,
  PATH,
  ARGV,
  RESOLVE_WITHIN,
  ROOT,
} from '../support/unchecked-path-cases.ts';
import { noUncheckedPathRule } from '../../src/rules/no-unchecked-path.ts';

const valid: ValidCase[] = [
  silent(
    'NUP-5132-4',
    '[regression] a field of a destructured params parameter is clean @DL-247',
    lines(READ_FILE, 'export const load = ({ params }) => readFile(params.name);'),
  ),
  silent(
    'NUP-5132-5',
    '[regression] a request that the parameter pattern takes out is clean @DL-247',
    lines(READ_FILE, 'export const load = ({ req }) => readFile(req.params.name);'),
  ),
  silent(
    'NUP-5132-6',
    '[regression] a query pattern of glob is clean @DL-247',
    lines(
      "import { glob } from 'node:fs/promises';",
      'export const load = (req) => glob(req.query.pattern);',
    ),
  ),
  silent(
    'NUP-11',
    'the awaited result of resolveWithin is clean',
    lines(
      READ_FILE,
      RESOLVE_WITHIN,
      ROOT,
      'export async function load(req) {',
      '  const file = await resolveWithin(ROOT, req.params.name);',
      '  return readFile(file);',
      '}',
    ),
  ),
  silent(
    'NUP-11',
    'the result of resolveWithin that use gives is clean',
    lines(
      READ_FILE,
      RESOLVE_WITHIN,
      ROOT,
      'export const load = (req) => async ({ use }) => {',
      '  const file = await use(resolveWithin(ROOT, req.params.name));',
      '  return readFile(file);',
      '};',
    ),
  ),
  silent(
    'NUP-11',
    'the result of resolveWithin that the use member of a context gives is clean',
    lines(
      READ_FILE,
      RESOLVE_WITHIN,
      ROOT,
      'export const load = (req) => async (ctx) =>',
      '  readFile(await ctx.use(resolveWithin(ROOT, req.params.name)));',
    ),
  ),
  silent('NUP-12', 'a literal path is clean', lines(READ_FILE, "readFile('settings.json');")),
  silent(
    'NUP-12',
    'a path joined from the folder of the module is clean',
    lines(READ_FILE, PATH, "readFile(path.join(import.meta.dirname, 'x'));"),
  ),
  silent(
    'NUP-13',
    'an environment variable is config and is clean',
    lines(READ_FILE, 'readFile(process.env.DATA_DIR);'),
  ),
  silent(
    'NUP-13',
    'a field of a config object is clean',
    lines(READ_FILE, 'export const load = (config) => readFile(config.root);'),
  ),
  silent(
    'NUP-14',
    'the first entry of argv is the runtime and is clean',
    lines("import { realpathSync } from 'node:fs';", ARGV, 'realpathSync(argv[0]);'),
  ),
  silent(
    'NUP-14',
    'the second entry of argv is the script and is clean',
    lines("import { realpathSync } from 'node:fs';", ARGV, 'realpathSync(argv[1]);'),
  ),
  silent(
    'NUP-14',
    'the first two entries that an array pattern takes out of argv are clean',
    lines(
      "import { realpathSync } from 'node:fs';",
      'const [runtime, script] = process.argv;',
      'realpathSync(runtime);',
      'realpathSync(script);',
    ),
  ),
  silent(
    'NUP-15',
    'a user-supplied value as the data of writeFile is clean',
    lines(
      "import { writeFile } from 'node:fs/promises';",
      "export const save = (req) => writeFile('out.txt', req.body);",
    ),
  ),
  silent(
    'NUP-15',
    'a path that a user-supplied key finds in an own table is clean',
    lines(
      READ_FILE,
      "const TABLE = { help: 'help.txt' };",
      'export const load = (req) => readFile(TABLE[req.params.name]);',
    ),
  ),
  silent(
    'NUP-16',
    'a module constant named request is no source',
    lines(READ_FILE, "const request = { url: 'help.txt' };", 'readFile(request.url);'),
  ),
  silent(
    'NUP-16',
    'a local function named readFile is no fs call',
    lines(
      'function readFile(name) {',
      '  return name;',
      '}',
      'export const load = (req) => readFile(req.params.name);',
    ),
  ),
  silent(
    'NUP-16',
    'a parameter that hides the imported readFile is no fs call',
    lines(READ_FILE, 'export const load = (req, readFile) => readFile(req.params.name);'),
  ),
  silent(
    'NUP-16',
    'the path of a file watcher event is no source',
    lines(READ_FILE, 'export const onChange = (event) => readFile(event.path);'),
  ),
  silent(
    'NUP-17',
    'a value that a let holds is not followed',
    lines(
      READ_FILE,
      'export function load(req) {',
      '  let file = req.params.name;',
      '  return readFile(file);',
      '}',
    ),
  ),
  silent(
    'NUP-17',
    'a value that goes in through the parameter of another function is not followed',
    lines(
      READ_FILE,
      'const readNamed = (name) => readFile(name);',
      'export const load = (req) => readNamed(req.params.name);',
    ),
  ),
  silent(
    'NUP-17',
    'the result of another function is not followed',
    lines(
      READ_FILE,
      "import { checked } from './checked.ts';",
      'export const load = (req) => readFile(checked(req.params.name));',
    ),
  ),
  silent(
    'NUP-17',
    'the length of a value is not followed',
    lines(READ_FILE, 'export const load = (req) => readFile(String(req.params.name.length));'),
  ),
  silent(
    'NUP-18',
    'a constant that names itself is clean and the rule ends',
    lines(READ_FILE, 'const a = a;', 'readFile(a);'),
  ),
  silent(
    'NUP-18',
    'two constants that name each other are clean and the rule ends',
    lines(READ_FILE, 'const a = b;', 'const b = a;', 'readFile(a);'),
  ),
  silent(
    'NUP-22',
    '[regression] a fixed suffix after a request spread stays clean',
    lines(READ_FILE, "export const load = (req) => readFile([...req.body.files, 'safe'].at(-1));"),
  ),
  silent(
    'NUP-24',
    '[regression] a defined entry skips the request default',
    lines(
      READ_FILE,
      'export function load(req, more) {',
      "  const [file = req.params.name] = ['safe', ...more];",
      '  return readFile(file);',
      '}',
    ),
  ),
];

runRuleCases(ID, noUncheckedPathRule, { valid, invalid: [] }, { hosts: ['eslint', 'oxlint'] });

describe('[no-unchecked-path] message', () => {
  it('[NUP-19] the rendered message names the source and the call and links to the recipe', () => {
    const linter = new Linter({ configType: 'flat' });
    const messages = linter.verify(
      lines(READ_FILE, 'export const load = (req) => readFile(req.params.name);'),
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { [PLUGIN]: eslintPluginOf({ rules: { [ID]: noUncheckedPathRule } }) },
        rules: { [`${PLUGIN}/${ID}`]: 'error' },
      },
      { filename: FILE },
    );
    expect(messages.map((message) => message.message)).toStrictEqual([
      '`readFile` gets its path from `req.params`, which a user supplies, so `..` and a link can reach a file outside the intended folder. Fix: Call `resolveWithin(root, input)` from `airlocks/fs.ts` on the value and pass the path it returns to `readFile`. Guide: https://github.com/better-effect/effect/blob/main/docs/migration/file-system-airlocks.md#resolvewithin',
    ]);
  });
});
