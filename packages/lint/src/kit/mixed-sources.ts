import { relative } from 'node:path';
import type { Node } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, isRecord, literalOf, nameOrValueOf, nodesOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import { defineYagniRule } from './create-rule.ts';
import type { YagniRule } from './create-rule.ts';
import { childOf, listOf } from './node-guards.ts';
import { packageSource } from './package-source.ts';
import { createProgramRegistries } from './program-registries.ts';
import { programOf } from './program-of.ts';
import { packageKeyOf } from './program-registry.ts';

export const EVERY_EXPORT = '*';

const DEFAULT_EXPORT = 'default';

export interface KnownSource {
  readonly module: string;
  readonly exports: readonly string[];
}

export interface MixedSourcesSpec {
  readonly name: string;
  readonly messageId: string;
  readonly description: string;
  readonly sources: readonly KnownSource[];
}

interface SourceSite {
  readonly module: string;
  readonly where: string;
}

function importedNameOf(specifier: NodeRecord): string | undefined {
  if (specifier['type'] === 'ImportDefaultSpecifier') return DEFAULT_EXPORT;
  if (specifier['type'] !== 'ImportSpecifier') return undefined;
  return nameOrValueOf(specifier['imported']);
}

function countsSpecifier(source: KnownSource, specifier: NodeRecord): boolean {
  if (specifier['importKind'] === 'type') return false;
  if (source.exports.includes(EVERY_EXPORT)) return true;
  const name = importedNameOf(specifier);
  return name !== undefined && source.exports.includes(name);
}

function countsDeclaration(source: KnownSource, declaration: NodeRecord): boolean {
  return listOf(declaration['specifiers']).some(
    (specifier) => isRecord(specifier) && countsSpecifier(source, specifier),
  );
}

function sourceOf(
  sources: readonly KnownSource[],
  declaration: NodeRecord,
): KnownSource | undefined {
  const module = packageSource(literalOf(childOf(declaration, 'source')));
  if (module === undefined) return undefined;
  return sources.find((source) => source.module === module);
}

export function mixedSourcesRule(spec: MixedSourcesSpec): YagniRule {
  return defineYagniRule({
    name: spec.name,
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: spec.description },
      messages: messagesOf(spec.name),
    },
    defaultOptions: [],
    createOnce: (context) => {
      const registries = createProgramRegistries<SourceSite>();
      let registry = registries.forProgram(undefined);
      let file = '';
      let root = '';

      return {
        before(): void {
          registry = registries.forProgram(programOf(context));
          file = context.filename;
          root = typeof context.cwd === 'string' ? context.cwd : process.cwd();
        },
        Program(program: Node): void {
          const key = packageKeyOf(file);
          const shown = relative(root, file).replaceAll('\\', '/');
          const source = context.sourceCode.text;
          const sites: SourceSite[] = registry.others(key, file).map((entry) => entry.value);
          const mine: SourceSite[] = [];
          for (const declaration of nodesOf(asRecord(program)['body'])) {
            if (declaration['type'] !== 'ImportDeclaration') continue;
            if (declaration['importKind'] === 'type') continue;
            const known = sourceOf(spec.sources, declaration);
            if (known === undefined || !countsDeclaration(known, declaration)) continue;
            const found = known.module;
            const other = sites.find((site) => site.module !== found);
            if (other !== undefined) {
              context.report({
                node: asNode(declaration),
                messageId: spec.messageId,
                data: { found, other: other.module, where: other.where },
              });
              continue;
            }
            const line = source.slice(0, rangeOf(declaration)[0]).split('\n').length;
            const site: SourceSite = { module: found, where: `${shown}:${String(line)}` };
            sites.push(site);
            mine.push(site);
          }
          registry.replaceFile(key, file, mine);
        },
      };
    },
  });
}
