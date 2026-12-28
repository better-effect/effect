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
import { canFallThrough, groupOf, hasSwitchBreak } from './guard.ts';
import { anchorOf, merged, testFacts, touches } from './entry-tests.ts';
import type { Fact, Facts, Subject } from './entry-tests.ts';
import { rootVariableOf } from './related-names.ts';

const EXIT_TYPES: ReadonlySet<string> = new Set([
  'BreakStatement',
  'ContinueStatement',
  'ReturnStatement',
  'ThrowStatement',
]);

const INITIALIZER_TYPES: ReadonlySet<string> = new Set(['AccessorProperty', 'PropertyDefinition']);

function statementsOf(node: NodeRecord): readonly NodeRecord[] {
  return nodesOf(node['body']);
}

function exits(node: NodeRecord | undefined): boolean {
  if (node === undefined) return false;
  if (EXIT_TYPES.has(String(node['type']))) return true;
  if (node['type'] === 'BlockStatement') return exits(statementsOf(node).at(-1));
  if (node['type'] === 'IfStatement') {
    return (
      exits(isRecord(node['consequent']) ? node['consequent'] : undefined) &&
      exits(isRecord(node['alternate']) ? node['alternate'] : undefined)
    );
  }
  return false;
}

function survivingIf(subject: Subject, statement: NodeRecord): Facts {
  const test = statement['test'];
  const consequent = isRecord(statement['consequent']) ? statement['consequent'] : undefined;
  const alternate = isRecord(statement['alternate']) ? statement['alternate'] : undefined;
  if (exits(consequent)) return testFacts(subject, test, false);
  if (alternate !== undefined && exits(alternate)) return testFacts(subject, test, true);
  return undefined;
}

function caseFacts(subject: Subject, switchNode: NodeRecord, clause: NodeRecord): Facts {
  const anchor = anchorOf(subject, switchNode['discriminant']);
  const cases = nodesOf(switchNode['cases']);
  const group = groupOf(cases, clause);
  const first = group[0];
  const at = first === undefined ? -1 : cases.indexOf(first);
  if (anchor === undefined || at < 0) return undefined;
  const prior = cases.slice(0, at);
  if (prior.some((entry) => canFallThrough(entry))) return undefined;
  const literals = prior.flatMap((entry) => {
    const literal = stringTextOf(entry['test']);
    return literal === undefined ? [] : [literal];
  });
  if (literals.length !== prior.length || prior.length === 0) return undefined;
  return [{ anchor, literals, keeps: false }];
}

function switchFacts(subject: Subject, statement: NodeRecord): Facts {
  const anchor = anchorOf(subject, statement['discriminant']);
  const cases = nodesOf(statement['cases']);
  if (anchor === undefined) return undefined;
  const groups = cases.flatMap((clause) => {
    const group = groupOf(cases, clause);
    const final = group.at(-1);
    return final === clause && nodesOf(clause['consequent']).length > 0 ? [group] : [];
  });
  if (groups.length === 0 || groups.some((group) => canFallThrough(group.at(-1)))) {
    return undefined;
  }
  const leaving = groups.filter((group) => hasSwitchBreak(group.at(-1)));
  const labels = (group: readonly NodeRecord[]): readonly string[] =>
    group.flatMap((clause) => {
      const literal = stringTextOf(clause['test']);
      return literal === undefined ? [] : [literal];
    });
  if (leaving.some((group) => group.some((clause) => !isRecord(clause['test'])))) {
    return undefined;
  }
  if (cases.some((clause) => !isRecord(clause['test']))) {
    return [{ anchor, literals: leaving.flatMap(labels), keeps: true }];
  }
  const returning = groups.filter((group) => !hasSwitchBreak(group.at(-1)));
  const literals = returning.flatMap(labels);
  return literals.length > 0 ? [{ anchor, literals, keeps: false }] : [];
}

function earlierFacts(subject: Subject, statements: readonly NodeRecord[]): Facts {
  return merged(
    statements.map((statement) => {
      if (!touches(subject, [statement])) return [];
      if (statement['type'] === 'IfStatement') return survivingIf(subject, statement);
      if (statement['type'] === 'SwitchStatement') return switchFacts(subject, statement);
      if (statement['type'] === 'VariableDeclaration' && !writesInside(subject.root, statement)) {
        return [];
      }
      return undefined;
    }),
  );
}

function ownsRoot(root: Variable, node: NodeRecord): boolean {
  return root.defs.some((definition) => {
    const declaration: unknown = definition.node;
    return isRecord(declaration) && (declaration === node || isInside(declaration, node));
  });
}

function writesInside(root: Variable, node: NodeRecord): boolean {
  return root.references.some((reference) => {
    const identifier: unknown = reference.identifier;
    return reference.isWrite() && isRecord(identifier) && isInside(identifier, node);
  });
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
  if (touches(subject, head) || (body !== undefined && writesInside(subject.root, body))) {
    return undefined;
  }
  return [];
}

function logicalPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  return parent['right'] === child
    ? testFacts(subject, parent['left'], parent['operator'] === '&&')
    : priorFacts(subject, parent, child);
}

function conditionalPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  if (parent['consequent'] === child) return testFacts(subject, parent['test'], true);
  if (parent['alternate'] === child) return testFacts(subject, parent['test'], false);
  return priorFacts(subject, parent, child);
}

function switchCasePath(subject: Subject, clause: NodeRecord): Facts {
  const statement = parentOf(clause);
  return statement?.['type'] === 'SwitchStatement'
    ? caseFacts(subject, statement, clause)
    : undefined;
}

function blockPath(subject: Subject, block: NodeRecord, child: NodeRecord): Facts {
  const statements = statementsOf(block);
  const at = statements.indexOf(child);
  return at < 0
    ? priorFacts(subject, block, child)
    : earlierFacts(subject, statements.slice(0, at));
}

function loopPath(subject: Subject, loop: NodeRecord, child: NodeRecord): Facts {
  return isRecord(loop['body']) && loop['body'] === child
    ? loopFacts(subject, loop)
    : priorFacts(subject, loop, child);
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
  return structuralPath(subject, parent, child);
}

function structuralPath(subject: Subject, parent: NodeRecord, child: NodeRecord): Facts {
  switch (parent['type']) {
    case 'SwitchCase':
      return switchCasePath(subject, parent);
    case 'BlockStatement':
      return blockPath(subject, parent, child);
    case 'SwitchStatement':
      return [];
    case 'ForStatement':
    case 'ForInStatement':
    case 'ForOfStatement':
    case 'WhileStatement':
    case 'DoWhileStatement':
      return loopPath(subject, parent, child);
    default:
      return priorFacts(subject, parent, child);
  }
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
    if (isFunctionNode(parent)) return ownsRoot(root, parent) ? facts : undefined;
    if (parent['type'] === 'StaticBlock') return undefined;
    const found = pathFacts(subject, parent, current);
    if (found === undefined) return undefined;
    facts.push(...found);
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
