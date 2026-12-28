import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { eslintPluginOf } from '../harness.ts';
import { noUncheckedPathRule } from '../../src/rules/no-unchecked-path.ts';

const reportsOf = (body: string): number =>
  new Linter({ configType: 'flat' }).verify(
    [
      "import { readFile } from 'node:fs/promises';",
      "import path from 'node:path';",
      "import { resolveWithin } from './airlocks/fs.ts';",
      'export async function load(req, ctx, event, config, more) {',
      body,
      '}',
    ].join('\n'),
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { probe: eslintPluginOf({ rules: { rule: noUncheckedPathRule } }) },
      rules: { 'probe/rule': 'error' },
    },
    { filename: 'src/files.ts' },
  ).length;

const read = (expression: string): string => `return readFile(${expression});`;

const checked = 'const file = await resolveWithin(config.root, req.params.name);';

const doubled = (first: string): string =>
  [
    `const a0 = [${first}];`,
    ...Array.from({ length: 18 }, (_, at) => `const a${at + 1} = [...a${at}, ...a${at}];`),
    'const paths = [...a18];',
  ].join('\n');

const unsafe: readonly string[] = [
  read('[...more, req].slice(-1)[0].params.name'),
  read('[...more, req].slice(0).at(-1).params.name'),
  read('[...more, event].slice(-1).at(0).rawPath'),
  `const [c] = [...more, ctx].slice(-1); ${read('c.request.query.file')}`,
  `const [, ...rest] = [config, ...more, req]; ${read('path.join(config.root, rest.at(-1).params.file)')}`,
  read('[req, ...more].slice(0, 1).at(-1).params.file'),
  read('[req.params.name, ...more].slice(0, 1).at(-1)'),
  read("[...more, req.params.name, 'safe'].slice(0).at(-2)"),
  read('[...more, req.params.name].slice(0).at(-1)'),
  read('[...more, req].at(-1).params.name'),
  read('[req, ...more].slice(0, 1)[0].params.file'),
  `const [c] = [ctx, ...more].slice(0, 1); ${read('c.request.query.file')}`,
  read('[event, ...more].slice(0, 1).at(0).rawPath'),
  `const [, ...rest] = [config, req, ...more]; ${read('path.join(config.root, rest[0].params.file)')}`,
  read('[config.path, ...req.body.files].slice(1)[0]'),
  'const [file = req.params.name] = []; return readFile(file);',
  'const [file = req.params.name] = [...more]; return readFile(file);',
  'const [file = req.params.name] = [config.path]; return readFile(file);',
  "const [file = req.params.name] = ['safe'].slice(1); return readFile(file);",
  `${doubled('req.params.name')}\n${read('paths.slice(1).at(-1)')}`,
  `${doubled('req.params.name')}\nconst [file = 'safe'] = paths; return readFile(file);`,
  `const items = [req.params.name, 'safe']; ${read('items.slice(0, 1).at(-1)')}`,
];

const safe: readonly string[] = [
  read("[...req.body.files, 'safe'].slice(-1)[0]"),
  read("[...req.body.files, 'safe'].at(-1)"),
  `${checked} ${read('[...req.body.files, file].at(-1)')}`,
  read("[...req.body.files, config.path, 'safe'].at(-2)"),
  read("[...req.body.files, config.path, 'safe'].slice(-2, -1)[0]"),
  read('[req.params.name, ...more, config.path].slice(-1).at(0)'),
  'const [file] = [...req.body.files, config.path].slice(-1); return readFile(file);',
  `const tail = [...req.body.files, config.path]; ${read('[...tail].at(-1)')}`,
  read("[...more, 'safe', req.params.name][0] ?? 'safe'"),
  read("[...more, 'safe', req.params.name].slice(0, 1)[0]"),
  `const inner = [config.path, ...more]; ${read('[...inner, req.params.name][0]')}`,
  read('path.join(...[config.path, ...req.body.files].slice(0, 1))'),
  'for (const file of [config.path, ...req.body.files].slice(0, 1)) await readFile(file);',
  'for (const file of [req.params.name, ...more].slice(0, 0)) await readFile(file);',
  read("[req.params.name, ...more].slice(0, 0).join('/')"),
  read("[req.params.name, 'safe'].at(-3) ?? 'safe'"),
  read("['safe', req.params.name][-1] ?? 'safe'"),
  read('[config.path, ...req.body.files].slice(0, 1)[0]'),
  `${checked} ${read('[file, ...req.body.files].slice(0, 1)[0]')}`,
  read("['safe', ...req.body.files].slice(0, 1).at(0)"),
  `const [, ...rest] = [req.params.name, config.path, ...more]; ${read('rest[0]')}`,
  read("[req.params.name, ...more].slice(0, 0).at(0) ?? 'safe'"),
  "const [file = req.params.name] = ['safe', ...more]; return readFile(file);",
  "const [file = req.params.name] = ['safe', config.path].slice(0, 1); return readFile(file);",
  "const [file = req.params.name] = ['safe']; return readFile(file);",
  "const name = 'safe'; const [file = req.params.name] = [name]; return readFile(file);",
  "const { file = req.params.name } = { file: 'safe' }; return readFile(file);",
  `${doubled('config.path')}\n${read('paths[0]')}`,
  `const items = ['safe', req.params.name]; ${read('items.slice(0, 1)[1]')}`,
  `const items = [req.params.name]; ${read('items.slice(1).at(-1)')}`,
  read('process.argv.slice(0, 2)[2]'),
  read('process.argv.at(1)'),
  "const index = '1'; return readFile(process.argv[index]);",
];

describe('probe', () => {
  it.each(unsafe.map((body) => [body.slice(-90), body]))('reports once: %s', (_, body) => {
    expect(reportsOf(body)).toBe(1);
  });
  it.each(safe.map((body) => [body.slice(-90), body]))('is clean: %s', (_, body) => {
    expect(reportsOf(body)).toBe(0);
  });
});
