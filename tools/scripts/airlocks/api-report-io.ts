import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { Extractor } from '@microsoft/api-extractor';
import type { ExtractorConfig, ExtractorMessage, ExtractorResult } from '@microsoft/api-extractor';
import { ApiReportUsageError } from '../api-report-error.ts';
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
