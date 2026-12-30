import { isRecord } from './ast.ts';
import type { NodeRecord } from './ast.ts';

export interface Candidate {
  readonly fn: NodeRecord;
  readonly at: NodeRecord;
}

const NON_PUBLIC_ACCESS = Object.freeze(['private', 'protected']);

export function isFunctionWithBody(node: unknown): node is NodeRecord {
  if (!isRecord(node) || !isRecord(node['body'])) return false;
  const type = node['type'];
  return (
    type === 'ArrowFunctionExpression' ||
    type === 'FunctionExpression' ||
    (type === 'FunctionDeclaration' && node['declare'] !== true)
  );
}

function functionCandidate(declaration: NodeRecord): readonly Candidate[] {
  if (!isFunctionWithBody(declaration)) return [];
  return [{ fn: declaration, at: isRecord(declaration['id']) ? declaration['id'] : declaration }];
}

function isPublicMethod(member: NodeRecord): boolean {
  return (
    member['type'] === 'MethodDefinition' &&
    member['kind'] === 'method' &&
    isRecord(member['key']) &&
    member['key']['type'] !== 'PrivateIdentifier' &&
    !NON_PUBLIC_ACCESS.includes(String(member['accessibility'])) &&
    isFunctionWithBody(member['value'])
  );
}

export function classCandidates(declaration: NodeRecord): readonly Candidate[] {
  if (declaration['declare'] === true || !isRecord(declaration['body'])) return [];
  const found: Candidate[] = [];
  for (const member of nodesOf(declaration['body']['body'])) {
    if (isPublicMethod(member) && isRecord(member['key']) && isRecord(member['value'])) {
      found.push({ fn: member['value'], at: member['key'] });
    }
  }
  return found;
}

export function nodesOf(value: unknown): readonly NodeRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function isUntypedName(id: unknown): id is NodeRecord {
  return isRecord(id) && id['type'] === 'Identifier' && !isRecord(id['typeAnnotation']);
}

function variableCandidates(declaration: NodeRecord): readonly Candidate[] {
  if (declaration['declare'] === true) return [];
  const found: Candidate[] = [];
  for (const declarator of nodesOf(declaration['declarations'])) {
    const id = declarator['id'];
    const init = declarator['init'];
    if (isUntypedName(id) && isFunctionWithBody(init)) {
      found.push({ fn: init, at: id });
    }
  }
  return found;
}

export function declaredCandidates(declaration: unknown): readonly Candidate[] {
  if (!isRecord(declaration)) return [];
  if (declaration['type'] === 'FunctionDeclaration') return functionCandidate(declaration);
  if (declaration['type'] === 'ClassDeclaration') return classCandidates(declaration);
  if (declaration['type'] !== 'VariableDeclaration') return [];
  return variableCandidates(declaration);
}

function localCandidates(body: readonly NodeRecord[]): ReadonlyMap<string, readonly Candidate[]> {
  const locals = new Map<string, readonly Candidate[]>();
  for (const statement of body) {
    if (statement['type'] === 'ClassDeclaration') {
      const id = statement['id'];
      if (isRecord(id) && id['type'] === 'Identifier') {
        locals.set(String(id['name']), classCandidates(statement));
      }
      continue;
    }
    for (const candidate of declaredCandidates(statement)) {
      const at = candidate.at;
      if (at['type'] === 'Identifier') locals.set(String(at['name']), [candidate]);
    }
  }
  return locals;
}

function namedExportCandidates(
  statement: NodeRecord,
  locals: ReadonlyMap<string, readonly Candidate[]>,
): readonly Candidate[] {
  if (statement['exportKind'] === 'type') return [];
  if (isRecord(statement['declaration'])) return declaredCandidates(statement['declaration']);
  if (isRecord(statement['source'])) return [];
  const found: Candidate[] = [];
  for (const specifier of nodesOf(statement['specifiers'])) {
    const local = specifier['local'];
    const candidate = isRecord(local) ? locals.get(String(local['name'])) : undefined;
    if (candidate !== undefined) found.push(...candidate);
  }
  return found;
}

function defaultExportCandidates(
  statement: NodeRecord,
  locals: ReadonlyMap<string, readonly Candidate[]>,
): readonly Candidate[] {
  const declaration = statement['declaration'];
  if (isRecord(declaration) && declaration['type'] === 'Identifier') {
    const candidate = locals.get(String(declaration['name']));
    return candidate ?? [];
  }
  if (isRecord(declaration) && declaration['type'] === 'ClassDeclaration') {
    return classCandidates(declaration);
  }
  if (!isFunctionWithBody(declaration)) return [];
  const id = declaration['id'];
  return [{ fn: declaration, at: isRecord(id) ? id : declaration }];
}

function statementExports(
  statement: NodeRecord,
  locals: ReadonlyMap<string, readonly Candidate[]>,
): readonly Candidate[] {
  if (statement['type'] === 'ExportNamedDeclaration')
    return namedExportCandidates(statement, locals);
  if (statement['type'] === 'ExportDefaultDeclaration') {
    return defaultExportCandidates(statement, locals);
  }
  return [];
}

export function exportedCandidates(body: readonly NodeRecord[]): readonly Candidate[] {
  const locals = localCandidates(body);
  const found: Candidate[] = [];
  for (const statement of body) found.push(...statementExports(statement, locals));
  return found;
}

function declarationOf(statement: NodeRecord): NodeRecord {
  const declaration = statement['declaration'];
  const exported =
    statement['type'] === 'ExportNamedDeclaration' ||
    statement['type'] === 'ExportDefaultDeclaration';
  return exported && isRecord(declaration) ? declaration : statement;
}

export function topLevelCandidates(body: readonly NodeRecord[]): readonly Candidate[] {
  return body.flatMap((statement) => declaredCandidates(declarationOf(statement)));
}
