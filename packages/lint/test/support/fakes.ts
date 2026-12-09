import assert from 'node:assert/strict';
import type { Context, Fixer, Scope } from '@oxlint/plugins';
import { isRecord } from '../../src/kit/ast.ts';

function isContext(value: unknown): value is Context {
  return isRecord(value) && isRecord(value['sourceCode']);
}

function isAnyContext(value: unknown): value is Context {
  return isRecord(value);
}

function isOptionsContext(value: unknown): value is Context {
  return isRecord(value) && Array.isArray(value['options']);
}

function isReporter(value: unknown): value is Context {
  return isRecord(value) && typeof value['report'] === 'function';
}

function isFixer(value: unknown): value is Fixer {
  const methods = isRecord(value) ? Object.values(value) : [];
  return methods.length > 0 && methods.every((method) => typeof method === 'function');
}

function isScope(value: unknown): value is Scope {
  return (
    isRecord(value) &&
    value['set'] instanceof Map &&
    (value['upper'] === null || isRecord(value['upper']))
  );
}

export function contextOf(sourceCode: unknown): Context {
  const context: unknown = { sourceCode };
  assert(isContext(context), 'the fake context holds no source code object');
  return context;
}

export function bareContext(): Context {
  const context: unknown = {};
  assert(isAnyContext(context), 'the bare fake context is no object');
  return context;
}

export function optionsContextOf(options: unknown): Context {
  const context: unknown = { options };
  assert(isOptionsContext(context), 'the fake context holds no options array');
  return context;
}

export function reporterOf(report: (descriptor: unknown) => void): Context {
  const context: unknown = { report };
  assert(isReporter(context), 'the fake context holds no report function');
  return context;
}

export function fixerOf(methods: Readonly<Record<string, unknown>>): Fixer {
  assert(isFixer(methods), 'the fake fixer holds no method, or a member that is not a function');
  return methods;
}

export function scopeOf(set: unknown, upper: unknown): Scope {
  const scope: unknown = { set, upper };
  assert(isScope(scope), 'the fake scope has no variable map or no upper scope');
  return scope;
}
