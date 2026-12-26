import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { Context } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/kernel';
import tseslint from 'typescript-eslint';
import { getTypedServices } from '../../src/kit/typed.ts';
import type { TypedServices } from '../../src/kit/typed.ts';
import { TYPED_FIXTURE_DIR } from '../harness.ts';
import { bareContext, contextOf } from '../support/fakes.ts';
import { parse } from '../support/parse.ts';
import { isRecord } from '../../src/kit/ast.ts';

const OWN_NODE = parse('const a = 1;').program;

function servicesFrom(parserServices: Record<string, unknown>): TypedServices {
  const services = getTypedServices(contextOf({ parserServices }));
  assert(services !== undefined, 'the parser services gave no typed services');
  return services;
}

function contextWith(parserServices: Record<string, unknown> | undefined): Context {
  return contextOf({ parserServices });
}

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return isRecord(value);
}

function pluginOf(value: unknown): ESLint.Plugin {
  assert(isEslintPlugin(value), 'the compat plugin is no object');
  return value;
}

describe('getTypedServices', () => {
  it('returns undefined when parser services carry no program', () => {
    expect(getTypedServices(contextWith({}))).toBeUndefined();
  });

  it('returns undefined when there are no parser services', () => {
    expect(getTypedServices(contextWith(undefined))).toBeUndefined();
  });

  it('does not throw for a context without a source code', () => {
    expect(getTypedServices(bareContext())).toBeUndefined();
  });

  it('returns program, checker and node mapper under the typescript-eslint project service', () => {
    const probe = defineRule({
      meta: { type: 'problem', messages: { ok: 'typed' }, schema: [] },
      createOnce(context) {
        return {
          Program(node) {
            const services = getTypedServices(context);
            if (
              services !== undefined &&
              typeof services.checker.getTypeAtLocation === 'function' &&
              typeof services.toTsNode(node) === 'object'
            ) {
              context.report({ node, messageId: 'ok' });
            }
          },
        };
      },
    });
    const plugin = eslintCompatPlugin({ meta: { name: 'probe' }, rules: { typed: probe } });
    const messages = new Linter().verify(
      'const x = 1;',
      [
        {
          files: ['**/*.ts'],
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: {
              projectService: true,
              tsconfigRootDir: TYPED_FIXTURE_DIR,
            },
          },
          plugins: { probe: pluginOf(plugin) },
          rules: { 'probe/typed': 'error' },
        },
      ],
      join(TYPED_FIXTURE_DIR, 'file.ts'),
    );
    expect(messages.map((message) => message.messageId)).toStrictEqual(['ok']);
  });

  it('[TS-01] toTsNode throws the unreachable message when the node map has no entry (invalid)', () => {
    const services = servicesFrom({
      program: { getTypeChecker: () => ({}) },
      esTreeNodeToTSNodeMap: new Map(),
    });
    expect(() => services.toTsNode(OWN_NODE)).toThrow(
      'unreachable: no TypeScript node for this node',
    );
  });

  it('[TS-02] [regression] toTsNode gives the mapped node when the map has one (valid)', () => {
    const mapped = { kind: 1 };
    const services = servicesFrom({
      program: { getTypeChecker: () => ({}) },
      esTreeNodeToTSNodeMap: new Map([[OWN_NODE, mapped]]),
    });
    expect(services.toTsNode(OWN_NODE)).toBe(mapped);
  });

  it('[TS-03] [regression] getTypedServices gives undefined when getTypeChecker throws (exceptional)', () => {
    const context = contextOf({
      parserServices: { program: { getTypeChecker: () => unreachable('program closed') } },
    });
    expect(getTypedServices(context)).toBeUndefined();
  });

  it('[TS-04] [regression] getTypedServices gives undefined when reading parser services throws (exceptional)', () => {
    const context = contextOf({
      get parserServices(): never {
        return unreachable('no services');
      },
    });
    expect(getTypedServices(context)).toBeUndefined();
  });
});
