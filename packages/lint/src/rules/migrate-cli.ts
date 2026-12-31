import type { Context, Node, VisitorWithHooks } from '@oxlint/plugins';
import { asNode, asRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideURL } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { isProgramNode } from '../kit/node-guards.ts';
import { cliBindingsOf, declaratorBoundTo } from './migrate-cli/bindings.ts';
import type { CliBindings } from './migrate-cli/bindings.ts';
import { commandsOf } from './migrate-cli/commands.ts';
import type { CommandScan } from './migrate-cli/commands.ts';
import { treeEdits } from './migrate-cli/edits.ts';
import { conflictsOf } from './migrate-cli/emit.ts';
import { readsOutside } from './migrate-cli/references.ts';
import { runSiteOf } from './migrate-cli/run-site.ts';
import type { RunScan } from './migrate-cli/run-site.ts';

interface Tree {
  readonly scan: CommandScan;
  readonly runScan: RunScan;
  readonly outside: readonly NodeRecord[];
}

function reportFallback(context: Context, node: NodeRecord): void {
  context.report({
    node: asNode(node),
    messageId: 'fallbackCliTree',
    data: { use: context.sourceCode.getText(asNode(node)) },
  });
}

function createVisitors(context: Context): VisitorWithHooks {
  return {
    'Program:exit'(node: Node): void {
      visitProgram(context, node);
    },
  };
}

function foreignRoot(context: Context, tree: Tree): NodeRecord | undefined {
  const root = tree.runScan.run?.rootReference;
  if (root === undefined) return undefined;
  const declarator = declaratorBoundTo(context, root);
  const known = tree.scan.commands.some((command) => command.declarator === declarator);
  return known ? undefined : root;
}

function firstFallback(context: Context, tree: Tree): NodeRecord | undefined {
  const { scan, runScan, outside } = tree;
  const first = scan.commands[0];
  const conflict =
    first !== undefined && conflictsOf(context, scan.commands, runScan.run)
      ? first.callCallee
      : undefined;
  return [...scan.fallbacks, ...runScan.fallbacks, ...outside, foreignRoot(context, tree), conflict]
    .filter((node): node is NodeRecord => node !== undefined)
    .toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0])[0];
}

function emitAutoFix(
  context: Context,
  program: NodeRecord,
  scan: CommandScan,
  runScan: RunScan,
): void {
  const first = scan.commands[0];
  if (first === undefined) return;
  const fix = treeEdits(context, program, scan.commands, runScan.run);
  if (fix === undefined) reportFallback(context, first.callCallee);
  else context.report({ node: asNode(first.callCallee), messageId: 'autoCliTree', fix });
}

function visitTree(context: Context, program: NodeRecord, bindings: CliBindings): void {
  const runScan = runSiteOf(context, program, bindings);
  const scan = commandsOf(context, program, bindings);
  const reads = readsOutside(context, program, bindings, {
    declarators: scan.declarators,
    statements: runScan.statements,
    roots: runScan.roots,
    retained: runScan.retained,
  });
  if (!reads.hasMake) return;
  const fallback = firstFallback(context, { scan, runScan, outside: reads.fallbacks });
  if (fallback === undefined) emitAutoFix(context, program, scan, runScan);
  else reportFallback(context, fallback);
}

function visitProgram(context: Context, node: Node): void {
  if (!isProgramNode(node)) return;
  const bindings = cliBindingsOf(node);
  if (bindings.imports.size === 0) return;
  visitTree(context, asRecord(node), bindings);
}

export const migrateCliRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-cli',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace an Effect command tree with citty commands.',
        url: guideURL('rule-migrate-cli'),
      },
      messages: messagesOf('migrate-cli'),
    },
    defaultOptions: [],
    createOnce: createVisitors,
  }),
);
