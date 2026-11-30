export const cfg = (e: Env): Layer.Layer<Config, Bad> => Layer.effect(Config, build(e));
