import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import ts from 'typescript';

export const STUB_NAME = 'notImplemented';
export const ENV_MODE = 'STUBS';
export const DEFAULT_MODE = 'warn';
export const HELPER_FILE = 'packages/kernel/src/not-implemented.ts';
export const HELPER_ENTRY = 'packages/kernel/src/index.ts';
export const HELPER_SPECIFIER = './not-implemented.ts';

export type StubMode = 'warn' | 'error';

export interface StubFinding {
  readonly file: string;
  readonly line: number;
}

const USAGE = 'usage: [STUBS=warn|error] node tools/scripts/check-no-stubs.ts';
const HEADLINE =
  'notImplemented() stubs remain (owner decisions Q42, Q43, Q97); GREEN replaces each before its handoff:';
const PASS_LINE =
  'no notImplemented() stub in packages/*/src, packages/tools/*/src or tools/scripts/*.ts';

const isSource = (name: string): boolean => name.endsWith('.ts') && !name.endsWith('.d.ts');

const toPosix = (root: string, file: string): string =>
  path.relative(root, file).split(path.sep).join('/');

function walkSource(dir: string): readonly string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkSource(full);
    return entry.isFile() && isSource(entry.name) ? [full] : [];
  });
}

function sourcesUnder(parent: string): readonly string[] {
  if (!existsSync(parent)) return [];
  return readdirSync(parent, { withFileTypes: true }).flatMap((entry) => {
    const src = path.join(parent, entry.name, 'src');
    return entry.isDirectory() && existsSync(src) ? walkSource(src) : [];
  });
}

function packageSources(root: string): readonly string[] {
  const packages = path.join(root, 'packages');
  return [...sourcesUnder(packages), ...sourcesUnder(path.join(packages, 'tools'))];
}

function toolScripts(root: string): readonly string[] {
  const scripts = path.join(root, 'tools', 'scripts');
  if (!existsSync(scripts)) return [];
  return readdirSync(scripts, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isSource(entry.name))
    .map((entry) => path.join(scripts, entry.name));
}

export function listScannedFiles(root: string): readonly string[] {
  return [...packageSources(root), ...toolScripts(root)]
    .map((file) => toPosix(root, file))
    .toSorted();
}

function isHelperReexport(file: string, node: ts.Node): boolean {
  const specifier = node.parent;
  if (file !== HELPER_ENTRY || !ts.isExportSpecifier(specifier)) return false;
  if (specifier.propertyName !== undefined) return false;
  const from = specifier.parent.parent.moduleSpecifier;
  return from !== undefined && ts.isStringLiteral(from) && from.text === HELPER_SPECIFIER;
}

export function findStubsInSource(file: string, text: string): readonly StubFinding[] {
  if (file === HELPER_FILE) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === STUB_NAME && !isHelperReexport(file, node)) {
      lines.add(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...lines].toSorted((a, b) => a - b).map((line) => ({ file, line }));
}

export function findStubs(root: string): readonly StubFinding[] {
  return listScannedFiles(root).flatMap((file) =>
    findStubsInSource(file, readFileSync(path.join(root, file), 'utf8')),
  );
}

export function readMode(value: string | undefined): StubMode | undefined {
  if (value === undefined || value === '' || value === DEFAULT_MODE) return DEFAULT_MODE;
  return value === 'error' ? 'error' : undefined;
}

function report(mode: StubMode, findings: readonly StubFinding[]): number {
  const label = mode === 'error' ? 'error' : 'warning';
  console.error(`${label}: ${HEADLINE}`);
  for (const finding of findings) console.error(`${finding.file}:${String(finding.line)}`);
  return mode === 'error' ? 1 : 0;
}

export function main(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): number {
  if (args.length > 0) {
    console.error(USAGE);
    return 2;
  }
  const mode = readMode(env[ENV_MODE]);
  if (mode === undefined) {
    console.error(`${ENV_MODE} must be unset, "warn" or "error"; got "${String(env[ENV_MODE])}"`);
    return 2;
  }
  const findings = findStubs(cwd);
  if (findings.length === 0) {
    console.log(PASS_LINE);
    return 0;
  }
  return report(mode, findings);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.env, process.cwd());
}
