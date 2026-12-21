# Reviewer fallback

- The independence levels, and the limits that no grant lifts, are in `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`.
- When no reviewer of another vendor runs, the sweep reports a shortage: `ai-sdlc/common-knowledge/staffing/staffing-changes.md`. The scheduler can add a reviewer on a fallback model of the setup file. When that model is of another vendor than each author model, the review has the level `cross-vendor` and needs no grant.
- A grant is the only way to the level `granted`. It is the <fact>tracker.markers:review-grant</fact> marker on the issue for a plan, or on the PR for tests and code.
- Post a grant only when no reviewer of a better level can take the review. A person or the sweep posts it. The reviewer that the grant names never posts it. A contributor of the artifact never posts it.
- A grant permits. It directs nobody. The named worker picks the PR by the pick order.
- A grant names one stage, one head and one reviewer worker id. The head of a plan is its round, as `head=plan-r<r>`, for example `head=plan-r2`. The head of tests or code is the head sha of the PR.
- A grant is valid only for its stage, its head and its worker id. A new head, another stage or another worker id needs a new grant. Do not use a grant again on a new head. For example, a grant for head H1 permits only its named reviewer on H1. On head H2, or for another reviewer, it permits nothing.
- A grant that names a contributor of the artifact is void. No grant permits a review by a contributor.
- When only contributors can review, the review waits. The sweep reports a shortage. Only the scheduler adds a reviewer with a new worker id.
- The `model=` field and the `independence=` field of the verdict make the fallback visible (`ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`).

<setup>

- `ai-sdlc/repository/config/models.md`

</setup>
