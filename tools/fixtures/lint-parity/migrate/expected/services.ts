export interface Delivery {
  readonly send: (n: number) => number;
}
export const deliveryAlb = {
  delivery: makeAlb,
};
export const live = deliveryAlb;
