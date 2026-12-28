import type { Fixer } from '@oxlint/plugins';
import { asNode, identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectMemberOf } from '../../kit/call-shapes.ts';
import { coreCalleeOf } from '../../kit/core-callee.ts';
import { applyEdits } from '../../kit/edits.ts';
import { siteNameOf, withOpName } from '../../kit/op-naming.ts';
import { hasPendingInnerUse } from '../../kit/ownership.ts';
import { wireCall } from '../../kit/wire-options.ts';
import { enclosingSpecEdits } from './enclosing-spec.ts';
import type { Rewrite } from './enclosing-spec.ts';
import { declarationOf, isFactoryDeps } from './factory-deps.ts';
import { argumentsOf, isPlainArgument, plainPair } from './run-env.ts';
import type { ProvidedParts, RunEnv } from './run-env.ts';
import { planWiring } from './wire-hoist.ts';
import { specText, wrapperSpecOf } from './wrapper-spec.ts';
import type { WrapperSpec } from './wrapper-spec.ts';
import { runMainLocal } from './run-main-calls.ts';

function isEmptyObject(node: NodeRecord | undefined): boolean {
  return (
    node?.['type'] === 'ObjectExpression' &&
    Array.isArray(node['properties']) &&
    node['properties'].length === 0
  );
}

export function provideCheck(env: RunEnv): (record: NodeRecord) => boolean {
  const { context, state, factoryEnv, runName, emitted, textOf, optionsTail, pendingIn } = env;
  const { providedParts } = env;

  const isCoreCall = (record: NodeRecord, name: string): boolean =>
    identifierName(record['callee']) === name &&
    effectMemberOf(record['callee'], state.bindings) === undefined;

  const reportRewrite = (
    record: NodeRecord,
    messageId: 'autoRunProvide' | 'autoRunFactoryDeps',
    pending: boolean,
    rewrite: () => readonly Rewrite[],
  ): boolean => {
    const node = asNode(record);
    if (pending) {
      context.report({ node, messageId });
      return true;
    }
    const edits = rewrite();
    context.report({
      node,
      messageId,
      fix: (fixer: Fixer) =>
        edits.map(({ range, text }) => fixer.replaceTextRange([range[0], range[1]], text)),
    });
    return true;
  };

  const checkRunProvide = (record: NodeRecord): boolean => {
    const [first, second, ...rest] = argumentsOf(record);
    const provided = providedParts(first);
    if (
      !isCoreCall(record, runName()) ||
      provided === undefined ||
      !isEmptyObject(second) ||
      rest.length > 1
    ) {
      return false;
    }
    return reportRewrite(
      record,
      'autoRunProvide',
      hasPendingInnerUse(asNode(provided.op), state.bindings, true),
      () => [
        {
          range: rangeOf(record),
          text: `${runName()}(${textOf(provided.op)}, ${textOf(provided.deps)}${optionsTail(rest[0])})`,
        },
      ],
    );
  };

  const wrapperSpec = (operand: NodeRecord, map: NodeRecord): WrapperSpec | undefined =>
    wrapperSpecOf(operand, map, coreCalleeOf(context.sourceCode), textOf);

  const wrappedOp = (
    record: NodeRecord,
    operand: NodeRecord,
    wiring: string,
    spec: string,
  ): string => {
    const line = context.sourceCode.getLocFromIndex(rangeOf(record)[0]).line;
    return withOpName(
      `${emitted('op')}${spec}()(async ({ use }) => use(${emitted('provide')}(${textOf(operand)}, await use(${wiring}))))`,
      siteNameOf(context.filename, line),
    );
  };

  const runFactoryRewrite = (
    record: NodeRecord,
    operand: NodeRecord,
    deps: NodeRecord,
    options: NodeRecord | undefined,
  ): Rewrite => {
    const code = context.sourceCode;
    const map = textOf(deps);
    const spec = wrapperSpec(operand, deps);
    const specSource = spec === undefined ? '' : specText(spec, true);
    const plan =
      deps['type'] === 'Identifier'
        ? planWiring(code, record, map, declarationOf(code, record, map), state.runMaps)
        : undefined;
    const wireName = emitted('wire');
    const wiring = plan === undefined ? wireCall(map, wireName) : plan.name;
    const call = `${runName()}(${wrappedOp(record, operand, wiring, specSource)}, {}${optionsTail(options)})`;
    if (plan === undefined) return { range: rangeOf(record), text: call };
    const [from, to] = rangeOf(record);
    const rewritten = applyEdits(code, [plan.anchor, to], [{ range: [from, to], text: call }]);
    return {
      range: [plan.anchor, to],
      text: `const ${plan.name} = ${wireCall(map, wireName)};\n${rewritten}`,
    };
  };

  const checkRunFactoryDeps = (record: NodeRecord): boolean => {
    const args = argumentsOf(record);
    const [operand, deps, options] = args;
    if (!isCoreCall(record, runName()) || args.length < 2 || args.length > 3) return false;
    if (!isPlainArgument(operand) || !isPlainArgument(deps) || !isFactoryDeps(deps, factoryEnv)) {
      return false;
    }
    return reportRewrite(
      record,
      'autoRunFactoryDeps',
      hasPendingInnerUse(asNode(operand), state.bindings, true),
      () => [runFactoryRewrite(record, operand, deps, options)],
    );
  };

  const isRunnerOperand = (call: NodeRecord): boolean => {
    const parent = parentOf(call);
    if (parent?.['type'] !== 'CallExpression') return false;
    const callee = parent['callee'];
    if (identifierName(callee) === runName()) return true;
    if (isRecord(callee) && runMainLocal(context, callee) !== undefined) return true;
    const used = effectMemberOf(callee, state.bindings);
    return used?.module === 'Effect' && used.member.startsWith('run');
  };

  const checkStandaloneProvide = (record: NodeRecord): boolean => {
    const parts = providedParts(record);
    if (parts === undefined || isRunnerOperand(record)) return false;
    return reportRewrite(record, 'autoRunProvide', pendingIn(record), () => [
      {
        range: rangeOf(record),
        text: `${emitted('provide')}(${textOf(parts.op)}, ${textOf(parts.deps)})`,
      },
    ]);
  };

  const provideFactoryRewrite = (record: NodeRecord, parts: ProvidedParts): readonly Rewrite[] => {
    const spec = wrapperSpec(parts.op, parts.deps);
    const wiring = wireCall(textOf(parts.deps), emitted('wire'));
    const text = wrappedOp(
      record,
      parts.op,
      wiring,
      spec === undefined ? '' : specText(spec, false),
    );
    const enclosing =
      spec === undefined ? [] : enclosingSpecEdits(record, spec, context.sourceCode);
    return [...enclosing, { range: rangeOf(record), text }];
  };

  const checkProvideFactoryDeps = (record: NodeRecord): boolean => {
    const parts = plainPair(argumentsOf(record));
    if (
      !isCoreCall(record, emitted('provide')) ||
      parts === undefined ||
      !isFactoryDeps(parts.deps, factoryEnv)
    ) {
      return false;
    }
    return reportRewrite(
      record,
      'autoRunFactoryDeps',
      hasPendingInnerUse(asNode(parts.op), state.bindings, true),
      () => provideFactoryRewrite(record, parts),
    );
  };

  return (record) =>
    checkRunProvide(record) ||
    checkRunFactoryDeps(record) ||
    checkProvideFactoryDeps(record) ||
    checkStandaloneProvide(record);
}
