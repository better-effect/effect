import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { CheckFailed, DEFAULT_DECIDE_QUORUM } from '@better-effect/zf-model';
import type { DecideQuorumName, VendorPolicy } from '@better-effect/zf-model';
import {
  MODEL_FAMILIES,
  idOfModel,
  sameModelOrFamily,
  sameVendorReviewersOf,
  topModelsOf,
} from '@better-effect/tools-pick';

export interface VendorPrefix {
  readonly prefix: string;
  readonly vendor: string;
}
export interface PlanReview {
  readonly author: string;
  readonly reviewer: string;
}
export interface ModelsPolicy {
  readonly vendors: readonly VendorPrefix[];
  readonly reviewModel: string;
  readonly unusedVendors: readonly string[];
  readonly listedIDs: readonly string[];
  readonly sameVendorReviewers: readonly string[];
  readonly planReviews: readonly PlanReview[];
  readonly topModels?: readonly string[];
}
export type Choice =
  | { readonly ok: true; readonly vendor: string }
  | { readonly ok: false; readonly why: string };
export interface OfferedModel {
  readonly model: string;
  readonly vendor: string;
}
export interface DroppedModel {
  readonly model: string;
  readonly why: string;
}
export interface Offer {
  readonly kept: readonly OfferedModel[];
  readonly dropped: readonly DroppedModel[];
}

export const VENDOR_LINE = 'Find the vendor by the start of the model id';
export const REVIEW_LINE = 'The review model';
export const POLICY_CHECK = 'models policy';
export const REPOSITORY_CHECK = 'repository';
export const POLICY_FIX = 'restore the line in models.md on the base ref';

const NAME = '([A-Za-z][A-Za-z.]*[A-Za-z])';
const VENDOR_PAIR = `\`([a-z0-9-]+)\` is ${NAME}`;
const UNUSED = `The team uses no ${NAME}`;
const LISTED_ID = `\`([a-z][a-z0-9-]*-[a-z0-9.-]+|${MODEL_FAMILIES.join('|')})\``;
const PLAN_REVIEW = `A plan that an? ${NAME} model wrote goes to an? ${NAME} plan reviewer`;
const REVIEW_MODEL: Readonly<RegExp> = Object.freeze(/^- The review model[^`\n]*`([^`]+)`/mu);
const REPOSITORY_LINE: Readonly<RegExp> = Object.freeze(/^- `R`: `([^`]+)`/mu);

function missing(part: string): CheckFailed {
  return new CheckFailed({
    check: POLICY_CHECK,
    message: `models.md has no ${part} line`,
    fix: POLICY_FIX,
  });
}

function matchesOf(text: string, source: string): readonly RegExpExecArray[] {
  return [...text.matchAll(new RegExp(source, 'gu'))];
}

function groupsOf(text: string, source: string, at: number): readonly (string | undefined)[] {
  return matchesOf(text, source).map((found) => found[at]);
}

function present(values: readonly (string | undefined)[]): readonly string[] {
  return values.filter((value): value is string => value !== undefined);
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

function vendorsOf(line: string): readonly VendorPrefix[] {
  return matchesOf(line, VENDOR_PAIR).flatMap((found) => {
    const [, prefix, vendor] = found;
    return prefix === undefined || vendor === undefined ? [] : [{ prefix, vendor }];
  });
}

function reviewerOf(vendors: readonly VendorPrefix[], name: string): string {
  const wanted = name.toLowerCase();
  const found = vendors.find(
    (known) => known.vendor.toLowerCase() === wanted || known.prefix.replace(/-$/u, '') === wanted,
  );
  return found === undefined ? name : found.vendor;
}

function plansOf(text: string, vendors: readonly VendorPrefix[]): readonly PlanReview[] {
  return matchesOf(text, PLAN_REVIEW).flatMap((found) => {
    const [, author, reviewer] = found;
    return author === undefined || reviewer === undefined
      ? []
      : [{ author, reviewer: reviewerOf(vendors, reviewer) }];
  });
}

export function policyOf(text: string): OpResult<ModelsPolicy, CheckFailed> {
  const line = text.split('\n').find((candidate) => candidate.includes(VENDOR_LINE));
  if (line === undefined) return err(missing('vendor'));
  const vendors = vendorsOf(line);
  if (vendors.length === 0) return err(missing('vendor'));
  const reviewModel = REVIEW_MODEL.exec(text)?.[1];
  if (reviewModel === undefined) return err(missing('review model'));
  const topModels = topModelsOf(text);
  return ok({
    vendors,
    reviewModel,
    unusedVendors: unique(present(groupsOf(text, UNUSED, 1))),
    listedIDs: unique(present(groupsOf(text, LISTED_ID, 1))),
    sameVendorReviewers: sameVendorReviewersOf(text),
    planReviews: plansOf(text, vendors),
    ...(topModels.length === 0 ? {} : { topModels }),
  });
}

export function repositoryOf(text: string): OpResult<string, CheckFailed> {
  const named = REPOSITORY_LINE.exec(text)?.[1];
  return named === undefined
    ? err(
        new CheckFailed({
          check: REPOSITORY_CHECK,
          message: 'repository.md names no R',
          fix: 'restore the line of R in repository.md',
        }),
      )
    : ok(named);
}

function vendorByPrefix(policy: ModelsPolicy, bare: string): string | undefined {
  const id = idOfModel(bare);
  return policy.vendors.find((known) => id.startsWith(known.prefix))?.vendor;
}

export function offeredModel(offer: Offer, model: string): OfferedModel | undefined {
  return (
    offer.kept.find((item) => item.model === model) ??
    offer.kept.find((item) => sameModelOrFamily(item.model, model))
  );
}

export function mayChoose(
  normalize: (model: string) => string,
  model: string,
  policy: ModelsPolicy,
): Choice {
  const bare = normalize(model);
  const lower = bare.toLowerCase();
  const unused = policy.unusedVendors.find((name) => lower.startsWith(name.toLowerCase()));
  if (unused !== undefined) return { ok: false, why: `the team uses no ${unused}` };
  const vendor = vendorByPrefix(policy, bare);
  if (vendor === undefined) return { ok: false, why: `unknown vendor: \`${model}\`` };
  return { ok: true, vendor };
}

export function offerOf(
  normalize: (model: string) => string,
  listed: readonly string[],
  policy: ModelsPolicy,
): Offer {
  const kept: OfferedModel[] = [];
  const dropped: DroppedModel[] = [];
  for (const model of unique(listed)) {
    const choice = mayChoose(normalize, model, policy);
    if (choice.ok) {
      kept.push({ model, vendor: choice.vendor });
    } else {
      dropped.push({ model, why: choice.why });
    }
  }
  return { kept, dropped };
}

export function vendorPolicyOf(
  policy: ModelsPolicy,
  anyReviewer = false,
  quorum: DecideQuorumName = DEFAULT_DECIDE_QUORUM,
): VendorPolicy {
  const top = quorum === 'top-models' ? policy.topModels : undefined;
  const vendorOfModel = (model: string): string | undefined => {
    const slash = model.indexOf('/');
    return vendorByPrefix(policy, slash === -1 ? model : model.slice(slash + 1));
  };
  return {
    vendorOf: vendorOfModel,
    vendors: policy.vendors,
    sameVendorReviewers: policy.sameVendorReviewers,
    planReviewerOf: (authorVendor) =>
      policy.planReviews.find((review) => review.author === authorVendor)?.reviewer,
    ...(anyReviewer ? { unknownAuthorsAllowed: true } : {}),
    ...(top === undefined ? {} : { topModels: top }),
  };
}
