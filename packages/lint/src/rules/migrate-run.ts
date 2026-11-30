import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import { renameTagRead } from '../kit/failure-provenance.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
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
import { flippedFailureTag, flippedTagReads } from './migrate-run/flip-tag.ts';
import { descendantsOf } from './migrate-services/edits.ts';
import { countRunMaps, planWiring } from './migrate-run/wire-hoist.ts';
import { callsSyncPlainFunction, enclosingFunction } from './migrate-run/run-sync.ts';
import { siteNameOf, withOpName } from '../kit/op-naming.ts';

/** Names of the consts of a program initialised by `fakeClock(...)` or by a call `isClockLayer` accepts. */
function fakeClockNames(
  program: NodeRecord,
  fakeClockName: string,
  isClockLayer: (callee: NodeRecord) => boolean,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const node of descendantsOf(program)) {
    const init = node['init'];
    const id = node['id'];
    if (node['type'] !== 'VariableDeclarator' || !isRecord(init) || !isRecord(id)) continue;
    const callee = init['callee'];
    if (init['type'] !== 'CallExpression' || !isRecord(callee) || id['type'] !== 'Identifier') {
      continue;
    }
    if (
      (callee['type'] === 'Identifier' && callee['name'] === fakeClockName) ||
      isClockLayer(callee)
    ) {
      names.add(String(id['name']));
    }
  }
  return names;
}

/**
 * True for an object literal whose members are all functions (a factory map: `{ store: () => impl }`). A spread of an object
 * literal that is itself a factory map counts too (`{ store: () => impl, ...{ log: () => logger } }`, T-1351); a spread of
 * anything else is unknown, so the object is not taken for a factory map.
 */
function isFactoryObject(object: NodeRecord): boolean {
  const properties = object['properties'] as readonly NodeRecord[];
  return (
    properties.length > 0 &&
    properties.every((property) => {
      const value = property['value'];
      if (property['type'] === 'SpreadElement') {
        const argument = property['argument'];
        return (
          isRecord(argument) && argument['type'] === 'ObjectExpression' && isFactoryObject(argument)
        );
      }
      return (
        property['type'] === 'Property' &&
        isRecord(value) &&
        (value['type'] === 'ArrowFunctionExpression' || value['type'] === 'FunctionExpression')
      );
    })
  );
}

/** True for a return type annotation that is an object type whose members are all function-typed properties. */
function isFactoryMapType(annotation: unknown): boolean {
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type) || type['type'] !== 'TSTypeLiteral') return false;
  const members = type['members'] as readonly NodeRecord[];
  return (
    members.length > 0 &&
    members.every((member) => {
      const typed = member['typeAnnotation'];
      const inner = isRecord(typed) ? typed['typeAnnotation'] : undefined;
      return (
        member['type'] === 'TSPropertySignature' &&
        isRecord(inner) &&
        inner['type'] === 'TSFunctionType'
      );
    })
  );
}

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [{ readonly factoryMapImports: readonly string[] }];
const DEFAULT_OPTIONS: Options = [{ factoryMapImports: [] }];
/** Deepest chain of constants, calls and spreads followed when looking for a factory map. */
const MAX_FACTORY_DEPTH = 4;
type ScopeArgument = Parameters<Context['sourceCode']['getScope']>[0];
type Context = Parameters<Parameters<typeof defineYagniRule>[0]['createOnce']>[0];

/** Rewrites Effect run functions into `run` wrapped in `unwrap` where the caller relied on the rejection. */
export const migrateRunRule: YagniRule = defineYagniRule({
  name: 'migrate-run',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { factoryMapImports: { type: 'array', items: { type: 'string' } } },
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
    /** Names the emitted core calls carry in this file (an alias when the file declares `run` or `unwrap` itself). */
    const runName = (): string => emittedName(context.sourceCode, 'run');
    const unwrapName = (): string => emittedName(context.sourceCode, 'unwrap');
    const emitted = (name: string): string => emittedName(context.sourceCode, name);

    /** Identifier bound in the file to a fake clock (`fakeClock(...)` or `TestClock.layer()`): a run option, never deps. */
    const isClockName = (node: NodeRecord): boolean =>
      node['type'] === 'Identifier' && clockNames.has(String(node['name']));

    /** `Effect.provide(op, deps)` call: the op and the deps nodes, or undefined for any other node. */
    const providedParts = (
      node: NodeRecord | undefined,
    ): { readonly op: NodeRecord; readonly deps: NodeRecord } | undefined => {
      if (node?.['type'] !== 'CallExpression' || !isRecord(node['callee'])) return undefined;
      const callee = node['callee'];
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') {
        return undefined;
      }
      const used = resolveEffectMember(asNode(callee), bindings);
      const args = node['arguments'] as readonly NodeRecord[];
      const [op, deps] = args;
      if (used?.module !== 'Effect' || used.member !== 'provide' || args.length !== 2) {
        return undefined;
      }
      return op === undefined ||
        deps === undefined ||
        op['type'] === 'SpreadElement' ||
        deps['type'] === 'SpreadElement' ||
        isClockName(deps)
        ? undefined
        : { op, deps };
    };

    /** True when the call still holds a use that another rule rewrites first (a provided op is read through its parts). */
    const pendingIn = (call: NodeRecord): boolean => {
      const operand = (call['arguments'] as readonly NodeRecord[])[0];
      const provided = providedParts(operand);
      return provided === undefined
        ? hasPendingInnerUse(asNode(call), bindings)
        : hasPendingInnerUse(asNode(provided.op), bindings, true) ||
            hasPendingInnerUse(asNode(provided.deps), bindings, true);
    };

    /** `run(operand, {}[, options])` text, or undefined for a call shape that is not translated. */
    const runText = (call: NodeRecord): string | undefined => {
      const args = call['arguments'] as readonly NodeRecord[];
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
      const operandText = context.sourceCode.getText(asNode(provided?.op ?? operand));
      const depsText =
        provided === undefined ? '{}' : context.sourceCode.getText(asNode(provided.deps));
      return options === undefined
        ? `${runName()}(${operandText}, ${depsText})`
        : `${runName()}(${operandText}, ${depsText}, ${context.sourceCode.getText(asNode(options))})`;
    };

    const replaceFix = (range: readonly [number, number], text: string) => (fixer: Fixer) =>
      fixer.replaceTextRange([range[0], range[1]], text);

    /** Subject of `expect(<call>)` or `expect(await <call>)`. */
    const isExpectSubject = (valueNode: NodeRecord): boolean => {
      const parent = parentOf(valueNode);
      const callee = parent?.['callee'];
      const args = parent?.['arguments'];
      return (
        parent?.['type'] === 'CallExpression' &&
        isRecord(callee) &&
        callee['type'] === 'Identifier' &&
        callee['name'] === 'expect' &&
        Array.isArray(args) &&
        args[0] === valueNode
      );
    };

    const checkFlip = (
      call: NodeRecord,
      operand: NodeRecord,
      awaited: NodeRecord | undefined,
    ): void => {
      const flipArgs = operand['arguments'] as readonly NodeRecord[];
      const inner = flipArgs[0];
      const declarator = awaited === undefined ? undefined : parentOf(awaited);
      const tag =
        declarator?.['type'] === 'VariableDeclarator' ? flippedFailureTag(declarator) : undefined;
      if (awaited === undefined || inner === undefined || flipArgs.length !== 1) {
        context.report({ node: asNode(call), messageId: 'fallbackFlipTag' });
        return;
      }
      const options = (call['arguments'] as readonly NodeRecord[])[1];
      const text = runOf(inner, options);
      const read =
        tag === undefined
          ? `await ${text}.then((r) => (r.kind === 'failure' ? r.error : ${unwrapName()}(r)))`
          : `${emitted('expectFailure')}(await ${text}, '${tag}')`;
      const renames =
        declarator?.['type'] === 'VariableDeclarator' ? flippedTagReads(declarator) : [];
      context.report({
        node: asNode(awaited),
        messageId: 'autoRun',
        fix: (fixer: Fixer) => [
          fixer.replaceTextRange([...rangeOf(awaited)], read),
          ...renames.map((member) => {
            const property = member['property'];
            const [start, end, text] = renameTagRead(
              context.sourceCode.text,
              member,
              isRecord(property) ? property : member,
            );
            return fixer.replaceTextRange([start, end], text);
          }),
        ],
      });
    };

    const checkRun = (call: NodeRecord, sync: boolean): void => {
      const node = asNode(call);
      const parent = parentOf(call);
      const awaited = parent?.['type'] === 'AwaitExpression' ? parent : undefined;
      const valueNode = awaited ?? call;
      const reportNode = asNode(valueNode);
      const text = runText(call);
      const operand = (call['arguments'] as readonly NodeRecord[])[0];
      const failMessage = sync ? 'fallbackRunSync' : 'autoRun';
      if (text === undefined || operand === undefined) {
        context.report({ node, messageId: failMessage });
        return;
      }
      if (sync) {
        if (
          operand['type'] === 'CallExpression' &&
          callsSyncPlainFunction(context.sourceCode, operand)
        ) {
          context.report({
            node,
            messageId: 'autoRunSyncUnwrap',
            fix: replaceFix(rangeOf(call), context.sourceCode.getText(asNode(operand))),
          });
          return;
        }
        if (pendingIn(call)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        if (enclosingFunction(call)?.['async'] !== true) {
          context.report({ node, messageId: 'fallbackRunSync' });
          return;
        }
        context.report({
          node: reportNode,
          messageId: 'autoRun',
          fix: replaceFix(rangeOf(call), `${unwrapName()}(await ${text})`),
        });
        return;
      }
      if (testFile && operand['type'] === 'CallExpression') {
        const callee = operand['callee'];
        const flip = isRecord(callee) ? resolveEffectMember(asNode(callee), bindings) : undefined;
        if (flip?.module === 'Effect' && flip.member === 'flip') {
          checkFlip(call, operand, awaited);
          return;
        }
      }
      if (pendingIn(call)) {
        context.report({ node: reportNode, messageId: 'autoRun' });
        return;
      }
      if (testFile && isExpectSubject(valueNode)) {
        context.report({
          node: reportNode,
          messageId: 'autoRun',
          fix: replaceFix(rangeOf(call), `${text}.then(${emitted('expectOk')})`),
        });
        return;
      }
      context.report({
        node: reportNode,
        messageId: 'autoRun',
        fix:
          awaited === undefined
            ? replaceFix(rangeOf(call), `${text}.then(${unwrapName()})`)
            : replaceFix(rangeOf(awaited), `${unwrapName()}(await ${text})`),
      });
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

    /** `run(Effect.provide(op, deps), {})`: the provided deps are the second argument of `run`. */
    const checkRunProvide = (record: NodeRecord): boolean => {
      const callee = record['callee'];
      const args = record['arguments'] as readonly NodeRecord[];
      const [first, second, ...rest] = args;
      const provided = providedParts(first);
      if (
        !isRecord(callee) ||
        callee['type'] !== 'Identifier' ||
        callee['name'] !== runName() ||
        resolveEffectMember(asNode(callee), bindings) !== undefined ||
        provided === undefined ||
        second?.['type'] !== 'ObjectExpression' ||
        (second['properties'] as readonly unknown[]).length > 0 ||
        rest.length > 1
      ) {
        return false;
      }
      const node = asNode(record);
      if (hasPendingInnerUse(asNode(provided.op), bindings, true)) {
        context.report({ node, messageId: 'autoRunProvide' });
        return true;
      }
      const code = context.sourceCode;
      const options = rest[0];
      const tail = options === undefined ? '' : `, ${code.getText(asNode(options))}`;
      context.report({
        node,
        messageId: 'autoRunProvide',
        fix: replaceFix(
          rangeOf(record),
          `${runName()}(${code.getText(asNode(provided.op))}, ${code.getText(asNode(provided.deps))}${tail})`,
        ),
      });
      return true;
    };

    /** Declaration node of the variable `name` visible from `from`, or undefined. */
    const declarationOf = (from: NodeRecord, name: string): NodeRecord | undefined => {
      let scope: ReturnType<Context['sourceCode']['getScope']> | null = context.sourceCode.getScope(
        asNode(from) as unknown as ScopeArgument,
      );
      while (scope !== null) {
        const variable = scope.set.get(name);
        if (variable !== undefined) {
          const definition: unknown = variable.defs[0]?.node;
          return variable.defs.length === 1 && isRecord(definition) ? definition : undefined;
        }
        scope = scope.upper;
      }
      return undefined;
    };

    /** True when the function `fn` returns a factory map: by its return type, or by every `return` (or the expression body). */
    const returnsFactory = (fn: NodeRecord, depth: number): boolean => {
      if (isFactoryMapType(fn['returnType'])) return true;
      const body = fn['body'];
      if (!isRecord(body)) return false;
      if (body['type'] !== 'BlockStatement') return isFactoryDeps(body, depth + 1);
      const returned = descendantsOf(body).filter(
        (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
      );
      return (
        returned.length > 0 &&
        returned.every((node) => {
          const argument = node['argument'];
          return isRecord(argument) && isFactoryDeps(argument, depth + 1);
        })
      );
    };

    /**
     * True when `node` holds a factory map: an object literal of factories whose spreads are factory maps too, a name the CLI
     * hints, a const of the file that holds one, or a call of a hinted function or of a function of the file that returns one
     * (T-1351, T-1361). A spread of anything else is unknown, so the node is not taken for a factory map.
     */
    function isFactoryDeps(node: NodeRecord, depth = 0): boolean {
      if (depth > MAX_FACTORY_DEPTH) return false;
      if (node['type'] === 'ObjectExpression') {
        const properties = node['properties'] as readonly NodeRecord[];
        return (
          properties.length > 0 &&
          properties.every((property) => {
            const value = property['value'];
            if (property['type'] === 'SpreadElement') {
              const argument = property['argument'];
              return isRecord(argument) && isFactoryDeps(argument, depth + 1);
            }
            return (
              property['type'] === 'Property' &&
              isRecord(value) &&
              (value['type'] === 'ArrowFunctionExpression' ||
                value['type'] === 'FunctionExpression')
            );
          })
        );
      }
      if (node['type'] === 'Identifier') {
        const name = String(node['name']);
        if (hinted.has(name)) return true;
        const declarator = declarationOf(node, name);
        const init = declarator?.['type'] === 'VariableDeclarator' ? declarator['init'] : undefined;
        return isRecord(init) && isFactoryDeps(init, depth + 1);
      }
      const callee = node['callee'];
      if (
        node['type'] !== 'CallExpression' ||
        !isRecord(callee) ||
        callee['type'] !== 'Identifier'
      ) {
        return false;
      }
      const name = String(callee['name']);
      if (hinted.has(name)) return true;
      const target = declarationOf(node, name);
      const fn =
        target?.['type'] === 'VariableDeclarator' && isRecord(target['init'])
          ? target['init']
          : target;
      return (
        fn !== undefined &&
        (fn['type'] === 'ArrowFunctionExpression' ||
          fn['type'] === 'FunctionExpression' ||
          fn['type'] === 'FunctionDeclaration') &&
        returnsFactory(fn, depth)
      );
    }

    /** `run(op, factoryMap[, options])`: builds the deps with `wire(map, { retryFailedBuild: false })` first. */
    const checkRunFactoryDeps = (record: NodeRecord): boolean => {
      const callee = record['callee'];
      const args = record['arguments'] as readonly NodeRecord[];
      const [operand, deps, options] = args;
      if (
        !isRecord(callee) ||
        callee['type'] !== 'Identifier' ||
        callee['name'] !== runName() ||
        resolveEffectMember(asNode(callee), bindings) !== undefined ||
        args.length < 2 ||
        args.length > 3 ||
        operand === undefined ||
        operand['type'] === 'SpreadElement' ||
        deps === undefined ||
        deps['type'] === 'SpreadElement' ||
        !isFactoryDeps(deps)
      ) {
        return false;
      }
      const node = asNode(record);
      if (hasPendingInnerUse(asNode(operand), bindings, true)) {
        context.report({ node, messageId: 'autoRunFactoryDeps' });
        return true;
      }
      const code = context.sourceCode;
      const tail = options === undefined ? '' : `, ${code.getText(asNode(options))}`;
      const site = siteNameOf(context.filename, code.getLocFromIndex(rangeOf(record)[0]).line);
      const map = code.getText(asNode(deps));
      const plan =
        deps['type'] === 'Identifier'
          ? planWiring(code, record, map, declarationOf(record, map), runMaps)
          : undefined;
      const wireName = emitted('wire');
      const wiring = plan === undefined ? wireCall(map, wireName) : plan.name;
      const wrapper = withOpName(
        `${emitted('op')}()(async ({ use }) => use(${emitted('provide')}(${code.getText(asNode(operand))}, await use(${wiring}.deps))))`,
        site,
      );
      const call = `${runName()}(${wrapper}, {}${tail})`;
      const [from, to] = rangeOf(record);
      context.report({
        node,
        messageId: 'autoRunFactoryDeps',
        fix: replaceFix(
          plan === undefined ? rangeOf(record) : [plan.anchor, to],
          plan === undefined
            ? call
            : `const ${plan.name} = ${wireCall(map, wireName)};\n${code.text.slice(plan.anchor, from)}${call}`,
        ),
      });
      return true;
    };

    /** True when `call` is an argument of a runner call (`run(...)` or `Effect.run*(...)`), which owns the provide. */
    const isRunnerOperand = (call: NodeRecord): boolean => {
      const parent = parentOf(call);
      const callee = parent?.['callee'];
      if (parent?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
      if (callee['type'] === 'Identifier' && callee['name'] === runName()) return true;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return false;
      const used = resolveEffectMember(asNode(callee), bindings);
      return used?.module === 'Effect' && used.member.startsWith('run');
    };

    /** `Effect.provide(op, deps)` outside any runner: the `provide(op, deps)` of the core. */
    const checkStandaloneProvide = (record: NodeRecord): boolean => {
      const parts = providedParts(record);
      if (parts === undefined || isRunnerOperand(record)) return false;
      const node = asNode(record);
      if (pendingIn(record)) {
        context.report({ node, messageId: 'autoRunProvide' });
        return true;
      }
      const code = context.sourceCode;
      context.report({
        node,
        messageId: 'autoRunProvide',
        fix: replaceFix(
          rangeOf(record),
          `${emitted('provide')}(${code.getText(asNode(parts.op))}, ${code.getText(asNode(parts.deps))})`,
        ),
      });
      return true;
    };

    /** `provide(op, factoryMap)`: the core `provide` takes built deps, so the map is built with `wire` in a wrapper op (T-1361). */
    const checkProvideFactoryDeps = (record: NodeRecord): boolean => {
      const callee = record['callee'];
      const args = record['arguments'] as readonly NodeRecord[];
      const [operand, deps] = args;
      if (
        !isRecord(callee) ||
        callee['type'] !== 'Identifier' ||
        callee['name'] !== emitted('provide') ||
        resolveEffectMember(asNode(callee), bindings) !== undefined ||
        args.length !== 2 ||
        operand === undefined ||
        deps === undefined ||
        operand['type'] === 'SpreadElement' ||
        deps['type'] === 'SpreadElement' ||
        !isFactoryDeps(deps)
      ) {
        return false;
      }
      const node = asNode(record);
      if (hasPendingInnerUse(asNode(operand), bindings, true)) {
        context.report({ node, messageId: 'autoRunFactoryDeps' });
        return true;
      }
      const code = context.sourceCode;
      const site = siteNameOf(context.filename, code.getLocFromIndex(rangeOf(record)[0]).line);
      const wiring = wireCall(code.getText(asNode(deps)), emitted('wire'));
      context.report({
        node,
        messageId: 'autoRunFactoryDeps',
        fix: replaceFix(
          rangeOf(record),
          withOpName(
            `${emitted('op')}()(async ({ use }) => use(${emitted('provide')}(${code.getText(asNode(operand))}, await use(${wiring}.deps))))`,
            site,
          ),
        ),
      });
      return true;
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee)) return;
      if (
        checkRunProvide(record) ||
        checkRunFactoryDeps(record) ||
        checkProvideFactoryDeps(record)
      ) {
        return;
      }
      if (checkStandaloneProvide(record)) return;
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module !== 'Effect') return;
      if (use.member === 'runPromise') checkRun(record, false);
      else if (use.member === 'runSync') checkRun(record, true);
      else if (use.member === 'runPromiseExit') checkExit(record);
      else if (use.member === 'runSyncExit') context.report({ node, messageId: 'fallbackRunSync' });
      else if (use.member === 'runFork') context.report({ node, messageId: 'fallbackRunFork' });
    };

    return {
      before(): void {
        testFile = isTestFile(context.filename);
        const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
        hinted = new Set(options.factoryMapImports);
      },
      Program(program: Node): void {
        bindings = withTestingBindings(
          collectBindingsWithGlobals(context.sourceCode, program as unknown as ESTree.Program),
          program as unknown as ESTree.Program,
        );
        runMaps = countRunMaps(asRecord(program), runName());
        clockNames = fakeClockNames(asRecord(program), emitted('fakeClock'), (callee) => {
          const used = resolveEffectMember(asNode(callee), bindings);
          return used?.module === 'TestClock' && used.member === 'layer';
        });
      },
      CallExpression: checkCall,
    };
  },
});
