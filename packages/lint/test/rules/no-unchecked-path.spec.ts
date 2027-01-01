import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { panic } from '@better-effect/kernel';
import { eslintPluginOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noUncheckedPathRule } from '../../src/rules/no-unchecked-path.ts';

const ID = 'no-unchecked-path';
const MESSAGE_ID = 'uncheckedPath';
const FILE = 'src/files.ts';
const PLUGIN = 'probe';

const lines = (...rows: string[]): string => rows.join('\n');

const READ_FILE = "import { readFile } from 'node:fs/promises';";
const READ_SYNC = "import { readFileSync } from 'node:fs';";
const PATH = "import path from 'node:path';";
const ARGV = "import { argv } from 'node:process';";
const RESOLVE_WITHIN = "import { resolveWithin } from './airlocks/fs.ts';";
const ROOT = "const ROOT = '/srv/files';";

interface Found {
  readonly call: string;
  readonly source: string;
  readonly argument: string;
}

function positionOf(code: string, finding: Found): readonly [number, number] {
  const start = code.indexOf(`${finding.call}(`);
  const index = start < 0 ? -1 : code.indexOf(finding.argument, start + finding.call.length + 1);
  if (index < 0) {
    return panic(new Error(`the case holds no "${finding.argument}" in a call of ${finding.call}`));
  }
  const before = code.slice(0, index);
  return [before.split('\n').length, index - (before.lastIndexOf('\n') + 1) + 1];
}

function found(code: string, finding: Found): ExpectedReport {
  const [line, column] = positionOf(code, finding);
  return reportAt(MESSAGE_ID, line, column, { source: finding.source, call: finding.call });
}

function reported(
  id: string,
  name: string,
  code: string,
  ...findings: readonly Found[]
): InvalidCase {
  return {
    name: `[${id}] ${name}`,
    code,
    filename: FILE,
    errors: findings.map((finding) => found(code, finding)),
    output: null,
  };
}

function silent(id: string, name: string, code: string): ValidCase {
  return { name: `[${id}] ${name}`, code, filename: FILE };
}

const PARAMS_NAME = { source: 'req.params', argument: 'req.params.name' };

const ONE_PATH_CALLS: readonly string[] = [
  'access',
  'appendFile',
  'appendFileSync',
  'chmod',
  'chown',
  'createReadStream',
  'createWriteStream',
  'exists',
  'existsSync',
  'lstat',
  'mkdir',
  'mkdirSync',
  'mkdtemp',
  'open',
  'openAsBlob',
  'openSync',
  'opendir',
  'readdir',
  'readdirSync',
  'readlink',
  'realpath',
  'realpathSync',
  'rm',
  'rmSync',
  'rmdir',
  'stat',
  'statSync',
  'statfs',
  'truncate',
  'unlink',
  'unlinkSync',
  'utimes',
  'watch',
  'watchFile',
  'writeFile',
  'writeFileSync',
];

const TWO_PATH_CALLS: readonly string[] = [
  'copyFile',
  'copyFileSync',
  'cp',
  'cpSync',
  'link',
  'linkSync',
  'renameSync',
  'symlink',
  'symlinkSync',
];

const REQUEST_PARTS: readonly string[] = [
  'queries',
  'parseBody',
  'header',
  'headers',
  'cookies',
  'text',
  'formData',
];

const EVENT_PARTS: readonly string[] = [
  'body',
  'multiValueQueryStringParameters',
  'rawPath',
  'rawQueryString',
  'headers',
  'cookies',
  'Records',
];

const onePathCases: readonly InvalidCase[] = ONE_PATH_CALLS.map((call) =>
  reported(
    'NUP-01',
    `the path of ${call} is reported`,
    lines(
      `import { ${call} } from 'node:fs';`,
      `export const run = (req) => ${call}(req.params.name);`,
    ),
    { call, ...PARAMS_NAME },
  ),
);

const twoPathCases: readonly InvalidCase[] = TWO_PATH_CALLS.map((call) =>
  reported(
    'NUP-08',
    `both paths of ${call} are reported`,
    lines(
      `import { ${call} } from 'node:fs';`,
      `export const run = (req) => ${call}(req.params.from, req.body.to);`,
    ),
    { call, source: 'req.params', argument: 'req.params.from' },
    { call, source: 'req.body', argument: 'req.body.to' },
  ),
);

const requestPartCases: readonly InvalidCase[] = REQUEST_PARTS.map((part) =>
  reported(
    'NUP-03',
    `the request part ${part} is reported`,
    lines(READ_FILE, `export const load = (req) => readFile(req.${part}.file);`),
    { call: 'readFile', source: `req.${part}`, argument: `req.${part}.file` },
  ),
);

const eventPartCases: readonly InvalidCase[] = EVENT_PARTS.map((part) =>
  reported(
    'NUP-05',
    `the event part ${part} is reported`,
    lines(READ_FILE, `export const handler = (event) => readFile(event.${part}.file);`),
    { call: 'readFile', source: `event.${part}`, argument: `event.${part}.file` },
  ),
);

function followed(
  id: string,
  name: string,
  expression: string,
  ...setup: readonly string[]
): InvalidCase {
  return reported(
    id,
    name,
    lines(
      READ_FILE,
      ...setup,
      ROOT,
      `export const load = (req, ready) => readFile(${expression});`,
    ),
    { call: 'readFile', source: 'req.params', argument: expression },
  );
}

const expressionCases: readonly InvalidCase[] = [
  followed('NUP-09', 'a value with a ?? default is reported', "req.params.name ?? 'index.html'"),
  followed('NUP-09', 'a value with a || default is reported', "req.params.name || 'index.html'"),
  followed('NUP-09', 'a value on the right of && is reported', 'ready && req.params.name'),
  followed(
    'NUP-09',
    'a value in a branch of a conditional is reported',
    "ready ? req.params.name : 'index.html'",
  ),
  followed(
    'NUP-09',
    'a value in an array literal is reported',
    "[ROOT, req.params.name].join('/')",
  ),
  followed(
    'NUP-09',
    'a value that a spread passes to path.join is reported',
    'path.join(...req.params.parts)',
    PATH,
  ),
  followed('NUP-09', 'a value with a type assertion is reported', 'req.params.name as string'),
  followed('NUP-09', 'a value with a non-null assertion is reported', 'req.params.name!'),
];

const joinImportCases: readonly InvalidCase[] = [
  followed(
    'NUP-10',
    'join as a named import does not clear the value',
    'join(ROOT, req.params.name)',
    "import { join } from 'node:path';",
  ),
  followed(
    'NUP-10',
    'join with a local name does not clear the value',
    'joinPath(ROOT, req.params.name)',
    "import { join as joinPath } from 'node:path';",
  ),
  followed(
    'NUP-10',
    'join of the namespace import does not clear the value',
    'path.join(ROOT, req.params.name)',
    "import * as path from 'node:path';",
  ),
  followed(
    'NUP-10',
    'join of the default import of path without the prefix does not clear the value',
    'path.join(ROOT, req.params.name)',
    "import path from 'path';",
  ),
  followed(
    'NUP-10',
    'join as a named import of path without the prefix does not clear the value',
    'join(ROOT, req.params.name)',
    "import { join } from 'path';",
  ),
];

const passThroughCases: readonly InvalidCase[] = [
  followed(
    'NUP-10',
    'path.relative does not clear the value',
    'path.relative(ROOT, req.params.name)',
    PATH,
  ),
  followed(
    'NUP-10',
    'path.dirname does not clear the value',
    'path.dirname(req.params.name)',
    PATH,
  ),
  followed(
    'NUP-10',
    'path.toNamespacedPath does not clear the value',
    'path.toNamespacedPath(req.params.name)',
    PATH,
  ),
  reported(
    'NUP-10',
    'path.format does not clear the value',
    lines(READ_FILE, PATH, 'export const load = (req) => readFile(path.format(req.body));'),
    { call: 'readFile', source: 'req.body', argument: 'path.format(' },
  ),
  followed(
    'NUP-10',
    'fileURLToPath does not clear the value',
    'fileURLToPath(req.params.name)',
    "import { fileURLToPath } from 'node:url';",
  ),
  followed(
    'NUP-10',
    'pathToFileURL does not clear the value',
    'pathToFileURL(req.params.name)',
    "import { pathToFileURL } from 'node:url';",
  ),
  followed('NUP-10', 'String does not clear the value', 'String(req.params.name)'),
  followed('NUP-10', 'decodeURI does not clear the value', 'decodeURI(req.params.name)'),
  followed(
    'NUP-10',
    'decodeURIComponent does not clear the value',
    'decodeURIComponent(req.params.name)',
  ),
];

const invalid: InvalidCase[] = [
  ...onePathCases,
  ...twoPathCases,
  ...requestPartCases,
  ...eventPartCases,
  ...expressionCases,
  ...joinImportCases,
  ...passThroughCases,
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

runRuleCases(ID, noUncheckedPathRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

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
