import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { lines, reported, READ_FILE, PATH, ROOT } from '../support/unchecked-path-cases.ts';
import { noUncheckedPathRule } from '../../src/rules/no-unchecked-path.ts';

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

const invalid = [
  ...onePathCases,
  ...twoPathCases,
  ...requestPartCases,
  ...eventPartCases,
  ...expressionCases,
  ...joinImportCases,
  ...passThroughCases,
];
runRuleCases(
  'no-unchecked-path',
  noUncheckedPathRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
