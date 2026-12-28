import type { Context, Variable } from '@oxlint/plugins';
import {
  childNodes,
  entityPath,
  isInside,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import {
  canFallThrough,
  containsSwitchBreak,
  groupOf,
  hasSwitchBreak,
  isExitStatement,
} from './guard.ts';
import { anchorOf, merged, testFacts, touches } from './entry-tests.ts';
import type { Fact, Facts, Subject } from './entry-tests.ts';
import { rootVariableOf, variablesUsedIn } from './related-names.ts';

type Group = readonly NodeRecord[];

const INITIALIZER_TYPES: ReadonlySet<string> = new Set(['AccessorProperty', 'PropertyDefinition']);

const LOOP_TYPES: ReadonlySet<string> = new Set([
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'WhileStatement',
]);

const LIST_KEYS: ReadonlyMap<string, string> = new Map([
  ['BlockStatement', 'body'],
  ['Program', 'body'],
  ['StaticBlock', 'body'],
  ['SwitchCase', 'consequent'],
]);

const TARGET_PARENTS: ReadonlySet<string> = new Set([
  'AssignmentExpression',
  'AssignmentPattern',
  'ForInStatement',
  'ForOfStatement',
]);

const ALWAYS_TARGETS: ReadonlySet<string> = new Set([
  'ArrayPattern',
  'RestElement',
  'UpdateExpression',
]);

function exits(node: NodeRecord | undefined): boolean {
  if (node === undefined) return false;
  if (isExitStatement(node)) return true;
  if (node['type'] === 'BlockStatement') return exits(nodesOf(node['body']).at(-1));
  if (node['type'] === 'IfStatement') {
    return (
      exits(isRecord(node['consequent']) ? node['consequent'] : undefined) &&
      exits(isRecord(node['alternate']) ? node['alternate'] : undefined)
    );
  }
  return false;
}

function isStep(parent: NodeRecord, child: NodeRecord): boolean {
  if (parent['type'] === 'MemberExpression') return parent['object'] === child;
  return String(parent['type']).startsWith('TS') && parent['expression'] === child;
}

function isPatternValue(parent: NodeRecord, node: NodeRecord): boolean {
  if (parent['type'] !== 'Property' || parent['value'] !== node) return false;
  return parentOf(parent)?.['type'] === 'ObjectPattern';
}

function isWriteTarget(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  const type = String(parent['type']);
  if (TARGET_PARENTS.has(type)) return parent['left'] === node;
  if (ALWAYS_TARGETS.has(type)) return true;
  if (type === 'UnaryExpression') return parent['operator'] === 'delete';
  return isPatternValue(parent, node);
}

function writesMember(identifier: NodeRecord, path: string | undefined): boolean {
  let current = identifier;
  let parent = parentOf(current);
  while (parent !== undefined && isStep(parent, current)) {
    current = parent;
    parent = parentOf(current);
    const target = entityPath(current);
    const isOnPath =
      path === undefined ||
      target === undefined ||
      path === target ||
      path.startsWith(`${target}.`);
    if (isOnPath && isWriteTarget(current)) return true;
  }
  return false;
}

function writesTo({ root, path }: Subject, variable: Variable, node: NodeRecord): boolean {
  const target = variable === root ? path : undefined;
  return variable.references.some((reference) => {
    const identifier: unknown = reference.identifier;
    if (!isRecord(identifier) || !isInside(identifier, node)) return false;
    return (reference.isWrite() && !reference.init) || writesMember(identifier, target);
  });
}

function writesInside(subject: Subject, node: NodeRecord): boolean {
  return variablesUsedIn(subject.context, [node]).some(
    (use) => touches(subject, [use.node]) && writesTo(subject, use.variable, node),
  );
}

function factsPast(subject: Subject, test: unknown, truth: boolean, stays?: NodeRecord): Facts {
  const isUnknown = stays !== undefined && !exits(stays) && touches(subject, [stays]);
  return isUnknown ? undefined : testFacts(subject, test, truth);
}

function survivingIf(subject: Subject, statement: NodeRecord): Facts {
  const test = statement['test'];
  const consequent = isRecord(statement['consequent']) ? statement['consequent'] : undefined;
  const alternate = isRecord(statement['alternate']) ? statement['alternate'] : undefined;
  if (exits(consequent)) return factsPast(subject, test, false, alternate);
  if (exits(alternate)) return factsPast(subject, test, true, consequent);
  return undefined;
}

function labelsOf(clauses: Group): readonly string[] {
  return clauses.flatMap((clause) => {
    const literal = stringTextOf(clause['test']);
    return literal === undefined ? [] : [literal];
  });
}

function isDefault(clause: NodeRecord): boolean {
  return !isRecord(clause['test']);
}

function hasUnknownLabel(clauses: Group): boolean {
  return clauses.some((clause) => !isDefault(clause) && stringTextOf(clause['test']) === undefined);
}

function testsBefore(cases: Group, clause: NodeRecord): readonly NodeRecord[] {
  const isFallback = groupOf(cases, clause).some(isDefault);
  const end = isFallback ? cases.length : cases.indexOf(clause) + 1;
  return nodesOf(cases.slice(0, end).map((entry) => entry['test']));
}

function isEnteredFromAbove(cases: Group, clause: NodeRecord): boolean {
  const first = groupOf(cases, clause)[0];
  const before = first === undefined ? undefined : cases[cases.indexOf(first) - 1];
  return before !== undefined && canFallThrough(before);
}

function groupFacts(subject: Subject, switchNode: NodeRecord, clause: NodeRecord): Facts {
  const anchor = anchorOf(subject, switchNode['discriminant']);
  if (anchor === undefined) return undefined;
  const cases = nodesOf(switchNode['cases']);
  const group = groupOf(cases, clause);
  const keeps = !group.some(isDefault);
  const named = keeps ? group : cases.filter((entry) => !group.includes(entry));
  return hasUnknownLabel(named) ? undefined : [{ anchor, literals: labelsOf(named), keeps }];
}

function caseFacts(subject: Subject, switchNode: NodeRecord, clause: NodeRecord): Facts {
  const cases = nodesOf(switchNode['cases']);
  if (touches(subject, testsBefore(cases, clause))) return undefined;
  if (isEnteredFromAbove(cases, clause)) return undefined;
  const isRelated = touches(subject, nodesOf([switchNode['discriminant']]));
  return isRelated ? groupFacts(subject, switchNode, clause) : [];
}

function groupsOf(cases: Group): readonly Group[] {
  return cases
    .filter((clause) => nodesOf(clause['consequent']).length > 0 || clause === cases.at(-1))
    .map((clause) => groupOf(cases, clause));
}

function isStaying(group: Group): boolean {
  const final = group.at(-1);
  return hasSwitchBreak(final) || !exits(nodesOf(final?.['consequent']).at(-1));
}

function withoutFinalBreak(statements: readonly NodeRecord[]): readonly NodeRecord[] {
  const last = statements.at(-1);
  if (last?.['type'] === 'BreakStatement') return statements.slice(0, -1);
  if (last?.['type'] !== 'BlockStatement') return statements;
  return [...statements.slice(0, -1), ...withoutFinalBreak(nodesOf(last['body']))];
}

function hasInnerBreak(group: Group): boolean {
  return withoutFinalBreak(nodesOf(group.at(-1)?.['consequent'])).some(containsSwitchBreak);
}

function touchesAny(subject: Subject, groups: readonly Group[]): boolean {
  const statements = groups.flat().flatMap((clause) => nodesOf(clause['consequent']));
  return touches(subject, statements);
}

function switchFacts(subject: Subject, statement: NodeRecord): Facts {
  const anchor = anchorOf(subject, statement['discriminant']);
  const cases = nodesOf(statement['cases']);
  if (anchor === undefined || cases.length === 0 || hasUnknownLabel(cases)) return undefined;
  const groups = groupsOf(cases);
  const isUnclear = groups.some(
    (group) =>
      hasInnerBreak(group) || (group.at(-1) !== cases.at(-1) && canFallThrough(group.at(-1))),
  );
  const staying = groups.filter(isStaying);
  if (isUnclear || touchesAny(subject, staying)) return undefined;
  const leaving = groups.filter((group) => !isStaying(group));
  if (leaving.flat().some(isDefault)) {
    return [{ anchor, literals: labelsOf(staying.flat()), keeps: true }];
  }
  const literals = labelsOf(leaving.flat());
  return literals.length > 0 ? [{ anchor, literals, keeps: false }] : [];
}

function earlierFacts(subject: Subject, statements: readonly NodeRecord[]): Facts {
  return merged(
    statements.map((statement) => {
      if (!touches(subject, [statement])) return [];
      if (statement['type'] === 'IfStatement') return survivingIf(subject, statement);
      if (statement['type'] === 'SwitchStatement') return switchFacts(subject, statement);
      const isHarmless =
        statement['type'] === 'VariableDeclaration' && !writesInside(subject, statement);
      return isHarmless ? [] : undefined;
    }),
  );
}

function ownsRoot(root: Variable, node: NodeRecord): boolean {
  return root.defs.some((definition) => {
    const declaration: unknown = definition.node;
    return isRecord(declaration) && (declaration === node || isInside(declaration, node));
  });
}

function hasTypedValue(root: Variable): boolean {
  return root.defs.some((definition) => {
    const node: unknown = definition.node;
    if (!isRecord(node) || node['type'] !== 'VariableDeclarator') return false;
    const name = node['id'];
    return isRecord(node['init']) && isRecord(name) && isRecord(name['typeAnnotation']);
  });
}

function earlierStatements(parent: NodeRecord, child: NodeRecord): readonly NodeRecord[] {
  const key = LIST_KEYS.get(String(parent['type']));
  const statements = key === undefined ? [] : nodesOf(parent[key]);
  return statements.slice(0, Math.max(statements.indexOf(child), 0));
}

function declarationAt(root: Variable, statements: readonly NodeRecord[]): number {
  return statements.findIndex(
    (statement) => statement['type'] === 'VariableDeclaration' && ownsRoot(root, statement),
  );
}

function earlierDeclarators(parent: NodeRecord, child: NodeRecord): readonly NodeRecord[] {
  if (parent['type'] !== 'VariableDeclaration') return [];
  const declarators = nodesOf(parent['declarations']);
  return declarators.slice(0, Math.max(declarators.indexOf(child), 0));
}

function declaresRootBefore(root: Variable, parent: NodeRecord, child: NodeRecord): boolean {
  if (declarationAt(root, earlierStatements(parent, child)) >= 0) return true;
  return earlierDeclarators(parent, child).some((declarator) => ownsRoot(root, declarator));
}

function initializerValue(parent: NodeRecord, child: NodeRecord): boolean {
  return INITIALIZER_TYPES.has(String(parent['type'])) && parent['value'] === child;
}

function loopFacts(subject: Subject, loop: NodeRecord): Facts {
  const body = isRecord(loop['body']) ? loop['body'] : undefined;
  const head = [loop['init'], loop['test'], loop['update'], loop['left'], loop['right']].filter(
    isRecord,
  );
  if (ownsRoot(subject.root, loop)) return [];
  const isWritten = body !== undefined && writesInside(subject, body);
  return isWritten || touches(subject, head) ? undefined : [];
}

function logicalPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  const isTested = parent['right'] === child && parent['operator'] !== '??';
  return isTested
    ? testFacts(subject, parent['left'], parent['operator'] === '&&')
    : priorFacts(subject, parent, child);
}

function conditionalPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  if (parent['consequent'] === child) return testFacts(subject, parent['test'], true);
  if (parent['alternate'] === child) return testFacts(subject, parent['test'], false);
  return priorFacts(subject, parent, child);
}

function listPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  const statements = earlierStatements(parent, child);
  const at = declarationAt(subject.root, statements);
  return earlierFacts(subject, statements.slice(at + 1));
}

function switchCasePath(subject: Subject, clause: NodeRecord, child: NodeRecord): Facts {
  const statement = parentOf(clause);
  if (statement?.['type'] !== 'SwitchStatement' || clause['test'] === child) return undefined;
  const earlier = listPath(subject, clause, child);
  const isDeclaredHere = declarationAt(subject.root, earlierStatements(clause, child)) >= 0;
  return isDeclaredHere ? earlier : merged([earlier, caseFacts(subject, statement, clause)]);
}

function loopPath(subject: Subject, loop: NodeRecord, child: NodeRecord): Facts {
  if (loop['body'] === child) return loopFacts(subject, loop);
  const repeats = loop['test'] === child || loop['update'] === child;
  const isRewritten = repeats && !ownsRoot(subject.root, loop) && writesInside(subject, loop);
  return isRewritten ? undefined : priorFacts(subject, loop, child);
}

function priorFacts(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  const before = rangeOf(child)[0];
  const siblings = childNodes(parent).filter((node) => rangeOf(node)[1] <= before);
  return touches(subject, siblings) ? undefined : [];
}

function declarationPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  const earlier = earlierDeclarators(parent, child);
  const at = earlier.findIndex((declarator) => ownsRoot(subject.root, declarator));
  const isWritten = earlier.slice(at + 1).some((declarator) => writesInside(subject, declarator));
  return isWritten ? undefined : [];
}

function declaratorPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  const isNewBinding = parent['init'] === child && !ownsRoot(subject.root, parent);
  return isNewBinding ? [] : priorFacts(subject, parent, child);
}

function pathFacts(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  if (parent['type'] === 'VariableDeclaration') return declarationPath(subject, parent, child);
  if (parent['type'] === 'VariableDeclarator') return declaratorPath(subject, parent, child);
  if (parent['type'] === 'LogicalExpression') return logicalPath(subject, parent, child);
  if (parent['type'] === 'ConditionalExpression' || parent['type'] === 'IfStatement') {
    return conditionalPath(subject, parent, child);
  }
  return structuralPath(subject, parent, child);
}

function structuralPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  const type = String(parent['type']);
  if (type === 'SwitchCase') return switchCasePath(subject, parent, child);
  if (LIST_KEYS.has(type)) return listPath(subject, parent, child);
  if (LOOP_TYPES.has(type)) return loopPath(subject, parent, child);
  return type === 'SwitchStatement' ? [] : priorFacts(subject, parent, child);
}

function concluded(root: Variable, facts: readonly Fact[]): Facts {
  return facts.length === 0 && hasTypedValue(root) ? undefined : facts;
}

export function entryFacts(context: Context, call: NodeRecord, result: NodeRecord): Facts {
  const root = rootVariableOf(context, result);
  const path = entityPath(result);
  if (root === undefined || path === undefined) return undefined;
  const subject: Subject = { context, root, path };
  const facts: Fact[] = [];
  let current = call;
  let parent = parentOf(current);
  while (parent !== undefined) {
    if (initializerValue(parent, current)) return undefined;
    if (isFunctionNode(parent)) {
      return ownsRoot(root, parent) ? concluded(root, facts) : undefined;
    }
    const found = pathFacts(subject, parent, current);
    if (found === undefined) return undefined;
    facts.push(...found);
    if (declaresRootBefore(root, parent, current)) return concluded(root, facts);
    if (parent['type'] === 'StaticBlock') return undefined;
    current = parent;
    parent = parentOf(current);
  }
  return undefined;
}

export function latestAnchor(facts: readonly Fact[]): NodeRecord | undefined {
  return facts
    .map(({ anchor }) => anchor)
    .toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0])
    .at(-1);
}
