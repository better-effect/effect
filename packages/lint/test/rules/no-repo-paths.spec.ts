import { describe, expect, it } from '@rstest/core';
import {
  noRepoPathsRule,
  regexFileOf,
  regexFolderOf,
  repoFileOf,
  repoFolderOf,
} from '../../src/rules/no-repo-paths.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { optionsError } from '../support/options.ts';

const NAME = 'no-repo-paths';
const MESSAGE_ID = 'repoPath';
const FILE = 'packages/cli/src/companions.ts';
const FOLDERS: readonly string[] = ['handbook', 'docs', 'packages', 'tools'];
const ROOT_FILES: readonly string[] = ['GUIDE.md', 'nx.json'];
const OPTIONS: unknown[] = [{ folders: [...FOLDERS], files: [...ROOT_FILES] }];
const TRACE_PATTERN = String.raw`/(?<!packages\/)handbook\/[\w./-]+\.md|\bGUIDE\.md/gu`;
const TRACE_PATTERN_TEXT = String.raw`(?<!packages/)handbook/[\w./-]+\.md|\bGUIDE\.md`;
const STRING_PATTERN = String.raw`'(?:(?<!packages/)handbook/[\\w./-]+\\.md)'`;
const STRING_PATTERN_TEXT = String.raw`(?:(?<!packages/)handbook/[\w./-]+\.md)`;
const FILE_MESSAGE_ID = 'repoFile';
const AIRLOCK_SOURCE_LEAK = String.raw`/(?:^|\/)packages\/(?:core|kernel)\/src\/(?:airlock|index)(?:\.[cm]?[jt]s)?$/u`;
const AIRLOCK_SOURCE_PATH = String.raw`(?:^|/)packages/(?:core|kernel)/src/(?:airlock|index)(?:\.[cm]?[jt]s)?$`;
const WIRE_DECLARED_LEAK = String.raw`/(?:@better-effect\/wire\/|packages\/wire\/)/`;
const WIRE_DECLARED_PATH = '(?:@better-effect/wire/|packages/wire/)';

const accepted = (name: string, code: string, options: unknown[] = OPTIONS): ValidCase => ({
  name: `[NRP-01] ${name}`,
  code,
  filename: FILE,
  options,
});

const reported = (
  name: string,
  code: string,
  found: readonly (readonly [string, string, string])[],
): InvalidCase => ({
  name: `[NRP-02] ${name}`,
  code,
  filename: FILE,
  options: OPTIONS,
  errors: found.map(([needle, path, folder]) => {
    const before = code.slice(0, code.indexOf(needle));
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    return reportAt(MESSAGE_ID, line, column, { path, folder });
  }),
  output: null,
});

const reportedFile = (
  name: string,
  code: string,
  found: readonly (readonly [string, string, string])[],
): InvalidCase => ({
  name: `[NRP-06] ${name}`,
  code,
  filename: FILE,
  options: OPTIONS,
  errors: found.map(([needle, path, file]) => {
    const before = code.slice(0, code.indexOf(needle));
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    return reportAt(FILE_MESSAGE_ID, line, column, { path, file });
  }),
  output: null,
});

const valid: readonly ValidCase[] = [
  accepted(
    'a root file name inside a folder of the package is no root location',
    "export const a = 'notes/GUIDE.md';",
  ),
  accepted(
    'a root file name inside a longer name is no root location',
    "export const a = ['MY-GUIDE.md', 'nx.json5', 'x.nx.json.bak'];",
  ),
  accepted('without the files option the rule knows no root file', "export const a = 'GUIDE.md';", [
    { folders: [...FOLDERS] },
  ]),
  accepted('a path inside the package is no repository path', "export const a = 'src/airlocks';"),
  accepted('a glob that starts with a wildcard names no folder', "export const a = '**/test/**';"),
  accepted('a word that is a folder name has no separator', "export const a = 'docs';"),
  accepted(
    'a URL of another host starts with its scheme',
    "export const a = 'https://example.com/docs/x.md';",
  ),
  accepted(
    'a GitHub URL whose file is outside the top-level folders',
    "export const a = 'https://github.com/better-effect/effect/blob/main/README.md';",
  ),
  accepted('a regular expression that names no folder', 'export const a = /^src\\/airlocks\\//u;'),
  accepted(
    'a regular expression with a folder name inside a longer segment',
    String.raw`export const a = /(?:^|\/)my-packages\/x\/|scope_tools\//u;`,
  ),
  accepted(
    'a regular expression with a folder name and no separator after it',
    String.raw`export const a = /\bpackages\b|(?:docs|tools)$/u;`,
  ),
  accepted(
    'a path builder whose first string is no folder',
    "declare const root: string;\nexport const a = path.join(root, 'src', 'x.ts');",
  ),
  accepted(
    'an array joined with another separator',
    "export const a = ['docs', 'tools'].join(', ');",
  ),
  accepted(
    'a join call of another object',
    "declare const list: string[];\nexport const a = list.join('docs');",
  ),
  accepted(
    'an import source is resolved from the file, not from the repository',
    "import { x } from './tools/x.ts';\nexport const y = x;",
  ),
  accepted('an export source is resolved from the file', "export { x } from '../docs/x.ts';"),
  accepted('a dynamic import source is resolved from the file', "await import('./tools/x.ts');"),
  accepted(
    'a template literal whose parts name no folder',
    'declare const root: string;\nexport const a = `${root}/src/x`;',
  ),
  accepted(
    'without the folders option the rule knows no folder and reports nothing',
    "export const a = 'packages/kernel/test/support/classifying-airlock.ts';",
    [],
  ),
];

const invalid: readonly InvalidCase[] = [
  reportedFile('a string that is a listed root file', "export const a = 'GUIDE.md';", [
    ["'GUIDE", 'GUIDE.md', 'GUIDE.md'],
  ]),
  reportedFile('a ./ prefix before a root file is skipped', "export const a = './nx.json';", [
    ["'./nx", './nx.json', 'nx.json'],
  ]),
  reportedFile(
    'a template literal whose part after an expression is a root file',
    'declare const root: string;\nexport const a = `${root}/GUIDE.md`;',
    [['`${root}', 'GUIDE.md', 'GUIDE.md']],
  ),
  reportedFile(
    '[regression] the process-path pattern of process-docs trace.ts on a15be8d: a root file in a regular expression',
    `const processPath = (): RegExp => ${TRACE_PATTERN};`,
    [['/(?<!', TRACE_PATTERN_TEXT, 'GUIDE.md']],
  ),
  reported(
    '[regression] a regular expression written as a string names the folder after a group',
    `export const a = ${STRING_PATTERN};`,
    [["'(?:", STRING_PATTERN_TEXT, 'packages']],
  ),
  reported(
    'a string whose first segment is a top-level folder',
    "export const a = 'packages/kernel/test/support/classifying-airlock.ts';",
    [["'packages/kernel", 'packages/kernel/test/support/classifying-airlock.ts', 'packages']],
  ),
  reported('a glob under a top-level folder', 'export const a = "tools/scripts/**/*.ts";', [
    ['"tools', 'tools/scripts/**/*.ts', 'tools'],
  ]),
  reported('a template literal with no expression', 'export const a = `docs/migration/guide.md`;', [
    ['`docs', 'docs/migration/guide.md', 'docs'],
  ]),
  reported(
    'the text before the first expression of a template literal',
    'declare const name: string;\nexport const a = `packages/${name}/src`;',
    [['`packages', 'packages/', 'packages']],
  ),
  reported('a folder name with a separator is a path', "export const a = 'tools/';", [
    ["'tools/", 'tools/', 'tools'],
  ]),
  reported(
    'a GitHub file URL is judged by the path after the branch',
    "export const a = 'https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md';",
    [
      [
        "'https",
        'https://github.com/better-effect/effect/blob/main/docs/rules/lint-rules.md',
        'docs',
      ],
    ],
  ),
  reported(
    'a GitHub tree and raw URL are judged the same way',
    "export const a = ['https://github.com/o/r/tree/dev/tools/x', 'https://github.com/o/r/raw/v1/packages/y.ts'];",
    [
      ["'https://github.com/o/r/tree", 'https://github.com/o/r/tree/dev/tools/x', 'tools'],
      ["'https://github.com/o/r/raw", 'https://github.com/o/r/raw/v1/packages/y.ts', 'packages'],
    ],
  ),
  reported(
    'a part of a template literal after an expression',
    'declare const root: string;\nexport const a = `${root}/packages/x`;',
    [['`${root}', 'packages/x', 'packages']],
  ),
  reported(
    'a regular expression with an anchor and escaped separators',
    'export const a = /^packages\\/(?:tools\\/)?[^/]+\\/src\\//u;',
    [['/^packages', 'packages/(?:tools/)?[^/]+/src/', 'packages']],
  ),
  reported(
    '[regression] the airlock-source pattern of cli: a folder after a group that starts with an anchor or a separator',
    `export const AIRLOCK_SOURCE = ${AIRLOCK_SOURCE_LEAK};`,
    [['/(?:^|', AIRLOCK_SOURCE_PATH, 'packages']],
  ),
  reported(
    '[regression] the wire-declaration pattern of no-wire-deps: a folder after an alternation bar',
    `const WIRE_DECLARED_IN = ${WIRE_DECLARED_LEAK};`,
    [['/(?:@better', WIRE_DECLARED_PATH, 'packages']],
  ),
  reported(
    'a regular expression with the folder in a later segment',
    String.raw`export const a = /^lib\/(?:x|y)\/docs\/guide\.md$/u;`,
    [['/^lib', String.raw`lib/(?:x|y)/docs/guide\.md$`, 'docs']],
  ),
  reported(
    'path.join, posix.join and resolve whose first string is a folder',
    "declare const root: string;\nexport const a = [path.join(root, 'packages', 'x'), posix.join('tools', 'y'), resolve('docs', 'z')];",
    [
      ['path.join', 'packages', 'packages'],
      ['posix.join', 'tools', 'tools'],
      ["resolve('docs'", 'docs', 'docs'],
    ],
  ),
  reported(
    'an array of segments joined with a slash',
    "declare const name: string;\nexport const a = ['packages', name, 'src'].join('/');",
    [["['packages'", 'packages', 'packages']],
  ),
  reported('a ./ prefix is skipped', "export const a = './tools/lint-local/plugin.ts';", [
    ["'./tools", './tools/lint-local/plugin.ts', 'tools'],
  ]),
  reported(
    'a ../ prefix is skipped, so a path that climbs to the repository root is found',
    "export const a = '../../handbook/tasks/x.md';",
    [["'../../handbook", '../../handbook/tasks/x.md', 'handbook']],
  ),
  reported(
    'each literal is one report',
    "export const a = ['packages/a/x.ts', 'src/b.ts', 'docs/c.md'];",
    [
      ["'packages/a", 'packages/a/x.ts', 'packages'],
      ["'docs/c", 'docs/c.md', 'docs'],
    ],
  ),
];

runRuleCases('no-repo-paths', noRepoPathsRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe(`${NAME} beyond the case table`, () => {
  it('[NRP-03] repoFolderOf names the folder of a path and nothing for other text', () => {
    expect(repoFolderOf('packages/x/src', FOLDERS)).toBe('packages');
    expect(repoFolderOf('./../tools/x', FOLDERS)).toBe('tools');
    expect(repoFolderOf('lib/packages/x', FOLDERS)).toBeUndefined();
    expect(repoFolderOf('packages', FOLDERS)).toBeUndefined();
    expect(repoFolderOf('../..', FOLDERS)).toBeUndefined();
    expect(repoFolderOf('', FOLDERS)).toBeUndefined();
    expect(repoFolderOf('https://github.com/o/r/blob/main/docs/x.md', FOLDERS)).toBe('docs');
    expect(repoFolderOf('https://github.com/o/r/pulls/docs/x', FOLDERS)).toBeUndefined();
    expect(repoFolderOf('Guide: https://github.com/o/r/blob/main/docs/rules.md#x', FOLDERS)).toBe(
      'docs',
    );
    expect(repoFolderOf('see https://github.com/o/r/blob/main/README.md', FOLDERS)).toBeUndefined();
  });

  it('[NRP-05] regexFolderOf names a folder at the start of any segment of a pattern, and nothing inside a longer name', () => {
    expect(regexFolderOf('(?:^|/)packages/(?:core|kernel)/src', FOLDERS)).toBe('packages');
    expect(regexFolderOf('(?:@better-effect/wire/|packages/wire/)', FOLDERS)).toBe('packages');
    expect(regexFolderOf('x/(docs/|tools/)', FOLDERS)).toBe('docs');
    expect(regexFolderOf('[^/]+/packages/x', FOLDERS)).toBe('packages');
    expect(regexFolderOf('my-packages/x|scope_tools/|v1.docs/', FOLDERS)).toBeUndefined();
    expect(regexFolderOf(String.raw`\bpackages\b`, FOLDERS)).toBeUndefined();
    expect(regexFolderOf('', FOLDERS)).toBeUndefined();
  });

  it('[NRP-07] repoFileOf names a listed file only when it is the whole path, and regexFileOf finds it in a pattern', () => {
    expect(repoFileOf('GUIDE.md', ROOT_FILES)).toBe('GUIDE.md');
    expect(repoFileOf('./../nx.json', ROOT_FILES)).toBe('nx.json');
    expect(repoFileOf('x/GUIDE.md', ROOT_FILES)).toBeUndefined();
    expect(repoFileOf('README.md', ROOT_FILES)).toBeUndefined();
    expect(regexFileOf(String.raw`^(?:a|\bGUIDE\.md)$`, ROOT_FILES)).toBe('GUIDE.md');
    expect(regexFileOf(String.raw`x/GUIDE\.md`, ROOT_FILES)).toBeUndefined();
    expect(regexFileOf(String.raw`MY-GUIDE\.md`, ROOT_FILES)).toBeUndefined();
  });

  it('[NRP-04] the options schema takes a list of folder names and nothing else', () => {
    expect(optionsError(NAME, noRepoPathsRule, [])).toBeUndefined();
    expect(optionsError(NAME, noRepoPathsRule, OPTIONS)).toBeUndefined();
    expect(optionsError(NAME, noRepoPathsRule, [{ folders: [], files: [''] }])).toMatch(
      /should NOT be shorter than 1 characters/,
    );
    expect(optionsError(NAME, noRepoPathsRule, [{ folders: [''] }])).toMatch(
      /should NOT be shorter than 1 characters/,
    );
    expect(optionsError(NAME, noRepoPathsRule, [{ roots: ['x'] }])).toMatch(
      /should NOT have additional properties/,
    );
  });
});
