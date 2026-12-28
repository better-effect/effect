import type { Fixer } from '@oxlint/plugins';
import { asNode, identifierName, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { calleeOfCall, effectMemberOf, isMember } from '../../kit/call-shapes.ts';
import { reportExitRewrite } from '../../kit/exit-report.ts';
import { quoteString } from '../../kit/text.ts';
import { declaratorOfAwaitedRun, exitUsage } from './exit-usage.ts';
import { flippedFailureTag, flippedTagEdits } from './flip-tag.ts';
import { matchEdgeRewrite } from './match-edge.ts';
import { argumentsOf } from './run-env.ts';
import type { RunEnv } from './run-env.ts';
import { callsSyncPlainFunction, enclosingFunction } from './run-sync.ts';
import { hintedRunSyncEdits, isHintedOpCall } from './run-sync-op.ts';

function awaitedOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression' ? parent : undefined;
}

function isExpectSubject(valueNode: NodeRecord): boolean {
  const parent = parentOf(valueNode);
  const args = parent?.['arguments'];
  return (
    parent?.['type'] === 'CallExpression' &&
    identifierName(parent['callee']) === 'expect' &&
    Array.isArray(args) &&
    args[0] === valueNode
  );
}

export function runnerChecks(env: RunEnv): ReadonlyMap<string, (record: NodeRecord) => void> {
  const { context, state, unwrapName, emitted, textOf, pendingIn, runText, runOf, replaceFix } =
    env;

  const isFlipCall = (operand: NodeRecord): boolean =>
    operand['type'] === 'CallExpression' &&
    isMember(effectMemberOf(operand['callee'], state.bindings), 'Effect', 'flip');

  const checkFlip = (
    call: NodeRecord,
    operand: NodeRecord,
    awaited: NodeRecord | undefined,
  ): void => {
    const flipArgs = argumentsOf(operand);
    const inner = flipArgs[0];
    const declarator = awaited === undefined ? undefined : parentOf(awaited);
    const tag =
      declarator?.['type'] === 'VariableDeclarator' ? flippedFailureTag(declarator) : undefined;
    if (awaited === undefined || inner === undefined || flipArgs.length !== 1) {
      context.report({ node: asNode(call), messageId: 'fallbackFlipTag' });
      return;
    }
    const text = runOf(inner, argumentsOf(call)[1]);
    const read =
      tag === undefined
        ? `await ${text}.then((r) => (r.kind === 'failure' ? r.error : ${unwrapName()}(r)))`
        : `${emitted('assertFailure')}(await ${text}, ${quoteString(tag)})`;
    const renames =
      declarator?.['type'] === 'VariableDeclarator'
        ? flippedTagEdits(declarator, context.sourceCode.text)
        : [];
    context.report({
      node: asNode(awaited),
      messageId: 'autoRun',
      fix: (fixer: Fixer) => [
        fixer.replaceTextRange([...rangeOf(awaited)], read),
        ...renames.map(([start, end, replacement]) =>
          fixer.replaceTextRange([start, end], replacement),
        ),
      ],
    });
  };

  const reportHintedOrFallback = (call: NodeRecord, operand: NodeRecord, text: string): void => {
    const edits = isHintedOpCall(operand, state.hintedOps)
      ? hintedRunSyncEdits(call, { run: text, unwrap: unwrapName(), textOf })
      : undefined;
    if (edits === undefined) {
      context.report({ node: asNode(call), messageId: 'fallbackRunSync' });
      return;
    }
    context.report({
      node: asNode(call),
      messageId: 'autoRun',
      fix: (fixer: Fixer) =>
        edits.map(({ range, text: edit }) => fixer.replaceTextRange([range[0], range[1]], edit)),
    });
  };

  const checkRunSync = (call: NodeRecord, operand: NodeRecord, text: string): void => {
    const node = asNode(call);
    if (
      operand['type'] === 'CallExpression' &&
      callsSyncPlainFunction(context.sourceCode, operand)
    ) {
      context.report({
        node,
        messageId: 'autoRunSyncUnwrap',
        fix: replaceFix(rangeOf(call), textOf(operand)),
      });
      return;
    }
    if (pendingIn(call)) {
      context.report({ node, messageId: 'pendingInner' });
      return;
    }
    if (enclosingFunction(call)?.['async'] !== true) {
      reportHintedOrFallback(call, operand, text);
      return;
    }
    context.report({
      node: asNode(awaitedOf(call) ?? call),
      messageId: 'autoRun',
      fix: replaceFix(rangeOf(call), `${unwrapName()}(await ${text})`),
    });
  };

  const runPromiseFix = (call: NodeRecord, awaited: NodeRecord | undefined, text: string) => {
    if (state.testFile && isExpectSubject(awaited ?? call)) {
      return replaceFix(rangeOf(call), `${text}.then(${emitted('assertOk')})`);
    }
    return awaited === undefined
      ? replaceFix(rangeOf(call), `${text}.then(${unwrapName()})`)
      : replaceFix(rangeOf(awaited), `${unwrapName()}(await ${text})`);
  };

  const isMatchCall = (operand: NodeRecord): boolean =>
    operand['type'] === 'CallExpression' &&
    isMember(effectMemberOf(operand['callee'], state.bindings), 'Effect', 'match');

  const endsInMatchStep = (operand: NodeRecord): boolean => {
    const callee = calleeOfCall(operand);
    const lastStep = argumentsOf(operand).at(-1);
    return (
      callee?.['type'] === 'MemberExpression' &&
      callee['computed'] !== true &&
      identifierName(callee['property']) === 'pipe' &&
      lastStep !== undefined &&
      isMatchCall(lastStep)
    );
  };

  const checkMatchRun = (call: NodeRecord, operand: NodeRecord): void => {
    const rewrite = matchEdgeRewrite(call, operand, {
      sourceCode: context.sourceCode,
      runOf,
      emitted,
    });
    const node = asNode(awaitedOf(call) ?? call);
    context.report({
      node,
      messageId: 'autoRun',
      ...(rewrite === undefined ? {} : { fix: replaceFix(rewrite.range, rewrite.text) }),
    });
  };

  const checkRunPromise = (call: NodeRecord, operand: NodeRecord, text: string): void => {
    const awaited = awaitedOf(call);
    if (state.testFile && isFlipCall(operand)) {
      checkFlip(call, operand, awaited);
      return;
    }
    const node = asNode(awaited ?? call);
    if (pendingIn(call) || endsInMatchStep(operand)) {
      context.report({ node, messageId: 'autoRun' });
      return;
    }
    if (isMatchCall(operand)) {
      checkMatchRun(call, operand);
      return;
    }
    context.report({ node, messageId: 'autoRun', fix: runPromiseFix(call, awaited, text) });
  };

  const checkRun = (call: NodeRecord, sync: boolean): void => {
    const text = runText(call);
    const operand = argumentsOf(call)[0];
    if (text === undefined || operand === undefined) {
      context.report({ node: asNode(call), messageId: sync ? 'fallbackRunSync' : 'autoRun' });
      return;
    }
    if (sync) checkRunSync(call, operand, text);
    else checkRunPromise(call, operand, text);
  };

  const checkExit = (call: NodeRecord): void => {
    const node = asNode(call);
    const text = runText(call);
    if (text === undefined || pendingIn(call)) {
      context.report({ node, messageId: 'autoRunExit' });
      return;
    }
    const declarator = declaratorOfAwaitedRun(node);
    const usage =
      declarator === undefined
        ? undefined
        : exitUsage(context.sourceCode, declarator, state.bindings);
    const edits = usage?.edits ?? [];
    const [callStart, callEnd] = rangeOf(call);
    const fix = (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => [
      fixer.replaceTextRange([callStart, callEnd], text),
      ...edits.map((edit) => fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text)),
    ];
    const unrecognised = usage === undefined ? [call] : usage.unrecognised;
    reportExitRewrite(context, { node, messageId: 'autoRunExit', fix }, unrecognised);
  };

  return new Map([
    [
      'runPromise',
      (record: NodeRecord) => {
        checkRun(record, false);
      },
    ],
    [
      'runSync',
      (record: NodeRecord) => {
        checkRun(record, true);
      },
    ],
    ['runPromiseExit', checkExit],
    [
      'runSyncExit',
      (record: NodeRecord) => {
        context.report({ node: asNode(record), messageId: 'fallbackRunSync' });
      },
    ],
    [
      'runFork',
      (record: NodeRecord) => {
        context.report({ node: asNode(record), messageId: 'fallbackRunFork' });
      },
    ],
  ]);
}
