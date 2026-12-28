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

const CORE_FIXTURE_DIR = path.resolve(import.meta.dirname, '../fixtures/typed-core');

const sharedFiles = new Map<string, SourceFile>();

const readOptions = (fixtureDir: string): ts.CompilerOptions => {
  const configFile = path.join(fixtureDir, 'tsconfig.json');
  const read = ts.readConfigFile(configFile, (name) => ts.sys.readFile(name));
  return ts.parseJsonConfigFileContent(read.config, ts.sys, fixtureDir).options;
};

export function coreProgram(source: string, fixtureDir = CORE_FIXTURE_DIR): CoreProgram {
  const options = readOptions(fixtureDir);
  const virtualFile = path.join(fixtureDir, 'file.ts');
  const host = ts.createCompilerHost(options, true);
  const virtual = sourceFileOf(virtualFile, source, options.target, true);
  const sharedGetSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersionOrOptions, ...rest) => {
    if (fileName === virtualFile) {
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
  const program = ts.createProgram({ rootNames: [virtualFile], options, host });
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
