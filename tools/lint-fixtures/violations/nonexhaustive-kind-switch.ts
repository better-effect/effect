export type Shape =
  | { readonly kind: 'square'; readonly side: number }
  | { readonly kind: 'circle'; readonly radius: number };

export function area(shape: Shape): number {
  switch (shape.kind) {
    case 'square':
      return shape.side * shape.side;
    case 'circle':
      return 3 * shape.radius * shape.radius;
  }
}
