export type OwnerStanding = 'sound' | 'broken' | 'lost';

export interface OwnerProof {
  readonly at: number;
  readonly leaseEnd: number;
}
