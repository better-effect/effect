import path from 'node:path';
import { argv } from 'node:process';
import { sourceFiles, specifiersOf } from './airlocks/tool-imports-io.ts';

export const TOOL_IMPORT_SOURCES: readonly string[] = Object.freeze([
  'packages/tools/*/src/**/*.ts',
  'tools/scripts/*.ts',
  'tools/scripts/airlocks/*.ts',
]);

const TOOL_PACKAGE = /^packages\/tools\/([^/]+)\//;
const SCRIPTS_FOLDER = 'tools/scripts/';
const SCRIPTS_UNIT = 'tools/scripts';
const RELATIVE_SPECIFIER = /^\.\.?\//;
const EXIT_PASS = 0;
const EXIT_FAIL = 1;

function unitOf(file: string): string | undefined {
  const tool = TOOL_PACKAGE.exec(file);
  if (tool?.[1] !== undefined) {
    return `packages/tools/${tool[1]}`;
  }
  return file.startsWith(SCRIPTS_FOLDER) ? SCRIPTS_UNIT : undefined;
}

function crossings(root: string, file: string): readonly string[] {
  const own = unitOf(file);
  return specifiersOf(root, file)
    .filter((specifier) => RELATIVE_SPECIFIER.test(specifier))
    .flatMap((specifier) => {
      const target = path.posix.join(path.posix.dirname(file), specifier);
      const other = unitOf(target);
      return other === undefined || other === own
        ? []
        : [`${file}: '${specifier}' crosses from ${String(own)} into ${other}`];
    });
}

export function toolPackageImports(root: string): readonly string[] {
  return sourceFiles(root, TOOL_IMPORT_SOURCES).flatMap((file) => crossings(root, file));
}

export function main(args: readonly string[], cwd: string): number {
  const root = path.resolve(cwd, args[0] ?? '.');
  if (sourceFiles(root, TOOL_IMPORT_SOURCES).length === 0) {
    console.error(`tool-package-imports: no source file under ${root}`);
    return EXIT_FAIL;
  }
  const lines = toolPackageImports(root);
  for (const line of lines) {
    console.error(line);
  }
  console.log(`tool-package-imports: ${String(lines.length)} crossings`);
  return lines.length > 0 ? EXIT_FAIL : EXIT_PASS;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
