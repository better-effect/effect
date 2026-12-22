import { fileURLToPath } from 'node:url';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { argv } from 'node:process';
import { airlock, runMain } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { processIndex } from './process-index.ts';
import { build } from 'esbuild';
import { pageHTML } from '../view/document.ts';
import { BOARD_CSS } from '../view/style.ts';
import { BoardError } from './board-error.ts';

const EMPTY_NAMESPACE = 'empty-node-builtin';
const FAILED = 1;

function bundle(out: string): Op<string, BoardError> {
  const builder = airlock({
    classify: (thrown) => new BoardError({ message: errorMessage(thrown) }),
    retryOnError: false,
  });
  return builder(async () => {
    await mkdir(out, { recursive: true });
    const docs = processIndex(fileURLToPath(new URL('../../../../../', import.meta.url)));
    if (docs.kind !== 'ok')
      return Promise.reject(new BoardError({ message: 'Unable to index process documents' }));
    const built = await build({
      entryPoints: ['src/main.ts'],
      define: {
        __FACTORY_LIFECYCLE__: JSON.stringify(JSON.stringify(docs.value)),
      },
      bundle: true,
      jsx: 'automatic',
      format: 'esm',
      platform: 'browser',
      target: 'es2023',
      conditions: ['@better-effect/source'],
      minify: true,
      outfile: join(out, 'board.js'),
      logLevel: 'warning',
      metafile: true,
      plugins: [
        {
          name: 'empty-node-builtins',
          setup: (esbuild) => {
            esbuild.onResolve({ filter: /^node:/ }, ({ path }) => ({
              path,
              namespace: EMPTY_NAMESPACE,
            }));
            esbuild.onLoad({ filter: /.*/, namespace: EMPTY_NAMESPACE }, () => ({
              contents: 'export default {};',
              loader: 'js',
            }));
          },
        },
      ],
    });
    const [output] = Object.values(built.metafile.outputs);
    const kept = Object.entries(output?.inputs ?? {})
      .filter(([path, input]) => path.startsWith(`${EMPTY_NAMESPACE}:`) && input.bytesInOutput > 0)
      .map(([path]) => path);
    if (kept.length > 0) {
      const message = `the page bundle uses a node module that the browser lacks: ${kept.join(', ')}`;
      return Promise.reject(new BoardError({ message }));
    }
    await writeFile(join(out, 'index.html'), pageHTML());
    const styles = await readFile(
      fileURLToPath(import.meta.resolve('@xyflow/react/dist/style.css')),
      'utf8',
    );
    await writeFile(join(out, 'board.css'), `${styles}\n${BOARD_CSS}`);
    return out;
  });
}

runMain(bundle(argv[2] ?? 'dist'), {
  exitCode: () => FAILED,
  report: (result) => {
    if (result.kind === 'ok') console.log(`factory board built: ${result.value}`);
    if (result.kind === 'failure') console.error(result.error.message);
    if (result.kind === 'defect') console.error(result.defect);
  },
});
