import type { Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { getTypedServices } from '../kit/typed.ts';
import { insertReturnType, printedReturnType } from './explicit-return-type/annotation.ts';
import { coreImportNames, returnsCoreOp } from './explicit-return-type/core-calls.ts';
import { messagesOf } from '../catalogue.ts';

/** Default of the `onlyOps` option: every exported function is checked, not only op factories. */
export const DEFAULT_ONLY_OPS = false;

interface Candidate {
  readonly fn: NodeRecord;
  /** Node the report sits on: the function name, the variable name, or the function itself. */
  readonly at: NodeRecord;
}

function isFunctionWithBody(node: unknown): node is NodeRecord {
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

function variableCandidates(declaration: NodeRecord): readonly Candidate[] {
  if (declaration['declare'] === true) return [];
  const found: Candidate[] = [];
  for (const declarator of declaration['declarations'] as readonly NodeRecord[]) {
    const id = declarator['id'];
    const init = declarator['init'];
    if (isRecord(id) && id['type'] === 'Identifier' && isFunctionWithBody(init)) {
      found.push({ fn: init, at: id });
    }
  }
  return found;
}

function declaredCandidates(declaration: unknown): readonly Candidate[] {
  if (!isRecord(declaration)) return [];
  if (declaration['type'] === 'FunctionDeclaration') return functionCandidate(declaration);
  if (declaration['type'] !== 'VariableDeclaration') return [];
  return variableCandidates(declaration);
}

/** Top-level function declarations and function-valued constants by local name (for `export { h }`). */
function localCandidates(body: readonly NodeRecord[]): ReadonlyMap<string, Candidate> {
  const locals = new Map<string, Candidate>();
  for (const statement of body) {
    for (const candidate of declaredCandidates(statement)) {
      const at = candidate.at;
      if (at['type'] === 'Identifier') locals.set(String(at['name']), candidate);
    }
  }
  return locals;
}

function namedExportCandidates(
  statement: NodeRecord,
  locals: ReadonlyMap<string, Candidate>,
): readonly Candidate[] {
  if (statement['exportKind'] === 'type') return [];
  if (isRecord(statement['declaration'])) return declaredCandidates(statement['declaration']);
  if (isRecord(statement['source'])) return [];
  const found: Candidate[] = [];
  for (const specifier of statement['specifiers'] as readonly NodeRecord[]) {
    const local = specifier['local'];
    const candidate = isRecord(local) ? locals.get(String(local['name'])) : undefined;
    if (candidate !== undefined) found.push(candidate);
  }
  return found;
}

function defaultExportCandidates(
  statement: NodeRecord,
  locals: ReadonlyMap<string, Candidate>,
): readonly Candidate[] {
  const declaration = statement['declaration'];
  if (isRecord(declaration) && declaration['type'] === 'Identifier') {
    const candidate = locals.get(String(declaration['name']));
    return candidate === undefined ? [] : [candidate];
  }
  if (!isFunctionWithBody(declaration)) return [];
  const id = declaration['id'];
  return [{ fn: declaration, at: isRecord(id) ? id : declaration }];
}

function statementExports(
  statement: NodeRecord,
  locals: ReadonlyMap<string, Candidate>,
): readonly Candidate[] {
  if (statement['type'] === 'ExportNamedDeclaration')
    return namedExportCandidates(statement, locals);
  if (statement['type'] === 'ExportDefaultDeclaration') {
    return defaultExportCandidates(statement, locals);
  }
  return [];
}

function exportedCandidates(body: readonly NodeRecord[]): readonly Candidate[] {
  const locals = localCandidates(body);
  const found: Candidate[] = [];
  for (const statement of body) found.push(...statementExports(statement, locals));
  return found;
}

/** Requires a declared return type on exported functions and exported arrow-function constants. */
export const explicitReturnTypeRule: YagniRule = defineYagniRule({
  name: 'explicit-return-type',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { onlyOps: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Require a declared return type on exported functions.',
    },
    messages: messagesOf('explicit-return-type'),
  },
  defaultOptions: [{ onlyOps: DEFAULT_ONLY_OPS }],
  createOnce: (context) => {
    let onlyOps = DEFAULT_ONLY_OPS;
    return {
      before(): void {
        const [options] = readOptions<readonly [{ readonly onlyOps: boolean }]>(context, [
          { onlyOps: DEFAULT_ONLY_OPS },
        ]);
        onlyOps = options.onlyOps;
      },
      Program(program: Node): void {
        const body = asRecord(program)['body'] as readonly NodeRecord[];
        const names = onlyOps ? coreImportNames(program) : new Set<string>();
        const reported = new Set<NodeRecord>();
        for (const { fn, at } of exportedCandidates(body)) {
          if (reported.has(fn) || isRecord(fn['returnType'])) continue;
          if (onlyOps && !returnsCoreOp(fn, names)) continue;
          reported.add(fn);
          const services = getTypedServices(context);
          const type = services === undefined ? undefined : printedReturnType(services, fn);
          const fix =
            type === undefined ? undefined : insertReturnType(context.sourceCode, fn, type);
          context.report({
            node: asNode(at),
            messageId: 'missingReturnType',
            ...(fix === undefined ? {} : { suggest: [{ messageId: 'addReturnType', fix }] }),
          });
        }
      },
    };
  },
});
