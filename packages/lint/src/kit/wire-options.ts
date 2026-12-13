export const WIRE_OPTIONS = "{ onBuildFailure: 'keep' }";

export function wireCall(mapText: string, name = 'wire'): string {
  return `${name}(${mapText}, ${WIRE_OPTIONS})`;
}
