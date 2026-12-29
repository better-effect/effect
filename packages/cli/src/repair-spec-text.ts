import { posix } from 'node:path';
import type {
  CallExpression,
  PropertyName,
  PropertySignature,
  SourceFile,
  TypeLiteralNode,
  TypeNode,
} from 'typescript';
import {
  ScriptTarget,
  createSourceFile,
  isImportDeclaration,
  isComputedPropertyName,
  isIdentifier,
  isIntersectionTypeNode,
  isNamedImports,
  isParenthesizedTypeNode,
  isPropertySignature,
  isStringLiteralLike,
  isTypeAliasDeclaration,
  isTypeLiteralNode,
  isUnionTypeNode,
} from 'typescript';
import type { ImportExtension } from './types.ts';

export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface Addition {
  readonly kind: 'errors' | 'deps';
  readonly type: string;
  readonly needs: readonly string[];
}

export interface OpTarget {
  readonly builder: CallExpression;
  readonly spec: TypeLiteralNode | undefined;
}

function staticNameOf(name: PropertyName): string | undefined {
  if (isIdentifier(name)) return name.text;
  const key = isComputedPropertyName(name) ? name.expression : name;
  return isStringLiteralLike(key) ? key.text : undefined;
}

function memberOf(spec: TypeLiteralNode, name: string): PropertySignature | undefined {
  return spec.members.find(
    (member): member is PropertySignature =>
      isPropertySignature(member) && staticNameOf(member.name) === name,
  );
}

function hasUnreadKey(spec: TypeLiteralNode): boolean {
  return spec.members.some(
    ({ name }) =>
      name !== undefined && isComputedPropertyName(name) && staticNameOf(name) === undefined,
  );
}

export function importedNames(file: SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  for (const statement of file.statements) {
    const bindings = isImportDeclaration(statement)
      ? statement.importClause?.namedBindings
      : undefined;
    if (bindings !== undefined && isNamedImports(bindings)) {
      for (const element of bindings.elements) names.add(element.name.text);
    }
  }
  return names;
}

export function importEdit(file: SourceFile, line: string): TextEdit {
  const imports = file.statements.filter((statement) => isImportDeclaration(statement));
  const last = imports.at(-1);
  return last === undefined
    ? { start: 0, end: 0, text: `${line} ` }
    : { start: last.getEnd(), end: last.getEnd(), text: ` ${line}` };
}

function extensionOf(path: string, extension: ImportExtension): string {
  return `${path.slice(0, path.length - posix.extname(path).length)}${extension}`;
}

export function relativeSpecifier(
  from: string,
  target: string,
  extension: ImportExtension,
): string {
  const relative = posix.relative(posix.dirname(from), target);
  return extensionOf(/^\.\.?\//.test(relative) ? relative : `./${relative}`, extension);
}

function specMember(spec: SourceFile, kind: Addition['kind']): PropertySignature | undefined {
  const literal = spec.statements[0];
  const typeNode =
    literal !== undefined && isTypeAliasDeclaration(literal) ? literal.type : undefined;
  return typeNode !== undefined && isTypeLiteralNode(typeNode)
    ? memberOf(typeNode, kind)
    : undefined;
}

function withMember(
  text: string | undefined,
  spec: SourceFile | undefined,
  type: TypeNode | undefined,
  kind: Addition['kind'],
  next: string,
): string {
  if (type !== undefined && text !== undefined && spec !== undefined) {
    const offset = 'type S = '.length;
    return `${text.slice(0, type.getStart(spec) - offset)}${next}${text.slice(type.getEnd() - offset)}`;
  }
  if (text === undefined) return `{ ${kind}: ${next} }`;
  return `${text.slice(0, text.lastIndexOf('}')).trimEnd()}; ${kind}: ${next} }`;
}

function joinTypes(
  existing: string | undefined,
  fresh: readonly string[],
  kind: Addition['kind'],
): string {
  const empty = existing === undefined || existing === 'never' || existing === '{}';
  return [...(empty ? [] : [existing]), ...fresh].join(kind === 'errors' ? ' | ' : ' & ');
}

function partsOf(type: TypeNode, kind: Addition['kind']): readonly TypeNode[] {
  if (isParenthesizedTypeNode(type)) return partsOf(type.type, kind);
  if (
    (kind === 'errors' && isUnionTypeNode(type)) ||
    (kind === 'deps' && isIntersectionTypeNode(type))
  ) {
    return type.types.flatMap((part) => partsOf(part, kind));
  }
  return [type];
}

function widenSpecText(
  text: string | undefined,
  kind: Addition['kind'],
  types: readonly string[],
): string | undefined {
  const spec =
    text === undefined
      ? undefined
      : createSourceFile('spec.ts', `type S = ${text};`, ScriptTarget.Latest, true);
  const current = spec === undefined ? undefined : specMember(spec, kind);
  const existing = current?.type?.getText(spec);
  const parts = current?.type === undefined ? [] : partsOf(current.type, kind);
  const declared = new Set(parts.map((part) => part.getText(spec)));
  const fresh = types.filter((type) => !declared.has(type));
  if (fresh.length === 0) return undefined;
  return withMember(text, spec, current?.type, kind, joinTypes(existing, fresh, kind));
}

function specReplacement(file: SourceFile, target: OpTarget, text: string): TextEdit {
  if (target.spec !== undefined) {
    return { start: target.spec.getStart(file), end: target.spec.getEnd(), text };
  }
  const at = target.builder.expression.getEnd();
  return { start: at, end: at, text: `<${text}>` };
}

export function specEdit(
  file: SourceFile,
  target: OpTarget,
  additions: readonly Addition[],
): TextEdit | undefined {
  if (target.spec !== undefined && hasUnreadKey(target.spec)) return undefined;
  let text = target.spec?.getText(file);
  let changed = false;
  for (const kind of ['errors', 'deps'] as const) {
    const types = [...new Set(additions.filter((a) => a.kind === kind).map((a) => a.type))];
    if (types.length === 0) continue;
    const widened = widenSpecText(text, kind, types);
    if (widened === undefined) continue;
    text = widened;
    changed = true;
  }
  return !changed || text === undefined ? undefined : specReplacement(file, target, text);
}

export function applyEdits(source: string, edits: readonly TextEdit[]): string {
  let text = source;
  for (const edit of edits.toSorted((a, b) => b.start - a.start)) {
    text = `${text.slice(0, edit.start)}${edit.text}${text.slice(edit.end)}`;
  }
  return text;
}
