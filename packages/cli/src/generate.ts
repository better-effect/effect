/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from './ports.ts';
import type {
  GeneratedFile,
  GeneratedModuleId,
  ImportExtension,
  ImportStyle,
  ProjectInfo,
} from './types.ts';

/** A generated module: where it goes and the TypeScript source text written there. */
export interface Template {
  /** Path relative to the project root. */
  readonly path: GeneratedModuleId;
  text(options: { readonly importStyle: ImportStyle; readonly extension: ImportExtension }): string;
}

function notImplemented(): never {
  throw new Error('not implemented');
}

const stub = (path: GeneratedModuleId): Template => ({
  path,
  text: () => notImplemented(),
});

/** Template per generated module id. */
export const TEMPLATES: Readonly<Record<GeneratedModuleId, Template>> = {
  'airlocks/unknown.ts': stub('airlocks/unknown.ts'),
  'src/migrated/flip.ts': stub('src/migrated/flip.ts'),
  'src/migrated/duration.ts': stub('src/migrated/duration.ts'),
  'src/migrated/log.ts': stub('src/migrated/log.ts'),
  'airlocks/lambda.ts': stub('airlocks/lambda.ts'),
};

/** Writes every template module that the migrated files import and that does not exist yet; never overwrites. */
export function generateModules(
  _project: ProjectInfo,
  _migratedFiles: readonly string[],
  _ports: Ports,
): Promise<readonly GeneratedFile[]> {
  return notImplemented();
}
