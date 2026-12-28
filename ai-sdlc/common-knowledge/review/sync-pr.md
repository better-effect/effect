# A sync PR in review

- A sync PR has no plan.
- It changes only the spec mirror and, when the decision index exists, what the index needs for the decisions that this sync introduces. `ai-sdlc/repository/knowledge/sources.md` names both.
- Each changed doc of the mirror matches its Drive export, as the README of the mirror describes.
- The PR lists the changed docs and the headings that changed.
- When a review step would send a sync PR back to green, it posts its comment as usual. Then it adds a `comment` effect with the <fact>tracker.markers:sync-return</fact> marker on the tracking issue, and it removes the stage label.
