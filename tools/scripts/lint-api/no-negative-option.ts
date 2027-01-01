import ts from 'typescript';
import { isOwnDeclaration } from '../lint-api-members.ts';
import { isHidden, publicEntryExports, relativeFile } from '../lint-api-symbols.ts';
import type { PublicEntryExport } from '../lint-api-symbols.ts';
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api-types.ts';
import { isExempt, mirroredDeclarations } from './mirrors-tag.ts';

export const NO_NEGATIVE_OPTION_RULE = 'no-negative-option';
export const NEGATED_PREFIX = /^(?:no|disable)[A-Z]/u;
export const UN_NEGATION = /^un[a-z]+(?:ed|able|ible)$/u;
export const UN_ADJECTIVES: readonly string[] = Object.freeze(['safe']);
export const IDENTIFIER_NAME = /^[A-Za-z_$][\w$]*$/u;
export const OPTIONS_TYPE_SUFFIX = 'Options';
const BOOLEAN_DEFAULT_FALSE_RULE = 'boolean-default-false';

const MESSAGE =
  "is a negated option name: name the option for what it turns on, or use a string union such as 'on' | 'off' for a two-way setting (PC-024)";
const DEFAULT_FALSE_MESSAGE = 'State the default in the doc comment: Default `false`';
const DEFAULT_TRUE_MESSAGE =
  'The option defaults to `true`, so omission enables it (PC-023). Name the opt-in behaviour. Use `false` as its default.';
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
  readonly declaration: ts.Declaration;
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
  readonly keepVariants: boolean;
}

function ownName(program: ts.Program, type: ts.Type): string | undefined {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  if (symbol === undefined || symbol.name.startsWith(INTERNAL_NAME_PREFIX)) return undefined;
  const ours = (symbol.declarations ?? []).some((node) => isOwnDeclaration(program, node));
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
    .filter(
      ({ declaration }) =>
        !walk.keepVariants || declaration === undefined || !isHidden(declaration),
    )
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
    (node) => isOwnDeclaration(program, node) && !isHidden(node),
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

function declaredTypes(walk: Walk, { exported }: PublicEntryExport): readonly OptionsType[] {
  const { target: symbol, name: exportName } = exported;
  if ((symbol.flags & DECLARED_FLAGS) === 0) return [];
  const type = walk.checker.getDeclaredTypeOfSymbol(symbol);
  const isRoot = (symbol.flags & ROOT_FLAGS) !== 0 && exportName.endsWith(OPTIONS_TYPE_SUFFIX);
  const roots = isRoot ? [{ type, name: exportName }] : [];
  return [...roots, ...callableTypes(walk, type, exportName)];
}

function valueTypes(walk: Walk, { exported }: PublicEntryExport): readonly OptionsType[] {
  const { target, name } = exported;
  if ((target.flags & ts.SymbolFlags.Value) === 0) return [];
  return callableTypes(walk, walk.checker.getTypeOfSymbol(target), name);
}

function partsOf(type: ts.Type): readonly ts.Type[] {
  return type.isUnionOrIntersection() ? type.types.flatMap(partsOf) : [type];
}

function countedDeclarations(program: ts.Program, member: ts.Symbol): readonly ts.Declaration[] {
  return (member.declarations ?? []).filter(
    (node) =>
      PROPERTY_KINDS.includes(node.kind) && isOwnDeclaration(program, node) && !isHidden(node),
  );
}

function countedDeclaration(program: ts.Program, member: ts.Symbol): ts.Declaration | undefined {
  return countedDeclarations(program, member)[0];
}

function record(
  walk: Walk,
  declaration: ts.Declaration,
  symbol: ts.Symbol,
  name: string,
  option: string,
): void {
  const source = declaration.getSourceFile();
  const file = relativeFile(walk.api.root, source.fileName);
  const line = source.getLineAndCharacterOfPosition(declaration.getStart(source)).line + 1;
  const key = walk.keepVariants ? String(walk.members.size) : `${name} ${file} ${String(line)}`;
  walk.members.set(key, { name, file, line, option, declaration, symbol });
}

function isNestedOptions(type: ts.Type): boolean {
  return (type.flags & NESTED_FLAGS) !== 0 && type.getCallSignatures().length === 0;
}

function walkMember(walk: Walk, member: ts.Symbol, ownerName: string): void {
  const declarations = walk.keepVariants
    ? countedDeclarations(walk.api.program, member)
    : [countedDeclaration(walk.api.program, member)].filter(
        (declaration): declaration is ts.Declaration => declaration !== undefined,
      );
  if (declarations.length === 0) return;
  const name = `${ownerName}.${member.name}`;
  for (const declaration of declarations) record(walk, declaration, member, name, member.name);
  const type = typeOfMember(walk, member);
  const branches = type.isUnion() ? type.types : [type];
  for (const branch of branches.filter(isNestedOptions)) {
    walkType(walk, { type: branch, name });
  }
}

function walkType(walk: Walk, { type, name }: OptionsType): void {
  if (walk.visited.has(type)) return;
  walk.visited.add(type);
  const branches = type.isUnion() ? type.types : [type];
  const parts = walk.keepVariants ? branches : partsOf(type);
  for (const member of parts.flatMap((part) => walk.checker.getPropertiesOfType(part))) {
    walkMember(walk, member, name);
  }
}

function membersOfBinding(
  api: PublicApi,
  binding: PublicEntryExport,
  keepVariants = false,
): readonly Member[] {
  const walk: Walk = {
    api,
    checker: api.program.getTypeChecker(),
    visited: new Set(),
    members: new Map(),
    keepVariants,
  };
  for (const options of [...declaredTypes(walk, binding), ...valueTypes(walk, binding)]) {
    walkType(walk, options);
  }
  return [...walk.members.values()];
}

export function optionMembers(api: PublicApi): readonly OptionMember[] {
  const members = publicEntryExports(api.program, api.entries).flatMap((binding) =>
    membersOfBinding(api, binding),
  );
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

function findingsOf(api: PublicApi, binding: PublicEntryExport): readonly ApiFinding[] {
  const { packageName, subpath } = binding.entry;
  const exportName = binding.exported.name;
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

function literalBoolean(checker: ts.TypeChecker, type: ts.Type): boolean | undefined {
  if ((type.flags & ts.TypeFlags.BooleanLiteral) === 0) return undefined;
  const text = checker.typeToString(type);
  if (text === 'false') return false;
  return text === 'true' ? true : undefined;
}

function referenceSymbol(
  checker: ts.TypeChecker,
  declaration: ts.Declaration,
  name: string,
): ts.Symbol | undefined {
  const resolved = checker.resolveName(name, declaration, ts.SymbolFlags.Value, false);
  if (resolved === undefined) return undefined;
  return (resolved.flags & ts.SymbolFlags.Alias) === 0
    ? resolved
    : checker.getAliasedSymbol(resolved);
}

function referenceType(
  checker: ts.TypeChecker,
  declaration: ts.Declaration,
  symbol: ts.Symbol,
  rest: readonly string[],
): ts.Type | undefined {
  let type = checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration ?? declaration);
  for (const part of rest) {
    const property = checker.getPropertyOfType(type, part);
    if (property === undefined) return undefined;
    type = checker.getTypeOfSymbolAtLocation(property, property.valueDeclaration ?? declaration);
  }
  return type;
}

function optionValue(
  checker: ts.TypeChecker,
  declaration: ts.Declaration,
  token: string,
): boolean | undefined {
  if (token === 'true') return true;
  if (token === 'false') return false;
  const segments = token.split('.');
  const [first, ...rest] = segments;
  if (first === undefined || !segments.every((part) => IDENTIFIER_NAME.test(part)))
    return undefined;
  const symbol = referenceSymbol(checker, declaration, first);
  if (symbol === undefined) return undefined;
  const type = referenceType(checker, declaration, symbol, rest);
  return type === undefined ? undefined : literalBoolean(checker, type);
}

function documentedValues(text: string): readonly string[] {
  const prefix =
    /\b(?:defaults?\s+to\s+|default(?:\s*:\s*|\s+))(?<value>`[^`\r\n]*`(?![\w$|&+*/=<>^%-]|\.[\w$])|[^\s`]+)/giu;
  const postfix = /(?<![^\s(])(?<value>`[^`]*`|[^\s`]+?)\s*\(\s*default(?:\s*,[^)]*)?\s*\)/giu;
  const leading = [...text.matchAll(prefix)].map((match) =>
    (match.groups?.['value'] ?? '').replace(/[.,;:)!?]+$/u, ''),
  );
  const trailing = [...text.matchAll(postfix)].map((match) => match.groups?.['value'] ?? '');
  return [...leading, ...trailing];
}

function docText(node: ts.Node): string {
  return ts
    .getJSDocCommentsAndTags(node)
    .filter(ts.isJSDoc)
    .map((doc) => ts.getTextOfJSDocComment(doc.comment) ?? '')
    .join('\n');
}

const SUMMARY_OWNER_KINDS: readonly ts.SyntaxKind[] = Object.freeze([
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.VariableStatement,
]);

function defaultsFor(member: Member): readonly string[] {
  const own = documentedValues(docText(member.declaration));
  const owner = ts.findAncestor(member.declaration, (node) =>
    SUMMARY_OWNER_KINDS.includes(node.kind),
  );
  if (owner === undefined) return own;
  const summary: string[] = [];
  const keyed = /`(?<key>[^`]+)`(?:\s+option)?\s*\(\s*default\s*:\s*(?<value>[^)]*)\)/giu;
  for (const match of docText(owner).matchAll(keyed)) {
    if (match.groups?.['key'] === member.option && match.groups['value'] !== undefined) {
      summary.push(...documentedValues(`Default ${match.groups['value']}`));
    }
  }
  return [...own, ...summary];
}

function isOptionalBoolean(member: Member, checker: ts.TypeChecker): boolean {
  if ((member.symbol.flags & ts.SymbolFlags.Optional) === 0) return false;
  const type = checker.getTypeOfSymbol(member.symbol);
  const parts = type.isUnion() ? type.types : [type];
  let count = 0;
  for (const part of parts) {
    if ((part.flags & ts.TypeFlags.Undefined) !== 0) continue;
    if ((part.flags & ts.TypeFlags.BooleanLike) === 0) return false;
    count += 1;
  }
  return count > 0;
}

function checkDefaults(api: PublicApi): readonly ApiFinding[] {
  const checker = api.program.getTypeChecker();
  const mirrored = mirroredDeclarations(api);
  const findings = new Map<ts.Declaration, ApiFinding>();
  for (const binding of publicEntryExports(api.program, api.entries)) {
    for (const member of membersOfBinding(api, binding, true)) {
      if (!isOptionalBoolean(member, checker) || findings.has(member.declaration)) continue;
      const values = defaultsFor(member).flatMap((token) => {
        const quoted = token.startsWith('`') && token.endsWith('`');
        const clean = quoted ? token.slice(1, -1) : token;
        const value = optionValue(checker, member.declaration, clean);
        return quoted || value !== undefined ? [value] : [];
      });
      let message: string | undefined = DEFAULT_FALSE_MESSAGE;
      if (values.includes(true)) message = DEFAULT_TRUE_MESSAGE;
      else if (values.length > 0 && values.every((value) => value === false)) message = undefined;
      if (message === undefined) continue;
      const finding: ApiFinding = {
        rule: BOOLEAN_DEFAULT_FALSE_RULE,
        packageName: binding.entry.packageName,
        subpath: binding.entry.subpath,
        exportName: binding.exported.name,
        file: member.file,
        line: member.line,
        name: member.name,
        message,
      };
      if (!isExempt(finding, mirrored)) findings.set(member.declaration, finding);
    }
  }
  return [...findings.values()];
}

export const booleanDefaultFalse: ApiRule = {
  id: BOOLEAN_DEFAULT_FALSE_RULE,
  check: checkDefaults,
};

export const noNegativeOption: ApiRule = {
  id: NO_NEGATIVE_OPTION_RULE,
  check: (api) =>
    publicEntryExports(api.program, api.entries).flatMap((binding) => findingsOf(api, binding)),
};
