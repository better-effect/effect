/*
Feature: Typed services guard
  As a rule author
  I want type information only where the host has it
  So that typed rules skip quietly in oxlint and never throw

  Scenario: no program
    Given a context whose parser services have no program, or no parser services
    Then getTypedServices returns undefined without throwing

  Scenario: typescript-eslint with a project
    Given ESLint with the typescript-eslint parser and a project service
    Then getTypedServices returns the program, a checker and a node mapper

Unit tests are generated from this BDD description.
*/
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { Context } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import tseslint from 'typescript-eslint';
import { getTypedServices } from '../../src/kit/typed.ts';
import { TYPED_FIXTURE_DIR } from '../harness.ts';

function contextWith(parserServices: Record<string, unknown> | undefined): Context {
  return { sourceCode: { parserServices } } as unknown as Context;
}

describe('getTypedServices', () => {
  it('returns undefined when parser services carry no program', () => {
    expect(getTypedServices(contextWith({}))).toBeUndefined();
  });

  it('returns undefined when there are no parser services', () => {
    expect(getTypedServices(contextWith(undefined))).toBeUndefined();
  });

  it('does not throw for a context without a source code', () => {
    expect(getTypedServices({} as unknown as Context)).toBeUndefined();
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
          plugins: { probe: plugin as unknown as ESLint.Plugin },
          rules: { 'probe/typed': 'error' },
        },
      ],
      join(TYPED_FIXTURE_DIR, 'file.ts'),
    );
    expect(messages.map((message) => message.messageId)).toEqual(['ok']);
  });
});
