# Repository config: the models

- The plan model: `claude-opus-5-6`.
- The deep plan model: `claude-fable-5-2`. A person may choose it for the plans.
- The author model of RED and GREEN: `claude-sonnet-5-6`.
- The fast worker model: `claude-haiku-5-5`.
- A Claude model id may be written as its family word in place of the exact id: `opus`, `sonnet`, `haiku` or `fable`. The Claude CLI maps the word to the newest model of the family, so no file needs a version. An exact Claude id stays valid: the runner passes it as written, and it counts as a member of its family.
- The review model: `gpt-6-luna`, with reasoning effort `high`. It is the default GPT model. A person may choose another model that the harness lists for a line in the questions of the start. A model does not start or wake another GPT model by itself.
- Every model may take every state. No model has a tier. A person may limit the slots of one line to some stages in the questions of the start. That is a choice for one machine, and it gives no model a tier. One exception: the runner config key `decide.excludedModels` names the models that take no decision. A slot of such a model gets no line in decide. A family word in this list names every model id of that family.
- The fallback reviewers are Grok and DeepSeek.
- A plan that an OpenAI model wrote goes to a Claude plan reviewer.
- The team uses no Gemini.
- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI, `deepseek-` is DeepSeek, `glm-` is Z.ai. A model id with another start has no vendor here: ask a person before you review.
- Same-vendor reviewer: Anthropic. An Anthropic model may review work by an Anthropic model. Never review your own work still holds.
- A run that the runner started with its flag for any reviewer records the level waived for a review that has no other level.
- The runner reads the lines of this file by their first words. Keep the first words of each line.
