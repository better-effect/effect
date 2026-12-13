# Reviewer fallback

. The reviewer runs on a model from another vendor than the author. The exception: a vendor that the setup file names as a same-vendor reviewer may review work by its own vendor at once, without this fallback. When no such reviewer is available, a reviewer on a fallback model of the setup file does the review. As the last resort, the same model reviews. The `model=` field of the verdict names the reviewer model, so the fallback is visible. The sweep uses this fallback. It does not leave a review stage waiting.

<setup>

- `ai-sdlc/setup/models.md`

</setup>
