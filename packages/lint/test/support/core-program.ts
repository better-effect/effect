import path from 'node:path';
import ts from 'typescript';
import type { Program, SourceFile } from 'typescript';
import type { UndeclaredUse } from '../../src/internal/index.ts';
import { sourceFileOf } from './airlocks/source-file.ts';

export interface CoreProgram {
  readonly program: Program;
  readonly file: SourceFile;
}

export interface UseSummary {
  readonly kind: UndeclaredUse['kind'];
  readonly name: string;
  readonly argument: string;
  readonly builder: string | undefined;
}

const FIXTURE_DIR = path.resolve(import.meta.dirname, '../fixtures/typed-core');
const CONFIG_FILE = path.join(FIXTURE_DIR, 'tsconfig.json');
const VIRTUAL_FILE = path.join(FIXTURE_DIR, 'file.ts');

const sharedFiles = new Map<string, SourceFile>();

const readOptions = (): ts.CompilerOptions => {
  const read = ts.readConfigFile(CONFIG_FILE, (name) => ts.sys.readFile(name));
  return ts.parseJsonConfigFileContent(read.config, ts.sys, FIXTURE_DIR).options;
};

export function coreProgram(source: string): CoreProgram {
  const options = readOptions();
  const host = ts.createCompilerHost(options, true);
  const virtual = sourceFileOf(VIRTUAL_FILE, source, options.target, true);
  const sharedGetSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersionOrOptions, ...rest) => {
    if (fileName === VIRTUAL_FILE) {
      return virtual;
    }
    const known = sharedFiles.get(fileName);
    if (known !== undefined) {
      return known;
    }
    const loaded = sharedGetSourceFile(fileName, languageVersionOrOptions, ...rest);
    if (loaded !== undefined) {
      sharedFiles.set(fileName, loaded);
    }
    return loaded;
  };
  const program = ts.createProgram({ rootNames: [VIRTUAL_FILE], options, host });
  return { program, file: virtual };
}

export function summarize(
  items: readonly UndeclaredUse[],
  file: SourceFile,
): readonly UseSummary[] {
  return items.map((item) => ({
    kind: item.kind,
    name: item.name,
    argument: item.callNode.arguments[0]?.getText(file) ?? '',
    builder: item.opNode?.expression.getText(file),
  }));
}
