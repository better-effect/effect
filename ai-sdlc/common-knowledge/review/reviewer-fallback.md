# Reviewer fallback

. The reviewer runs on a model from another vendor than the author. When no such reviewer is available, a Grok or DeepSeek reviewer does the review. As the last resort, the same model reviews. The `model=` field of the verdict names the reviewer model, so the fallback is visible. The sweep uses this fallback. It does not leave a review stage waiting.
