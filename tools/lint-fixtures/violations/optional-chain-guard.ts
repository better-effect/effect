export const read = (node: { next?: { value?: number } } | undefined): number | undefined =>
  node && node.next && node.next.value;
