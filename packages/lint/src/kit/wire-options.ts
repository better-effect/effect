export const WIRE_OPTIONS = '{ retryFailedBuild: false }';

export function wireCall(mapText: string, name = 'wire'): string {
  return `${name}(${mapText}, ${WIRE_OPTIONS})`;
}
