import type { Context, Node, VisitorWithHooks } from '@oxlint/plugins';
import { asNode, asRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { isProgramNode } from '../kit/node-guards.ts';
import { cliBindingsOf } from './migrate-cli/bindings.ts';
import { commandsOf } from './migrate-cli/commands.ts';
import { flagReferenceFallback, treeEdits } from './migrate-cli/edits.ts';
import { emitCommands } from './migrate-cli/emit.ts';
import { runSiteOf } from './migrate-cli/run-site.ts';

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

function visitProgram(context: Context, node: Node): void {
  if (!isProgramNode(node)) return;
  const program = asRecord(node);
  const bindings = cliBindingsOf(node);
  if (bindings.imports.size === 0) return;
  const commands = commandsOf(context, program, bindings);
  const runScan = runSiteOf(context, program, bindings);
  const run = runScan.run;
  const fallback = firstFallback(context, program, bindings, commands, runScan.fallback, run);
  if (fallback !== undefined) {
    reportFallback(context, fallback);
    return;
  }
  emitAutoFix(context, program, commands.commands, run);
}

function firstFallback(
  context: Context,
  program: NodeRecord,
  bindings: ReturnType<typeof cliBindingsOf>,
  commands: ReturnType<typeof commandsOf>,
  runFallback: NodeRecord | undefined,
  run: ReturnType<typeof runSiteOf>['run'],
): NodeRecord | undefined {
  const fallbacks = [
    runFallback,
    commands.fallback,
    flagReferenceFallback(context, program, bindings, commands.commands),
  ];
  if (run !== undefined && !commands.commands.some((command) => command.local === run.rootName)) {
    fallbacks.push(run.statement);
  }
  return fallbacks
    .filter((entry): entry is NodeRecord => entry !== undefined)
    .toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0])[0];
}

function emitAutoFix(
  context: Context,
  program: NodeRecord,
  commands: ReturnType<typeof commandsOf>['commands'],
  run: ReturnType<typeof runSiteOf>['run'],
): void {
  if (commands.length === 0) return;
  const first = commands[0];
  if (first === undefined) return;
  const emitted = emitCommands(context, commands, run);
  if (emitted === undefined) {
    reportFallback(context, first.callCallee);
    return;
  }
  const fix = treeEdits(context, program, commands, emitted, run);
  if (fix === undefined) {
    reportFallback(context, first.callCallee);
    return;
  }
  context.report({ node: asNode(first.callCallee), messageId: 'autoCliTree', fix });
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
        url: guideUrl('rule-migrate-cli'),
      },
      messages: messagesOf('migrate-cli'),
    },
    defaultOptions: [],
    createOnce: createVisitors,
  }),
);
