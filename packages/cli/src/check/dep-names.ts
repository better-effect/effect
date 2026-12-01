import { dirname, join, relative, sep } from 'node:path';
import {
  TypeFlags,
  TypeFormatFlags,
  createProgram,
  forEachChild,
  isCallExpression,
  isIdentifier,
  isPropertyAccessExpression,
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
} from 'typescript';
import type { Node, Program, SourceFile, Symbol, Type, TypeChecker } from 'typescript';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

/** Finding id of the whole-program dep-name check (DL-47). */
export const DEP_NAMES_RULE = '@better-effect/no-conflicting-dep-names';

/** Name of the op builder whose type argument is the spec. */
const OP_BUILDER = 'op';

/** One place where a dep name is declared. */
interface Declared {
  readonly type: Type;
  readonly text: string;
  readonly file: string;
  readonly line: number;
}

function isOpBuilder(node: Node): boolean {
  if (!isCallExpression(node) || node.typeArguments?.length !== 1) return false;
  const callee = node.expression;
  if (isIdentifier(callee)) return callee.text === OP_BUILDER;
  return isPropertyAccessExpression(callee) && callee.name.text === OP_BUILDER;
}

function toRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join('/');
}

function isResolved(type: Type): boolean {
  return (type.flags & (TypeFlags.Any | TypeFlags.Unknown)) === 0;
}

function same(checker: TypeChecker, a: Type, b: Type): boolean {
  return checker.isTypeAssignableTo(a, b) && checker.isTypeAssignableTo(b, a);
}

/** One dep property of a spec type: its declared type and place, or `undefined` when unresolved or external. */
function declaredDep(
  program: Program,
  checker: TypeChecker,
  property: Symbol,
  argument: Node,
  cwd: string,
): readonly [string, Declared] | undefined {
  const type = checker.getTypeOfSymbolAtLocation(property, argument);
  if (!isResolved(type)) return undefined;
  const declaration = property.declarations?.[0];
  const origin =
    declaration !== undefined && !declaration.getSourceFile().isDeclarationFile
      ? declaration
      : argument;
  const source = origin.getSourceFile();
  if (program.isSourceFileFromExternalLibrary(source)) return undefined;
  return [
    property.getName(),
    {
      type,
      text: checker.typeToString(type, undefined, TypeFormatFlags.NoTruncation),
      file: toRelative(cwd, source.fileName),
      line: source.getLineAndCharacterOfPosition(origin.getStart(source)).line + 1,
    },
  ];
}

/** The deps declared by the spec type argument of one `op<…>()` call: name to declared type and place. */
function declaredDeps(
  program: Program,
  checker: TypeChecker,
  call: Node,
  cwd: string,
): readonly (readonly [string, Declared])[] {
  if (!isCallExpression(call)) return [];
  const argument = call.typeArguments?.[0];
  if (argument === undefined) return [];
  const deps = checker.getTypeFromTypeNode(argument).getProperty('deps');
  if (deps === undefined) return [];
  const found: (readonly [string, Declared])[] = [];
  for (const property of checker.getTypeOfSymbolAtLocation(deps, argument).getProperties()) {
    const entry = declaredDep(program, checker, property, argument, cwd);
    if (entry !== undefined) found.push(entry);
  }
  return found;
}

async function packageDirOf(
  cwd: string,
  file: string,
  ports: Ports,
  cache: Map<string, string>,
): Promise<string> {
  const start = dirname(file);
  const cached = cache.get(start);
  if (cached !== undefined) return cached;
  let dir = start;
  let result = '';
  for (;;) {
    if (await ports.fs.exists(join(cwd, dir === '.' ? '' : dir, 'package.json'))) {
      result = dir === '.' ? '' : dir;
      break;
    }
    const parent = dirname(dir);
    if (parent === dir || dir === '.') break;
    dir = parent;
  }
  cache.set(start, result);
  return result;
}

function conflictFinding(name: string, places: readonly Declared[]): CheckFinding | undefined {
  const sorted = [...places].sort((a, b) =>
    a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1,
  );
  const first = sorted[0];
  if (first === undefined) return undefined;
  const where = sorted.map((p) => `\`${p.text}\` at ${p.file}:${String(p.line)}`).join(', ');
  return {
    rule: DEP_NAMES_RULE,
    file: first.file,
    line: first.line,
    message: `The dep \`${name}\` is declared with different types in one package: ${where}. One wire map cannot serve all of them; give the deps different names, or declare the same type in every op.`,
  };
}

type DeclaredTable = Map<string, Map<string, Declared[]>>;

function isProjectSource(program: Program, source: SourceFile): boolean {
  if (source.isDeclarationFile || program.isSourceFileFromExternalLibrary(source)) return false;
  return !source.fileName.split('/').includes('node_modules');
}

interface CollectContext {
  readonly program: Program;
  readonly checker: TypeChecker;
  readonly project: ProjectInfo;
  readonly ports: Ports;
  /** Package dir, then dep name, to the places it is declared. */
  readonly packages: DeclaredTable;
  readonly dirCache: Map<string, string>;
}

/** Records every `op<…>()` dep below `root` in `context.packages`. */
async function collectDeclared(root: Node, context: CollectContext): Promise<void> {
  const { program, checker, project, ports, packages, dirCache } = context;
  const visit = async (node: Node): Promise<void> => {
    if (isOpBuilder(node)) {
      for (const [name, declared] of declaredDeps(program, checker, node, project.cwd)) {
        const pkg = await packageDirOf(project.cwd, declared.file, ports, dirCache);
        const table = packages.get(pkg) ?? new Map<string, Declared[]>();
        table.set(name, [...(table.get(name) ?? []), declared]);
        packages.set(pkg, table);
      }
    }
    const children: Node[] = [];
    forEachChild(node, (child) => {
      children.push(child);
    });
    for (const child of children) await visit(child);
  };
  await visit(root);
}

function conflictsOf(checker: TypeChecker, packages: DeclaredTable): readonly CheckFinding[] {
  const findings: CheckFinding[] = [];
  for (const table of packages.values()) {
    for (const [name, places] of table) {
      const [head, ...rest] = places;
      if (head === undefined || rest.every((p) => same(checker, head.type, p.type))) continue;
      const finding = conflictFinding(name, places);
      if (finding !== undefined) findings.push(finding);
    }
  }
  return findings;
}

/** L3 step: one dep name has one declared type per package; one finding per conflicting name. */
export async function checkDepNames(
  project: ProjectInfo,
  ports: Ports,
): Promise<readonly CheckFinding[]> {
  const configPath = join(project.cwd, project.tsconfig);
  if (!(await ports.fs.exists(configPath))) return [];
  const config = readConfigFile(configPath, (path) => sys.readFile(path));
  const parsed = parseJsonConfigFileContent(config.config ?? {}, sys, project.cwd);
  const program = createProgram({ rootNames: parsed.fileNames, options: parsed.options });
  const checker = program.getTypeChecker();
  const packages: DeclaredTable = new Map();
  const context: CollectContext = {
    program,
    checker,
    project,
    ports,
    packages,
    dirCache: new Map<string, string>(),
  };
  for (const source of program.getSourceFiles()) {
    if (isProjectSource(program, source)) await collectDeclared(source, context);
  }
  return conflictsOf(checker, packages);
}
