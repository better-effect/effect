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
  ['VariableDeclaration', 'declarations'],
]);

const DECLARATION_TYPES: ReadonlySet<string> = new Set([
  'VariableDeclaration',
  'VariableDeclarator',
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
    if (isOnPath(path, target) && isWriteTarget(current)) return true;
  }
  return false;
}

function isOnPath(path: string | undefined, target: string | undefined): boolean {
  if (path === undefined || target === undefined) return true;
  return path === target || path.startsWith(`${target}.`);
}

function writesThrough(variable: Variable, node: NodeRecord, path: string | undefined): boolean {
  return variable.references.some((reference) => {
    const identifier: unknown = reference.identifier;
    if (!isRecord(identifier) || !isInside(identifier, node)) return false;
    return (reference.isWrite() && !reference.init) || writesMember(identifier, path);
  });
}

function writesInside(subject: Subject, node: NodeRecord): boolean {
  const related = variablesUsedIn(subject.context, [node])
    .filter((use) => touches(subject, [use.node]))
    .map((use) => use.variable);
  return [...new Set([subject.root, ...related])].some((variable) =>
    writesThrough(variable, node, variable === subject.root ? subject.path : undefined),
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

function evaluatedTests(cases: Group, group: Group, clause: NodeRecord): readonly NodeRecord[] {
  const end = group.some(isDefault) ? cases.length : cases.indexOf(clause) + 1;
  return cases.slice(0, end).flatMap((one) => (isRecord(one['test']) ? [one['test']] : []));
}

function isFallenInto(cases: Group, at: number): boolean {
  const before = cases[at - 1];
  return before !== undefined && canFallThrough(before);
}

function fallenStatements(cases: Group, at: number): readonly NodeRecord[] {
  let start = at;
  while (isFallenInto(cases, start)) start -= 1;
  return cases.slice(start, at).flatMap((clause) => nodesOf(clause['consequent']));
}

function caseFacts(subject: Subject, switchNode: NodeRecord, clause: NodeRecord): Facts {
  const anchor = anchorOf(subject, switchNode['discriminant']);
  const cases = nodesOf(switchNode['cases']);
  const group = groupOf(cases, clause);
  const first = group[0];
  if (first === undefined) return undefined;
  const at = cases.indexOf(first);
  const tests = evaluatedTests(cases, group, clause);
  if (anchor === undefined) {
    const passed = [switchNode['discriminant'], ...tests, ...fallenStatements(cases, at)];
    return touches(subject, passed.filter(isRecord)) ? undefined : [];
  }
  if (isFallenInto(cases, at) || touches(subject, tests)) return undefined;
  const keeps = !group.some(isDefault);
  const named = keeps ? group : cases.filter((entry) => !group.includes(entry));
  return hasUnknownLabel(named) ? undefined : [{ anchor, literals: labelsOf(named), keeps }];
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

function hasInnerBreak(clause: NodeRecord): boolean {
  const statements = nodesOf(clause['consequent']);
  const isFinalBreak = statements.at(-1)?.['type'] === 'BreakStatement';
  return statements.slice(0, isFinalBreak ? -1 : undefined).some(containsSwitchBreak);
}

function isUnfollowed(cases: Group, groups: readonly Group[]): boolean {
  const fallsOn = groups.some(
    (group) => group.at(-1) !== cases.at(-1) && canFallThrough(group.at(-1)),
  );
  return fallsOn || cases.some(hasInnerBreak);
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
  const staying = groups.filter(isStaying);
  if (isUnfollowed(cases, groups) || touchesAny(subject, staying)) return undefined;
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
        DECLARATION_TYPES.has(String(statement['type'])) && !writesInside(subject, statement);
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
    (statement) => DECLARATION_TYPES.has(String(statement['type'])) && ownsRoot(root, statement),
  );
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
  const isDecided = parent['right'] === child && parent['operator'] !== '??';
  return isDecided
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

function pathFacts(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  if (parent['type'] === 'LogicalExpression') return logicalPath(subject, parent, child);
  if (parent['type'] === 'ConditionalExpression' || parent['type'] === 'IfStatement') {
    return conditionalPath(subject, parent, child);
  }
  if (parent['type'] === 'VariableDeclarator' && parent['init'] === child) return [];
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
    if (declarationAt(root, earlierStatements(parent, current)) >= 0) return concluded(root, facts);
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
