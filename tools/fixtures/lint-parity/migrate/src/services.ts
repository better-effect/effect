export class Delivery extends Context.Service<Delivery, DeliveryShape>()('parity/Delivery') {
  static readonly alb = Layer.sync(this, makeAlb);
}
export const live = Delivery.alb;
