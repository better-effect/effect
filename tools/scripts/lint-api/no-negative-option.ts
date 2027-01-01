import ts from 'typescript';
import { isHidden, relativeFile } from '../lint-api-symbols.ts';
import type { ApiEntry, ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';

export const NO_NEGATIVE_OPTION_RULE = 'no-negative-option';
export const NEGATED_PREFIX = /^(?:no|disable)[A-Z]/u;
export const UN_NEGATION = /^un[a-z]+(?:ed|able|ible)$/u;
export const UN_ADJECTIVES: readonly string[] = Object.freeze(['safe']);
export const IDENTIFIER_NAME = /^[A-Za-z_$][\w$]*$/u;
export const OPTIONS_TYPE_SUFFIX = 'Options';

const MESSAGE =
  "is a negated option name: name the option for what it turns on, or use a string union such as 'on' | 'off' for a two-way setting (PC-024)";
const OPTIONS_PARAMETER = 'options';
const UN_PREFIX = 'un';
const CAMEL_BOUNDARY = /(?=[A-Z])/u;
const INTERNAL_NAME_PREFIX = '__';
const ROOT_FLAGS = ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias;
const DECLARED_FLAGS = ROOT_FLAGS | ts.SymbolFlags.Class;
const NESTED_FLAGS = ts.TypeFlags.Object | ts.TypeFlags.Intersection;
const PROPERTY_KINDS: readonly ts.SyntaxKind[] = Object.freeze([
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.PropertyAssignment,
]);

export interface OptionMember {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

interface Member extends OptionMember {
  readonly option: string;
}

interface Binding {
  readonly entry: ApiEntry;
  readonly exportName: string;
  readonly symbol: ts.Symbol;
}

interface OptionsType {
  readonly type: ts.Type;
  readonly name: string;
}

interface Walk {
  readonly api: PublicApi;
  readonly checker: ts.TypeChecker;
  readonly visited: Set<ts.Type>;
  readonly members: Map<string, Member>;
}

function bindingsOf(api: PublicApi, entry: ApiEntry): readonly Binding[] {
  const checker = api.program.getTypeChecker();
  return symbolsOf(api, entry).map((exported) => ({
    entry,
    exportName: exported.name,
    symbol: aliasTarget(checker, exported),
  }));
}

function symbolsOf(api: PublicApi, entry: ApiEntry): readonly ts.Symbol[] {
  const program = api.program;
  const checker = program.getTypeChecker();
  const located = program.getSourceFile(entry.file);
  if (located === undefined) return [];
  const owner = checker.getSymbolAtLocation(located);
  if (owner === undefined) return [];
  return checker.getExportsOfModule(owner);
}

function aliasTarget(checker: ts.TypeChecker, exported: ts.Symbol): ts.Symbol {
  if ((exported.flags & ts.SymbolFlags.Alias) === 0) return exported;
  return checker.getAliasedSymbol(exported);
}

function fromThisProgram(program: ts.Program, node: ts.Node): boolean {
  const file = node.getSourceFile();
  const library = program.isSourceFileDefaultLibrary(file);
  const installed = file.fileName.includes('/node_modules/');
  return library === false && installed === false;
}

function ownName(program: ts.Program, type: ts.Type): string | undefined {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  if (symbol === undefined || symbol.name.startsWith(INTERNAL_NAME_PREFIX)) return undefined;
  const ours = (symbol.declarations ?? []).some((node) => fromThisProgram(program, node));
  return ours ? symbol.name : undefined;
}

function typeOfMember({ checker }: Walk, symbol: ts.Symbol): ts.Type {
  return checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
}

function parameterTypes(
  walk: Walk,
  signatures: readonly ts.Signature[],
  anonymousName: string,
): readonly OptionsType[] {
  return signatures
    .flatMap((signature) => signature.getParameters())
    .filter((parameter) => parameter.name === OPTIONS_PARAMETER)
    .map((parameter) => {
      const type = typeOfMember(walk, parameter);
      return { type, name: ownName(walk.api.program, type) ?? anonymousName };
    });
}

function isOpenMember(program: ts.Program, member: ts.Symbol): boolean {
  if (member.name.startsWith(INTERNAL_NAME_PREFIX)) return false;
  return (member.declarations ?? []).some(
    (node) => fromThisProgram(program, node) && !isHidden(node),
  );
}

function methodTypes(walk: Walk, owner: ts.Type, ownerName: string): readonly OptionsType[] {
  return walk.checker
    .getPropertiesOfType(owner)
    .filter((member) => isOpenMember(walk.api.program, member))
    .flatMap((member) =>
      parameterTypes(
        walk,
        typeOfMember(walk, member).getCallSignatures(),
        `${ownerName}.${member.name}.${OPTIONS_PARAMETER}`,
      ),
    );
}

function callableTypes(walk: Walk, type: ts.Type, name: string): readonly OptionsType[] {
  return [
    ...parameterTypes(walk, type.getCallSignatures(), `${name}.${OPTIONS_PARAMETER}`),
    ...parameterTypes(
      walk,
      type.getConstructSignatures(),
      `${name}.constructor.${OPTIONS_PARAMETER}`,
    ),
    ...methodTypes(walk, type, name),
  ];
}

function declaredTypes(walk: Walk, { symbol, exportName }: Binding): readonly OptionsType[] {
  if ((symbol.flags & DECLARED_FLAGS) === 0) return [];
  const type = walk.checker.getDeclaredTypeOfSymbol(symbol);
  const isRoot = (symbol.flags & ROOT_FLAGS) !== 0 && exportName.endsWith(OPTIONS_TYPE_SUFFIX);
  const roots = isRoot ? [{ type, name: exportName }] : [];
  return [...roots, ...callableTypes(walk, type, exportName)];
}

function valueTypes(walk: Walk, { symbol, exportName }: Binding): readonly OptionsType[] {
  if ((symbol.flags & ts.SymbolFlags.Value) === 0) return [];
  return callableTypes(walk, walk.checker.getTypeOfSymbol(symbol), exportName);
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  return type.isUnionOrIntersection() ? type.types.flatMap(partsOf) : [type];
}

function countedDeclaration(program: ts.Program, member: ts.Symbol): ts.Declaration | undefined {
  return member.declarations?.find(
    (node) =>
      PROPERTY_KINDS.includes(node.kind) && fromThisProgram(program, node) && !isHidden(node),
  );
}

function record(walk: Walk, declaration: ts.Declaration, name: string, option: string): void {
  const source = declaration.getSourceFile();
  const file = relativeFile(walk.api.root, source.fileName);
  const line = source.getLineAndCharacterOfPosition(declaration.getStart(source)).line + 1;
  walk.members.set(`${name} ${file} ${String(line)}`, { name, file, line, option });
}

function isNestedOptions(type: ts.Type): boolean {
  return (type.flags & NESTED_FLAGS) !== 0 && type.getCallSignatures().length === 0;
}

function walkMember(walk: Walk, member: ts.Symbol, ownerName: string): void {
  const declaration = countedDeclaration(walk.api.program, member);
  if (declaration === undefined) return;
  const name = `${ownerName}.${member.name}`;
  record(walk, declaration, name, member.name);
  const type = typeOfMember(walk, member);
  const branches = type.isUnion() ? type.types : [type];
  for (const branch of branches.filter(isNestedOptions)) {
    walkType(walk, { type: branch, name });
  }
}

function walkType(walk: Walk, { type, name }: OptionsType): void {
  if (walk.visited.has(type)) return;
  walk.visited.add(type);
  for (const member of partsOf(type).flatMap((part) => walk.checker.getPropertiesOfType(part))) {
    walkMember(walk, member, name);
  }
}

function membersOfBinding(api: PublicApi, binding: Binding): readonly Member[] {
  const walk: Walk = {
    api,
    checker: api.program.getTypeChecker(),
    visited: new Set(),
    members: new Map(),
  };
  for (const options of [...declaredTypes(walk, binding), ...valueTypes(walk, binding)]) {
    walkType(walk, options);
  }
  return [...walk.members.values()];
}

function publicBindings(api: PublicApi): readonly Binding[] {
  return api.entries.flatMap((entry) => bindingsOf(api, entry));
}

export function optionMembers(api: PublicApi): readonly OptionMember[] {
  const members = publicBindings(api).flatMap((binding) => membersOfBinding(api, binding));
  const unique = new Map(
    members.map(({ name, file, line }) => [
      `${name} ${file} ${String(line)}`,
      { name, file, line },
    ]),
  );
  return [...unique.values()];
}

function isNegated(option: string): boolean {
  if (!IDENTIFIER_NAME.test(option)) return false;
  if (NEGATED_PREFIX.test(option)) return true;
  const [word = ''] = option.split(CAMEL_BOUNDARY, 1);
  if (UN_NEGATION.test(word)) return true;
  return word.startsWith(UN_PREFIX) && UN_ADJECTIVES.includes(word.slice(UN_PREFIX.length));
}

function findingsOf(api: PublicApi, binding: Binding): readonly ApiFinding[] {
  const { entry, exportName } = binding;
  const { packageName, subpath } = entry;
  return membersOfBinding(api, binding)
    .filter(({ option }) => isNegated(option))
    .map(({ name, file, line }) => ({
      rule: NO_NEGATIVE_OPTION_RULE,
      packageName,
      subpath,
      exportName,
      file,
      line,
      name,
      message: MESSAGE,
    }));
}

export const noNegativeOption: ApiRule = {
  id: NO_NEGATIVE_OPTION_RULE,
  check: (api) => publicBindings(api).flatMap((binding) => findingsOf(api, binding)),
};
