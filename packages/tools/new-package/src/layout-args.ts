import type { WorkspaceLayout } from './package-options.ts';

const PACKAGES_FLAG = '--packages';
const SIZE_CHECK_FLAG = '--size-check';
const API_REPORT_FLAG = '--api-report';
const DIST_SCAN_FLAG = '--dist-scan';
const LOWERED_USING_FLAG = '--lowered-using';
const LAYOUT_FLAGS: readonly string[] = Object.freeze([
  PACKAGES_FLAG,
  SIZE_CHECK_FLAG,
  API_REPORT_FLAG,
  DIST_SCAN_FLAG,
  LOWERED_USING_FLAG,
]);

export const LAYOUT_USAGE = `${PACKAGES_FLAG} <folder> ${SIZE_CHECK_FLAG} <script> ${API_REPORT_FLAG} <script> ${DIST_SCAN_FLAG} <script> ${LOWERED_USING_FLAG} <file>`;

export interface LayoutArgs {
  readonly layout: WorkspaceLayout;
  readonly rest: readonly string[];
}

interface SplitArgs {
  readonly values: ReadonlyMap<string, string>;
  readonly rest: readonly string[];
}

function splitArgs(args: readonly string[]): SplitArgs | undefined {
  const values = new Map<string, string>();
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (!LAYOUT_FLAGS.includes(arg)) {
      rest.push(arg);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || value === '' || values.has(arg)) return undefined;
    values.set(arg, value);
    index += 1;
  }
  return { values, rest };
}

function layoutOf(values: ReadonlyMap<string, string>): WorkspaceLayout | undefined {
  const packagesFolder = values.get(PACKAGES_FLAG);
  const sizeCheckScript = values.get(SIZE_CHECK_FLAG);
  const apiReportScript = values.get(API_REPORT_FLAG);
  const distScanScript = values.get(DIST_SCAN_FLAG);
  const loweredUsingFile = values.get(LOWERED_USING_FLAG);
  if (
    packagesFolder === undefined ||
    sizeCheckScript === undefined ||
    apiReportScript === undefined ||
    distScanScript === undefined ||
    loweredUsingFile === undefined
  ) {
    return undefined;
  }
  return { packagesFolder, sizeCheckScript, apiReportScript, distScanScript, loweredUsingFile };
}

export function layoutArgs(args: readonly string[]): LayoutArgs | undefined {
  const split = splitArgs(args);
  if (split === undefined) return undefined;
  const layout = layoutOf(split.values);
  return layout === undefined ? undefined : { layout, rest: split.rest };
}
