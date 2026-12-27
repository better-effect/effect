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
export const OP_CONTEXT_QUALIFIER = '.OpContext.';

interface Candidate {
  readonly callNode: CallExpression;
  readonly opNode: CallExpression | undefined;
  readonly needs: readonly Need[];
}

interface Need {
  readonly kind: UndeclaredUse['kind'];
  readonly name: string;
}

interface DeclaredNeeds {
  readonly failures: Type | undefined;
  readonly deps: Type | undefined;
}

type FunctionNode = Node & { readonly parameters: readonly Node[] };

interface ContextOwner {
  readonly body: FunctionNode;
  readonly declared: DeclaredNeeds;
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

const isFunctionNode = (node: Node): node is FunctionNode =>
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

function contextMember(
  checker: TypeChecker,
  context: Type,
  name: 'use' | 'waitUntil',
  at: Node,
): Type | undefined {
  const member = context.getProperty(name);
  return member !== undefined &&
    checker.getFullyQualifiedName(member).endsWith(`${OP_CONTEXT_QUALIFIER}${name}`)
    ? checker.getTypeOfSymbolAtLocation(member, at)
    : undefined;
}

function declaredNeeds(
  checker: TypeChecker,
  parameter: Node,
  callee: Type,
): DeclaredNeeds | undefined {
  const context = checker.getTypeAtLocation(parameter);
  const isUse = contextMember(checker, context, 'use', parameter) === callee;
  if (!isUse && contextMember(checker, context, 'waitUntil', parameter) !== callee)
    return undefined;
  const fail = isUse ? context.getProperty('fail') : undefined;
  const deps = context.getProperty('deps');
  return {
    failures:
      fail === undefined
        ? undefined
        : firstParameterType(
            checker,
            checker.getTypeOfSymbolAtLocation(fail, parameter),
            parameter,
          ),
    deps: deps === undefined ? undefined : checker.getTypeOfSymbolAtLocation(deps, parameter),
  };
}

function contextOwner(checker: TypeChecker, callee: Node): ContextOwner | undefined {
  const symbol = checker.getSymbolAtLocation(leftmostIdentifier(callee));
  const member = checker.getTypeAtLocation(callee);
  const [declaration] = symbol?.declarations ?? [];
  for (let node = declaration?.parent; node !== undefined; node = node.parent) {
    if (!isFunctionNode(node)) continue;
    for (const parameter of node.parameters) {
      const declared = declaredNeeds(checker, parameter, member);
      if (declared !== undefined) return { body: node, declared };
    }
  }
  return undefined;
}

function opOf(body: Node): CallExpression | undefined {
  const call = body.parent;
  return isCall(call) && isCall(call.expression) && call.arguments[0] === body ? call : undefined;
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

function needsOf(
  checker: TypeChecker,
  call: CallExpression,
  declared: DeclaredNeeds,
): readonly Need[] {
  const [argument] = call.arguments;
  if (argument === undefined) return [];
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
  const owner = contextOwner(checker, call.expression);
  if (owner === undefined) return undefined;
  const needs = needsOf(checker, call, owner.declared);
  return needs.length === 0 ? undefined : { callNode: call, opNode: opOf(owner.body), needs };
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
