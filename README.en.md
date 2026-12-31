# Auto Model Free (自动模型-free) — Free Model Aggregation API

[中文](README.md)

Auto Model Free aggregates multiple **keyless free upstreams** into one OpenAI-compatible API: one model name `自动模型-free` outside; inside, multi-channel racing with latency/success scoring, automatic failover, long-history trimming, and vision routing for images.

## Upstream channels & models

| 渠道 Channel | 接口 Base | 免费模型来源 |
|---|---|---|
| Pollinations | `https://text.pollinations.ai/openai` | 动态拉取 `/models` |
| BlockRun | `https://blockrun.ai/api/v1` | 动态拉取，`billing_mode=free` |
| Kilo | `https://api.kilo.ai/api/gateway/v1` | 动态拉取，`isFree=true` |
| OVHcloud Kepler | `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1` | 动态拉取 |
| LLM7 | `https://api.llm7.io/v1` | 动态拉取，非用量计费 chat 模型 |
| AI Horde | `https://oai.aihorde.net/v1` | 动态拉取 |
| free.ai | `https://api.free.ai/v1` | 动态拉取，价格为 0 的 chat/code 模型 |

Model lists refresh every 10 minutes from each channel's `/models` (free chat models only, ~100 models); each channel has seed fallbacks and vision seeds in `worker.js`.

## How it works

1. Auth via `API_KEY` secret, rate limiting, history trimming, `max_tokens` clamping, parameter whitelist.
2. Channels ranked by EMA latency + success rate, raced in 3 batches; first success wins, failures fail over to next batch/model.
3. Images route to vision models only; streaming and non-streaming supported.

## Usage (OpenAI-compatible)

```bash
curl https://your-worker.example.com/v1/chat/completions \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"自动模型-free","messages":[{"role":"user","content":"Hello"}],"stream":true}'
```

## Deploy to Cloudflare Workers

```bash
npm i -g wrangler && wrangler login
wrangler secret put API_KEY
wrangler deploy
```

## License

MIT. Upstream availability and terms belong to each channel; please don't abuse them.
