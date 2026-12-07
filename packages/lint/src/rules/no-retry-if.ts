import type { Fix, Fixer, Node } from '@oxlint/plugins';
import type { CallExpression, Signature, Type, TypeChecker, Node as TsNode } from 'typescript';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import {
  betterEffectNames,
  betterEffectNamespaces,
  isBeCall,
} from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isImportedCallee } from '../kit/imports.ts';
import {
  hasOpaqueKey,
  hasSpread,
  objectProperty,
  optionsArgument,
  propertyKeyName,
} from '../kit/options.ts';
import { getTypedServices } from '../kit/typed.ts';
import type { TypedServices } from '../kit/typed.ts';

/** `TypeFlags.Any | TypeFlags.Unknown`: a type that proves no channel. */
const ANY_OR_UNKNOWN_FLAGS = 3;

/** The option that decides on the returned value. */
const VALUE_KEY = 'retryIf';

/** The option that decides on a typed failure. */
const ERROR_KEY = 'retryOnError';

/** The two option types of one `retry` call, as the checker instantiated them. */
interface Channels {
  /** The `retryIf` callback, which takes the value. */
  readonly valueCallback: Type;
  /** The callable member of `retryOnError`, which takes the error. */
  readonly errorCallback: Type;
}

function onlySignature(type: Type): Signature | undefined {
  const signatures = type.getCallSignatures();
  return signatures.length === 1 ? signatures[0] : undefined;
}

function firstParameterType(
  checker: TypeChecker,
  signature: Signature | undefined,
  at: TsNode,
): Type | undefined {
  const parameter = signature?.getParameters()[0];
  return parameter === undefined ? undefined : checker.getTypeOfSymbolAtLocation(parameter, at);
}

/** The type itself, or the member of its union, that can be called. */
function callableMember(type: Type): Type | undefined {
  const members = type.isUnion() ? type.types : [type];
  return members.find((member) => member.getCallSignatures().length > 0);
}

function propertyType(
  checker: TypeChecker,
  type: Type,
  name: string,
  at: TsNode,
): Type | undefined {
  const property = type.getProperty(name);
  return property === undefined
    ? undefined
    : checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(property, at));
}

/** Reads the option types from the resolved signature of the call, never from the source text. */
function channelsOf(checker: TypeChecker, call: CallExpression): Channels | undefined {
  const options = checker.getResolvedSignature(call)?.getParameters()[1];
  if (options === undefined) return undefined;
  const optionsType = checker.getTypeOfSymbolAtLocation(options, call);
  const valueCallback = propertyType(checker, optionsType, VALUE_KEY, call);
  const onError = propertyType(checker, optionsType, ERROR_KEY, call);
  const errorCallback = onError === undefined ? undefined : callableMember(onError);
  if (valueCallback === undefined || errorCallback === undefined) return undefined;
  return { valueCallback, errorCallback };
}

function isProvable(type: Type | undefined): type is Type {
  return type !== undefined && (type.flags & ANY_OR_UNKNOWN_FLAGS) === 0;
}

/**
 * True when the predicate has one signature, that signature takes errors only, and the predicate
 * as a whole does not already fit `retryIf`.
 */
function provesErrorChannel(
  checker: TypeChecker,
  channels: Channels,
  predicate: Type,
  at: TsNode,
): boolean {
  const { valueCallback, errorCallback } = channels;
  const taken = firstParameterType(checker, onlySignature(predicate), at);
  const value = firstParameterType(checker, onlySignature(valueCallback), at);
  const error = firstParameterType(checker, errorCallback.getCallSignatures()[0], at);
  if (!isProvable(taken) || !isProvable(value) || !isProvable(error)) return false;
  return (
    checker.isTypeAssignableTo(taken, error) &&
    !checker.isTypeAssignableTo(taken, value) &&
    !checker.isTypeAssignableTo(predicate, valueCallback)
  );
}

/** A `retryIf` property of an options literal written at the call. */
interface Predicate {
  readonly options: NodeRecord;
  readonly property: NodeRecord;
  readonly key: NodeRecord;
  /** What the checker types: the value, or the property itself for a method. */
  readonly holder: NodeRecord;
}

function predicateOf(call: NodeRecord): Predicate | undefined {
  const options = optionsArgument(call, 1);
  if (typeof options === 'string') return undefined;
  const property = objectProperty(options, VALUE_KEY);
  if (property?.['kind'] !== 'init') return undefined;
  const key = property['key'];
  const holder = property['method'] === true ? property : property['value'];
  return isRecord(key) && isRecord(holder) ? { options, property, key, holder } : undefined;
}

/** True when the predicate may move to `retryOnError` as it stands; undefined when not reportable. */
function judge(services: TypedServices, call: Node, holder: NodeRecord): boolean | undefined {
  const { checker } = services;
  const channels = channelsOf(checker, services.toTsNode(call) as CallExpression);
  if (channels === undefined) return undefined;
  const at = services.toTsNode(asNode(holder));
  const predicate = checker.getTypeAtLocation(at);
  if (!provesErrorChannel(checker, channels, predicate, at)) return undefined;
  return checker.isTypeAssignableTo(predicate, channels.errorCallback);
}

/**
 * True when the literal shows that renaming this one key changes nothing else: no spread or opaque
 * key can hold either option, and no second `retryIf` replaces or is replaced by this one.
 */
function isOnlySpelling(options: NodeRecord): boolean {
  if (hasSpread(options) || hasOpaqueKey(options)) return false;
  const properties = options['properties'] as readonly NodeRecord[];
  return properties.filter((property) => propertyKeyName(property) === VALUE_KEY).length === 1;
}

/** Renames the key and keeps its form; a shorthand keeps its value. */
function renameKey(fixer: Fixer, found: Predicate, keyText: string): Fix {
  if (found.property['shorthand'] === true) {
    return fixer.replaceText(asNode(found.property), `${ERROR_KEY}: ${VALUE_KEY}`);
  }
  // A string key keeps its quote. The name is written anew, so an escaped spelling is renamed too.
  const quote = found.key['type'] === 'Literal' ? keyText.charAt(0) : '';
  return fixer.replaceText(asNode(found.key), `${quote}${ERROR_KEY}${quote}`);
}

/** Reports a `retryIf` predicate that the types show takes the error; needs types. */
export const noRetryIfRule: YagniRule = defineYagniRule({
  name: 'no-retry-if',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    messages: messagesOf('no-retry-if'),
    docs: {
      description:
        'Report a retryIf predicate that the types show takes the error; type-aware ESLint only (oxlint and rslint skip it).',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let names: ReadonlyMap<string, BeName> = new Map();
    let namespaces: ReadonlyMap<string, string> = new Map();

    /** The call is schedule's `retry`, through an import binding. */
    const isScheduleRetry = (call: NodeRecord): boolean => {
      const callee = call['callee'];
      if (!isBeCall(call, names, namespaces, 'schedule', 'retry')) return false;
      return isRecord(callee) && isImportedCallee(context, callee);
    };

    const report = (found: Predicate, fits: boolean): void => {
      const node = asNode(found.key);
      if (objectProperty(found.options, ERROR_KEY) !== undefined) {
        context.report({ node, messageId: 'retryOnErrorAlreadySet' });
      } else if (!fits) {
        context.report({ node, messageId: 'retryIfDoesNotFitRetryOnError' });
      } else if (!isOnlySpelling(found.options)) {
        context.report({ node, messageId: 'retryIfTakesError' });
      } else {
        const keyText = context.sourceCode.getText(node);
        context.report({
          node,
          messageId: 'retryIfTakesError',
          fix: (fixer) => renameKey(fixer, found, keyText),
        });
      }
    };

    return {
      Program(program: Node): void {
        names = betterEffectNames(program);
        namespaces = betterEffectNamespaces(program);
      },
      CallExpression(node: Node): void {
        const call = asRecord(node);
        if (!isScheduleRetry(call)) return;
        const found = predicateOf(call);
        const services = getTypedServices(context);
        if (found === undefined || services === undefined) return;
        const fits = judge(services, node, found.holder);
        if (fits !== undefined) report(found, fits);
      },
    };
  },
});
