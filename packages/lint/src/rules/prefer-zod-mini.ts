import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { MINI_ZOD_SPECIFIERS, reportClassicImports, valueImportsFrom } from '../kit/zod-imports.ts';

export type ZodValidator = 'zod' | 'zod/mini';

export const DEFAULT_ZOD_VALIDATOR: ZodValidator = 'zod';

export interface PreferZodMiniOptions {
  readonly validator: ZodValidator;
}

export const DEFAULT_PREFER_ZOD_MINI_OPTIONS: PreferZodMiniOptions = Object.freeze({
  validator: DEFAULT_ZOD_VALIDATOR,
});

export const preferZodMiniRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'prefer-zod-mini',
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          properties: { validator: { enum: ['zod', 'zod/mini'] } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Report a classic zod import in a project that uses zod/mini.',
      },
      messages: messagesOf('prefer-zod-mini'),
    },
    defaultOptions: [DEFAULT_PREFER_ZOD_MINI_OPTIONS],
    createOnce: (context) => {
      let validator: ZodValidator = DEFAULT_ZOD_VALIDATOR;
      return {
        before(): void {
          const [options] = readOptions<readonly [PreferZodMiniOptions]>(context, [
            DEFAULT_PREFER_ZOD_MINI_OPTIONS,
          ]);
          validator = options.validator;
        },
        Program(program: Node): void {
          if (validator !== 'zod/mini') return;
          if (valueImportsFrom(program, MINI_ZOD_SPECIFIERS).length > 0) return;
          reportClassicImports(context, program, 'classicImport');
        },
      };
    },
  }),
);
