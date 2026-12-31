import ts from 'typescript';
import type { Reader } from './lint-api-model.ts';
interface CauseArm {
  readonly kind: string;
  readonly property: string;
}

const CAUSE_ARMS: readonly CauseArm[] = Object.freeze([
  Object.freeze({ kind: 'failure', property: 'error' }),
  Object.freeze({ kind: 'defect', property: 'defect' }),
  Object.freeze({ kind: 'aborted', property: 'reason' }),
]);

type CauseReturn = 'error' | 'defect' | 'reason' | 'never';

function kindLiteral(checker: ts.TypeChecker, type: ts.Type, at: ts.Node): string | undefined {
  const property = type.getProperty('kind');
  if (property === undefined) return undefined;
  const location = property.valueDeclaration ?? at;
  const kindType = checker.getTypeOfSymbolAtLocation(property, location);
  return kindType.isStringLiteral() ? kindType.value : undefined;
}

function isUnknownArgument(node: ts.TypeNode | undefined): boolean {
  return node?.kind === ts.SyntaxKind.UnknownKeyword;
}

function isNamedUnknown(node: ts.TypeNode | undefined, name: string, count: number): boolean {
  if (node === undefined || !ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName)) {
    return false;
  }
  const args = node.typeArguments ?? [];
  return node.typeName.text === name && args.length === count && args.every(isUnknownArgument);
}

function isPinnedCauseAnnotation(type: ts.TypeNode | undefined): boolean {
  if (type === undefined || !ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) {
    return false;
  }
  const args = type.typeArguments ?? [];
  const [target, omitted] = args;
  return (
    type.typeName.text === 'Exclude' &&
    args.length === 2 &&
    isNamedUnknown(target, 'Result', 2) &&
    isNamedUnknown(omitted, 'Ok', 1)
  );
}

function isNonOkResult(checker: ts.TypeChecker, parameter: ts.ParameterDeclaration): boolean {
  const type = checker.getTypeAtLocation(parameter);
  if (type.isUnion() && type.types.length === CAUSE_ARMS.length) {
    return CAUSE_ARMS.every((arm) =>
      type.types.some(
        (part) =>
          kindLiteral(checker, part, parameter) === arm.kind &&
          part.getProperty(arm.property) !== undefined,
      ),
    );
  }
  const unresolved = (type.flags & (ts.TypeFlags.Never | ts.TypeFlags.Any)) !== 0;
  return unresolved && isPinnedCauseAnnotation(parameter.type);
}

function parameterNameOf(node: ts.ParameterDeclaration): string | undefined {
  return ts.isIdentifier(node.name) ? node.name.text : undefined;
}

function propertyCause(expression: ts.Expression, parameterName: string): CauseReturn | undefined {
  if (
    !ts.isPropertyAccessExpression(expression) ||
    !ts.isIdentifier(expression.expression) ||
    expression.expression.text !== parameterName
  ) {
    return undefined;
  }
  const name = expression.name.text;
  if (name === 'error') return 'error';
  if (name === 'defect') return 'defect';
  if (name === 'reason') return 'reason';
  return undefined;
}

function neverCause(
  expression: ts.Expression,
  parameterName: string,
  checker: ts.TypeChecker,
): CauseReturn | undefined {
  if (
    !ts.isSatisfiesExpression(expression) ||
    !ts.isIdentifier(expression.expression) ||
    expression.expression.text !== parameterName ||
    expression.type.kind !== ts.SyntaxKind.NeverKeyword
  ) {
    return undefined;
  }
  const typed = checker.getTypeFromTypeNode(expression.type);
  return (typed.flags & ts.TypeFlags.Never) === 0 ? undefined : 'never';
}

const CAUSE_BRANCH: Readonly<Record<string, CauseReturn>> = Object.freeze({
  failure: 'error',
  defect: 'defect',
  aborted: 'reason',
});

function kindSwitchOf(body: ts.Block, parameterName: string): ts.SwitchStatement | undefined {
  const [only, extra] = body.statements;
  if (extra !== undefined || only === undefined || !ts.isSwitchStatement(only)) return undefined;
  const { expression } = only;
  if (!ts.isPropertyAccessExpression(expression) || !ts.isIdentifier(expression.expression)) {
    return undefined;
  }
  if (expression.expression.text !== parameterName || expression.name.text !== 'kind') {
    return undefined;
  }
  return only;
}

function soleReturnOf(clause: ts.CaseOrDefaultClause): ts.Expression | undefined {
  const [only, extra] = clause.statements;
  if (extra !== undefined || only === undefined || !ts.isReturnStatement(only)) return undefined;
  return only.expression;
}

function caseCause(clause: ts.CaseClause, parameterName: string): CauseReturn | undefined {
  if (!ts.isStringLiteral(clause.expression)) return undefined;
  const expected = CAUSE_BRANCH[clause.expression.text];
  if (expected === undefined) return undefined;
  const expression = soleReturnOf(clause);
  if (expression === undefined) return undefined;
  return propertyCause(expression, parameterName) === expected ? expected : undefined;
}

function defaultNever(
  clause: ts.DefaultClause,
  parameterName: string,
  checker: ts.TypeChecker,
): boolean {
  const expression = soleReturnOf(clause);
  return expression !== undefined && neverCause(expression, parameterName, checker) === 'never';
}

function declaredBlock(node: ts.Node): ts.Block | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node.body;
  return ts.isConstructorDeclaration(node) ? node.body : undefined;
}

function accessorBlock(node: ts.Node): ts.Block | undefined {
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) return node.body;
  return undefined;
}

function writtenBlock(node: ts.Node): ts.Block | undefined {
  if (ts.isFunctionExpression(node)) return node.body;
  if (ts.isArrowFunction(node) && ts.isBlock(node.body)) return node.body;
  return undefined;
}

function functionBlock(node: ts.Node): ts.Block | undefined {
  return declaredBlock(node) ?? accessorBlock(node) ?? writtenBlock(node);
}

function pinnedCauseSwitch(
  body: ts.Block,
  parameterName: string,
  checker: ts.TypeChecker,
): boolean {
  const switched = kindSwitchOf(body, parameterName);
  if (switched === undefined) return false;
  if (switched.caseBlock.clauses.length !== 4) return false;
  const seen = new Set<CauseReturn>();
  let neverBranch = false;
  for (const clause of switched.caseBlock.clauses) {
    if (ts.isDefaultClause(clause)) {
      neverBranch = defaultNever(clause, parameterName, checker);
      continue;
    }
    const cause = caseCause(clause, parameterName);
    if (cause !== undefined) seen.add(cause);
  }
  return neverBranch && seen.has('error') && seen.has('defect') && seen.has('reason');
}

export const returnsNonOkResultCauseOf = (reader: Reader, signature: ts.Signature): boolean => {
  const [first] = signature.getParameters();
  const declaration = first?.valueDeclaration;
  if (declaration === undefined || !ts.isParameter(declaration)) return false;
  const body = functionBlock(declaration.parent);
  if (body === undefined || !isNonOkResult(reader.checker, declaration)) return false;
  const parameterName = parameterNameOf(declaration);
  if (parameterName === undefined) return false;
  return pinnedCauseSwitch(body, parameterName, reader.checker);
};
