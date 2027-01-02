import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { checkAirlockTemplates } from '../src/check/airlock-templates.ts';
import { runCheckCommand } from '../src/check.ts';
import { generateModules } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { HTTP_ID, RESPONSE_ID, httpFiles } from './support/http-files.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  quietTscPorts,
  readFileText,
  realPorts,
} from './support/project.ts';

const LIBRARY_HTTP = 'libs/airlocks/src/http.ts';
const LIBRARY_RESPONSE = 'libs/airlocks/src/http-response.ts';
const APP = Object.freeze({ 'package.json': '{"name":"p"}' });
const LIBRARY = Object.freeze({ 'nx.json': '{}', 'package.json': '{"name":"@acme/app"}' });
const IMPORT = "import { send } from '../airlocks/http.ts';\nexport const s = send;\n";
const OWN_IMPORT = "import { x } from './http-response';\nexport const y = x;\n";
const OWN = 'export const x = 1;\n';
const MINE = '// mine\n';
const SLEEPS =
  "import { sleep } from '@better-effect/core';\nexport const wait = () => sleep('5 seconds');\n";
const ADDED = 'export const added = 1;\n';

const APP_STYLE = Object.freeze({
  importStyle: 'packages',
  extension: '.ts',
  policiesImport: '../src/policies',
} as const);
const LIBRARY_STYLE = Object.freeze({ ...APP_STYLE, policiesImport: './policies' } as const);

const versionLine = (id: string, version: string = CLI_VERSION): string =>
  `// better-effect template ${id} ${version}\n`;

async function generated(files: Readonly<Record<string, string>>) {
  const dir = await makeProject(files);
  const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
  return { dir, result };
}

const textAt = async (dir: string, path: string): Promise<string | undefined> =>
  existsSync(join(dir, path)) ? await readFileText(dir, path) : undefined;

async function responseSpecifiers(dir: string, path: string): Promise<readonly string[]> {
  const found = (await readFileText(dir, path)).matchAll(/from '([^']*http-response[^']*)'/g);
  return [...new Set([...found].map((match) => match[1] ?? ''))];
}

type RenderStyle = typeof APP_STYLE | typeof LIBRARY_STYLE;

interface Paths {
  readonly http: string;
  readonly response: string;
  readonly specifier: string;
}

async function writtenBy(layout: Readonly<Record<string, string>>, paths: Paths) {
  const { dir, result } = await generated({ ...layout, 'src/a.ts': IMPORT });
  return {
    result,
    http: await textAt(dir, paths.http),
    response: await textAt(dir, paths.response),
    specifiers: await responseSpecifiers(dir, paths.http),
  };
}

function bothFiles(style: RenderStyle, paths: Paths) {
  const texts = httpFiles(style);
  return {
    result: [
      { module: HTTP_ID, path: paths.http, status: 'written' },
      { module: RESPONSE_ID, path: paths.response, status: 'written' },
    ],
    http: versionLine(HTTP_ID) + (texts[HTTP_ID] ?? ''),
    response: versionLine(RESPONSE_ID) + (texts[RESPONSE_ID] ?? ''),
    specifiers: [paths.specifier],
  };
}

async function driftOf(
  layout: Readonly<Record<string, string>>,
  path: string,
  text: string,
): Promise<readonly string[]> {
  const dir = await makeProject({ ...layout, [path]: versionLine(RESPONSE_ID, '0.0.1') + text });
  const found = await valueOfOp(checkAirlockTemplates(await projectInfo(dir), realPorts));
  return found.map(({ file }) => file);
}

async function driftReport(
  layout: Readonly<Record<string, string>>,
  style: RenderStyle,
  path: string,
) {
  const current = httpFiles(style);
  const text = current[RESPONSE_ID] ?? '';
  const other = httpFiles({ ...style, importStyle: 'kit', extension: '.js' })[RESPONSE_ID] ?? '';
  return {
    rendered: Object.keys(current),
    isOtherDifferent: other !== text,
    current: await driftOf(layout, path, text),
    other: await driftOf(layout, path, other),
    edited: await driftOf(layout, path, text + ADDED),
  };
}

const onlyTheEdit = (path: string) => ({
  rendered: [HTTP_ID, RESPONSE_ID],
  isOtherDifferent: true,
  current: [],
  other: [],
  edited: [path],
});

async function ownImportOutcome(layout: Readonly<Record<string, string>>, mine: string) {
  const { dir, result } = await generated({ ...layout, 'src/a.ts': OWN_IMPORT, [mine]: OWN });
  const added = [RESPONSE_ID, LIBRARY_RESPONSE].filter(
    (path) => path !== mine && existsSync(join(dir, path)),
  );
  return { result, mine: await textAt(dir, mine), added };
}

const NOTHING_SELECTED = Object.freeze({ result: [], mine: OWN, added: [] });

afterAll(cleanupProjects);

describe('templates-http: src/http-response.ts', () => {
  it('[HRS-01] an import of airlocks/http.ts writes both files in a single app @DL-555', async () => {
    const paths = { http: HTTP_ID, response: RESPONSE_ID, specifier: '../src/http-response.ts' };
    expect(await writtenBy(APP, paths)).toStrictEqual(bothFiles(APP_STYLE, paths));
  });

  it('[HRS-02] in a single app an edit of the response file is reported, an older version or another rendering is not', async () => {
    expect(await driftReport(APP, APP_STYLE, RESPONSE_ID)).toStrictEqual(onlyTheEdit(RESPONSE_ID));
  });

  it('[HRS-03] an import of airlocks/http.ts writes both files into an airlocks library @DL-43', async () => {
    const paths = {
      http: LIBRARY_HTTP,
      response: LIBRARY_RESPONSE,
      specifier: './http-response.ts',
    };
    expect(await writtenBy(LIBRARY, paths)).toStrictEqual(bothFiles(LIBRARY_STYLE, paths));
  });

  it('[HRS-04] in a library an edit of the response file is reported, an older version or another rendering is not', async () => {
    expect(await driftReport(LIBRARY, LIBRARY_STYLE, LIBRARY_RESPONSE)).toStrictEqual(
      onlyTheEdit(LIBRARY_RESPONSE),
    );
  });

  it('[HRS-05] an existing src/http-response.ts of the user is left as it is', async () => {
    const { dir, result } = await generated({ ...APP, 'src/a.ts': IMPORT, [RESPONSE_ID]: MINE });
    expect(result).toStrictEqual([
      { module: HTTP_ID, path: HTTP_ID, status: 'written' },
      { module: RESPONSE_ID, path: RESPONSE_ID, status: 'present' },
    ]);
    expect(await readFileText(dir, RESPONSE_ID)).toBe(MINE);
  });

  it(
    '[HRS-06] check --fix applies no edit to a generated response file and names it',
    async () => {
      const held = versionLine(RESPONSE_ID) + SLEEPS;
      const dir = await makeProject({
        ...APP,
        'src/a.ts': 'export const a = 1;\n',
        [RESPONSE_ID]: held,
        'src/own.ts': SLEEPS,
      });
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quietTscPorts),
      );
      expect(await readFileText(dir, RESPONSE_ID)).toBe(held);
      expect(await readFileText(dir, 'src/own.ts')).not.toContain('5 seconds');
      expect(
        outcome.lines.filter((line) => line.startsWith(`check --fix: ${RESPONSE_ID} (`)),
      ).toStrictEqual([
        `check --fix: ${RESPONSE_ID} (lint): a generated airlock is your file, so this edit was not applied. Make the edit by hand, or delete its version line to allow fixes.`,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[HRS-07] [regression] an import of the user folder http-response selects no recipe', async () => {
    expect(await ownImportOutcome(APP, 'src/http-response/index.ts')).toStrictEqual(
      NOTHING_SELECTED,
    );
  });

  it('[HRS-08] [regression] an import of the user file http-response.js selects no recipe', async () => {
    expect(await ownImportOutcome(APP, 'src/http-response.js')).toStrictEqual(NOTHING_SELECTED);
  });

  it('[HRS-09] [regression] in a library layout an import of the user file selects no recipe', async () => {
    expect(await ownImportOutcome(LIBRARY, RESPONSE_ID)).toStrictEqual(NOTHING_SELECTED);
  });

  it('[HRS-10] [regression] in a single app the result does not name the user file http-response.ts', async () => {
    expect(await ownImportOutcome(APP, RESPONSE_ID)).toStrictEqual(NOTHING_SELECTED);
  });
});
