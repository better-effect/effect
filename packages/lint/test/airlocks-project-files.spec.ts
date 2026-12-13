import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  BorderConfigError,
  listProjectFolders,
  parseJsonText,
  readProjectFile,
} from '../src/airlocks/project-files.ts';
import { makeProjects, removeProjects } from './support/airlock-projects.ts';

const projects = makeProjects();
const { at } = projects;
const SOURCE_TEXT = 'export const value = 1;\n';
const MANIFEST = new URL('../package.json', import.meta.url);
const OTHER_FIELDS: readonly string[] = [
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const namesIn = (manifest: unknown, field: string): readonly string[] => {
  const entries = isRecord(manifest) ? manifest[field] : undefined;
  return isRecord(entries) ? Object.keys(entries) : [];
};

afterAll(() => {
  removeProjects(projects);
});

describe('project file airlocks', () => {
  it('[PF-01] readProjectFile gives ok with the text of an existing file (valid)', () => {
    expect(readProjectFile(at('nx', 'src/index.ts'))).toStrictEqual({
      kind: 'ok',
      value: SOURCE_TEXT,
    });
  });

  it('[PF-02] readProjectFile gives ok with undefined for a missing file (valid)', () => {
    expect(readProjectFile(at('nx', 'src/absent.ts'))).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
  });

  it('[PF-03] readProjectFile gives a failure with the file name for a folder read as a file (exceptional)', () => {
    const folder = at('unreadable', 'tsconfig.json');
    const result = readProjectFile(folder);
    const error = result.kind === 'failure' ? result.error : undefined;
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(BorderConfigError);
    expect(error?.file).toBe(folder);
    expect(error?.message.length).toBeGreaterThan(0);
  });

  it('[PF-04] parseJsonText gives ok with the parsed value (valid)', () => {
    expect(
      parseJsonText('{"compilerOptions":{"rootDir":"scripts"}}', 'tsconfig.json'),
    ).toStrictEqual({
      kind: 'ok',
      value: { compilerOptions: { rootDir: 'scripts' } },
    });
  });

  it('[PF-05] parseJsonText gives a failure holding a BorderConfigError for text that is not JSON (invalid)', () => {
    const result = parseJsonText('{ "compilerOptions": ', 'tsconfig.json');
    const error = result.kind === 'failure' ? result.error : undefined;
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(BorderConfigError);
    expect(error?.file).toBe('tsconfig.json');
    expect(error?.message.length).toBeGreaterThan(0);
  });

  it('[PF-06] BorderConfigError is an Error named BorderConfigError that carries the file (valid)', () => {
    const error = new BorderConfigError({ message: 'cannot read', file: 'tsconfig.json' });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('BorderConfigError');
    expect(error.message).toBe('cannot read');
    expect(error.file).toBe('tsconfig.json');
  });

  it('[PF-49] listProjectFolders gives the sorted names of the subfolders of a folder, without its files (valid)', () => {
    expect(listProjectFolders(at('nested', ''))).toStrictEqual(['inner', 'src']);
  });

  it('[PF-50] listProjectFolders gives an empty list for a missing folder, without a throw (invalid input)', () => {
    expect(listProjectFolders(at('nx', 'absent'))).toStrictEqual([]);
  });

  it('[PF-07] the lint package depends on the kernel at run time and never on core (valid)', () => {
    const manifest: unknown = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    expect(namesIn(manifest, 'dependencies')).toContain('@better-effect/kernel');
    const every = ['dependencies', ...OTHER_FIELDS].flatMap((field) => namesIn(manifest, field));
    expect(every).not.toContain('@better-effect/core');
  });
});
