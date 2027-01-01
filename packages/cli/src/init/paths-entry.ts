import { join, posix } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import {
  getTrailingCommentRanges,
  isArrayLiteralExpression,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isStringLiteral,
  parseConfigFileTextToJson,
  parseJsonText,
} from 'typescript';
import type {
  Expression,
  ObjectLiteralExpression,
  PropertyAssignment,
  SourceFile,
} from 'typescript';
import type { Ports } from '../ports.ts';

const BASE_CONFIG = 'tsconfig.base.json';
const ROOT_CONFIG = 'tsconfig.json';
const NOT_ONE_OBJECT = 'compilerOptions or paths is not one object';

export interface PathsTarget {
  readonly name: string;
  readonly moduleFolder: string;
}

export type PathsEntry =
  | { readonly kind: 'present' }
  | { readonly kind: 'added'; readonly text: string }
  | { readonly kind: 'refused'; readonly reason: string };

interface ParsedConfig {
  readonly source: SourceFile;
  readonly root: ObjectLiteralExpression;
}

interface Shape {
  readonly root: ObjectLiteralExpression;
  readonly options: ObjectLiteralExpression | undefined;
  readonly paths: ObjectLiteralExpression | undefined;
}

type ConfigText =
  | { readonly kind: 'missing' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'refused'; readonly reason: string };

const refused = (reason: string): PathsEntry => ({ kind: 'refused', reason });

function parsedConfig(file: string, text: string): ParsedConfig | string {
  if (parseConfigFileTextToJson(file, text).error !== undefined) return 'it is not valid JSON';
  const source = parseJsonText(file, text);
  const root = source.statements[0]?.expression;
  return root !== undefined && isObjectLiteralExpression(root)
    ? { source, root }
    : 'it holds no object';
}

function nameOf(property: PropertyAssignment): string | undefined {
  return isStringLiteral(property.name) ? property.name.text : undefined;
}

function propertiesOf(object: ObjectLiteralExpression | undefined): readonly PropertyAssignment[] {
  return object?.properties.filter(isPropertyAssignment) ?? [];
}

function valuesOf(
  object: ObjectLiteralExpression | undefined,
  name: string,
): readonly Expression[] {
  return propertiesOf(object)
    .filter((property) => nameOf(property) === name)
    .map((property) => property.initializer);
}

function childObject(
  parent: ObjectLiteralExpression,
  name: string,
): ObjectLiteralExpression | 'absent' | 'unusable' {
  const [value, extra] = valuesOf(parent, name);
  if (value === undefined) return 'absent';
  return extra === undefined && isObjectLiteralExpression(value) ? value : 'unusable';
}

function shapeOf(root: ObjectLiteralExpression): Shape | undefined {
  const options = childObject(root, 'compilerOptions');
  if (options === 'unusable') return undefined;
  if (options === 'absent') return { root, options: undefined, paths: undefined };
  const paths = childObject(options, 'paths');
  if (paths === 'unusable') return undefined;
  return { root, options, paths: paths === 'absent' ? undefined : paths };
}

function insideFolder(value: Expression): string | undefined {
  if (!isStringLiteral(value) || value.text === '' || /^\/|[$:\\]/u.test(value.text)) {
    return undefined;
  }
  const folder = posix.normalize(value.text);
  return folder === '..' || folder.startsWith('../') ? undefined : folder;
}

function startFolder({ root, options, paths }: Shape): string | undefined {
  const urls = valuesOf(options, 'baseUrl');
  const isInherited =
    valuesOf(root, 'extends').length > 0 && (urls.length === 0 || paths === undefined);
  if (isInherited || urls.length > 1) return undefined;
  const [value] = urls;
  return value === undefined ? '.' : insideFolder(value);
}

function firstPath(value: Expression): string | undefined {
  if (!isArrayLiteralExpression(value)) return undefined;
  const [first] = value.elements;
  return first !== undefined && isStringLiteral(first) ? first.text : undefined;
}

function existingEntry(
  paths: ObjectLiteralExpression | undefined,
  folder: string,
  { name, moduleFolder }: PathsTarget,
): PathsEntry | undefined {
  const [entry, extra] = propertiesOf(paths).filter(
    (property) => nameOf(property)?.startsWith(`${name}/`) === true,
  );
  if (entry === undefined) return undefined;
  const elsewhere = `its paths already map ${name} to another place`;
  const isOwn = extra === undefined && nameOf(entry) === `${name}/*`;
  const first = isOwn ? firstPath(entry.initializer) : undefined;
  if (first === undefined || first.startsWith('/')) return refused(elsewhere);
  const reached = posix.join(folder, first);
  if (reached === `${moduleFolder}/*.ts`) return { kind: 'present' };
  return refused(
    posix.dirname(reached) === moduleFolder
      ? `its path for ${name} does not end in /*.ts`
      : elsewhere,
  );
}

function withFirstMember(
  { source }: ParsedConfig,
  object: ObjectLiteralExpression,
  member: string,
): string {
  const { text } = source;
  const open = object.getStart(source) + 1;
  const close = object.end - 1;
  const inner = text.slice(open, close);
  const kept = inner.trim() === '' ? ' ' : inner;
  return `${text.slice(0, open)} ${member}${kept}${text.slice(close)}`;
}

function onNewLine(
  source: SourceFile,
  last: PropertyAssignment,
  after: number,
  { comma, added }: { readonly comma: string; readonly added: string },
): string {
  const { text } = source;
  const lineStart = text.lastIndexOf('\n', last.getStart(source)) + 1;
  const indent = /^[ \t]*/u.exec(text.slice(lineStart))?.[0] ?? '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const at = getTrailingCommentRanges(text, after)?.at(-1)?.end ?? after;
  return `${text.slice(0, after)}${comma}${text.slice(after, at)}${eol}${indent}${added}${text.slice(at)}`;
}

function withLastMember(
  { source }: ParsedConfig,
  object: ObjectLiteralExpression,
  last: PropertyAssignment,
  member: string,
): string {
  const { text } = source;
  const { hasTrailingComma, end } = object.properties;
  const after = hasTrailingComma ? end : last.end;
  const comma = hasTrailingComma ? '' : ',';
  const added = hasTrailingComma ? `${member},` : member;
  if (!text.slice(last.end, object.end).includes('\n')) {
    return `${text.slice(0, after)}${comma} ${added}${text.slice(after)}`;
  }
  return onNewLine(source, last, after, { comma, added });
}

function withMember(parsed: ParsedConfig, object: ObjectLiteralExpression, member: string): string {
  const last = propertiesOf(object).at(-1);
  return last === undefined
    ? withFirstMember(parsed, object, member)
    : withLastMember(parsed, object, last, member);
}

function withEntry(parsed: ParsedConfig, { root, options, paths }: Shape, entry: string): string {
  if (paths !== undefined) return withMember(parsed, paths, entry);
  const block = `"paths": { ${entry} }`;
  if (options !== undefined) return withMember(parsed, options, block);
  return withMember(parsed, root, `"compilerOptions": { ${block} }`);
}

function entryText(folder: string, { name, moduleFolder }: PathsTarget): string {
  const joined = posix.join(posix.relative(folder, moduleFolder), '*.ts');
  const path = joined.startsWith('../') ? joined : `./${joined}`;
  return `${JSON.stringify(`${name}/*`)}: [${JSON.stringify(path)}]`;
}

export function pathsEntry(file: string, text: string, target: PathsTarget): PathsEntry {
  const parsed = parsedConfig(file, text);
  if (typeof parsed === 'string') return refused(parsed);
  const shape = shapeOf(parsed.root);
  if (shape === undefined) return refused(NOT_ONE_OBJECT);
  const folder = startFolder(shape);
  if (folder === undefined) return refused('its baseUrl or extends hides where paths start');
  return (
    existingEntry(shape.paths, folder, target) ?? {
      kind: 'added',
      text: withEntry(parsed, shape, entryText(folder, target)),
    }
  );
}

function takesBasePaths(text: string): boolean {
  const parsed = parsedConfig(ROOT_CONFIG, text);
  if (typeof parsed === 'string') return false;
  const [base, extra] = valuesOf(parsed.root, 'extends');
  if (base === undefined || extra !== undefined) return false;
  if (!isStringLiteral(base) || base.text !== `./${BASE_CONFIG}`) return false;
  const options = childObject(parsed.root, 'compilerOptions');
  if (options === 'absent') return true;
  if (options === 'unusable') return false;
  return valuesOf(options, 'paths').length === 0 && valuesOf(options, 'baseUrl').length === 0;
}

const readConfig = (cwd: string, file: string, ports: Ports): Op<ConfigText> =>
  op('readPathsConfigFile')(async (ctx): Promise<ConfigText> => {
    const path = join(cwd, file);
    if (!(await ports.fs.exists(path))) return { kind: 'missing' };
    const read = await ctx.use(
      settle(
        op('readConfigFile')(async (): Promise<ConfigText> => {
          if (
            ports.fs.realpath !== undefined &&
            (await ports.fs.realpath(path)) !== join(await ports.fs.realpath(cwd), file)
          ) {
            return { kind: 'refused', reason: 'it is a link to another file' };
          }
          return { kind: 'text', text: await ports.fs.readText(path) };
        }),
      ),
    );
    if (read.kind === 'aborted') return panic(read.reason);
    return read.kind === 'ok'
      ? read.value
      : { kind: 'refused', reason: `it cannot be read: ${errorMessage(causeOf(read))}` };
  });

const hiddenReason = (cwd: string, ports: Ports): Op<string | undefined> =>
  op('hiddenPathsReason')(async (ctx): Promise<string | undefined> => {
    const root = await ctx.use(readConfig(cwd, ROOT_CONFIG, ports));
    if (root.kind === 'missing' || (root.kind === 'text' && takesBasePaths(root.text))) {
      return undefined;
    }
    return `${ROOT_CONFIG} hides its paths or cannot be read`;
  });

function refusalOf(file: string, text: string, target: PathsTarget): string | undefined {
  const entry = pathsEntry(file, text, target);
  return entry.kind === 'refused' ? entry.reason : undefined;
}

export const readPathsConfig = (
  cwd: string,
  target: PathsTarget,
  ports: Ports,
  problems?: string[],
): Op<string | undefined> =>
  op('readPathsConfig')(async (ctx): Promise<string | undefined> => {
    const base = await ctx.use(readConfig(cwd, BASE_CONFIG, ports));
    const file = base.kind === 'missing' ? ROOT_CONFIG : BASE_CONFIG;
    const found = base.kind === 'missing' ? await ctx.use(readConfig(cwd, file, ports)) : base;
    if (found.kind === 'missing') return undefined;
    let reason = found.kind === 'refused' ? found.reason : refusalOf(file, found.text, target);
    if (reason === undefined && file === BASE_CONFIG) {
      reason = await ctx.use(hiddenReason(cwd, ports));
    }
    if (reason === undefined) return file;
    problems?.push(`${file}: ${reason}, so files import ${target.name} by relative path`);
    return undefined;
  });
