export class Delivery extends Context.Service<Delivery, { readonly send: (n: number) => number }>()(
  'parity/Delivery',
) {
  static readonly alb = Layer.sync(this, makeAlb);
}
export const live = Delivery.alb;
