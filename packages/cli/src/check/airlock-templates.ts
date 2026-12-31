import { isAbsolute, join, relative, sep } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import ts from 'typescript';
import { TEMPLATES } from '../generate.ts';
import type { Template } from '../generate.ts';
import type { Ports } from '../ports.ts';
import { templateVersionOf } from '../template-version.ts';
import { policiesImportOf, policiesTemplate } from '../templates/policies.ts';
import type { CheckFinding, ImportExtension, ImportStyle, ProjectInfo } from '../types.ts';
import { CLI_VERSION } from '../upgrade/run.ts';
import { airlockPlacementOf } from '../init/placement.ts';
import { AIRLOCK_DIR } from './airlocks.ts';
import type { MechanicalFixes } from './fix.ts';

const RULE = 'be/airlock-differs-from-template';
const STYLES: readonly ImportStyle[] = Object.freeze(['packages', 'kit']);
const EXTENSIONS: readonly ImportExtension[] = Object.freeze(['.ts', '.js', '']);
const FORMATTING: readonly ts.SyntaxKind[] = Object.freeze([
  ts.SyntaxKind.JSDoc,
  ts.SyntaxKind.OpenParenToken,
  ts.SyntaxKind.CloseParenToken,
  ts.SyntaxKind.CommaToken,
]);

function isAirlock(file: string): boolean {
  return file.startsWith(`${AIRLOCK_DIR}/`);
}

function isFormatting(node: ts.Node): boolean {
  if (node.kind === ts.SyntaxKind.SemicolonToken) return !ts.isForStatement(node.parent);
  if (node.kind === ts.SyntaxKind.BarToken) return !ts.isBinaryExpression(node.parent);
  return FORMATTING.includes(node.kind);
}

function chainThroughParentheses(node: ts.Node): boolean {
  if (ts.isParenthesizedExpression(node)) return chainThroughParentheses(node.expression);
  return ts.isOptionalChain(node);
}

function unwrapped(node: ts.Node): ts.Node | undefined {
  if (ts.isParenthesizedTypeNode(node)) return node.type;
  if (!ts.isParenthesizedExpression(node)) return undefined;
  const parent = node.parent;
  const continuesChain =
    (ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent) ||
      ts.isCallExpression(parent)) &&
    parent.expression === node;
  return continuesChain && chainThroughParentheses(node.expression) ? undefined : node.expression;
}

function shapeOf(node: ts.Node, source: ts.SourceFile): string {
  const inner = unwrapped(node);
  if (inner !== undefined) return shapeOf(inner, source);
  const parts = node
    .getChildren(source)
    .filter((child) => !isFormatting(child))
    .map((child) => shapeOf(child, source));
  if (parts.length > 0) return `${String(node.kind)}(${parts.join(',')})`;
  const text = ts.isStringLiteral(node) ? node.text : node.getText(source);
  return `${String(node.kind)}:${JSON.stringify(text)}`;
}

function codeOf(text: string): string {
  const source = ts.createSourceFile('airlock.ts', text, ts.ScriptTarget.Latest, true);
  return shapeOf(source, source);
}

type Stem = ReturnType<typeof policiesImportOf>;

function matches(template: Template, text: string, policiesImport: Stem): boolean {
  const code = codeOf(text);
  return STYLES.some((importStyle) =>
    EXTENSIONS.some(
      (extension) => codeOf(template.text({ importStyle, extension, policiesImport })) === code,
    ),
  );
}

function diffArgument(path: string): string {
  const word = path.startsWith('-') ? `./${path}` : path;
  return /^[a-zA-Z0-9_./-]+$/u.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

function styleOf(template: Template, project: ProjectInfo, policiesImport: Stem): string {
  const { importStyle, extension } = project;
  const own = template.text({ importStyle, extension, policiesImport });
  const stem =
    own === template.text({ importStyle, extension })
      ? ''
      : `, policiesImport: '${policiesImport}'`;
  return `{ importStyle: '${importStyle}', extension: '${extension}'${stem} }`;
}

function messageOf(id: string, path: string, version: string, style: string): string {
  const print = `import('@better-effect/cli').then(({ TEMPLATES }) => process.stdout.write(TEMPLATES['${id}'].text(${style})))`;
  return `This file differs from the latest template (written from ${version}, latest ${CLI_VERSION}). The file is yours: check never overwrites it with the template. To see the difference run: node -e "${print}" | git diff --no-index ${diffArgument(path)} -`;
}

export const checkAirlockTemplates = (
  project: ProjectInfo,
  ports: Ports,
): Op<readonly CheckFinding[]> =>
  op('checkAirlockTemplates')(async (ctx): Promise<readonly CheckFinding[]> => {
    const placement = await ctx.use(airlockPlacementOf(project, ports));
    const found: CheckFinding[] = [];
    const policiesImport = policiesImportOf(placement);
    for (const template of Object.values(TEMPLATES)) {
      if (template.path === policiesTemplate.path) continue;
      const { path } = template;
      const targetPath = path.startsWith(`${AIRLOCK_DIR}/`)
        ? `${placement.moduleFolder}/${path.slice(`${AIRLOCK_DIR}/`.length)}`
        : path;
      const target = join(project.cwd, targetPath);
      if (!isAirlock(path) || !(await ports.fs.exists(target))) continue;
      const text = await ports.fs.readText(target);
      const version = templateVersionOf(text);
      if (version === undefined || matches(template, text, policiesImport)) continue;
      found.push({
        rule: RULE,
        file: targetPath,
        message: messageOf(path, targetPath, version, styleOf(template, project, policiesImport)),
      });
    }
    return found;
  });

export function holdAirlocks(
  fixes: MechanicalFixes,
  airlocksDir: string,
  moduleFolder = AIRLOCK_DIR,
  rootAirlocksDir?: string,
): {
  readonly fixes: MechanicalFixes;
  readonly lines: readonly string[];
} {
  const dirs = rootAirlocksDir === undefined ? [airlocksDir] : [airlocksDir, rootAirlocksDir];
  const resolvesIntoAirlocks = (target: string | undefined): boolean => {
    if (target === undefined) return false;
    return dirs.some((dir) => {
      const path = relative(dir, target);
      return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
    });
  };
  const isHeld = (file: string): boolean => {
    const target = fixes.targets.get(file);
    return (
      (isAirlock(file) || file.startsWith(`${moduleFolder}/`) || resolvesIntoAirlocks(target)) &&
      templateVersionOf(fixes.originals.get(file) ?? '') !== undefined
    );
  };
  const kept = <Value>(map: ReadonlyMap<string, Value>): ReadonlyMap<string, Value> =>
    new Map([...map].filter(([file]) => !isHeld(file)));
  const lines = [...fixes.producers]
    .filter(([file]) => isHeld(file))
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(
      ([file, producers]) =>
        `check --fix: ${file} (${producers.join(', ')}): a generated airlock is your file, so this edit was not applied. Make the edit by hand, or delete its version line to allow fixes.`,
    );
  return {
    fixes: {
      texts: kept(fixes.texts),
      producers: kept(fixes.producers),
      originals: kept(fixes.originals),
      targets: kept(fixes.targets),
      sites: (fixes.sites ?? []).filter(({ file, outcome }) => outcome === 'left' || !isHeld(file)),
    },
    lines,
  };
}
