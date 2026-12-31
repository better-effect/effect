import { eslintCompatPlugin } from '@oxlint/plugins';
import type { Context, Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { causeOf, panic } from '@better-effect/kernel';
import { findBorder } from '../airlocks/border-search.ts';
import { AIRLOCK_DIRS_DESCRIPTION, isInBorder } from '../kit/airlock-border.ts';
import type { Border } from '../kit/airlock-border.ts';
import { asNode, asRecord, identifierName, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { contextAccessOf, isAirlockConstant, isContextCallee } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { exportCallees } from '../kit/export-calls.ts';
import { exportedCandidates, nodesOf, topLevelCandidates } from '../kit/exported-functions.ts';
import type { Candidate } from '../kit/exported-functions.ts';
import { someOutsideFunctions } from '../kit/scan.ts';
import { DEFAULT_AIRLOCK_DIRS, DEFAULT_AIRLOCK_MODULES } from './airlock-at-edges.ts';
import { declaresResult, typeAliasesOf } from './fallible-returns-result/result-type.ts';
import type { TypeAliases } from './fallible-returns-result/result-type.ts';
import { wrappedCallee } from './fallible-returns-result/wrapper.ts';

export interface FallibleReturnsResultOptions {
  readonly airlockDirs: readonly string[];
  readonly airlockModules: readonly string[];
}

export const DEFAULT_FALLIBLE_RETURNS_RESULT_OPTIONS: FallibleReturnsResultOptions = Object.freeze({
  airlockDirs: DEFAULT_AIRLOCK_DIRS,
  airlockModules: DEFAULT_AIRLOCK_MODULES,
});

const RULE_NAME = 'fallible-returns-result';
const ANONYMOUS = 'function';

interface Doors {
  readonly isAirlock: (callee: unknown) => boolean;
  readonly isAirlockSync: (callee: unknown) => boolean;
}

interface Reading {
  readonly context: Context;
  readonly doors: Doors;
  readonly aliases: TypeAliases;
  readonly resultFunctions: ReadonlySet<string>;
}

interface Failure {
  readonly reason: string;
  readonly handled: boolean;
}

function nameOf(candidate: Candidate): string {
  return identifierName(candidate.at) ?? ANONYMOUS;
}

function holdsAirlockResult(reading: Reading, callee: unknown): boolean {
  if (!isRecord(callee)) return false;
  if (reading.doors.isAirlockSync(callee)) return true;
  if (callee['type'] === 'CallExpression') return reading.doors.isAirlock(callee['callee']);
  return isAirlockConstant(reading.context.sourceCode, callee, reading.doors.isAirlock);
}

function failureOf(reading: Reading, fn: NodeRecord, node: NodeRecord): Failure | undefined {
  if (node['type'] !== 'CallExpression') return undefined;
  const callee = node['callee'];
  const access = contextAccessOf(fn, 'fail');
  if (access !== undefined && isContextCallee(callee, access, 'fail')) {
    return { reason: 'it calls `fail`', handled: false };
  }
  if (holdsAirlockResult(reading, callee)) {
    return { reason: 'it holds the result of an airlock', handled: true };
  }
  const name = identifierName(callee);
  if (name !== undefined && reading.resultFunctions.has(name)) {
    return { reason: `it calls \`${name}\`, which returns a \`Result\``, handled: true };
  }
  return undefined;
}

function unwrapsOutcome(fn: NodeRecord): boolean {
  return someOutsideFunctions(fn, (node) => {
    if (node['type'] === 'CallExpression') return identifierName(node['callee']) === 'unwrap';
    const property = node['property'];
    return (
      node['type'] === 'MemberExpression' &&
      node['computed'] !== true &&
      isRecord(property) &&
      property['name'] === 'kind'
    );
  });
}

function failureReason(reading: Reading, fn: NodeRecord): string | undefined {
  const found: Failure[] = [];
  someOutsideFunctions(fn, (node) => {
    const failure = failureOf(reading, fn, node);
    if (failure !== undefined) found.push(failure);
    return false;
  });
  const direct = found.find((failure) => !failure.handled);
  if (direct !== undefined) return direct.reason;
  return unwrapsOutcome(fn) ? undefined : found[0]?.reason;
}

function resultFunctionsOf(body: readonly NodeRecord[], aliases: TypeAliases): ReadonlySet<string> {
  return new Set(
    topLevelCandidates(body)
      .filter(({ fn }) => declaresResult(fn, aliases))
      .map(nameOf),
  );
}

function checkExported(reading: Reading, body: readonly NodeRecord[]): void {
  const reported = new Set<NodeRecord>();
  for (const { fn, at } of exportedCandidates(body)) {
    if (reported.has(fn) || declaresResult(fn, reading.aliases)) continue;
    const reason = failureReason(reading, fn);
    if (reason === undefined) continue;
    reported.add(fn);
    reading.context.report({
      node: asNode(at),
      messageId: 'fallibleNotResult',
      data: { fn: identifierName(at) ?? ANONYMOUS, reason },
    });
  }
}

function checkAirlockFile(reading: Reading, body: readonly NodeRecord[]): void {
  const isDoor = (callee: unknown): boolean =>
    reading.doors.isAirlock(callee) || reading.doors.isAirlockSync(callee);
  for (const { fn, at } of topLevelCandidates(body)) {
    const fnName = identifierName(at) ?? ANONYMOUS;
    const inner = wrappedCallee(fn, isDoor);
    if (inner !== undefined) {
      reading.context.report({
        node: asNode(at),
        messageId: 'airlockWrapper',
        data: { fn: fnName, callee: inner },
      });
    } else if (!declaresResult(fn, reading.aliases)) {
      reading.context.report({
        node: asNode(at),
        messageId: 'airlockNotResult',
        data: { fn: fnName },
      });
    }
  }
}

function fallibleReturnsResult(): YagniRule {
  const rule = defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            airlockDirs: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description: AIRLOCK_DIRS_DESCRIPTION,
            },
            airlockModules: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Require an exported function that can fail, and every function of an airlock file, to declare a Result or an op as its return type, and report one-line wrappers in airlock files.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_FALLIBLE_RETURNS_RESULT_OPTIONS],
    createOnce: (context) => {
      let options = DEFAULT_FALLIBLE_RETURNS_RESULT_OPTIONS;
      return {
        before(): void {
          [options] = readOptions<readonly [FallibleReturnsResultOptions]>(context, [
            DEFAULT_FALLIBLE_RETURNS_RESULT_OPTIONS,
          ]);
        },
        Program(program: Node): void {
          const body = nodesOf(asRecord(program)['body']);
          const door = (name: string): ((callee: unknown) => boolean) =>
            exportCallees(context, program, { name, modules: options.airlockModules });
          const aliases = typeAliasesOf(body);
          const reading: Reading = {
            context,
            doors: { isAirlock: door('airlock'), isAirlockSync: door('airlockSync') },
            aliases,
            resultFunctions: resultFunctionsOf(body, aliases),
          };
          const found = findBorder(context.filename, context.cwd, options.airlockDirs);
          const border: Border = found.kind === 'ok' ? found.value : panic(causeOf(found));
          if (isInBorder(context.filename, context.cwd, border)) checkAirlockFile(reading, body);
          else checkExported(reading, body);
        },
      };
    },
  });
  eslintCompatPlugin({ meta: { name: RULE_NAME }, rules: { [RULE_NAME]: rule } });
  return rule;
}

export const fallibleReturnsResultRule: YagniRule = Object.freeze(fallibleReturnsResult());
