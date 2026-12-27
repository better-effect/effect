import { statSync } from 'node:fs';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { build } from 'esbuild';
import { MeasureError } from '../size-check-error.ts';
import { errorMessage } from '@better-effect/kernel/guards';

const measurer: Airlock<MeasureError> = Object.freeze(
  airlock({
    classify: (thrown) => new MeasureError({ message: errorMessage(thrown) }),
    retryOnError: false,
  }),
);

export interface BundleSettings {
  readonly external: readonly string[];
  readonly target: string;
}

export interface Bundled {
  readonly code: string | undefined;
  readonly raw: number;
}

export async function bundleSize(
  entryPath: string,
  { external, target }: BundleSettings,
): Promise<Result<Bundled, MeasureError>> {
  return run(
    measurer(async () => {
      const built = await build({
        entryPoints: [entryPath],
        bundle: true,
        minify: true,
        format: 'esm',
        platform: 'neutral',
        target,
        write: false,
        legalComments: 'none',
        external: [...external],
        logLevel: 'silent',
      });
      return { code: built.outputFiles[0]?.text, raw: statSync(entryPath).size };
    }),
  );
}
