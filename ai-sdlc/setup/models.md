# Setup: the models

- The models and the slots of a machine are in its local `.env` file, never in the repository. The variables are in `ai-sdlc/setup/team.env.example`.
- The plan model is `AI_SDLC_PLAN_MODEL`. The author model of RED and GREEN is `AI_SDLC_AUTHOR_MODEL`. The review model is `AI_SDLC_REVIEW_MODEL`, with the reasoning effort `AI_SDLC_REVIEW_EFFORT`. Never start or wake another model of the vendor of the review model.
- Every model may take every state. No model has a tier.
- The fallback reviewers are `AI_SDLC_FALLBACK_REVIEW_MODELS`.
- A plan that a model of the vendor of the review model wrote goes to a plan reviewer of another vendor.
- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI, `deepseek-` is DeepSeek, `glm-` is Z.ai, `gemini-` is Google. A model id with another start has no vendor here: ask a person before you review.
- Same-vendor reviewer: Anthropic. An Anthropic model may review work by an Anthropic model. Never review your own work still holds.
