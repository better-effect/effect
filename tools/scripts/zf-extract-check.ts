import path from 'node:path';
import ts from 'typescript';
import {
  PACKAGES,
  deepSpecifier,
  applyEdits,
  handWarnings,
  importsOf,
  packageNameOf,
  resolveRelative,
  rewriteSpecifier,
  sourceOf,
  shimProblems,
  targetOf,
} from './zf-extract-plan.ts';
import type { Edit, ImportRef, OwnerTable } from './zf-extract-plan.ts';
import { splitEdits } from './zf-extract-split.ts';
import type { SplitResult, Splits } from './zf-extract-split.ts';

export interface MovePlan {
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  readonly rewritten: ReadonlyMap<string, string>;
}

export interface MoveInput {
  readonly owner: string;
  readonly modules: readonly string[];
  readonly texts: ReadonlyMap<string, string>;
  readonly index: ReadonlyMap<string, string>;
  readonly extracted: ReadonlySet<string>;
  readonly splits?: Splits;
}

export interface SpecInput {
  readonly owner: string;
  readonly name: string;
  readonly text: string;
  readonly index: ReadonlyMap<string, string>;
  readonly extracted: ReadonlySet<string>;
  readonly splits?: Splits;
}

export interface SpecPlan {
  readonly problems: readonly string[];
  readonly text: string;
}

export interface CheckInput {
  readonly owner: string;
  readonly modules: readonly string[];
  readonly legacy: ReadonlyMap<string, string | undefined>;
  readonly files: ReadonlyMap<string, string>;
  readonly declared: ReadonlySet<string>;
}

const SPEC_IMPORT = /^\.\.\/agent-director\/src\/(.+)\.ts$/u;
const FACTORY_NAME = '@better-effect/zf-';

export function planMove(input: MoveInput): MovePlan {
  const { owner, modules, texts, index, extracted } = input;
  const problems: string[] = [];
  const warnings: string[] = [];
  const rewritten = new Map<string, string>();
  for (const module of modules) {
    const text = texts.get(module) ?? '';
    const split = splitEdits(text, (specifier) => {
      const target = resolveRelative(module, specifier);
      return target === undefined ? undefined : input.splits?.get(target);
    });
    const edits: Edit[] = [...split.edits];
    problems.push(...split.problems.map((line) => `${module}.ts -> ${line}`));
    for (const ref of importsOf(text)) {
      if (split.handled.has(ref.start)) continue;
      const rewrite = rewriteSpecifier({
        from: module,
        specifier: ref.specifier,
        owner,
        index,
        extracted,
      });
      if (rewrite.kind === 'set')
        edits.push({ start: ref.start, end: ref.end, text: rewrite.specifier });
      if (rewrite.kind === 'refuse') {
        problems.push(`${module}.ts -> ${rewrite.target}.ts (${rewrite.owner})`);
      }
      if (rewrite.kind === 'unlisted') {
        problems.push(`${module}.ts -> ${rewrite.target}.ts (not in the owner table)`);
      }
      if (rewrite.kind === 'hand') {
        warnings.push(
          `fix by hand: ${module}.ts: the import '${rewrite.specifier}' is not a module of src`,
        );
      }
    }
    for (const found of handWarnings(text)) warnings.push(`fix by hand: ${module}.ts: ${found}`);
    rewritten.set(module, applyEdits(text, edits));
  }
  return { problems, warnings, rewritten };
}

function specSplit(text: string, splits: Splits | undefined): SplitResult {
  return splitEdits(text, (specifier) => {
    const target = SPEC_IMPORT.exec(specifier)?.[1];
    return target === undefined ? undefined : splits?.get(target);
  });
}

function specEdit(
  ref: ImportRef,
  input: SpecInput,
  problems: string[],
  file: string,
): Edit | undefined {
  const { owner, index, extracted } = input;
  const module = SPEC_IMPORT.exec(ref.specifier)?.[1];
  const targetOwner = module === undefined ? undefined : index.get(module);
  if (module === undefined || targetOwner === undefined) {
    problems.push(`${file}: the import '${ref.specifier}' is not a module of agent-director/src`);
    return undefined;
  }
  if (targetOwner === owner) {
    return { start: ref.start, end: ref.end, text: `../src/${targetOf(module)}` };
  }
  if (extracted.has(module)) {
    return { start: ref.start, end: ref.end, text: deepSpecifier(targetOwner, module) };
  }
  problems.push(`${file} -> ${module}.ts (${targetOwner})`);
  return undefined;
}

export function planSpec(input: SpecInput): SpecPlan {
  const { name, text } = input;
  const problems: string[] = [];
  const file = `agent-director-${name}.spec.ts`;
  const split = specSplit(text, input.splits);
  const edits: Edit[] = [...split.edits];
  problems.push(...split.problems.map((line) => `${file} -> ${line}`));
  for (const ref of importsOf(text)) {
    if (!ref.specifier.startsWith('.') || split.handled.has(ref.start)) continue;
    const edit = specEdit(ref, input, problems, file);
    if (edit !== undefined) edits.push(edit);
  }
  for (const found of handWarnings(text))
    problems.push(`${file}: fix by hand before the move: ${found}`);
  return { problems, text: applyEdits(text, edits) };
}

function leavesPackage(file: string, specifier: string): boolean {
  return path.posix
    .normalize(path.posix.join(path.posix.dirname(file), specifier))
    .startsWith('..');
}

function legacyProblems(
  modules: readonly string[],
  legacy: ReadonlyMap<string, string | undefined>,
): readonly string[] {
  return modules.flatMap((module) => {
    const text = legacy.get(module);
    return text === undefined
      ? [`${module}.ts: the old path is missing`]
      : shimProblems(text).map((line) => `${module}.ts: not an export-from line: ${line}`);
  });
}

function undeclared(
  name: string | undefined,
  own: string | undefined,
  declared: ReadonlySet<string>,
): boolean {
  return name?.startsWith(FACTORY_NAME) === true && name !== own && !declared.has(name);
}

function fileProblems(
  file: string,
  text: string,
  own: string | undefined,
  declared: ReadonlySet<string>,
): readonly string[] {
  return importsOf(text).flatMap((ref) => {
    const name = packageNameOf(ref.specifier);
    return [
      ...(ref.specifier.startsWith('.') && leavesPackage(file, ref.specifier)
        ? [`${file}: the relative import '${ref.specifier}' leaves the package`]
        : []),
      ...(undeclared(name, own, declared)
        ? [`${file}: ${name ?? ''} is not a declared dependency`]
        : []),
    ];
  });
}

export function checkProblems(input: CheckInput): readonly string[] {
  const { owner, modules, legacy, files, declared } = input;
  const own = PACKAGES[owner]?.name;
  const sorted = [...files].toSorted(([a], [b]) => (a < b ? -1 : 1));
  return [
    ...legacyProblems(modules, legacy),
    ...sorted.flatMap(([file, text]) => fileProblems(file, text, own, declared)),
  ];
}

function dependencyName(
  module: string,
  specifier: string,
  index: ReadonlyMap<string, string>,
): string | undefined {
  const target = specifier.startsWith('.') ? resolveRelative(module, specifier) : undefined;
  const targetOwner = target === undefined ? undefined : index.get(target);
  return targetOwner === undefined ? packageNameOf(specifier) : PACKAGES[targetOwner]?.name;
}

export function depsOf(
  owner: string,
  modules: readonly string[],
  texts: ReadonlyMap<string, string>,
  index: ReadonlyMap<string, string>,
): readonly string[] {
  const names = new Set<string>();
  for (const module of modules) {
    for (const ref of importsOf(texts.get(module) ?? '')) {
      const name = dependencyName(module, ref.specifier, index);
      if (name !== undefined && name !== PACKAGES[owner]?.name) names.add(name);
    }
  }
  return [...names].toSorted();
}

function nameOf(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : undefined;
}

function unwrapFreeze(node: ts.Expression): ts.Expression {
  const [first] = ts.isCallExpression(node) ? node.arguments : [];
  return first === undefined ? node : unwrapFreeze(first);
}

function stringsOf(node: ts.Expression): readonly string[] {
  const list = unwrapFreeze(node);
  if (!ts.isArrayLiteralExpression(list)) return [];
  return list.elements.flatMap((element) => (ts.isStringLiteral(element) ? [element.text] : []));
}

function tableIn(node: ts.Node): OwnerTable | undefined {
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.name.text === 'MODULES'
  ) {
    const object = node.initializer === undefined ? undefined : unwrapFreeze(node.initializer);
    if (object === undefined || !ts.isObjectLiteralExpression(object)) return undefined;
    const entries = object.properties.flatMap((property) => {
      const name = ts.isPropertyAssignment(property) ? nameOf(property.name) : undefined;
      return ts.isPropertyAssignment(property) && name !== undefined
        ? [[name, stringsOf(property.initializer)] as const]
        : [];
    });
    return Object.fromEntries(entries);
  }
  return ts.forEachChild(node, tableIn);
}

export function ownerTableOf(text: string): OwnerTable | undefined {
  return tableIn(sourceOf(text));
}
