# Repository config: the models

- The plan model: `opus`.
- The author model of RED and GREEN: `sonnet`.
- The fast worker model: `haiku`.
- A Claude model is a family name: `opus`, `sonnet` or `haiku`. The Claude CLI maps the name to the newest model of the family, so no file holds a version. A full Claude model id is still valid in an answer or a config: the runner passes it as written and treats it as a member of its family.
- The review model: `gpt-6-luna`, with reasoning effort `high`. Every GPT session runs it. Never start or wake another GPT model.
- Every model may take every state. No model has a tier. One exception: the runner config key `decide.excludedModels` names the models that take no decision. A slot of such a model gets no line in decide. A family name also names every model id of that family.
- The fallback reviewers are Grok and DeepSeek.
- A plan that an OpenAI model wrote goes to a Claude plan reviewer.
- The team uses no Gemini.
- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI, `deepseek-` is DeepSeek, `glm-` is Z.ai. A model id with another start has no vendor here: ask a person before you review.
- Same-vendor reviewer: Anthropic. An Anthropic model may review work by an Anthropic model. Never review your own work still holds.
- A run that the runner started with its flag for any reviewer records the level waived for a review that has no other level.
- The runner reads the lines of this file by their first words. Keep the first words of each line.
