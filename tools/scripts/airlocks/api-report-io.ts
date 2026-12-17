import { airlock, err, ok, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { Extractor } from '@microsoft/api-extractor';
import type { ExtractorConfig, ExtractorMessage, ExtractorResult } from '@microsoft/api-extractor';
import { ApiReportUsageError } from '../api-report-error.ts';
import { readText } from '@better-effect/tools-io/script-io';
import { errorMessage } from '@better-effect/kernel/guards';

const NEWLINE = /\r?\n/;

function firstLine(thrown: unknown): string {
  const text = errorMessage(thrown);
  return text.split(NEWLINE)[0] ?? '';
}

const extraction: Airlock<ApiReportUsageError> = airlock({
  classify: (thrown) => new ApiReportUsageError({ message: firstLine(thrown) }),
  retryOnError: false,
});

export async function invokeExtractor(
  config: () => ExtractorConfig,
  onMessage: (message: ExtractorMessage) => void,
): Promise<Result<ExtractorResult, ApiReportUsageError>> {
  return await run(
    extraction(() =>
      Extractor.invoke(config(), {
        localBuild: false,
        messageCallback: (message) => {
          message.handled = true;
          onMessage(message);
        },
      }),
    ),
  );
}

export async function readDeclarations(
  files: readonly string[],
): Promise<Result<ReadonlyMap<string, string>, ApiReportUsageError>> {
  const reads = await Promise.all(
    [...new Set(files)].map(async (file) => ({ file, read: await readText(file, file) })),
  );
  const texts = new Map<string, string>();
  for (const { file, read } of reads) {
    if (read.kind === 'failure')
      return err(new ApiReportUsageError({ message: read.error.message }));
    if (read.kind !== 'ok') return read;
    texts.set(file, read.value);
  }
  return ok(texts);
}
