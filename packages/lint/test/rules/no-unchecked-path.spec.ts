import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import {
  ARGV,
  lines,
  PARAMS_NAME,
  PATH,
  READ_FILE,
  READ_SYNC,
  reported,
  ROOT,
} from '../support/unchecked-path-cases.ts';
import { noUncheckedPathRule } from '../../src/rules/no-unchecked-path.ts';

const invalid: InvalidCase[] = [
  reported(
    'NUP-5132-1',
    '[regression] the body of the request member of a context is reported @DL-247',
    lines(READ_FILE, 'export const load = (ctx) => readFile(ctx.request.body.file);'),
    { call: 'readFile', source: 'ctx.request.body', argument: 'ctx.request.body.file' },
  ),
  reported(
    'NUP-5132-2',
    '[regression] an argument of argv imported from process without the prefix is reported @DL-247',
    lines(READ_SYNC, "import { argv } from 'process';", 'readFileSync(argv[2]);'),
    { call: 'readFileSync', source: 'argv', argument: 'argv[2]' },
  ),
  reported(
    'NUP-5132-3',
    '[regression] an argument of process imported from process without the prefix is reported @DL-247',
    lines(READ_SYNC, "import process from 'process';", 'readFileSync(process.argv[2]);'),
    { call: 'readFileSync', source: 'process.argv', argument: 'process.argv[2]' },
  ),
  reported(
    'NUP-5132-7',
    '[regression] a query pattern as the path of readFile is reported @DL-247',
    lines(READ_FILE, 'export const load = (req) => readFile(req.query.pattern);'),
    { call: 'readFile', source: 'req.query', argument: 'req.query.pattern' },
  ),
  reported(
    'NUP-01',
    'a request parameter as the path of a named import is reported on the argument',
    lines(READ_FILE, 'export const load = (req) => readFile(req.params.name);'),
    { call: 'readFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-01',
    'a local name of the import is the callee in the report',
    lines(
      "import { readFile as read } from 'node:fs/promises';",
      'export const load = (req) => read(req.params.name);',
    ),
    { call: 'read', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'the promises member of the default import is an fs call',
    lines(
      "import fs from 'node:fs';",
      'export const load = (req) => fs.promises.readFile(req.params.name);',
    ),
    { call: 'fs.promises.readFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'a sync function of the default import is an fs call',
    lines(
      "import fs from 'node:fs';",
      'export const load = (req) => fs.readFileSync(req.params.name);',
    ),
    { call: 'fs.readFileSync', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'a sync function of the namespace import is an fs call',
    lines(
      "import * as fs from 'node:fs';",
      'export const load = (req) => fs.readFileSync(req.params.name);',
    ),
    { call: 'fs.readFileSync', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'the promises member of the namespace import is an fs call',
    lines(
      "import * as fs from 'node:fs';",
      'export const load = (req) => fs.promises.readFile(req.params.name);',
    ),
    { call: 'fs.promises.readFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'the module fs without the prefix counts',
    lines(
      "import { readFileSync } from 'fs';",
      'export const load = (req) => readFileSync(req.params.name);',
    ),
    { call: 'readFileSync', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'the module fs/promises without the prefix counts',
    lines(
      "import { readFile } from 'fs/promises';",
      'export const load = (req) => readFile(req.params.name);',
    ),
    { call: 'readFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'the named import promises with a local name is the promise API',
    lines(
      "import { promises as fs } from 'node:fs';",
      'export const load = (req) => fs.readFile(req.params.name);',
    ),
    { call: 'fs.readFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-02',
    'the named import promises with its own name is the promise API',
    lines(
      "import { promises } from 'node:fs';",
      'export const load = (req) => promises.readFile(req.params.name);',
    ),
    { call: 'promises.readFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-03',
    'a query value of a parameter named request is reported',
    lines(READ_FILE, 'export const load = (request) => readFile(request.query.file);'),
    { call: 'readFile', source: 'request.query', argument: 'request.query.file' },
  ),
  reported(
    'NUP-03',
    'a body value is reported',
    lines(READ_FILE, 'export const load = (req) => readFile(req.body.path);'),
    { call: 'readFile', source: 'req.body', argument: 'req.body.path' },
  ),
  reported(
    'NUP-03',
    'a parameter that a method of the request member gives is reported',
    lines(READ_FILE, "export const load = (c) => readFile(c.req.param('name'));"),
    { call: 'readFile', source: 'c.req.param', argument: "c.req.param('name')" },
  ),
  reported(
    'NUP-03',
    'a field of the awaited JSON body is reported',
    lines(
      READ_FILE,
      'export async function load(request) {',
      '  return readFile((await request.json()).file);',
      '}',
    ),
    { call: 'readFile', source: 'request.json', argument: '(await request.json()).file' },
  ),
  reported(
    'NUP-04',
    'a search parameter of the request URL is reported with the URL as the source',
    lines(
      READ_FILE,
      "export const load = (request) => readFile(new URL(request.url).searchParams.get('file'));",
    ),
    { call: 'readFile', source: 'request.url', argument: 'new URL(' },
  ),
  reported(
    'NUP-05',
    'a path parameter of a serverless event is reported',
    lines(READ_FILE, 'export const handler = (event) => readFile(event.pathParameters?.name);'),
    { call: 'readFile', source: 'event.pathParameters', argument: 'event.pathParameters?.name' },
  ),
  reported(
    'NUP-05',
    'a query value of a serverless event is reported',
    lines(
      READ_FILE,
      'export const handler = (event) => readFile(event.queryStringParameters.file);',
    ),
    {
      call: 'readFile',
      source: 'event.queryStringParameters',
      argument: 'event.queryStringParameters.file',
    },
  ),
  reported(
    'NUP-06',
    'an argument of the global process is reported',
    lines(READ_SYNC, 'readFileSync(process.argv[2]);'),
    { call: 'readFileSync', source: 'process.argv', argument: 'process.argv[2]' },
  ),
  reported(
    'NUP-06',
    'the last argument of an imported argv is reported',
    lines(READ_SYNC, ARGV, 'readFileSync(argv.at(-1));'),
    { call: 'readFileSync', source: 'argv', argument: 'argv.at(-1)' },
  ),
  reported(
    'NUP-06',
    'an argument of an imported process is reported',
    lines(READ_SYNC, "import process from 'node:process';", 'readFileSync(process.argv[2]);'),
    { call: 'readFileSync', source: 'process.argv', argument: 'process.argv[2]' },
  ),
  reported(
    'NUP-06',
    'an argument that an array pattern takes out of argv is reported',
    lines(READ_SYNC, 'const [, , file] = process.argv;', 'readFileSync(file);'),
    { call: 'readFileSync', source: 'process.argv', argument: 'file' },
  ),
  reported(
    'NUP-07',
    'each argument that a loop reads is reported',
    lines(READ_SYNC, ARGV, 'for (const file of argv.slice(2)) readFileSync(file);'),
    { call: 'readFileSync', source: 'argv', argument: 'file' },
  ),
  reported(
    'NUP-08',
    'the second path of rename is reported on that argument',
    lines(
      "import { rename } from 'node:fs/promises';",
      "export const move = (req) => rename('upload.tmp', req.params.name);",
    ),
    { call: 'rename', ...PARAMS_NAME },
  ),
  reported(
    'NUP-08',
    'the second path of copyFile is reported on that argument',
    lines(
      "import { copyFile } from 'node:fs/promises';",
      "export const copy = (req) => copyFile('template.txt', req.params.name);",
    ),
    { call: 'copyFile', ...PARAMS_NAME },
  ),
  reported(
    'NUP-08',
    'the second path of symlink is reported on that argument',
    lines(
      "import { symlink } from 'node:fs/promises';",
      "export const link = (req) => symlink('current', req.params.name);",
    ),
    { call: 'symlink', ...PARAMS_NAME },
  ),
  reported(
    'NUP-08',
    'two user-supplied paths of one call give one report for each argument',
    lines(
      "import { rename } from 'node:fs/promises';",
      'export const move = (req) => rename(req.params.from, req.body.to);',
    ),
    { call: 'rename', source: 'req.params', argument: 'req.params.from' },
    { call: 'rename', source: 'req.body', argument: 'req.body.to' },
  ),
  reported(
    'NUP-09',
    'a template that holds the value is reported',
    lines(READ_FILE, 'export const load = (req) => readFile(`/srv/files/${req.params.name}`);'),
    { call: 'readFile', source: 'req.params', argument: '`/srv/files/' },
  ),
  reported(
    'NUP-09',
    'a text joined with + that holds the value is reported',
    lines(READ_FILE, "export const load = (req) => readFile('/srv/files/' + req.params.name);"),
    { call: 'readFile', source: 'req.params', argument: "'/srv/files/' +" },
  ),
  reported(
    'NUP-10',
    'path.join does not clear the value in a route handler',
    lines(
      READ_FILE,
      PATH,
      ROOT,
      "app.get('/files/:name', async (req) => readFile(path.join(ROOT, req.params.name), 'utf8'));",
    ),
    { call: 'readFile', source: 'req.params', argument: 'path.join(' },
  ),
  reported(
    'NUP-10',
    'path.resolve does not clear the value',
    lines(
      READ_FILE,
      PATH,
      ROOT,
      'export const load = (req) => readFile(path.resolve(ROOT, req.params.name));',
    ),
    { call: 'readFile', source: 'req.params', argument: 'path.resolve(' },
  ),
  reported(
    'NUP-10',
    'path.normalize does not clear the value',
    lines(
      READ_FILE,
      PATH,
      'export const load = (req) => readFile(path.normalize(req.params.name));',
    ),
    { call: 'readFile', source: 'req.params', argument: 'path.normalize(' },
  ),
  reported(
    'NUP-10',
    'path.basename does not clear the value',
    lines(
      READ_FILE,
      PATH,
      'export const load = (req) => readFile(path.basename(req.params.name));',
    ),
    { call: 'readFile', source: 'req.params', argument: 'path.basename(' },
  ),
  reported(
    'NUP-10',
    'a joined path is followed through a constant',
    lines(
      READ_FILE,
      PATH,
      ROOT,
      'export function load(req) {',
      '  const file = path.join(ROOT, req.params.name);',
      '  return readFile(file);',
      '}',
    ),
    { call: 'readFile', source: 'req.params', argument: 'file' },
  ),
  reported(
    'NUP-10',
    'a joined path is followed through a pattern that takes the part out of the request',
    lines(
      READ_FILE,
      PATH,
      ROOT,
      'export function load(req) {',
      '  const { params } = req;',
      '  return readFile(path.join(ROOT, params.name));',
      '}',
    ),
    { call: 'readFile', source: 'req.params', argument: 'path.join(' },
  ),
  reported(
    'NUP-23',
    '[regression] a selected request after a spread reaches fs',
    lines(
      READ_FILE,
      'export const load = (req, more) => readFile([...more, req].slice(-1)[0].params.name);',
    ),
    { call: 'readFile', source: 'req.params', argument: '[...more, req]' },
  ),
  reported(
    'NUP-25',
    '[regression] a missing entry uses the request default',
    lines(
      READ_FILE,
      'export function load(req) {',
      '  const [file = req.params.name] = [];',
      '  return readFile(file);',
      '}',
    ),
    { call: 'readFile', source: 'req.params', argument: 'file' },
  ),
];

runRuleCases(
  'no-unchecked-path',
  noUncheckedPathRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
