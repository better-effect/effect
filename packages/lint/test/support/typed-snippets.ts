import path from 'node:path';
import ts from 'typescript';
import { sourceFileOf } from './airlocks/source-file.ts';

export interface TypedSource {
  readonly name: string;
  readonly text: string;
}

export interface TypeProblem {
  readonly name: string;
  readonly line: number;
  readonly code: number;
  readonly text: string;
}

export const TYPED_CORE_FOLDER: string = path.resolve(
  import.meta.dirname,
  '../fixtures/typed-core',
);
const PACKAGES = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_SOURCES = ['@better-effect/*', 'zod/mini'] as const;

function snippetOptions(): ts.CompilerOptions {
  const config = path.join(TYPED_CORE_FOLDER, 'tsconfig.json');
  const read = ts.readConfigFile(config, (name) => ts.sys.readFile(name));
  const { options } = ts.parseJsonConfigFileContent(read.config, ts.sys, TYPED_CORE_FOLDER);
  const [own, zod] = PACKAGE_SOURCES;
  return {
    ...options,
    paths: {
      [own]: [path.join(PACKAGES, '*/src/index.ts')],
      [zod]: [path.join(PACKAGES, 'schema/node_modules/zod/mini')],
    },
  };
}

function programOf(sources: readonly TypedSource[]): ts.Program {
  const options = snippetOptions();
  const host = ts.createCompilerHost(options, true);
  const files = new Map(
    sources.map(({ name, text }) => {
      const file = path.join(TYPED_CORE_FOLDER, name);
      return [file, sourceFileOf(file, text, options.target, true)];
    }),
  );
  const readFromDisk = host.getSourceFile.bind(host);
  const existsOnDisk = host.fileExists.bind(host);
  host.getSourceFile = (file, ...rest) => files.get(file) ?? readFromDisk(file, ...rest);
  host.fileExists = (file) => files.has(file) || existsOnDisk(file);
  return ts.createProgram({ rootNames: [...files.keys()], options, host });
}

function problemOf(name: string, diagnostic: ts.Diagnostic): TypeProblem {
  const { file, start = 0, code, messageText } = diagnostic;
  const line = file === undefined ? 0 : file.getLineAndCharacterOfPosition(start).line + 1;
  return { name, line, code, text: ts.flattenDiagnosticMessageText(messageText, ' ') };
}

export function typeProblems(sources: readonly TypedSource[]): readonly TypeProblem[] {
  const program = programOf(sources);
  return sources.flatMap(({ name }) => {
    const file = program.getSourceFile(path.join(TYPED_CORE_FOLDER, name));
    return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map(
      (diagnostic) => problemOf(name, diagnostic),
    );
  });
}

export function exportsOf(packageName: string): ReadonlySet<string> {
  const name = 'exports.ts';
  const program = programOf([{ name, text: `import '@better-effect/${packageName}';` }]);
  const checker = program.getTypeChecker();
  const entry = program.getSourceFile(path.join(PACKAGES, packageName, 'src/index.ts'));
  const symbol = entry === undefined ? undefined : checker.getSymbolAtLocation(entry);
  const found = symbol === undefined ? [] : checker.getExportsOfModule(symbol);
  return new Set(found.map((item) => item.getName()));
}
