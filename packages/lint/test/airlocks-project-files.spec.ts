import { afterAll, describe, expect, it } from '@rstest/core';
import {
  BorderConfigError,
  parseJsonText,
  readProjectFile,
} from '../src/airlocks/project-files.ts';
import { makeProjects, removeProjects } from './support/airlock-projects.ts';

const projects = makeProjects();
const { at } = projects;
const SOURCE_TEXT = 'export const value = 1;\n';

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
    expect(parseJsonText('{"compilerOptions":{"rootDir":"scripts"}}')).toStrictEqual({
      kind: 'ok',
      value: { compilerOptions: { rootDir: 'scripts' } },
    });
  });

  it('[PF-05] parseJsonText gives a failure holding a BorderConfigError for text that is not JSON (invalid)', () => {
    const result = parseJsonText('{ "compilerOptions": ');
    const error = result.kind === 'failure' ? result.error : undefined;
    expect(result.kind).toBe('failure');
    expect(error).toBeInstanceOf(BorderConfigError);
    expect(error?.message.length).toBeGreaterThan(0);
  });

  it('[PF-06] BorderConfigError is an Error named BorderConfigError that carries the file (valid)', () => {
    const error = new BorderConfigError({ message: 'cannot read', file: 'tsconfig.json' });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('BorderConfigError');
    expect(error.message).toBe('cannot read');
    expect(error.file).toBe('tsconfig.json');
  });
});
