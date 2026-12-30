import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type ProjectName =
  | 'nx'
  | 'tool'
  | 'plain'
  | 'bare'
  | 'nested'
  | 'included'
  | 'split'
  | 'rooted'
  | 'manifest'
  | 'jsonc'
  | 'marked'
  | 'broken'
  | 'unreadable'
  | 'empty';

export interface AirlockProjects {
  readonly root: string;
  readonly at: (project: ProjectName, ...segments: readonly string[]) => string;
  readonly labelOf: (file: string) => string;
}

const SOURCE_FILE = 'export const value = 1;\n';
const NO_TEXT = '';

const SOLUTION = JSON.stringify({ files: [], include: [], references: [] });
const TOOL = JSON.stringify({ compilerOptions: { rootDir: 'scripts' } });
const PLAIN = JSON.stringify({});
const INNER = JSON.stringify({ compilerOptions: { rootDir: 'lib' } });
const MARKED = `\uFEFF${INNER}`;
const INCLUDED = JSON.stringify({ include: ['app/**/*.ts', 'app/lib/**/*.ts'] });
const SPLIT = JSON.stringify({ include: ['src', 'scripts'] });
const ROOTED = JSON.stringify({ compilerOptions: { rootDir: 'lib' }, include: ['app/**/*.ts'] });
const MANIFEST = JSON.stringify({ name: 'manifest' });
const BROKEN = '{ "compilerOptions": ';
const COMMENTED = [
  '{',
  '  // the source root, written with a double slash inside a string',
  '  "compilerOptions": {',
  '    /* block comment */',
  '    "rootDir": "lib//sub", // trailing comment',
  '  },',
  '}',
  '',
].join('\n');

const TREES: Readonly<Record<ProjectName, Readonly<Record<string, string>>>> = {
  nx: { 'tsconfig.json': SOLUTION, 'src/index.ts': SOURCE_FILE },
  tool: { 'tsconfig.json': TOOL, 'scripts/index.ts': SOURCE_FILE },
  plain: { 'tsconfig.json': PLAIN, 'src/index.ts': SOURCE_FILE },
  bare: { 'tsconfig.json': PLAIN, 'index.ts': SOURCE_FILE },
  nested: {
    'tsconfig.json': PLAIN,
    'src/index.ts': SOURCE_FILE,
    'inner/tsconfig.json': INNER,
    'inner/lib/index.ts': SOURCE_FILE,
    'inner/src/index.ts': SOURCE_FILE,
  },
  included: { 'tsconfig.json': INCLUDED, 'app/index.ts': SOURCE_FILE },
  split: { 'tsconfig.json': SPLIT, 'src/index.ts': SOURCE_FILE, 'scripts/index.ts': SOURCE_FILE },
  rooted: { 'tsconfig.json': ROOTED, 'lib/index.ts': SOURCE_FILE, 'app/index.ts': SOURCE_FILE },
  manifest: { 'package.json': MANIFEST, 'src/index.ts': SOURCE_FILE },
  jsonc: { 'tsconfig.json': COMMENTED, 'lib/sub/index.ts': SOURCE_FILE },
  marked: { 'tsconfig.json': MARKED, 'lib/index.ts': SOURCE_FILE },
  broken: { 'tsconfig.json': BROKEN, 'src/index.ts': SOURCE_FILE },
  unreadable: { 'src/index.ts': SOURCE_FILE },
  empty: { 'src/index.ts': NO_TEXT },
};

function writeTree(root: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

export function makeProjects(): AirlockProjects {
  const root = mkdtempSync(path.join(tmpdir(), 'airlock-projects-'));
  for (const [name, files] of Object.entries(TREES)) writeTree(path.join(root, name), files);
  mkdirSync(path.join(root, 'unreadable', 'tsconfig.json'), { recursive: true });
  return {
    root,
    at: (project, ...segments) => path.join(root, project, ...segments),
    labelOf: (file) => path.relative(root, file).split(path.sep).join('/'),
  };
}

export function removeProjects(projects: AirlockProjects): void {
  rmSync(projects.root, { recursive: true, force: true });
}
