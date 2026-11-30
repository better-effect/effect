import { posix } from 'node:path';
import {
  SyntaxKind,
  createSourceFile,
  isArrowFunction,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isSatisfiesExpression,
  isVariableStatement,
  ScriptTarget,
} from 'typescript';
import type { CallExpression, Node, SourceFile, Statement, VariableDeclaration } from 'typescript';
import { identifierCounts, unwrap, walk } from './analysis.ts';
import type { EntryAnalysis } from './analysis.ts';
import type { ProjectInfo } from '../types.ts';

interface Edit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Milliseconds a Lambda waits for an op that ignores the abort before giving up. */
const ABANDON_AFTER_VALUE = '2_000';
const ABANDON_CONSTANT = 'ABANDON_AFTER_MS';
const IDENTIFIER_KEY = /^[A-Za-z_$][\w$]*$/;

/** Result of planning the rewrite of one entry: the new text, or why the entry stays as it is. */
export type Rewrite =
  | { readonly kind: 'changed'; readonly text: string }
  | { readonly kind: 'unchanged'; readonly reason: string | undefined };

function applyEdits(text: string, edits: readonly Edit[]): string {
  let out = text;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return out;
}

function hasExport(statement: Statement): boolean {
  return (
    'modifiers' in statement &&
    Array.isArray(statement.modifiers) &&
    statement.modifiers.some((m: Node) => m.kind === SyntaxKind.ExportKeyword)
  );
}

/** A top-level `export const handler = <function>` and the name of its first parameter. */
export interface HandlerShape {
  readonly statement: Statement;
  readonly eventName: string;
  /** `routeWebhook` of `provide(routeWebhook(event), ...)`, when the body has that shape. */
  readonly handle: string | undefined;
  readonly composed: boolean;
}

/** The exported `handler` of a file, or undefined when it has none. */
export function findHandler(sf: SourceFile): HandlerShape | undefined {
  for (const statement of sf.statements) {
    if (!hasExport(statement)) continue;
    if (isFunctionDeclaration(statement) && statement.name?.text === 'handler') {
      return { statement, eventName: '', handle: undefined, composed: false };
    }
    if (!isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!isIdentifier(declaration.name) || declaration.name.text !== 'handler') continue;
      const init =
        declaration.initializer === undefined ? undefined : unwrap(declaration.initializer);
      if (init !== undefined && isCallExpression(init)) {
        const composed = isIdentifier(init.expression) && init.expression.text === 'lambdaHandler';
        return { statement, eventName: '', handle: undefined, composed };
      }
      if (init !== undefined && (isArrowFunction(init) || isFunctionExpression(init))) {
        const param = init.parameters[0]?.name;
        const eventName = param !== undefined && isIdentifier(param) ? param.text : '';
        return { statement, eventName, handle: provided(init, eventName), composed: false };
      }
      return { statement, eventName: '', handle: undefined, composed: false };
    }
  }
  return undefined;
}

/** `F` of the first `provide(F(event), ...)` call in a handler body. */
function provided(fn: Node, eventName: string): string | undefined {
  let found: string | undefined;
  walk(fn, (n) => {
    if (found !== undefined || !isCallExpression(n)) return;
    if (!isIdentifier(n.expression) || n.expression.text !== 'provide') return;
    const first = n.arguments[0];
    if (first === undefined || !isCallExpression(first) || !isIdentifier(first.expression)) return;
    const arg = first.arguments[0];
    if (arg !== undefined && isIdentifier(arg) && arg.text === eventName && eventName !== '') {
      found = first.expression.text;
    }
  });
  return found;
}

function factoriesPackage(project: ProjectInfo): string {
  return project.importStyle === 'kit' ? '@better-effect/kit' : '@better-effect/wire';
}

/** Specifier from the entry to the root-level lambda airlock, relative to the importing file. */
export function lambdaSpecifier(project: ProjectInfo, entryRel: string): string {
  const relative = posix.relative(posix.dirname(entryRel), 'airlocks/lambda');
  const prefixed = relative.startsWith('.') ? relative : `./${relative}`;
  return `${prefixed}${project.extension}`;
}

function keyType(key: string): string {
  return IDENTIFIER_KEY.test(key) ? key : JSON.stringify(key);
}

function depsType(analysis: EntryAnalysis): string {
  const owner = new Map<string, string>();
  for (const spread of analysis.spreads) {
    for (const node of spread.nodes) owner.set(node.key, spread.local);
  }
  const lines = analysis.graph.factories.map((node) => {
    const map = owner.get(node.key) ?? '';
    return `  readonly ${keyType(node.key)}: Awaited<ReturnType<(typeof ${map})[${JSON.stringify(node.key).replace(/"/g, "'")}]>>;`;
  });
  return `type AppDeps = {\n${lines.join('\n')}\n};`;
}

function removalRange(sf: SourceFile, statement: Statement): { start: number; end: number } {
  const start = statement.getStart(sf);
  const end = sf.text[statement.end] === '\n' ? statement.end + 1 : statement.end;
  return { start, end };
}

/** Removes the named imports that no longer occur outside import declarations. */
function dropUnusedImports(text: string, candidates: ReadonlySet<string>): string {
  const sf = createSourceFile('entry.ts', text, ScriptTarget.Latest, true);
  const used = new Set<string>();
  for (const statement of sf.statements) {
    if (isImportDeclaration(statement)) continue;
    for (const name of identifierCounts(statement).keys()) used.add(name);
  }
  const edits: Edit[] = [];
  for (const statement of sf.statements) {
    if (!isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !isNamedImports(bindings)) continue;
    const keep = bindings.elements.filter(
      (element) => !candidates.has(element.name.text) || used.has(element.name.text),
    );
    if (keep.length === bindings.elements.length) continue;
    if (keep.length === 0 && statement.importClause?.name === undefined) {
      const { start, end } = removalRange(sf, statement);
      edits.push({ start, end, text: '' });
    } else if (keep.length === 0) {
      edits.push({ start: bindings.getStart(sf), end: bindings.end, text: '' });
    } else {
      edits.push({
        start: bindings.getStart(sf),
        end: bindings.end,
        text: `{ ${keep.map((element) => element.getText(sf)).join(', ')} }`,
      });
    }
  }
  return applyEdits(text, edits);
}

/** The top-level statement that holds `node` (parent pointers are not set on program files). */
function statementOf(sf: SourceFile, node: Node): Statement | undefined {
  return sf.statements.find((s) => s.pos <= node.pos && node.end <= s.end);
}

/** The declaration whose initializer is exactly `call`. */
function declarationOf(sf: SourceFile, call: CallExpression): VariableDeclaration | undefined {
  const statement = statementOf(sf, call);
  if (statement === undefined || !isVariableStatement(statement)) return undefined;
  return statement.declarationList.declarations.find((d) => d.initializer === call);
}

/** The wire options every composed root carries. */
const KEEP_FAILED_BUILD = '{ retryFailedBuild: false }';

/** Plans the composition root of one entry that has not been composed yet. */
export function rewriteEntry(
  project: ProjectInfo,
  entryRel: string,
  analysis: EntryAnalysis,
  asLambda: boolean,
): Rewrite {
  const { sf, wireCall, layerDecl, layerName } = analysis;
  const arg = wireCall?.arguments[0];
  if (
    sf === undefined ||
    wireCall === undefined ||
    arg === undefined ||
    layerDecl === undefined ||
    layerName === undefined
  ) {
    return { kind: 'unchanged', reason: undefined };
  }
  const counts = identifierCounts(sf);
  for (const taken of ['factories', 'AppDeps', 'Factories']) {
    if (counts.has(taken))
      return { kind: 'unchanged', reason: `\`${taken}\` is already used in the entry` };
  }
  const layerStatement = statementOf(sf, layerDecl);
  if (
    layerStatement === undefined ||
    !isVariableStatement(layerStatement) ||
    layerStatement.declarationList.declarations.length !== 1 ||
    hasExport(layerStatement) ||
    (counts.get(layerName) ?? 0) !== 2
  ) {
    return {
      kind: 'unchanged',
      reason: `\`${layerName}\` is exported, shared or used beyond \`wire(${layerName})\``,
    };
  }
  const spreadText = analysis.spreads.map((spread) => `...${spread.local}`).join(', ');
  const edits: Edit[] = [
    {
      start: layerStatement.getStart(sf),
      end: layerStatement.end,
      text: `${depsType(analysis)}\nconst factories = { ${spreadText} } satisfies Factories<AppDeps>;`,
    },
  ];
  const removed: Node[] = [];
  const imports = [`import type { Factories } from '${factoriesPackage(project)}';`];
  const ownOptions = wireCall.arguments[1];
  // A failed composition-root build is kept (DV-34); an options argument the author wrote stays untouched.
  const wireArgs =
    ownOptions === undefined
      ? `factories, ${KEEP_FAILED_BUILD}`
      : `factories, ${ownOptions.getText(sf)}`;
  let wireEdit: Edit | undefined = {
    start: arg.getStart(sf),
    end: arg.end,
    text: ownOptions === undefined ? wireArgs : 'factories',
  };

  const handler = asLambda ? findHandler(sf) : undefined;
  if (handler !== undefined && !handler.composed && handler.handle !== undefined) {
    const wireDeclaration = declarationOf(sf, wireCall);
    const wireStatement = statementOf(sf, wireCall);
    if (
      wireDeclaration !== undefined &&
      isIdentifier(wireDeclaration.name) &&
      wireStatement !== undefined &&
      isVariableStatement(wireStatement) &&
      wireStatement.declarationList.declarations.length === 1 &&
      !hasExport(wireStatement)
    ) {
      const wired = wireDeclaration.name.text;
      const inHandler = identifierCounts(handler.statement).get(wired) ?? 0;
      if (inHandler > 0 && (counts.get(wired) ?? 0) === inHandler + 1) {
        const constant = counts.has(ABANDON_CONSTANT)
          ? `${ABANDON_CONSTANT}_LAMBDA`
          : ABANDON_CONSTANT;
        const range = removalRange(sf, wireStatement);
        edits.push({ ...range, text: '' });
        wireEdit = undefined;
        edits.push({
          start: handler.statement.getStart(sf),
          end: handler.statement.end,
          text: [
            `const ${constant} = ${ABANDON_AFTER_VALUE};`,
            'export const handler = lambdaHandler({',
            `  app: wire(${wireArgs}),`,
            `  handle: ${handler.handle},`,
            `  abandonAfter: ${constant},`,
            '});',
          ].join('\n'),
        });
        removed.push(handler.statement, wireStatement);
        imports.push(`import { lambdaHandler } from '${lambdaSpecifier(project, entryRel)}';`);
      }
    }
  }
  if (wireEdit !== undefined) edits.push(wireEdit);
  const lastImport = [...sf.statements].reverse().find(isImportDeclaration);
  const at = lastImport?.end ?? 0;
  edits.push({
    start: at,
    end: at,
    text: `${lastImport === undefined ? '' : '\n'}${imports.join('\n')}${lastImport === undefined ? '\n' : ''}`,
  });
  let text = applyEdits(sf.text, edits);
  if (removed.length > 0) {
    const names = new Set<string>();
    for (const node of removed) for (const name of identifierCounts(node).keys()) names.add(name);
    text = dropUnusedImports(text, names);
  }
  return { kind: 'changed', text };
}

/** Whether an entry's `isSatisfies` composition already exists (the layer const carries `satisfies`). */
export function isComposed(analysis: EntryAnalysis): boolean {
  const init = analysis.layerDecl?.initializer;
  return init !== undefined && isSatisfiesExpression(init);
}
