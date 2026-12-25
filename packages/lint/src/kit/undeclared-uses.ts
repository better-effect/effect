import type {
  CallExpression,
  Node,
  Program,
  SourceFile,
  Symbol as TsSymbol,
  Type,
  TypeChecker,
} from 'typescript';
import { isRecord } from './ast.ts';

export interface UndeclaredUse {
  readonly kind: 'error' | 'dep';
  readonly name: string;
  readonly callNode: CallExpression;
  readonly opNode: CallExpression | undefined;
}

export const OPTIONAL_SYMBOL_FLAG = 16_777_216;
export const USE_QUALIFIED_SUFFIX = '.OpContext.use';

interface Candidate {
  readonly callNode: CallExpression;
  readonly opNode: CallExpression;
  readonly needs: readonly Need[];
}

interface Need {
  readonly kind: UndeclaredUse['kind'];
  readonly name: string;
}

interface OpContextTypes {
  readonly use: Type;
  readonly failures: Type | undefined;
  readonly deps: Type | undefined;
}

function isTsNode(value: unknown): value is Node {
  return (
    isRecord(value) &&
    typeof value['kind'] === 'number' &&
    typeof value['getSourceFile'] === 'function'
  );
}

const isCall = (node: Node): node is CallExpression =>
  'expression' in node &&
  isTsNode(node.expression) &&
  'arguments' in node &&
  Array.isArray(node.arguments);

const isFunctionLike = (node: Node): boolean =>
  'parameters' in node && Array.isArray(node.parameters) && 'body' in node;

const membersOf = (type: Type): readonly Type[] => (type.isUnion() ? type.types : [type]);

const sortedUnique = (names: readonly string[]): readonly string[] =>
  [...new Set(names)].toSorted();

function leftmostIdentifier(node: Node): Node {
  let current = node;
  while ('expression' in current && isTsNode(current.expression)) {
    current = current.expression;
  }
  return current;
}

function typeName(checker: TypeChecker, type: Type): string {
  const name = type.getProperty('name');
  const literal = name === undefined ? undefined : checker.getTypeOfSymbol(name);
  return literal?.isStringLiteral() === true ? literal.value : checker.typeToString(type);
}

function firstParameterType(checker: TypeChecker, type: Type, at: Node): Type | undefined {
  const [signature] = type.getCallSignatures();
  const [parameter] = signature?.getParameters() ?? [];
  return parameter === undefined ? undefined : checker.getTypeOfSymbolAtLocation(parameter, at);
}

function contextTypes(checker: TypeChecker, body: Node): OpContextTypes | undefined {
  const [signature] = checker.getTypeAtLocation(body).getCallSignatures();
  const [parameter] = signature?.getParameters() ?? [];
  if (parameter === undefined) return undefined;
  const context = checker.getTypeOfSymbolAtLocation(parameter, body);
  const use = context.getProperty('use');
  if (use === undefined || !checker.getFullyQualifiedName(use).endsWith(USE_QUALIFIED_SUFFIX)) {
    return undefined;
  }
  const fail = context.getProperty('fail');
  const deps = context.getProperty('deps');
  return {
    use: checker.getTypeOfSymbolAtLocation(use, body),
    failures:
      fail === undefined
        ? undefined
        : firstParameterType(checker, checker.getTypeOfSymbolAtLocation(fail, body), body),
    deps: deps === undefined ? undefined : checker.getTypeOfSymbolAtLocation(deps, body),
  };
}

function ownsUse(checker: TypeChecker, call: CallExpression, use: Type): boolean {
  const [body] = call.arguments;
  return (
    isCall(call.expression) &&
    body !== undefined &&
    isFunctionLike(body) &&
    contextTypes(checker, body)?.use === use
  );
}

function owningOp(checker: TypeChecker, callee: Node): CallExpression | undefined {
  const symbol = checker.getSymbolAtLocation(leftmostIdentifier(callee));
  const use = checker.getTypeAtLocation(callee);
  const [declaration] = symbol?.declarations ?? [];
  for (let node = declaration?.parent; node !== undefined; node = node.parent) {
    if (isCall(node) && ownsUse(checker, node, use)) return node;
  }
  return undefined;
}

function declaredNeeds(checker: TypeChecker, op: CallExpression): OpContextTypes | undefined {
  const body = op.arguments[0];
  return body === undefined ? undefined : contextTypes(checker, body);
}

function missingErrors(checker: TypeChecker, argument: Type, declared: Type): readonly string[] {
  const needed = membersOf(argument).flatMap((member) => {
    const [signature] = member.getCallSignatures();
    const awaited =
      signature === undefined ? undefined : checker.getAwaitedType(signature.getReturnType());
    return awaited === undefined ? [] : membersOf(awaited);
  });
  const failed = needed.flatMap((result) => {
    const error = result.getProperty('error');
    return error === undefined ? [] : membersOf(checker.getTypeOfSymbol(error));
  });
  return sortedUnique(
    failed
      .filter((error) => !checker.isTypeAssignableTo(error, declared))
      .map((error) => typeName(checker, error)),
  );
}

function isOptional(symbol: TsSymbol): boolean {
  return (symbol.flags & OPTIONAL_SYMBOL_FLAG) !== 0;
}

function missingKeys(
  checker: TypeChecker,
  wanted: Type,
  declared: Type,
  at: Node,
): readonly string[] {
  const misfits: string[] = [];
  const lacking: string[] = [];
  for (const property of checker.getPropertiesOfType(wanted)) {
    const have = declared.getProperty(property.name);
    if (have === undefined) {
      lacking.push(property.name);
      if (!isOptional(property)) misfits.push(property.name);
    } else if (
      !isOptional(property) &&
      (isOptional(have) ||
        !checker.isTypeAssignableTo(
          checker.getTypeOfSymbolAtLocation(have, at),
          checker.getTypeOfSymbolAtLocation(property, at),
        ))
    ) {
      misfits.push(property.name);
    }
  }
  const named = misfits.length > 0 ? misfits : lacking;
  return sortedUnique(named.length > 0 ? named : [checker.typeToString(wanted)]);
}

function missingDeps(
  checker: TypeChecker,
  argument: Type,
  declared: Type,
  at: Node,
): readonly string[] {
  const names = membersOf(argument).flatMap((member) => {
    const wanted = firstParameterType(checker, member, at);
    return wanted === undefined || checker.isTypeAssignableTo(declared, wanted)
      ? []
      : missingKeys(checker, wanted, declared, at);
  });
  return sortedUnique(names);
}

function needsOf(checker: TypeChecker, call: CallExpression, op: CallExpression): readonly Need[] {
  const [argument] = call.arguments;
  const declared = declaredNeeds(checker, op);
  if (argument === undefined || declared === undefined) return [];
  const type = checker.getTypeAtLocation(argument);
  const errors =
    declared.failures === undefined ? [] : missingErrors(checker, type, declared.failures);
  const deps =
    declared.deps === undefined ? [] : missingDeps(checker, type, declared.deps, argument);
  return [
    ...errors.map((name): Need => ({ kind: 'error', name })),
    ...deps.map((name): Need => ({ kind: 'dep', name })),
  ];
}

function candidateOf(checker: TypeChecker, call: CallExpression): Candidate | undefined {
  if (call.arguments.length === 0) return undefined;
  const op = owningOp(checker, call.expression);
  if (op === undefined) return undefined;
  const needs = needsOf(checker, call, op);
  return needs.length === 0 ? undefined : { callNode: call, opNode: op, needs };
}

function collect(checker: TypeChecker, file: SourceFile): readonly Candidate[] {
  const found: Candidate[] = [];
  const visit = (node: Node): void => {
    const candidate = isCall(node) ? candidateOf(checker, node) : undefined;
    if (candidate !== undefined) found.push(candidate);
    node.forEachChild(visit);
  };
  visit(file);
  return found;
}

function startsInside(starts: readonly number[], node: Node, file: SourceFile): boolean {
  const from = node.getStart(file);
  const to = node.getEnd();
  return starts.some((start) => start >= from && start < to);
}

export function findUndeclaredUses(program: Program, file: SourceFile): readonly UndeclaredUse[] {
  const candidates = collect(program.getTypeChecker(), file);
  if (candidates.length === 0) return [];
  const starts = program
    .getSemanticDiagnostics(file)
    .flatMap(({ start }) => (start === undefined ? [] : [start]));
  return candidates
    .filter(({ callNode }) => {
      const [argument] = callNode.arguments;
      return argument !== undefined && startsInside(starts, argument, file);
    })
    .flatMap(({ callNode, opNode, needs }) =>
      needs.map(({ kind, name }): UndeclaredUse => ({ kind, name, callNode, opNode })),
    );
}
