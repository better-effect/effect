import { posix } from 'node:path';
import ts from 'typescript';
import type { ImportExtension, ImportStyle, TsDiagnostic } from './types.ts';

/** One text replacement of a source file, in offsets of the original text. */
export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** What a fix pass did to one file. */
export interface FileFix {
  /** New text, or `undefined` when nothing changed. */
  readonly text: string | undefined;
  /** Lines (1-based) of the classify functions that were rewritten to `UnknownFailure`. */
  readonly unknownLines: readonly number[];
}

const MESSAGE_ERROR = /use: error not declared: /;
const MESSAGE_DEP = /use: dep not declared: /;

const TAG_IN_MESSAGE = /use: error not declared: ([^"]+)"/;
const PLAIN_NAME = /^[A-Za-z_$][\w$]*$/;

/** `needs` is the core type the added text refers to (so its import is added), absent for a plain tag name. */
type Addition = {
  readonly kind: 'errors' | 'deps';
  readonly type: string;
  readonly needs?: 'ErrorOf' | 'Deps';
};

/** Walks from `node` to the root and returns the first ancestor (or the node itself) that satisfies `test`. */
function closest(node: ts.Node, test: (candidate: ts.Node) => boolean): ts.Node | undefined {
  for (let at: ts.Node = node; ; at = at.parent) {
    if (test(at)) return at;
    if (ts.isSourceFile(at)) return undefined;
  }
}

/** Deepest node of `file` that contains `position`. */
function nodeAt(file: ts.SourceFile, position: number): ts.Node {
  let found: ts.Node = file;
  const visit = (node: ts.Node): void => {
    if (position >= node.getStart(file) && position < node.getEnd()) {
      found = node;
      ts.forEachChild(node, visit);
    }
  };
  ts.forEachChild(file, visit);
  return found;
}

function isNamedCall(node: ts.Node, name: string): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name
  );
}

/** The `use(arg)` call whose argument contains `position`, with that argument. */
function useCallAt(
  file: ts.SourceFile,
  position: number,
): { readonly call: ts.CallExpression; readonly arg: ts.Expression } | undefined {
  const call = closest(nodeAt(file, position), (node) => {
    if (!isNamedCall(node, 'use')) return false;
    const first = node.arguments[0];
    return first !== undefined && position >= first.getStart(file) && position < first.getEnd();
  });
  if (call === undefined || !ts.isCallExpression(call)) return undefined;
  const arg = call.arguments[0];
  return arg === undefined ? undefined : { call, arg };
}

/** `op<Spec>()(body)` that directly encloses `node`: the `op` identifier call and its optional spec literal. */
function enclosingOp(
  node: ts.Node,
):
  | { readonly builder: ts.CallExpression; readonly spec: ts.TypeLiteralNode | undefined }
  | undefined {
  for (let at: ts.Node = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (!ts.isArrowFunction(at) && !ts.isFunctionExpression(at)) continue;
    const outer = at.parent;
    if (!ts.isCallExpression(outer) || !isNamedCall(outer.expression, 'op')) continue;
    if (!outer.arguments.includes(at)) continue;
    const builder = outer.expression;
    if (!ts.isCallExpression(builder)) continue;
    const spec = builder.typeArguments?.[0];
    return { builder, spec: spec !== undefined && ts.isTypeLiteralNode(spec) ? spec : undefined };
  }
  return undefined;
}

/** Type text that names the failure or deps of the argument of `use`, or `undefined` for a shape we do not read. */
function typeOfArgument(
  arg: ts.Expression,
  wrapper: 'ErrorOf' | 'Deps',
  file: ts.SourceFile,
): string | undefined {
  if (ts.isCallExpression(arg)) {
    if (!isTypeofPath(arg.expression)) return undefined;
    if (isLocalToOp(rootIdentifier(arg.expression), arg)) return undefined;
    return `${wrapper}<ReturnType<typeof ${arg.expression.getText(file)}>>`;
  }
  if (ts.isIdentifier(arg))
    return isLocalToOp(arg, arg) ? undefined : `${wrapper}<typeof ${arg.text}>`;
  return undefined;
}

/** True for an identifier or a property-access chain ending in one: the only callees valid after `typeof`. */
function isTypeofPath(expression: ts.Expression): boolean {
  let at = expression;
  while (ts.isPropertyAccessExpression(at)) at = at.expression;
  return ts.isIdentifier(at);
}

/** Names declared at the top of `file` or imported into it: the only names valid at an op spec. */
function moduleNames(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set(importedNames(file));
  for (const statement of file.statements) {
    if (
      (ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name !== undefined
    )
      names.add(statement.name.text);
  }
  return names;
}

/**
 * Fallback for an argument whose type cannot be named with `typeof` (an inline call, a ternary): the tag(s) the
 * diagnostic itself names, accepted only when each is a plain name declared or imported in the file.
 */
function tagsOfMessage(message: string, file: ts.SourceFile): readonly string[] | undefined {
  const text = TAG_IN_MESSAGE.exec(message)?.[1];
  if (text === undefined) return undefined;
  const tags = text.split('|').map((tag) => tag.trim());
  const known = moduleNames(file);
  return tags.every((tag) => PLAIN_NAME.test(tag) && known.has(tag)) ? tags : undefined;
}

function rootIdentifier(expression: ts.Expression): ts.Identifier | undefined {
  let at = expression;
  while (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at)) at = at.expression;
  return ts.isIdentifier(at) ? at : undefined;
}

/** True when `root` is bound inside the op body around `from` (a local or parameter), so it is out of scope at the op spec. */
function isLocalToOp(root: ts.Identifier | undefined, from: ts.Node): boolean {
  if (root === undefined) return false;
  const name = root.text;
  for (let at: ts.Node = from.parent; !ts.isSourceFile(at); at = at.parent) {
    if (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) {
      if (at.parameters.some((p) => bindsName(p.name, name))) return true;
      const outer = at.parent;
      if (ts.isCallExpression(outer) && isNamedCall(outer.expression, 'op')) return false;
    }
    if (ts.isBlock(at)) {
      for (const statement of at.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        if (statement.declarationList.declarations.some((d) => bindsName(d.name, name)))
          return true;
      }
    }
  }
  return false;
}

function bindsName(binding: ts.BindingName, name: string): boolean {
  if (ts.isIdentifier(binding)) return binding.text === name;
  return binding.elements.some(
    (element) => !ts.isOmittedExpression(element) && bindsName(element.name, name),
  );
}

function memberOf(spec: ts.TypeLiteralNode, name: string): ts.PropertySignature | undefined {
  return spec.members.find(
    (member): member is ts.PropertySignature =>
      ts.isPropertySignature(member) && member.name.getText() === name,
  );
}

function importedNames(file: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of file.statements) {
    const bindings = ts.isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : undefined;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) names.add(element.name.text);
    }
  }
  return names;
}

/**
 * Edit that adds one import statement on the line of the last import (or the first line), never a new line,
 * so the line numbers of every other diagnostic stay valid; a formatter regroups it later.
 */
function importEdit(file: ts.SourceFile, line: string): TextEdit {
  const imports = file.statements.filter(ts.isImportDeclaration);
  const last = imports[imports.length - 1];
  return last === undefined
    ? { start: 0, end: 0, text: `${line} ` }
    : { start: last.getEnd(), end: last.getEnd(), text: ` ${line}` };
}

function extensionOf(path: string, extension: ImportExtension): string {
  return `${path.slice(0, path.length - posix.extname(path).length)}${extension}`;
}

/** Relative specifier from a project-relative file to a project-relative module path. */
export function relativeSpecifier(
  from: string,
  target: string,
  extension: ImportExtension,
): string {
  const relative = posix.relative(posix.dirname(from), target);
  return extensionOf(/^\.\.?\//.test(relative) ? relative : `./${relative}`, extension);
}

/** Edit of one op spec: adds the failure and deps types named by the diagnostics. */
function specEdit(
  file: ts.SourceFile,
  target: { readonly builder: ts.CallExpression; readonly spec: ts.TypeLiteralNode | undefined },
  additions: readonly Addition[],
): TextEdit | undefined {
  let text = target.spec?.getText(file);
  let changed = false;
  const byKind = (kind: Addition['kind']): readonly string[] => [
    ...new Set(additions.filter((a) => a.kind === kind).map((a) => a.type)),
  ];
  for (const kind of ['errors', 'deps'] as const) {
    const types = byKind(kind);
    if (types.length === 0) continue;
    const spec =
      text === undefined
        ? undefined
        : ts.createSourceFile('spec.ts', `type S = ${text};`, ts.ScriptTarget.Latest, true);
    const literal = spec?.statements[0];
    const typeNode =
      literal !== undefined && ts.isTypeAliasDeclaration(literal) ? literal.type : undefined;
    const current =
      typeNode !== undefined && ts.isTypeLiteralNode(typeNode)
        ? memberOf(typeNode, kind)
        : undefined;
    const existing = current?.type?.getText(spec);
    const joiner = kind === 'errors' ? ' | ' : ' & ';
    const fresh = types.filter((type) => existing === undefined || !existing.includes(type));
    if (fresh.length === 0) continue;
    const empty = existing === undefined || existing === 'never' || existing === '{}';
    const next = [...(empty ? [] : [existing]), ...fresh].join(joiner);
    if (
      current !== undefined &&
      typeNode !== undefined &&
      text !== undefined &&
      current.type !== undefined
    ) {
      const offset = 'type S = '.length;
      text = `${text.slice(0, current.type.getStart(spec) - offset)}${next}${text.slice(current.type.getEnd() - offset)}`;
    } else if (text === undefined) {
      text = `{ ${kind}: ${next} }`;
    } else {
      text = `${text.slice(0, text.lastIndexOf('}')).trimEnd()}; ${kind}: ${next} }`;
    }
    changed = true;
  }
  if (!changed || text === undefined) return undefined;
  if (target.spec !== undefined) {
    return { start: target.spec.getStart(file), end: target.spec.getEnd(), text };
  }
  const at = target.builder.expression.getEnd();
  return { start: at, end: at, text: `<${text}>` };
}

function applyEdits(source: string, edits: readonly TextEdit[]): string {
  return [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, edit) => `${text.slice(0, edit.start)}${edit.text}${text.slice(edit.end)}`,
      source,
    );
}

export interface FixContext {
  readonly file: string;
  readonly importStyle: ImportStyle;
  readonly extension: ImportExtension;
}

/** Widens op specs named by `use: ... not declared` diagnostics; returns the new text or `undefined` when no fix applies. */
export function fixSpecs(
  source: string,
  diagnostics: readonly TsDiagnostic[],
  context: FixContext,
): string | undefined {
  const file = ts.createSourceFile(context.file, source, ts.ScriptTarget.Latest, true);
  const bySpec = new Map<
    ts.CallExpression,
    { target: NonNullable<ReturnType<typeof enclosingOp>>; additions: Addition[] }
  >();
  for (const diagnostic of diagnostics) {
    const kind = MESSAGE_ERROR.test(diagnostic.message)
      ? 'errors'
      : MESSAGE_DEP.test(diagnostic.message)
        ? 'deps'
        : undefined;
    if (kind === undefined) continue;
    const position = file.getPositionOfLineAndCharacter(diagnostic.line - 1, diagnostic.column - 1);
    const used = useCallAt(file, position);
    const target = used === undefined ? undefined : enclosingOp(used.call);
    if (target === undefined || used === undefined) continue;
    const wrapper = kind === 'errors' ? 'ErrorOf' : 'Deps';
    const type = typeOfArgument(used.arg, wrapper, file);
    const found: readonly Addition[] =
      type !== undefined
        ? [{ kind, type, needs: wrapper }]
        : kind === 'errors'
          ? (tagsOfMessage(diagnostic.message, file) ?? []).map((tag) => ({ kind, type: tag }))
          : [];
    if (found.length === 0) continue;
    const entry = bySpec.get(target.builder) ?? { target, additions: [] };
    entry.additions.push(...found);
    bySpec.set(target.builder, entry);
  }
  const edits: TextEdit[] = [];
  const wanted = new Set<string>();
  for (const { target, additions } of bySpec.values()) {
    const edit = specEdit(file, target, additions);
    if (edit === undefined) continue;
    edits.push(edit);
    for (const addition of additions) {
      if (addition.needs !== undefined) wanted.add(addition.needs);
    }
  }
  if (edits.length === 0) return undefined;
  const have = importedNames(file);
  const source$ = context.importStyle === 'kit' ? '@better-effect/kit' : '@better-effect/core';
  const missing = [...wanted].filter((name) => !have.has(name)).sort();
  if (missing.length > 0)
    edits.push(importEdit(file, `import type { ${missing.join(', ')} } from '${source$}';`));
  return applyEdits(source, edits);
}

/** The `classify` arrow (argument of an `airlock` call) that contains `position`. */
function classifyArrowAt(file: ts.SourceFile, position: number): ts.ArrowFunction | undefined {
  const arrow = closest(nodeAt(file, position), (node) => {
    if (!ts.isArrowFunction(node)) return false;
    const property = node.parent;
    if (!ts.isPropertyAssignment(property) || property.name.getText(file) !== 'classify')
      return false;
    const literal = property.parent;
    const call = ts.isObjectLiteralExpression(literal) ? literal.parent : undefined;
    return call !== undefined && isNamedCall(call, 'airlock');
  });
  return arrow !== undefined && ts.isArrowFunction(arrow) ? arrow : undefined;
}

/** Rewrites classify arrows whose result is `unknown` per the diagnostics to `new UnknownFailure({ cause })`. */
export function fixUnknownFailure(
  source: string,
  diagnostics: readonly TsDiagnostic[],
  context: FixContext,
): FileFix {
  const file = ts.createSourceFile(context.file, source, ts.ScriptTarget.Latest, true);
  const arrows = new Map<number, ts.ArrowFunction>();
  for (const diagnostic of diagnostics) {
    if (!diagnostic.message.includes("'unknown'")) continue;
    const position = file.getPositionOfLineAndCharacter(diagnostic.line - 1, diagnostic.column - 1);
    const arrow = classifyArrowAt(file, position);
    if (arrow !== undefined) arrows.set(arrow.getStart(file), arrow);
  }
  const edits: TextEdit[] = [];
  const lines: number[] = [];
  for (const arrow of arrows.values()) {
    const parameter = arrow.parameters[0];
    const name =
      parameter !== undefined && ts.isIdentifier(parameter.name) ? parameter.name.text : undefined;
    if (name === undefined) continue;
    const fields = name === 'cause' ? 'cause' : `cause: ${name}`;
    edits.push({
      start: arrow.body.getStart(file),
      end: arrow.body.getEnd(),
      text: `new UnknownFailure({ ${fields} })`,
    });
    lines.push(file.getLineAndCharacterOfPosition(arrow.getStart(file)).line + 1);
  }
  if (edits.length === 0) return { text: undefined, unknownLines: [] };
  if (!importedNames(file).has('UnknownFailure')) {
    const specifier = relativeSpecifier(context.file, 'airlocks/unknown.ts', context.extension);
    edits.push(importEdit(file, `import { UnknownFailure } from '${specifier}';`));
  }
  return { text: applyEdits(source, edits), unknownLines: lines.sort((a, b) => a - b) };
}
