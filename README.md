# 自动模型-free — 免费模型聚合接口

[English](README.en.md)

自动模型-free 把多个**免密钥免费上游**聚合成一个 OpenAI 兼容接口：对外只有一个模型名 `自动模型-free`，内部多渠道竞速、按延迟/成功率评分、故障自动转移，长历史自动截断，图片自动路由到视觉模型。

## 上游渠道与模型

| 渠道 Channel | 接口 Base | 免费模型来源 |
|---|---|---|
| Pollinations | `https://text.pollinations.ai/openai` | 动态拉取 `/models` |
| BlockRun | `https://blockrun.ai/api/v1` | 动态拉取，`billing_mode=free` |
| Kilo | `https://api.kilo.ai/api/gateway/v1` | 动态拉取，`isFree=true` |
| OVHcloud Kepler | `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1` | 动态拉取 |
| LLM7 | `https://api.llm7.io/v1` | 动态拉取，非用量计费 chat 模型 |
| AI Horde | `https://oai.aihorde.net/v1` | 动态拉取 |
| free.ai | `https://api.free.ai/v1` | 动态拉取，价格为 0 的 chat/code 模型 |

模型清单每 10 分钟动态刷新（各渠道 `/models` 接口过滤免费 chat 模型，约上百个）；每个渠道带种子模型兜底（如 Pollinations `openai-fast`、Kilo `upstage/solar-mini-4-5-free`、OVH `Qwen3.5-9B`、LLM7 `mistral-Nemo-Instruct-2407`、free.ai `auto-fast`），视觉种子见 `worker.js` 的 `visionSeed`。

## 聚合原理

1. 请求进来先校验 `API_KEY`（环境变量/Secret，不写代码里）、限流、截断超长历史、钳制 `max_tokens`、参数白名单。
2. 按渠道 EMA 延迟 + 成功率排序，分三批竞速：先最快 5 个渠道并行，谁先成功返回用谁，其余取消；失败自动下一批/换模型故障转移。
3. 含图片时只路由视觉模型；流式与非流式都支持，思考内容透传 `reasoning_content`。

## 调用方法（OpenAI 兼容）

```bash
curl https://your-worker.example.com/v1/chat/completions \
  -H "Authorization: Bearer 你的API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"自动模型-free","messages":[{"role":"user","content":"你好"}],"stream":true}'

curl https://your-worker.example.com/v1/models -H "Authorization: Bearer 你的API_KEY"
```

## 部署到 Cloudflare Workers

```bash
npm i -g wrangler
wrangler login
wrangler secret put API_KEY   # 设置你自己的调用密钥
wrangler deploy
```

或在 Cloudflare 控制台新建 Worker，把 `worker.js` 粘贴进去，在 Settings → Variables 里加 Secret `API_KEY` 后部署。

## 宣传视频

宣传片文件较大，未直接放入仓库；见仓库 Releases 附件（如已发布）。

## 许可证

MIT。上游免费渠道的可用性与条款以各渠道为准，请勿滥用。
