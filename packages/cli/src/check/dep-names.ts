import { dirname, join, relative, sep } from 'node:path';
import {
  ObjectFlags,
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
import type {
  Node,
  Program,
  SourceFile,
  Symbol,
  Type,
  TypeChecker,
  TypeReference,
} from 'typescript';
import { findConflictingDepNames } from '@better-effect/lint/internal';
import type { DepDeclaration } from '@better-effect/lint/internal';
import type { Ports } from '../ports.ts';
import type { CheckFinding, ProjectInfo } from '../types.ts';

export const DEP_NAMES_RULE = '@better-effect/no-conflicting-dep-names';

const OP_BUILDER = 'op';

const MAX_GENERIC_DEPTH = 4;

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

function isTypeReference(type: Type): type is TypeReference {
  if ((type.flags & TypeFlags.Object) === 0 || !('objectFlags' in type)) return false;
  return typeof type.objectFlags === 'number' && (type.objectFlags & ObjectFlags.Reference) !== 0;
}

function isGeneric(checker: TypeChecker, type: Type, depth = 0): boolean {
  if ((type.flags & TypeFlags.Instantiable) !== 0) return true;
  if (depth >= MAX_GENERIC_DEPTH) return false;
  if (type.isUnionOrIntersection()) {
    return type.types.some((member) => isGeneric(checker, member, depth + 1));
  }
  if (!isTypeReference(type)) return false;
  return checker.getTypeArguments(type).some((argument) => isGeneric(checker, argument, depth + 1));
}

function declaredDep(
  program: Program,
  checker: TypeChecker,
  property: Symbol,
  argument: Node,
  cwd: string,
): readonly [string, Declared] | undefined {
  const type = checker.getTypeOfSymbolAtLocation(property, argument);
  if (!isResolved(type) || isGeneric(checker, type)) return undefined;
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

function declaredDepsOfMember(
  program: Program,
  checker: TypeChecker,
  member: Type,
  argument: Node,
  cwd: string,
): readonly (readonly [string, Declared])[] {
  if (isGeneric(checker, member)) return [];
  const found: (readonly [string, Declared])[] = [];
  for (const property of member.getProperties()) {
    const entry = declaredDep(program, checker, property, argument, cwd);
    if (entry !== undefined) found.push(entry);
  }
  return found;
}

function declaredDeps(
  program: Program,
  checker: TypeChecker,
  call: Node,
  cwd: string,
): readonly (readonly [string, Declared])[] {
  if (!isCallExpression(call)) return [];
  const argument = call.typeArguments?.[0];
  if (argument === undefined) return [];
  const spec = checker.getTypeFromTypeNode(argument);
  if (isGeneric(checker, spec)) return [];
  const deps = spec.getProperty('deps');
  if (deps === undefined) return [];
  const depsType = checker.getTypeOfSymbolAtLocation(deps, argument);
  const members = depsType.isIntersection() ? depsType.types : [depsType];
  return members.flatMap((member) => declaredDepsOfMember(program, checker, member, argument, cwd));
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

function isProjectSource(program: Program, source: SourceFile): boolean {
  if (source.isDeclarationFile || program.isSourceFileFromExternalLibrary(source)) return false;
  return !source.fileName.split('/').includes('node_modules');
}

interface CollectContext {
  readonly program: Program;
  readonly checker: TypeChecker;
  readonly project: ProjectInfo;
  readonly ports: Ports;
  readonly found: DepDeclaration[];
  readonly dirCache: Map<string, string>;
}

async function collectDeclared(root: Node, context: CollectContext): Promise<void> {
  const { program, checker, project, ports, found, dirCache } = context;
  const visit = async (node: Node): Promise<void> => {
    if (isOpBuilder(node)) {
      for (const [name, declared] of declaredDeps(program, checker, node, project.cwd)) {
        const packageDir = await packageDirOf(project.cwd, declared.file, ports, dirCache);
        found.push({ ...declared, name, packageDir });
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
  const found: DepDeclaration[] = [];
  const context: CollectContext = {
    program,
    checker,
    project,
    ports,
    found,
    dirCache: new Map<string, string>(),
  };
  for (const source of program.getSourceFiles()) {
    if (isProjectSource(program, source)) await collectDeclared(source, context);
  }
  return findConflictingDepNames(checker, found).map((conflict) => ({
    rule: DEP_NAMES_RULE,
    file: conflict.file,
    line: conflict.line,
    message: conflict.message,
  }));
}
