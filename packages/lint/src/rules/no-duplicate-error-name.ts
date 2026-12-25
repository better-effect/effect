import { relative } from 'node:path';
import type { Node } from '@oxlint/plugins';
import { asNode, rangeOf } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { importsModule } from '../kit/edges.ts';
import { createProgramRegistries } from '../kit/program-registries.ts';
import { programOf } from '../kit/program-of.ts';
import { packageKeyOf } from '../kit/program-registry.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import {
  ALL_RESERVED_FAILURE_NAMES,
  RESERVED_FAILURE_NAMES,
} from './no-duplicate-error-name/reserved-names.ts';
import type { DuplicateErrorNamePlatformNames } from './no-duplicate-error-name/reserved-names.ts';
import { namedErrorImports, tagUses } from './no-duplicate-error-name/tag-classes.ts';
import { messagesOf } from '../catalogue.ts';

export type { DuplicateErrorNamePlatformNames };

const RULE_NAME = 'no-duplicate-error-name';

export const WORKSPACE_REGISTRY_KEY = 'workspace';

interface TagSite {
  readonly tag: string;
  readonly where: string;
}

export type DuplicateErrorNameScope = 'package' | 'workspace';

export interface DuplicateErrorNameOptions {
  readonly scope: DuplicateErrorNameScope;
  readonly platformNames: DuplicateErrorNamePlatformNames;
  readonly namedErrorModules: readonly string[];
}

export const DEFAULT_DUPLICATE_ERROR_NAME_SCOPE: DuplicateErrorNameScope = 'package';

export const DEFAULT_DUPLICATE_ERROR_NAME_PLATFORM_NAMES: DuplicateErrorNamePlatformNames =
  'errors';

export const DEFAULT_NAMED_ERROR_MODULES: readonly string[] = Object.freeze([]);

const NAMED_ERROR_MODULES_SCHEMA = Object.freeze({
  type: 'array',
  items: Object.freeze({ type: 'string', minLength: 1 }),
} as const);

export const DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS: DuplicateErrorNameOptions = Object.freeze({
  scope: DEFAULT_DUPLICATE_ERROR_NAME_SCOPE,
  platformNames: DEFAULT_DUPLICATE_ERROR_NAME_PLATFORM_NAMES,
  namedErrorModules: DEFAULT_NAMED_ERROR_MODULES,
});

export function duplicateErrorNameRule(): YagniRule {
  return defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            scope: { enum: ['package', 'workspace'] },
            platformNames: { enum: ['errors', 'all'] },
            namedErrorModules: NAMED_ERROR_MODULES_SCHEMA,
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Require every failure class to have its own name string.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS],
    createOnce: (context) => {
      const registries = createProgramRegistries<TagSite>();
      let registry = registries.forProgram(undefined);
      let scope: DuplicateErrorNameScope = DEFAULT_DUPLICATE_ERROR_NAME_SCOPE;
      let reserved = RESERVED_FAILURE_NAMES;
      let modules = DEFAULT_NAMED_ERROR_MODULES;
      let file = '';
      let root = '';

      return {
        before(): void {
          registry = registries.forProgram(programOf(context));
          const [options] = readOptions<readonly [DuplicateErrorNameOptions]>(context, [
            DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS,
          ]);
          scope = options.scope;
          reserved =
            options.platformNames === 'all' ? ALL_RESERVED_FAILURE_NAMES : RESERVED_FAILURE_NAMES;
          modules = options.namedErrorModules;
          file = context.filename;
          root = typeof context.cwd === 'string' ? context.cwd : process.cwd();
        },
        Program(program: Node): void {
          const key = scope === 'workspace' ? WORKSPACE_REGISTRY_KEY : packageKeyOf(file);
          const shown = relative(root, file).replaceAll('\\', '/');
          const source = context.sourceCode.text;
          const owners = new Map<string, string>(reserved);
          for (const entry of registry.others(key, file)) {
            if (!owners.has(entry.value.tag)) owners.set(entry.value.tag, entry.value.where);
          }
          const mine: TagSite[] = [];
          const listed = (specifier: string): boolean =>
            modules.includes(specifier) || importsModule(file, root, specifier, modules);
          const classes = tagUses(context, program, {
            names: new Map([...betterEffectNames(program), ...namedErrorImports(program, listed)]),
            namespaces: betterEffectNamespaces(program),
          });
          for (const found of classes) {
            const { tag, reportAt } = found;
            if (tag === undefined || reportAt === undefined) continue;
            const owner = owners.get(tag);
            if (owner !== undefined) {
              context.report({
                node: asNode(reportAt),
                messageId: 'duplicateTag',
                data: { tag, other: owner },
              });
              continue;
            }
            const line = source.slice(0, rangeOf(found.node)[0]).split('\n').length;
            const where = `${shown}:${String(line)}`;
            owners.set(tag, where);
            mine.push({ tag, where });
          }
          registry.replaceFile(key, file, mine);
        },
      };
    },
  });
}

export const noDuplicateErrorNameRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, duplicateErrorNameRule()),
);
