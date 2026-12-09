import type { Context, Scope } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { ERASED_WRAPPERS, globalRoots } from '../kit/platform-globals.ts';
import type { GlobalRoot, GlobalScope } from '../kit/platform-globals.ts';
import { messagesOf } from '../catalogue.ts';

const RULE_NAME = 'no-weakmap-side-table';
const SIDE_TABLE_GLOBALS: ReadonlySet<string> = new Set(['WeakMap', 'WeakSet']);
const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);
const INSTANCE_FIELDS: ReadonlySet<string> = new Set(['PropertyDefinition', 'AccessorProperty']);
const CLIMBED: ReadonlySet<string> = new Set([
  ...ERASED_WRAPPERS,
  'ChainExpression',
  'ParenthesizedExpression',
]);
const DISABLE_NEXT_LINE: RegExp = Object.freeze(
  /^(?:eslint|oxlint|rslint)-disable-next-line(?:\s|$)/u,
);
const DECISION_ID: RegExp = Object.freeze(/\bDL-[1-9]\d*\b/u);

type ScopeVariable = Scope['variables'][number];
type ScopeReference = ScopeVariable['references'][number];

function peeled(node: NodeRecord): NodeRecord {
  let current = node;
  for (;;) {
    const inner = current['expression'];
    if (!CLIMBED.has(String(current['type'])) || !isRecord(inner)) return current;
    current = inner;
  }
}

function climbed(node: NodeRecord): NodeRecord {
  let current = node;
  let parent = parentOf(current);
  while (
    parent !== undefined &&
    CLIMBED.has(String(parent['type'])) &&
    parent['expression'] === current
  ) {
    current = parent;
    parent = parentOf(current);
  }
  return current;
}

function declaratorInitialisedBy(node: NodeRecord): NodeRecord | undefined {
  const init = climbed(node);
  const parent = parentOf(init);
  if (parent?.['type'] !== 'VariableDeclarator' || parent['init'] !== init) return undefined;
  return parent;
}

function constructionOf(node: NodeRecord): NodeRecord | undefined {
  const callee = climbed(node);
  const parent = parentOf(callee);
  if (parent?.['type'] !== 'NewExpression' || parent['callee'] !== callee) return undefined;
  return parent;
}

function atModuleLevel(node: NodeRecord): boolean {
  let child = node;
  let parent = parentOf(child);
  while (parent !== undefined) {
    const type = String(parent['type']);
    if (FUNCTION_TYPES.has(type)) return false;
    if (INSTANCE_FIELDS.has(type) && parent['value'] === child && parent['static'] !== true) {
      return false;
    }
    child = parent;
    parent = parentOf(child);
  }
  return true;
}

function written(reference: ScopeReference): NodeRecord | undefined {
  return isRecord(reference.writeExpr) ? reference.writeExpr : undefined;
}

function declaredVariables(context: Context, declarator: NodeRecord): readonly ScopeVariable[] {
  const node = asNode(declarator) as Parameters<Context['sourceCode']['getDeclaredVariables']>[0];
  return context.sourceCode.getDeclaredVariables(node);
}

function enqueueReads(
  variable: ScopeVariable,
  globalName: string,
  pending: { readonly node: NodeRecord; readonly globalName: string }[],
): void {
  for (const reference of variable.references) {
    if (!reference.isRead()) continue;
    pending.push({
      node: reference.identifier as unknown as NodeRecord,
      globalName,
    });
  }
}

function collectCandidates(
  roots: readonly GlobalRoot[],
  declared: (node: NodeRecord) => readonly ScopeVariable[],
): ReadonlyMap<ScopeVariable, string> {
  const aliases = new Map<ScopeVariable, string>();
  const pending: { readonly node: NodeRecord; readonly globalName: string }[] = roots.map(
    (root) => ({ node: root.node, globalName: root.global }),
  );
  for (let index = 0; index < pending.length; index += 1) {
    const item = pending[index];
    if (item === undefined) continue;
    const declarator = declaratorInitialisedBy(item.node);
    if (declarator === undefined) continue;
    for (const variable of declared(declarator)) {
      if (aliases.has(variable)) continue;
      aliases.set(variable, item.globalName);
      enqueueReads(variable, item.globalName, pending);
    }
  }
  return aliases;
}

function expressionIsStable(
  expr: NodeRecord,
  variable: ScopeVariable,
  globalName: string,
  aliases: ReadonlyMap<ScopeVariable, string>,
  rootName: ReadonlyMap<NodeRecord, string>,
  resolved: ReadonlyMap<NodeRecord, ScopeVariable>,
): boolean {
  const core = peeled(expr);
  if (rootName.get(core) === globalName) return true;
  if (identifierName(core) === undefined) return false;
  const bound = resolved.get(core);
  if (bound === variable) return true;
  return bound !== undefined && aliases.get(bound) === globalName;
}

function writesAreStable(
  variable: ScopeVariable,
  globalName: string,
  aliases: ReadonlyMap<ScopeVariable, string>,
  rootName: ReadonlyMap<NodeRecord, string>,
  resolved: ReadonlyMap<NodeRecord, ScopeVariable>,
): boolean {
  for (const reference of variable.references) {
    if (!reference.isWrite()) continue;
    const expr = written(reference);
    if (expr === undefined) return false;
    if (!expressionIsStable(expr, variable, globalName, aliases, rootName, resolved)) return false;
  }
  return true;
}

function pruneUnstable(
  aliases: ReadonlyMap<ScopeVariable, string>,
  rootName: ReadonlyMap<NodeRecord, string>,
  resolved: ReadonlyMap<NodeRecord, ScopeVariable>,
): ReadonlyMap<ScopeVariable, string> {
  let current = aliases;
  let removed = true;
  while (removed) {
    removed = false;
    const next = new Map<ScopeVariable, string>();
    for (const [variable, globalName] of current) {
      if (writesAreStable(variable, globalName, current, rootName, resolved)) {
        next.set(variable, globalName);
      } else {
        removed = true;
      }
    }
    current = next;
  }
  return current;
}

function recordResolved(variable: ScopeVariable, found: Map<NodeRecord, ScopeVariable>): void {
  for (const reference of variable.references) {
    const bound = reference.resolved;
    if (bound === null) continue;
    found.set(reference.identifier as unknown as NodeRecord, bound);
  }
}

function resolutions(globalScope: GlobalScope): ReadonlyMap<NodeRecord, ScopeVariable> {
  const found = new Map<NodeRecord, ScopeVariable>();
  const scopes: Scope[] = [globalScope];
  for (let index = 0; index < scopes.length; index += 1) {
    const scope = scopes[index];
    if (scope === undefined) continue;
    scopes.push(...scope.childScopes);
    for (const variable of scope.variables) recordResolved(variable, found);
  }
  return found;
}

function reportConstruction(
  context: Context,
  node: NodeRecord,
  globalName: string,
  seen: Set<NodeRecord>,
): void {
  const created = constructionOf(node);
  if (created === undefined || seen.has(created) || !atModuleLevel(created)) return;
  seen.add(created);
  context.report({ node: asNode(created), messageId: 'sideTable', data: { name: globalName } });
}

function reportSideTables(context: Context, globalScope: GlobalScope): void {
  const roots = globalRoots(globalScope, SIDE_TABLE_GLOBALS);
  const rootName = new Map<NodeRecord, string>();
  for (const root of roots) rootName.set(root.node, root.global);
  const resolved = resolutions(globalScope);
  const aliases = pruneUnstable(
    collectCandidates(roots, (node) => declaredVariables(context, node)),
    rootName,
    resolved,
  );
  const seen = new Set<NodeRecord>();
  for (const root of roots) reportConstruction(context, root.node, root.global, seen);
  for (const [variable, globalName] of aliases) {
    for (const reference of variable.references) {
      if (!reference.isRead()) continue;
      reportConstruction(context, reference.identifier as unknown as NodeRecord, globalName, seen);
    }
  }
}

function ruleEntries(list: string): readonly string[] {
  return list.split(/[\s,]+/u).flatMap((entry) => {
    const name = entry.split('/').at(-1);
    return name === undefined || name === '' ? [] : [name];
  });
}

function directiveWithoutDecision(text: string): boolean {
  const matched = DISABLE_NEXT_LINE.exec(text);
  if (matched === null) return false;
  const rest = text.slice(matched[0].length);
  const splitAt = rest.indexOf('--');
  const rules = splitAt === -1 ? rest : rest.slice(0, splitAt);
  const reason = splitAt === -1 ? '' : rest.slice(splitAt + 2);
  return ruleEntries(rules).includes(RULE_NAME) && !DECISION_ID.test(reason);
}

function reportDirectives(context: Context): void {
  for (const comment of context.sourceCode.getAllComments()) {
    if (!directiveWithoutDecision(comment.value.trim())) continue;
    context.report({ loc: comment.loc, messageId: 'disableWithoutDecision' });
  }
}

/** Reports a module-level WeakMap or WeakSet side table. */
export const noWeakmapSideTableRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a module-level WeakMap or WeakSet side table.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [],
    createOnce: (context) => ({
      Program(): void {
        reportDirectives(context);
        const { globalScope } = context.sourceCode.scopeManager;
        if (globalScope === null) return;
        reportSideTables(context, globalScope);
      },
    }),
  }),
);
