import ts from 'typescript';
import { parseSource } from '@better-effect/tools-io/typescript-source';
import { nodesUnder } from './recipe-source.ts';
import type { RecipeSource } from './recipe-source.ts';

export interface RecipeTest extends RecipeSource {
  readonly recipe: string;
}

const TEST_NAMES: ReadonlySet<string> = new Set(['it', 'test']);
const SUITE_NAMES: ReadonlySet<string> = new Set(['it', 'test', 'describe']);
const SKIPS: ReadonlySet<string> = new Set(['skip', 'todo', 'skipIf', 'runIf', 'fails']);

function chainOf(node: ts.Expression): readonly string[] {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) return [...chainOf(node.expression), node.name.text];
  if (ts.isCallExpression(node)) return chainOf(node.expression);
  return ts.isTaggedTemplateExpression(node) ? chainOf(node.tag) : [];
}

function isSkipped(node: ts.Node): boolean {
  if (ts.isSourceFile(node)) return false;
  const [root = '', ...modifiers] = ts.isCallExpression(node) ? chainOf(node) : [];
  const skips = modifiers.some((modifier) => SKIPS.has(modifier));
  return (skips && SUITE_NAMES.has(root)) || isSkipped(node.parent);
}

function titleOf(node: ts.Node): string {
  if (!ts.isCallExpression(node) || !TEST_NAMES.has(chainOf(node)[0] ?? '')) return '';
  const [title] = node.arguments;
  if (title === undefined) return '';
  if (ts.isStringLiteralLike(title)) return title.text;
  if (!ts.isTemplateExpression(title)) return '';
  return [title.head.text, ...title.templateSpans.map((span) => span.literal.text)].join(' ');
}

function idsOf({ file, text }: RecipeSource): readonly string[] {
  if (!file.endsWith('.spec.ts')) return [];
  return nodesUnder(parseSource(file, text)).flatMap((node) => {
    const title = titleOf(node);
    if (title === '' || isSkipped(node)) return [];
    return Array.from(title.matchAll(/(?<![\w-])S-[a-z0-9-]+-\d+/gu), ([id]) => id);
  });
}

function areaOf(id: string): string {
  return id.slice('S-'.length, id.lastIndexOf('-'));
}

export function untestedRules(spec: string, tests: readonly RecipeTest[]): readonly string[] {
  const rules = new Set(
    Array.from(spec.matchAll(/^- \*\*(S-[a-z0-9-]+-\d+)/gmu), ([, id = '']) => id),
  );
  if (rules.size === 0) return ['the spec holds no S-rule'];
  const cited = new Set(tests.flatMap(idsOf));
  const started = new Set([...tests.map(({ recipe }) => recipe), ...[...cited].map(areaOf)]);
  const untested = [...rules].filter((id) => started.has(areaOf(id)) && !cited.has(id));
  const unknown = [...cited].filter((id) => !rules.has(id));
  return [
    ...untested.map((id) => `${id} has no recipe test; put the id in the title of its test`),
    ...unknown.map((id) => `${id} is in a test title, but the spec has no such rule`),
  ];
}
