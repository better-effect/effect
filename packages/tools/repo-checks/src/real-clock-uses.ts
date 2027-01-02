import ts from 'typescript';
import {
  CLOCK_PATHS,
  LIBRARY,
  loadedModule,
  modulePath,
  optionOf,
  pathOf,
  problemLines,
  scanOf,
  valuesOf,
} from './recipe-source.ts';
import type { Aliases, Finding, RecipeSource, Scan } from './recipe-source.ts';

const CLOCK_MODULES: ReadonlySet<string> = new Set(['timers', 'timers/promises', 'perf_hooks']);
const READS_CLOCK = 'reads the real clock; run the op with `fakeClock`';
const SLEEPS_REAL = 'sleeps on the real clock; remove the option `sleep`';

function isRead(node: ts.Node): boolean {
  const { parent } = node;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (ts.isTypeOfExpression(parent)) return false;
  if ('propertyName' in parent && parent.propertyName === node) return false;
  return !('name' in parent && parent.name === node);
}

function bindsClock(node: ts.Node, aliases: Aliases): boolean {
  if (!ts.isBindingElement(node) || !ts.isIdentifier(node.name)) return false;
  const alias = aliases.get(node.name.text);
  return alias !== undefined && !alias.imported && CLOCK_PATHS.has(alias.path);
}

function namesClock(node: ts.Node, aliases: Aliases): boolean {
  if (ts.isIdentifier(node)) {
    const alias = aliases.get(node.text);
    if (alias !== undefined && !alias.imported) return false;
  } else if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) {
    return false;
  }
  return isRead(node) && CLOCK_PATHS.has(pathOf(node, aliases) ?? '');
}

function readsDate(node: ts.Node, aliases: Aliases): boolean {
  if (ts.isNewExpression(node)) {
    return (node.arguments ?? []).length === 0 && pathOf(node.expression, aliases) === 'Date';
  }
  return ts.isCallExpression(node) && pathOf(node.expression, aliases) === 'Date';
}

function clockModule(node: ts.Node): ts.Node | undefined {
  const isStatic = ts.isImportDeclaration(node) || ts.isExportDeclaration(node);
  const specifier = isStatic ? node.moduleSpecifier : loadedModule(node);
  if (specifier === undefined || !ts.isStringLiteralLike(specifier)) return undefined;
  return CLOCK_MODULES.has(modulePath(specifier.text)) ? specifier : undefined;
}

function sleepsReal(node: ts.Node, { aliases, constants }: Scan): boolean {
  if (!ts.isCallExpression(node)) return false;
  if (pathOf(node.expression, aliases) !== `${LIBRARY}.fakeClock`) return false;
  return node.arguments
    .flatMap((argument) => valuesOf(argument, constants))
    .flatMap((options) => optionOf(options, 'sleep', constants))
    .flatMap((sleep) => valuesOf(sleep, constants))
    .some((sleep) => ts.isStringLiteralLike(sleep) && sleep.text === 'real');
}

function clockFinding(node: ts.Node, scan: Scan): Finding | undefined {
  if (sleepsReal(node, scan)) return { node, words: SLEEPS_REAL };
  const reads = [bindsClock, namesClock, readsDate].some((test) => test(node, scan.aliases));
  if (reads) return { node, words: READS_CLOCK };
  const specifier = clockModule(node);
  return specifier === undefined ? undefined : { node: specifier, words: READS_CLOCK };
}

export function realClockUses(source: RecipeSource): readonly string[] {
  const scan = scanOf(source);
  const findings = scan.nodes
    .map((node) => clockFinding(node, scan))
    .filter((finding) => finding !== undefined);
  return problemLines(source.file, scan.source, findings);
}
