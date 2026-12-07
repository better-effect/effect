import { join, posix, relative, sep } from 'node:path';
import type { ESLint, Rule, Scope, SourceCode } from 'eslint';
import { attempt } from '../airlocks/attempt.ts';
import type { FileEdit, FixContext, FixGenerator, FixSite } from './fix.ts';
import {
  AIRLOCK_RULE,
  LEFT_CLASSIFY_OPTIONS,
  LEFT_CLASSIFY_SHAPE,
  LEFT_HELPER_UNREACHABLE,
  applyEdits,
  hasCommentIn,
  lintSiteFile,
  siteLinter,
  testFilesOf,
} from './fix-sites.ts';
import type { TextEdit } from './fix-sites.ts';

type EsNode = Parameters<SourceCode['getScope']>[0];

type CallNode = Parameters<NonNullable<Rule.RuleListener['CallExpression']>>[0];

type ImportNode = Extract<EsNode, { readonly type: 'ImportDeclaration' }>;

type NamedSpecifier = Extract<
  ImportNode['specifiers'][number],
  { readonly type: 'ImportSpecifier' }
>;

type ProgramNode = Parameters<NonNullable<Rule.RuleListener['Program']>>[0];

type PropertyNode = Extract<
  Extract<EsNode, { readonly type: 'ObjectExpression' }>['properties'][number],
  { readonly type: 'Property' }
>;

type Range = readonly [number, number];

type CallPlan =
  | {
      readonly kind: 'site';
      readonly line: number;
      readonly callee: Range;
      readonly argument: Range;
      readonly value: string;
    }
  | { readonly kind: 'left'; readonly line: number; readonly suggestion: string };

interface SpecifierGroup {
  readonly variable: Scope.Variable;
  readonly declaration: Range;
  readonly removal: TextEdit;
  readonly whole: boolean;
  readonly calls: CallPlan[];
  otherReferences: number;
}

interface FileRecord {
  readonly groups: readonly SpecifierGroup[];
  readonly lastImportEnd: number;
  readonly hasHelper: boolean;
  readonly text: string;
}

export const HELPER_NAME = 'classifyingAirlock';

export const HELPER_FILE = 'classifying-airlock.ts';

export const HELPER_PATH: string = `test/support/${HELPER_FILE}`;

export const SPEC_CONFIG = 'tsconfig.spec.json';

export const KERNEL_DIRECTORY = 'kernel';

export const AIRLOCK_PACKAGES: readonly string[] = Object.freeze([
  '@better-effect/core',
  '@better-effect/kernel',
]);

export const AIRLOCK_SOURCE: RegExp = Object.freeze(
  /(?:^|\/)packages\/(?:core|kernel)\/src\/(?:airlock|index)(?:\.[cm]?[jt]s)?$/u,
);

const RECORDER_PLUGIN = 'be-fix';

const RECORDER_RULE = `${RECORDER_PLUGIN}/airlock`;

const CLASSIFY_KEY = 'classify';

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTypeOnly(node: object): boolean {
  return 'importKind' in node && node.importKind === 'type';
}

function keyNameOf(property: PropertyNode): string | undefined {
  const { key } = property;
  if (key.type === 'Identifier') return key.name;
  return key.type === 'Literal' ? String(key.value) : undefined;
}

function hasTypeArguments(node: CallNode): boolean {
  return 'typeArguments' in node && node.typeArguments !== undefined && node.typeArguments !== null;
}

function plainProperties(properties: readonly EsNode[]): readonly PropertyNode[] | undefined {
  const found: PropertyNode[] = [];
  for (const property of properties) {
    if (property.type !== 'Property' || property.kind !== 'init') return undefined;
    if (property.method || property.computed) return undefined;
    found.push(property);
  }
  return found;
}

function left(line: number, suggestion: string): CallPlan {
  return { kind: 'left', line, suggestion };
}

function hasForeignComment(sourceCode: SourceCode, argument: Range, value: Range): boolean {
  return (
    hasCommentIn(sourceCode, argument[0], argument[1]) &&
    (hasCommentIn(sourceCode, argument[0], value[0]) ||
      hasCommentIn(sourceCode, value[1], argument[1]))
  );
}

function classifyOf(node: CallNode): PropertyNode | string {
  const [argument] = node.arguments;
  if (node.arguments.length !== 1 || argument?.type !== 'ObjectExpression') {
    return LEFT_CLASSIFY_SHAPE;
  }
  const properties = hasTypeArguments(node) ? undefined : plainProperties(argument.properties);
  const classify = properties?.find((property) => keyNameOf(property) === CLASSIFY_KEY);
  if (properties === undefined || classify === undefined) return LEFT_CLASSIFY_SHAPE;
  return properties.length > 1 ? LEFT_CLASSIFY_OPTIONS : classify;
}

function callPlanOf(node: CallNode, sourceCode: SourceCode): CallPlan {
  const line = node.loc?.start.line ?? 0;
  const classify = classifyOf(node);
  if (typeof classify === 'string') return left(line, classify);
  const callee = node.callee.range;
  const range = node.arguments[0]?.range;
  const valueRange = classify.value.range;
  if (callee === undefined || range === undefined || valueRange === undefined) {
    return left(line, LEFT_CLASSIFY_SHAPE);
  }
  if (hasForeignComment(sourceCode, range, valueRange)) return left(line, LEFT_CLASSIFY_SHAPE);
  return {
    kind: 'site',
    line,
    callee,
    argument: range,
    value: sourceCode.getText(classify.value),
  };
}

function isAirlockSource(source: string, file: string): boolean {
  if (AIRLOCK_PACKAGES.includes(source)) return true;
  if (!source.startsWith('.')) return false;
  return AIRLOCK_SOURCE.test(posix.normalize(posix.join(posix.dirname(file), source)));
}

function neighboursOf(
  declaration: ImportNode,
  specifier: NamedSpecifier,
): { readonly previous?: Range | undefined; readonly next?: Range | undefined } {
  const named = declaration.specifiers.filter(
    (entry): entry is NamedSpecifier => entry.type === 'ImportSpecifier',
  );
  const at = named.indexOf(specifier);
  return { previous: named[at - 1]?.range, next: named[at + 1]?.range };
}

function soleRemoval(
  declaration: ImportNode,
  specifier: NamedSpecifier,
  declared: Range,
  sourceCode: SourceCode,
): TextEdit | undefined {
  const first = declaration.specifiers[0]?.range;
  if (declaration.specifiers.length === 1 || first === undefined) {
    const newline = sourceCode.text[declared[1]] === '\n' ? 1 : 0;
    return { start: declared[0], end: declared[1] + newline, text: '' };
  }
  const brace = sourceCode.getTokenAfter(specifier, { filter: (token) => token.value === '}' });
  return brace === null ? undefined : { start: first[1], end: brace.range[1], text: '' };
}

function removalOf(
  declaration: ImportNode,
  specifier: NamedSpecifier,
  sourceCode: SourceCode,
): TextEdit | undefined {
  const range = specifier.range;
  const declared = declaration.range;
  if (range === undefined || declared === undefined) return undefined;
  const { previous, next } = neighboursOf(declaration, specifier);
  if (next !== undefined) return { start: range[0], end: next[0], text: '' };
  if (previous !== undefined) return { start: previous[1], end: range[1], text: '' };
  return soleRemoval(declaration, specifier, declared, sourceCode);
}

function groupOf(
  declaration: ImportNode,
  specifier: NamedSpecifier,
  sourceCode: SourceCode,
): SpecifierGroup | undefined {
  const [variable] = sourceCode.getDeclaredVariables(specifier);
  const removal = removalOf(declaration, specifier, sourceCode);
  const range = declaration.range;
  if (variable === undefined || removal === undefined || range === undefined) return undefined;
  return {
    variable,
    declaration: range,
    removal,
    whole: removal.start === range[0],
    calls: [],
    otherReferences: 0,
  };
}

function groupsOf(
  program: ProgramNode,
  sourceCode: SourceCode,
  file: string,
): {
  readonly groups: SpecifierGroup[];
  readonly lastImportEnd: number;
  readonly hasHelper: boolean;
} {
  const groups: SpecifierGroup[] = [];
  let lastImportEnd = 0;
  let hasHelper = false;
  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration') continue;
    lastImportEnd = Math.max(lastImportEnd, statement.range?.[1] ?? 0);
    hasHelper = hasHelper || statement.specifiers.some((entry) => entry.local.name === HELPER_NAME);
    for (const specifier of statement.specifiers) {
      if (specifier.type !== 'ImportSpecifier' || !isAirlockImport(statement, specifier, file)) {
        continue;
      }
      const group = groupOf(statement, specifier, sourceCode);
      if (group !== undefined) groups.push(group);
    }
  }
  return { groups, lastImportEnd, hasHelper };
}

function isAirlockImport(
  declaration: ImportNode,
  specifier: NamedSpecifier,
  file: string,
): boolean {
  if (isTypeOnly(declaration)) return false;
  if (isTypeOnly(specifier) || typeof declaration.source.value !== 'string') return false;
  const { imported } = specifier;
  return (
    imported.type === 'Identifier' &&
    imported.name === 'airlock' &&
    isAirlockSource(declaration.source.value, file)
  );
}

function resolveVariable(scope: Scope.Scope, name: string): Scope.Variable | undefined {
  for (let current: Scope.Scope | null = scope; current !== null; current = current.upper) {
    const variable = current.set.get(name);
    if (variable !== undefined) return variable;
  }
  return undefined;
}

function recorderRule(found: FileRecord[]): Rule.RuleModule {
  return {
    meta: { schema: [] },
    create: (context) => {
      const { sourceCode } = context;
      const file = relative(context.cwd, context.filename).split(sep).join('/');
      const state: { groups: SpecifierGroup[]; lastImportEnd: number; hasHelper: boolean } = {
        groups: [],
        lastImportEnd: 0,
        hasHelper: false,
      };
      return {
        Program: (node) => {
          Object.assign(state, groupsOf(node, sourceCode, file));
        },
        CallExpression: (node) => {
          if (node.callee.type !== 'Identifier') return;
          const variable = resolveVariable(sourceCode.getScope(node), node.callee.name);
          const group = state.groups.find((entry) => entry.variable === variable);
          group?.calls.push(callPlanOf(node, sourceCode));
        },
        'Program:exit': () => {
          for (const group of state.groups) {
            group.otherReferences = group.variable.references.length - group.calls.length;
          }
          found.push({ ...state, text: sourceCode.text });
        },
      };
    },
  };
}

async function referencesKernel(context: FixContext, directory: string): Promise<boolean> {
  const config = await context.read(posix.join(directory, SPEC_CONFIG));
  if (config === undefined) return false;
  const read = await attempt((): unknown => JSON.parse(config));
  const parsed: unknown = read.ok ? read.value : undefined;
  const references = isRecord(parsed) ? parsed['references'] : undefined;
  if (!Array.isArray(references)) return false;
  const kernel = posix.join(posix.dirname(directory), KERNEL_DIRECTORY);
  return references.some((entry: unknown) => {
    const path = isRecord(entry) ? entry['path'] : undefined;
    if (typeof path !== 'string') return false;
    const target = posix.normalize(posix.join(directory, path));
    return target === kernel || target === posix.join(kernel, SPEC_CONFIG);
  });
}

async function packageDirectoryOf(context: FixContext, file: string): Promise<string | undefined> {
  for (let directory = posix.dirname(file); ; directory = posix.dirname(directory)) {
    if (await context.ports.fs.exists(join(context.cwd, directory, SPEC_CONFIG))) return directory;
    if (directory === '.' || directory === '') return undefined;
  }
}

async function helperFor(context: FixContext, file: string): Promise<string | undefined> {
  const directory = await packageDirectoryOf(context, file);
  if (directory === undefined) return undefined;
  const own = posix.join(directory, HELPER_PATH);
  if (await context.ports.fs.exists(join(context.cwd, own))) return own;
  if (!(await referencesKernel(context, directory))) return undefined;
  const sibling = posix.join(posix.dirname(directory), KERNEL_DIRECTORY, HELPER_PATH);
  return (await context.ports.fs.exists(join(context.cwd, sibling))) ? sibling : undefined;
}

function importPathOf(file: string, helper: string): string {
  const path = posix.relative(posix.dirname(file), helper);
  return path.startsWith('.') ? path : `./${path}`;
}

function siteOf(file: string, plan: CallPlan, reachable: boolean): FixSite {
  const base = { file, line: plan.line, rule: AIRLOCK_RULE };
  if (plan.kind === 'left') return { ...base, outcome: 'left', suggestion: plan.suggestion };
  return reachable
    ? { ...base, outcome: 'mechanical' }
    : { ...base, outcome: 'left', suggestion: LEFT_HELPER_UNREACHABLE };
}

function callEdits(plans: readonly CallPlan[]): readonly TextEdit[] {
  return plans.flatMap((plan) =>
    plan.kind === 'site'
      ? [
          { start: plan.callee[0], end: plan.callee[1], text: HELPER_NAME },
          { start: plan.argument[0], end: plan.argument[1], text: plan.value },
        ]
      : [],
  );
}

function importEdits(record: FileRecord, importLine: string): readonly TextEdit[] {
  const edits: TextEdit[] = [];
  let inserted = record.hasHelper;
  for (const group of record.groups) {
    const removable =
      group.otherReferences === 0 && group.calls.every((plan) => plan.kind === 'site');
    if (!removable || group.calls.length === 0) continue;
    if (group.whole && !inserted && group.declaration[1] === record.lastImportEnd) {
      edits.push({ start: group.declaration[0], end: group.declaration[1], text: importLine });
      inserted = true;
    } else {
      edits.push(group.removal);
    }
  }
  if (!inserted) {
    edits.push({ start: record.lastImportEnd, end: record.lastImportEnd, text: `\n${importLine}` });
  }
  return edits;
}

async function editOf(
  context: FixContext,
  eslint: ESLint,
  found: FileRecord[],
  file: string,
): Promise<FileEdit | undefined> {
  const text = await context.read(file);
  if (text === undefined) return undefined;
  found.length = 0;
  await lintSiteFile(eslint, context.cwd, file, text);
  const [record] = found;
  const plans = record?.groups.flatMap((group) => group.calls) ?? [];
  if (record === undefined || plans.length === 0) return undefined;
  const helper = plans.some((plan) => plan.kind === 'site')
    ? await helperFor(context, file)
    : undefined;
  for (const plan of plans) context.site(siteOf(file, plan, helper !== undefined));
  if (helper === undefined) return undefined;
  const importLine = `import { ${HELPER_NAME} } from '${importPathOf(file, helper)}';`;
  const edits = [...callEdits(plans), ...importEdits(record, importLine)];
  return { file, text: applyEdits(record.text, edits) };
}

export const airlockFixes: FixGenerator = Object.freeze<FixGenerator>({
  id: 'airlock',
  generate: async (context) => {
    const files = (await testFilesOf(context)).filter(
      (file) => posix.basename(file) !== HELPER_FILE,
    );
    if (files.length === 0) return [];
    const found: FileRecord[] = [];
    const eslint = siteLinter(context.cwd, {
      plugins: { [RECORDER_PLUGIN]: { rules: { airlock: recorderRule(found) } } },
      rules: { [RECORDER_RULE]: 'error' },
      typed: false,
    });
    const edits: FileEdit[] = [];
    for (const file of files) {
      const edit = await editOf(context, eslint, found, file);
      if (edit !== undefined) edits.push(edit);
    }
    return edits;
  },
});
