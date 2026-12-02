import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, identifierName, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { calledDeclarator, effectMemberOf, isMember } from '../kit/call-shapes.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { emittedName } from '../kit/emitted-names.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { withTestingBindings } from './migrate-time/testing-bindings.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { isTestFile } from '../kit/test-file.ts';
import { wireCall } from '../kit/wire-options.ts';
import { guideUrl } from '../mapping.ts';
import { messagesOf } from '../catalogue.ts';
import { declaratorOfAwaitedRun, exitUsage } from './migrate-run/exit-usage.ts';
import { enclosingSpecEdits } from './migrate-run/enclosing-spec.ts';
import type { Rewrite } from './migrate-run/enclosing-spec.ts';
import { declarationOf, isFactoryDeps } from './migrate-run/factory-deps.ts';
import type { FactoryEnv } from './migrate-run/factory-deps.ts';
import { matchEdgeRewrite } from './migrate-run/match-edge.ts';
import { flippedFailureTag, flippedTagEdits } from './migrate-run/flip-tag.ts';
import { descendantsOf } from './migrate-services/edits.ts';
import { countRunMaps, planWiring } from './migrate-run/wire-hoist.ts';
import { callsSyncPlainFunction, enclosingFunction } from './migrate-run/run-sync.ts';
import { hintedRunSyncEdits, isHintedOpCall } from './migrate-run/run-sync-op.ts';
import { siteNameOf, withOpName } from '../kit/op-naming.ts';
import { quoteString } from '../kit/text.ts';
import { coreCalleeOf } from '../kit/core-callee.ts';
import { specText, wrapperSpecOf } from './migrate-run/wrapper-spec.ts';
import type { WrapperSpec } from './migrate-run/wrapper-spec.ts';

/** Names of the consts of a program initialised by `fakeClock(...)` or by a call `isClockLayer` accepts. */
function fakeClockNames(
  program: NodeRecord,
  fakeClockName: string,
  isClockLayer: (callee: NodeRecord) => boolean,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of descendantsOf(program)) {
    const bound = calledDeclarator(node);
    if (bound === undefined) continue;
    if (identifierName(bound.callee) === fakeClockName || isClockLayer(bound.callee)) {
      names.add(bound.name);
    }
  }
  return names;
}

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [
  { readonly factoryMapImports: readonly string[]; readonly opImports: readonly string[] },
];
const DEFAULT_OPTIONS: Options = [{ factoryMapImports: [], opImports: [] }];

/** The op and the deps of `Effect.provide(op, deps)`. */
interface ProvidedParts {
  readonly op: NodeRecord;
  readonly deps: NodeRecord;
}

function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return call['arguments'] as readonly NodeRecord[];
}

/** An argument that is present and not a spread. */
function isPlainArgument(argument: NodeRecord | undefined): argument is NodeRecord {
  return argument !== undefined && argument['type'] !== 'SpreadElement';
}

/** The two arguments of a call with exactly two arguments, neither of them a spread. */
function plainPair(args: readonly NodeRecord[]): ProvidedParts | undefined {
  const [op, deps] = args;
  return args.length === 2 && isPlainArgument(op) && isPlainArgument(deps)
    ? { op, deps }
    : undefined;
}

function isEmptyObject(node: NodeRecord | undefined): boolean {
  return (
    node?.['type'] === 'ObjectExpression' && (node['properties'] as readonly unknown[]).length === 0
  );
}

/** The `await` around `call`, when the call is awaited directly. */
function awaitedOf(call: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(call);
  return parent?.['type'] === 'AwaitExpression' ? parent : undefined;
}

/** Subject of `expect(<call>)` or `expect(await <call>)`. */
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

/** Rewrites Effect run functions into `run` wrapped in `unwrap` where the caller relied on the rejection. */
export const migrateRunRule: YagniRule = defineYagniRule({
  name: 'migrate-run',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          factoryMapImports: { type: 'array', items: { type: 'string' } },
          opImports: { type: 'array', items: { type: 'string' } },
        },
        additionalProperties: false,
      },
    ],
    docs: {
      description:
        'Replace Effect run functions with run, wrapped in unwrap where the caller relied on the rejection.',
      url: guideUrl('running'),
    },
    messages: messagesOf('migrate-run'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let testFile = false;
    let runMaps: ReadonlyMap<string, number> = new Map();
    let clockNames: ReadonlySet<string> = new Set();
    /** Local names the CLI importer scan reports as a factory map, or as a function that makes one (T-1361). */
    let hinted: ReadonlySet<string> = new Set();
    /** Local names the CLI importer scan reports as an imported function that is an op now (T-1410). */
    let hintedOps: ReadonlySet<string> = new Set();
    /** Names the emitted core calls carry in this file (an alias when the file declares `run` or `unwrap` itself). */
    const runName = (): string => emittedName(context.sourceCode, 'run');
    const unwrapName = (): string => emittedName(context.sourceCode, 'unwrap');
    const emitted = (name: string): string => emittedName(context.sourceCode, name);
    const textOf = (node: NodeRecord): string => context.sourceCode.getText(asNode(node));
    const optionsTail = (options: NodeRecord | undefined): string =>
      options === undefined ? '' : `, ${textOf(options)}`;
    const factoryEnv: FactoryEnv = {
      get sourceCode() {
        return context.sourceCode;
      },
      get hinted() {
        return hinted;
      },
    };

    /** Identifier bound in the file to a fake clock (`fakeClock(...)` or `TestClock.layer()`): a run option, never deps. */
    const isClockName = (node: NodeRecord): boolean =>
      node['type'] === 'Identifier' && clockNames.has(String(node['name']));

    /** `Effect.provide(op, deps)` call: the op and the deps nodes, or undefined for any other node. */
    const providedParts = (node: NodeRecord | undefined): ProvidedParts | undefined => {
      if (node?.['type'] !== 'CallExpression') return undefined;
      if (!isMember(effectMemberOf(node['callee'], bindings), 'Effect', 'provide'))
        return undefined;
      const parts = plainPair(argumentsOf(node));
      return parts === undefined || isClockName(parts.deps) ? undefined : parts;
    };

    /** True when the call still holds a use that another rule rewrites first (a provided op is read through its parts). */
    const pendingIn = (call: NodeRecord): boolean => {
      const provided = providedParts(argumentsOf(call)[0]);
      return provided === undefined
        ? hasPendingInnerUse(asNode(call), bindings)
        : hasPendingInnerUse(asNode(provided.op), bindings, true) ||
            hasPendingInnerUse(asNode(provided.deps), bindings, true);
    };

    /** `run(operand, {}[, options])` text, or undefined for a call shape that is not translated. */
    const runText = (call: NodeRecord): string | undefined => {
      const args = argumentsOf(call);
      const [operand, options] = args;
      if (
        operand === undefined ||
        args.length > 2 ||
        args.some((a) => a['type'] === 'SpreadElement')
      ) {
        return undefined;
      }
      return runOf(operand, options);
    };
    const runOf = (operand: NodeRecord, options: NodeRecord | undefined): string => {
      const provided = providedParts(operand);
      const operandText = textOf(provided?.op ?? operand);
      const depsText = provided === undefined ? '{}' : textOf(provided.deps);
      return `${runName()}(${operandText}, ${depsText}${optionsTail(options)})`;
    };

    const replaceFix = (range: readonly [number, number], text: string) => (fixer: Fixer) =>
      fixer.replaceTextRange([range[0], range[1]], text);

    const isFlipCall = (operand: NodeRecord): boolean =>
      operand['type'] === 'CallExpression' &&
      isMember(effectMemberOf(operand['callee'], bindings), 'Effect', 'flip');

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
          : `${emitted('expectFailure')}(await ${text}, ${quoteString(tag)})`;
      const renames =
        declarator?.['type'] === 'VariableDeclarator'
          ? flippedTagEdits(declarator, context.sourceCode.text)
          : [];
      context.report({
        node: asNode(awaited),
        messageId: 'autoRun',
        fix: (fixer: Fixer) => [
          fixer.replaceTextRange([...rangeOf(awaited)], read),
          ...renames.map(([start, end, text]) => fixer.replaceTextRange([start, end], text)),
        ],
      });
    };

    /** A hinted op call in a function that can become async is run in place; any other call keeps the fallback. */
    const reportHintedOrFallback = (call: NodeRecord, operand: NodeRecord, text: string): void => {
      const edits = isHintedOpCall(operand, hintedOps)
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

    /** `Effect.runSync(operand)`: unwraps a plain call, waits for pending inner uses, needs an async function. */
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

    /** Fix of `Effect.runPromise(...)`: `expectOk` for an expectation subject in a test, else `unwrap`. */
    const runPromiseFix = (call: NodeRecord, awaited: NodeRecord | undefined, text: string) => {
      if (testFile && isExpectSubject(awaited ?? call)) {
        return replaceFix(rangeOf(call), `${text}.then(${emitted('expectOk')})`);
      }
      return awaited === undefined
        ? replaceFix(rangeOf(call), `${text}.then(${unwrapName()})`)
        : replaceFix(rangeOf(awaited), `${unwrapName()}(await ${text})`);
    };

    const isMatchCall = (operand: NodeRecord): boolean =>
      operand['type'] === 'CallExpression' &&
      isMember(effectMemberOf(operand['callee'], bindings), 'Effect', 'match');

    /** A run of `Effect.match(...)`: a branch on the result kind at an async edge, else reported only (T-1596). */
    const checkMatchRun = (call: NodeRecord, operand: NodeRecord): void => {
      const rewrite = matchEdgeRewrite(call, operand, { sourceCode: context.sourceCode, runOf });
      const node = asNode(awaitedOf(call) ?? call);
      context.report({
        node,
        messageId: 'autoRun',
        ...(rewrite === undefined ? {} : { fix: replaceFix(rewrite.range, rewrite.text) }),
      });
    };

    /** `Effect.runPromise(operand)`: a flipped operand in a test reads the failure, else the run is unwrapped. */
    const checkRunPromise = (call: NodeRecord, operand: NodeRecord, text: string): void => {
      const awaited = awaitedOf(call);
      if (testFile && isFlipCall(operand)) {
        checkFlip(call, operand, awaited);
        return;
      }
      const node = asNode(awaited ?? call);
      if (pendingIn(call)) {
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
        declarator === undefined ? undefined : exitUsage(context.sourceCode, declarator, bindings);
      const edits = usage?.edits ?? [];
      const fix = (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => [
        fixer.replaceTextRange([...rangeOf(call)] as [number, number], text),
        ...edits.map((edit) => fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text)),
      ];
      const unrecognised = usage === undefined ? [call] : usage.unrecognised;
      if (unrecognised.length === 0) {
        context.report({ node, messageId: 'autoRunExit', fix });
        return;
      }
      unrecognised.forEach((use, index) => {
        context.report({
          node: asNode(use),
          messageId: 'fallbackExitUsage',
          ...(index === 0 ? { fix } : {}),
        });
      });
    };

    /** A call of the core function `name`: a plain identifier callee that is not an Effect import. */
    const isCoreCall = (record: NodeRecord, name: string): boolean =>
      identifierName(record['callee']) === name &&
      effectMemberOf(record['callee'], bindings) === undefined;

    /** Reports `record`: without a fix while an inner use is still pending, else with the rewrite. */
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

    /** `run(Effect.provide(op, deps), {})`: the provided deps are the second argument of `run`. */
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
        hasPendingInnerUse(asNode(provided.op), bindings, true),
        () => [
          {
            range: rangeOf(record),
            text: `${runName()}(${textOf(provided.op)}, ${textOf(provided.deps)}${optionsTail(rest[0])})`,
          },
        ],
      );
    };

    /** Spec of the wrapper that provides the built `map` to `operand` (T-1372), or undefined when it cannot be stated. */
    const wrapperSpec = (operand: NodeRecord, map: NodeRecord): WrapperSpec | undefined =>
      wrapperSpecOf(operand, map, coreCalleeOf(context.sourceCode), textOf);

    /** `op<spec>()(async ({ use }) => use(provide(operand, await use(<wiring>.deps))))`, named after the site of `record`. */
    const wrappedOp = (
      record: NodeRecord,
      operand: NodeRecord,
      wiring: string,
      spec: string,
    ): string => {
      const line = context.sourceCode.getLocFromIndex(rangeOf(record)[0]).line;
      return withOpName(
        `${emitted('op')}${spec}()(async ({ use }) => use(${emitted('provide')}(${textOf(operand)}, await use(${wiring}.deps))))`,
        siteNameOf(context.filename, line),
      );
    };

    /** Rewrite of `run(op, factoryMap[, options])`; the wiring is hoisted in front of the statement when a plan allows it. */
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
          ? planWiring(code, record, map, declarationOf(code, record, map), runMaps)
          : undefined;
      const wireName = emitted('wire');
      const wiring = plan === undefined ? wireCall(map, wireName) : plan.name;
      const call = `${runName()}(${wrappedOp(record, operand, wiring, specSource)}, {}${optionsTail(options)})`;
      if (plan === undefined) return { range: rangeOf(record), text: call };
      const [from, to] = rangeOf(record);
      return {
        range: [plan.anchor, to],
        text: `const ${plan.name} = ${wireCall(map, wireName)};\n${code.text.slice(plan.anchor, from)}${call}`,
      };
    };

    /** `run(op, factoryMap[, options])`: builds the deps with `wire(map, { retryFailedBuild: false })` first. */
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
        hasPendingInnerUse(asNode(operand), bindings, true),
        () => [runFactoryRewrite(record, operand, deps, options)],
      );
    };

    /** True when `call` is an argument of a runner call (`run(...)` or `Effect.run*(...)`), which owns the provide. */
    const isRunnerOperand = (call: NodeRecord): boolean => {
      const parent = parentOf(call);
      if (parent?.['type'] !== 'CallExpression') return false;
      const callee = parent['callee'];
      if (identifierName(callee) === runName()) return true;
      const used = effectMemberOf(callee, bindings);
      return used?.module === 'Effect' && used.member.startsWith('run');
    };

    /** `Effect.provide(op, deps)` outside any runner: the `provide(op, deps)` of the core. */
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

    /** The wrapper of `provide(op, factoryMap)` with its spec, and the same spec added to the op whose body uses it. */
    const provideFactoryRewrite = (
      record: NodeRecord,
      parts: ProvidedParts,
    ): readonly Rewrite[] => {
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

    /** `provide(op, factoryMap)`: the core `provide` takes built deps, so the map is built with `wire` in a wrapper op (T-1361). */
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
        hasPendingInnerUse(asNode(parts.op), bindings, true),
        () => provideFactoryRewrite(record, parts),
      );
    };

    /** Check per Effect runner member. */
    const runners: ReadonlyMap<string, (record: NodeRecord) => void> = new Map([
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

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      if (!isRecord(record['callee'])) return;
      if (
        checkRunProvide(record) ||
        checkRunFactoryDeps(record) ||
        checkProvideFactoryDeps(record) ||
        checkStandaloneProvide(record)
      ) {
        return;
      }
      const use = effectMemberOf(record['callee'], bindings);
      if (use?.module === 'Effect') runners.get(use.member)?.(record);
    };

    return {
      before(): void {
        testFile = isTestFile(context.filename);
        const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
        hinted = new Set(options.factoryMapImports);
        hintedOps = new Set(options.opImports);
      },
      Program(program: Node): void {
        bindings = withTestingBindings(
          collectBindingsWithGlobals(context.sourceCode, program as unknown as ESTree.Program),
          program as unknown as ESTree.Program,
        );
        runMaps = countRunMaps(asRecord(program), runName());
        clockNames = fakeClockNames(asRecord(program), emitted('fakeClock'), (callee) =>
          isMember(effectMemberOf(callee, bindings), 'TestClock', 'layer'),
        );
      },
      CallExpression: checkCall,
    };
  },
});
