import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, rs } from '@rstest/core';
import { main } from '../../../../../tools/scripts/doc-pages.ts';

interface Run {
  readonly code: number;
  readonly out: readonly string[];
  readonly errors: readonly string[];
}

export type Tree = Readonly<Record<string, string>>;

const LONG_AGO = new Date('2020-01-01T00:00:00Z');
export const ALPHA = [
  '/** Adds two numbers. */',
  'export function add(a: number, b: number): number {',
  '  return a + b;',
  '}',
  '/** A pair. */',
  'export interface Pair { readonly left: number }',
  'export const ZERO = 0;',
  '',
].join('\n');
export const ONE_NAME = 'export const add = 1;\n';

let root = '';
let outside = '';

export const pageFolders = (): { readonly root: string; readonly outside: string } => ({
  root,
  outside,
});

export const at = (file: string): string => path.join(root, file);

export const write = (file: string, content: string): void => {
  const target = path.resolve(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
};

export const read = (file: string): string => readFileSync(path.resolve(root, file), 'utf8');

export const manifestOf = (name: string, fields: object): void => {
  write(`packages/${name}/package.json`, JSON.stringify({ name: `@x/${name}`, ...fields }));
};

export const sourceOf = (name: string, source: string): void => {
  write(`packages/${name}/src/index.ts`, source);
};

export const packageOf = (name: string, source: string, fields: object = {}): void => {
  manifestOf(name, { type: 'module', exports: { '.': './src/index.ts' }, ...fields });
  sourceOf(name, source);
};

export const pagesOf = (name: string): readonly string[] =>
  readdirSync(at(`packages/${name}/docs`)).toSorted();

const walk = (directory: string, visit: (file: string) => void): void => {
  for (const name of readdirSync(directory).toSorted()) {
    const file = path.join(directory, name);
    visit(file);
    if (lstatSync(file).isDirectory()) walk(file, visit);
  }
};

const stateOf = (file: string): string => {
  const info = lstatSync(file);
  if (info.isSymbolicLink()) return `link ${readlinkSync(file)}`;
  if (info.isDirectory()) return 'folder';
  return `file ${String(info.mtimeMs)} ${readFileSync(file, 'utf8')}`;
};

export const snapshot = (directory: string): Tree => {
  const tree: Record<string, string> = {};
  walk(directory, (file) => {
    tree[path.relative(directory, file)] = stateOf(file);
  });
  return tree;
};

export const age = (directory: string): void => {
  walk(directory, (file) => {
    if (lstatSync(file).isFile()) utimesSync(file, LONG_AGO, LONG_AGO);
  });
};

export const agedSnapshot = (directory: string): Tree => {
  age(directory);
  return snapshot(directory);
};

export const run = (...args: readonly string[]): Run => {
  const out: string[] = [];
  const errors: string[] = [];
  const log = rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
    out.push(...parts.join(' ').split('\n'));
  });
  const error = rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    errors.push(...parts.join(' ').split('\n'));
  });
  try {
    return { code: main(args, root), out, errors };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
};

export const generate = (...folders: readonly string[]): void => {
  expect(run(...folders.flatMap((folder) => ['--package', folder])).code).toBe(0);
};

export const decoyOf = (title: string): string =>
  `# ${title}\n\nDecoy.\n\n\`\`\`dts\nexport declare const x = 1;\n\`\`\`\n\n## Examples\n\nNo examples yet.\n`;

export const expectRefused = (line: RegExp, args: readonly string[]): void => {
  const inside = agedSnapshot(root);
  const beyond = agedSnapshot(outside);
  const result = run(...args);
  expect(result.code).toBe(1);
  expect(result.errors.join('\n')).toMatch(line);
  expect(snapshot(root)).toEqual(inside);
  expect(snapshot(outside)).toEqual(beyond);
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'doc-pages-'));
  outside = mkdtempSync(path.join(tmpdir(), 'doc-pages-outside-'));
});

afterEach(() => {
  rs.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});
