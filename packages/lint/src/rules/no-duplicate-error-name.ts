import { relative } from 'node:path';
import type { Node } from '@oxlint/plugins';
import { asNode, rangeOf } from '../kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { packageKeyOf, registryFor } from '../kit/program-registry.ts';
import {
  ALL_RESERVED_FAILURE_NAMES,
  RESERVED_FAILURE_NAMES,
} from './no-duplicate-error-name/reserved-names.ts';
import type { DuplicateErrorNamePlatformNames } from './no-duplicate-error-name/reserved-names.ts';
import { tagUses } from './no-duplicate-error-name/tag-classes.ts';
import { messagesOf } from '../catalogue.ts';

export type { DuplicateErrorNamePlatformNames };

/** Id of the program registry that holds the tags of this rule. */
const REGISTRY_ID = 'no-duplicate-error-name';

/** Registry key of every file when the scope is the whole workspace. */
export const WORKSPACE_REGISTRY_KEY = 'workspace';

/** A tag a file registered: where its first class lives. */
interface TagSite {
  readonly tag: string;
  /** `<file>:<line>` with the file relative to the lint root. */
  readonly where: string;
}

/** Registry scope of `no-duplicate-error-name`: one key per package, or one key for the whole workspace. */
export type DuplicateErrorNameScope = 'package' | 'workspace';

/** Options of `no-duplicate-error-name`. */
export interface DuplicateErrorNameOptions {
  /** Where a tag must be unique. */
  readonly scope: DuplicateErrorNameScope;
  /** Which platform names a tag must not take: the standard error list, or every platform error name. */
  readonly platformNames: DuplicateErrorNamePlatformNames;
}

/** Default of `scope`. */
export const DEFAULT_DUPLICATE_ERROR_NAME_SCOPE: DuplicateErrorNameScope = 'package';

/** Default of `platformNames`. */
export const DEFAULT_DUPLICATE_ERROR_NAME_PLATFORM_NAMES: DuplicateErrorNamePlatformNames =
  'errors';

/** Default options. */
export const DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS: DuplicateErrorNameOptions = Object.freeze({
  scope: DEFAULT_DUPLICATE_ERROR_NAME_SCOPE,
  platformNames: DEFAULT_DUPLICATE_ERROR_NAME_PLATFORM_NAMES,
});

/** Builds the rule over the registry `REGISTRY_ID`. */
function duplicateErrorNameRule(): YagniRule {
  return defineYagniRule({
    name: 'no-duplicate-error-name',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            scope: { enum: ['package', 'workspace'] },
            platformNames: { enum: ['errors', 'all'] },
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Require every failure class to have its own name string.' },
      messages: messagesOf('no-duplicate-error-name'),
    },
    defaultOptions: [DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS],
    createOnce: (context) => {
      let scope: DuplicateErrorNameScope = DEFAULT_DUPLICATE_ERROR_NAME_SCOPE;
      let reserved = RESERVED_FAILURE_NAMES;
      let file = '';
      let root = '';

      return {
        before(): void {
          const [options] = readOptions<readonly [DuplicateErrorNameOptions]>(context, [
            DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS,
          ]);
          scope = options.scope;
          reserved =
            options.platformNames === 'all' ? ALL_RESERVED_FAILURE_NAMES : RESERVED_FAILURE_NAMES;
          file = context.filename;
          root = typeof context.cwd === 'string' ? context.cwd : process.cwd();
        },
        Program(program: Node): void {
          const registry = registryFor<TagSite>(REGISTRY_ID);
          const key = scope === 'workspace' ? WORKSPACE_REGISTRY_KEY : packageKeyOf(file);
          const shown = relative(root, file).split('\\').join('/');
          const source = context.sourceCode.text;
          const owners = new Map<string, string>(reserved);
          for (const entry of registry.others(key, file)) {
            if (!owners.has(entry.value.tag)) owners.set(entry.value.tag, entry.value.where);
          }
          const mine: TagSite[] = [];
          const classes = tagUses(
            program,
            betterEffectNames(program),
            betterEffectNamespaces(program),
          );
          for (const found of classes) {
            const { tag, tagNode } = found;
            if (tag === undefined || tagNode === undefined) continue;
            const owner = owners.get(tag);
            if (owner !== undefined) {
              context.report({
                node: asNode(tagNode),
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

/** Reports a failure class whose tag (its `name`) an earlier class or a reserved platform/core error name already uses. */
export const noDuplicateErrorNameRule: YagniRule = duplicateErrorNameRule();
