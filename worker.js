// 自动模型-free: aggregates keyless free upstreams, races fastest, learns speed scores.
// Long histories are auto-trimmed; image_url parts route to vision-capable free models.
const MODEL = "自动模型-free";
const CH = [
  { id: "pollinations", base: "https://text.pollinations.ai/openai", models: "https://text.pollinations.ai/models", seed: ["openai-fast"], visionSeed: [], ema: 6000 },
  { id: "blockrun", base: "https://blockrun.ai/api/v1", models: "https://blockrun.ai/api/v1/models", seed: ["nvidia/minimax-m3.1-flash"], visionSeed: ["nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"], ema: 7000 },
  { id: "kilo", base: "https://api.kilo.ai/api/gateway/v1", models: "https://api.kilo.ai/api/gateway/v1/models", seed: ["upstage/solar-mini-4-5-free"], visionSeed: ["openrouter/free", "particle-ai/particle-1:free", "nvidia/nemotron-3.5-super-vl:free"], ema: 8000 },
  { id: "ovh", base: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", models: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/models", seed: ["Qwen3.5-9B"], visionSeed: ["qwen3-vl-30b-a3b", "Qwen2.5-VL-72B-Instruct"], ema: 9000 },
  { id: "llm7", base: "https://api.llm7.io/v1", models: "https://api.llm7.io/v1/models", seed: ["mistral-Nemo-Instruct-2407"], visionSeed: ["gemma4:31b"], ema: 9000, key: "unused" },
  { id: "aihorde", base: "https://oai.aihorde.net/v1", models: "https://oai.aihorde.net/v1/models", seed: ["Qwen/Qwen3.8-Flash-Next"], visionSeed: ["Qwen/Qwen3.8-Flash-Next", "Qwen/Qwen4-35B-A3B"], ema: 14000 },
  { id: "freeai", base: "https://api.free.ai/v1", models: "https://api.free.ai/v1/models", seed: ["auto-fast"], visionSeed: ["qwen-vl", "qwen25-vl"], ema: 18000 },
];
const score = new Map(CH.map(c => [c.id, { ema: c.ema, ok: 0, fail: 0, last: 0, cool: 0 }]));
const modelScore = new Map();
let modelCache = { at: 0, map: {}, vision: {} };
const ipHits = new Map();

const chatLike = id => !/embed|rerank|tts|stt|whisper|asr|ocr|guard|moderation|text-to-image|image-gen|video-gen|audio-gen|music|sdxl|diffusion|flux|bge-|m3e|solaria|clef-/i.test(id);
function isVision(m, id) {
  if (m.vision === true || m.capabilities?.vision === true) return true;
  if (Array.isArray(m.categories) && m.categories.includes("vision")) return true;
  const mods = [...(m.input_modalities || []), ...(m.architecture?.input_modalities || []), ...(m.modalities?.input || [])];
  if (mods.includes("image")) return true;
  return /(^|[-_/])vl([-_/:]|$)|vision|llava|omni|gemma-?4/i.test(id);
}
function pickModels(cid, rows) {
  const out = [], vis = [];
  for (const m of rows || []) {
    if (!m || typeof m !== "object") continue;
    const id = String(m.id || m.name || "").trim();
    if (!id || !chatLike(id)) continue;
    let ok = false;
    if (cid === "blockrun") ok = m.billing_mode === "free";
    else if (cid === "ovh") ok = true;
    else if (cid === "llm7") ok = m.usage_based_only === false && (!m.model_type || m.model_type === "chat");
    else if (cid === "kilo") ok = m.isFree === true;
    else if (cid === "pollinations" || cid === "aihorde") ok = true;
    else if (cid === "freeai") { const p = m.pricing || {}; ok = Number(p.prompt || 0) === 0 && Number(p.completion || 0) === 0 && (!m.type || m.type === "chat" || m.type === "code"); }
    if (!ok) continue;
    if (!out.includes(id)) out.push(id);
    if (isVision(m, id) && !vis.includes(id)) vis.push(id);
  }
  return { out, vis };
}
function nameScore(id) {
  const t = id.toLowerCase(); let s = 0;
  for (const [k, v] of [["flash",-3000],["mini",-3000],["fast",-2500],["turbo",-2000],["lite",-2000],["small",-2000],["1.7b",-2500],["7b",-1500],["8b",-1500],["9b",-1000],["14b",-500],["27b",800],["32b",1000],["70b",2000],["72b",2000],["120b",3000],["235b",4000],["397b",5000],["550b",5000],["reasoning",2000],["thinking",1500],["auto",-1000]]) if (t.includes(k)) s += v;
  return s;
}
async function refreshModels() {
  if (Date.now() - modelCache.at < 10 * 60 * 1000 && Object.keys(modelCache.map).length) return;
  const map = { ...modelCache.map }, vision = { ...modelCache.vision };
  await Promise.allSettled(CH.map(async c => {
    try {
      const r = await fetch(c.models, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(6000) });
      if (!r.ok) return;
      const doc = await r.json();
      const rows = Array.isArray(doc) ? doc : (doc.data || doc.models || []);
      const { out, vis } = pickModels(c.id, rows);
      if (out.length) map[c.id] = out;
      if (vis.length) vision[c.id] = vis;
    } catch {}
  }));
  modelCache = { at: Date.now(), map, vision };
}
// ---- request normalisation: trim history, keep images, clamp params ----
function truncMid(s, cap) {
  if (s.length <= cap) return s;
  const head = Math.floor(cap * 0.6), tail = cap - head - 20;
  return s.slice(0, head) + "\n…（内容过长已截断）…\n" + s.slice(-tail);
}
function normPart(p) {
  if (!p || typeof p !== "object") return null;
  if (p.type === "text" || p.type === "input_text") return { type: "text", text: String(p.text || "") };
  if (p.type === "image_url" || p.type === "input_image") {
    const url = typeof p.image_url === "string" ? p.image_url : (p.image_url?.url || p.url || "");
    if (url) return { type: "image_url", image_url: { url: String(url) } };
  }
  if (p.type === "image" && p.source?.data) return { type: "image_url", image_url: { url: `data:${p.source.media_type || "image/png"};base64,${p.source.data}` } };
  return null;
}
function normMessages(raw, budget) {
  const msgs = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    let role = String(m.role || "user");
    if (role === "developer") role = "system";
    if (!["system", "user", "assistant", "tool"].includes(role)) role = "user";
    if (role === "tool") role = "user";
    let parts;
    if (typeof m.content === "string") parts = [{ type: "text", text: m.content }];
    else if (Array.isArray(m.content)) parts = m.content.map(normPart).filter(Boolean);
    else if (m.content != null) parts = [{ type: "text", text: String(m.content) }];
    else parts = [];
    if (!parts.length) continue;
    msgs.push({ role, parts });
  }
  // keep at most the 4 most recent images; older ones become a placeholder
  let imgLeft = 4, hasImage = false, imageChars = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    msgs[i].parts = msgs[i].parts.map(p => {
      if (p.type !== "image_url") return p;
      if (imgLeft <= 0) return { type: "text", text: "[图片已省略]" };
      imgLeft--; hasImage = true; imageChars += p.image_url.url.length;
      return p;
    });
  }
  const textLen = m => m.parts.reduce((n, p) => n + (p.type === "text" ? p.text.length : 0), 0);
  const systems = msgs.filter(m => m.role === "system").slice(0, 2);
  for (const s of systems) for (const p of s.parts) if (p.type === "text") p.text = truncMid(p.text, 8000);
  let used = systems.reduce((n, m) => n + textLen(m), 0);
  const rest = msgs.filter(m => m.role !== "system");
  const kept = [];
  for (let i = rest.length - 1; i >= 0; i--) {
    const m = rest[i];
    for (const p of m.parts) if (p.type === "text") p.text = truncMid(p.text, 16000);
    const len = textLen(m);
    const hasImg = m.parts.some(p => p.type === "image_url");
    if (kept.length && used + len > budget && !hasImg) continue; // drop older turns first
    kept.unshift(m); used += len;
    if (used > budget * 1.5) break;
  }
  const out = [...systems, ...kept].map(m => {
    if (m.parts.length === 1 && m.parts[0].type === "text") return { role: m.role, content: m.parts[0].text };
    return { role: m.role, content: m.parts };
  });
  return { messages: out, hasImage, imageChars };
}
function buildPayload(body, budget, maxTokCap) {
  const { messages, hasImage, imageChars } = normMessages(body.messages, budget);
  const payload = { messages };
  let mt = Number(body.max_tokens ?? body.max_completion_tokens);
  payload.max_tokens = Number.isFinite(mt) && mt > 0 ? Math.min(Math.max(Math.floor(mt), 16), maxTokCap) : 2048;
  if (Number.isFinite(Number(body.temperature))) payload.temperature = Math.min(Math.max(Number(body.temperature), 0), 2);
  if (Number.isFinite(Number(body.top_p)) && body.top_p != null) payload.top_p = Math.min(Math.max(Number(body.top_p), 0), 1);
  return { payload, hasImage, imageChars };
}
// ---- candidate racing ----
function candidates(hasImage) {
  const now = Date.now();
  const perChannel = [];
  for (const c of CH) {
    const s = score.get(c.id);
    let models;
    if (hasImage) {
      const dyn = modelCache.vision[c.id] || [];
      models = [...new Set([...dyn, ...c.visionSeed])];
    } else {
      models = (modelCache.map[c.id]?.length ? modelCache.map[c.id] : c.seed).slice();
    }
    const seedIdx = id => { const i = c.visionSeed.indexOf(id); return i < 0 ? 6000 : i * 1500; };
    models.sort((a, b) => ((modelScore.get(c.id + "/" + a)?.ema ?? 9000) + nameScore(a) + (hasImage ? seedIdx(a) : 0)) - ((modelScore.get(c.id + "/" + b)?.ema ?? 9000) + nameScore(b) + (hasImage ? seedIdx(b) : 0)));
    const rank = s.ema + s.fail * 2000 + (s.cool > now ? 60000 : 0);
    models.slice(0, 2).forEach((model, i) => perChannel.push({ c, model, rank: rank + i * 4000, alt: i > 0 }));
  }
  perChannel.sort((a, b) => a.rank - b.rank);
  if (hasImage) return [perChannel.slice(0, 6), perChannel.slice(6, 12), perChannel.slice(12, 18)];
  const firsts = perChannel.filter(x => !x.alt);
  const alts = perChannel.filter(x => x.alt);
  // batch1: 5 fastest channels in parallel; batch2: remaining channels + alt models; batch3: the rest
  return [firsts.slice(0, 5), [...firsts.slice(5), ...alts.slice(0, 3)], alts.slice(3, 8)];
}
function record(cid, model, ms, ok, status) {
  const s = score.get(cid); s.last = Date.now();
  if (ok) { s.ema = s.ok ? s.ema * 0.6 + ms * 0.4 : ms; s.ok++; s.fail = Math.max(0, s.fail - 1); s.cool = 0; }
  else { s.fail++; if (status === 429) s.cool = Date.now() + 60 * 1000; }
  const k = cid + "/" + model, m = modelScore.get(k) || { ema: 9000, ok: 0 };
  if (ok) { m.ema = m.ok ? m.ema * 0.6 + ms * 0.4 : ms; m.ok++; }
  modelScore.set(k, m);
}
async function attempt(cand, payload) {
  const { c, model } = cand;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  const t0 = Date.now();
  try {
    const headers = { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" };
    if (c.key) headers.Authorization = "Bearer " + c.key;
    const r = await fetch(c.base + "/chat/completions", {
      method: "POST", headers, signal: ctrl.signal,
      body: JSON.stringify({ ...payload, model, stream: true }),
    });
    if (!r.ok || !r.body) { record(c.id, model, Date.now() - t0, false, r.status); try { await r.body?.cancel(); } catch {} throw new Error("up " + r.status); }
    const reader = r.body.getReader();
    // read until first meaningful chunk (skip SSE pings/comments), buffering what we read
    const chunks = []; let seen = "";
    const dec = new TextDecoder();
    for (let i = 0; i < 8; i++) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.length) continue;
      chunks.push(value);
      seen += dec.decode(value, { stream: true });
      if (seen.includes("data:") || seen.trimStart().startsWith("{")) break;
      if (seen.length > 4096) break;
    }
    if (!chunks.length || (!seen.includes("data:") && !seen.trimStart().startsWith("{"))) {
      record(c.id, model, Date.now() - t0, false, 0); try { await reader.cancel(); } catch {} throw new Error("bad stream");
    }
    if (seen.trimStart().startsWith("{") && /"error"\s*:/.test(seen.slice(0, 500)) && !seen.includes("choices")) {
      record(c.id, model, Date.now() - t0, false, 0); try { await reader.cancel(); } catch {} throw new Error("up error body");
    }
    clearTimeout(timer);
    const first = chunks.length === 1 ? chunks[0] : (() => { const b = new Uint8Array(chunks.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of chunks) { b.set(x, o); o += x.length; } return b; })();
    return { cand, reader, first, ms: Date.now() - t0, ctrl };
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}
async function raceBatch(batch, payload) {
  const tries = batch.map(cand => attempt(cand, payload).then(v => ({ ok: true, v }), e => ({ ok: false, e, cand })));
  const pending = new Set(tries);
  while (pending.size) {
    const res = await Promise.race([...pending].map(p => p.then(r => ({ p, r }))));
    pending.delete(res.p);
    if (res.r.ok) {
      for (const p of pending) p.then(r => { if (r.ok) { try { r.v.ctrl.abort(); r.v.reader?.cancel(); } catch {} } });
      return res.r.v;
    }
  }
  return null;
}
function err(status, msg) {
  return new Response(JSON.stringify({ error: { message: msg, type: "api_error", code: status } }),
    { status, headers: { "Content-Type": "application/json" } });
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === "/health") return Response.json({ ok: true, model: MODEL });
    const auth = req.headers.get("authorization") || "";
    if (!env.API_KEY || auth !== "Bearer " + env.API_KEY) return err(401, "API Key 不正确");
    if (url.pathname === "/v1/models" && req.method === "GET")
      return Response.json({ object: "list", data: [{ id: MODEL, object: "model", created: 1735689600, owned_by: "nihao" }] });
    if (url.pathname !== "/v1/chat/completions" || req.method !== "POST") return err(404, "接口不存在");
    const ip = req.headers.get("cf-connecting-ip") || "x";
    const now = Date.now();
    const hits = (ipHits.get(ip) || []).filter(t => now - t < 60000);
    if (hits.length >= 60) return err(429, "请求太频繁了，请稍后再试");
    hits.push(now); ipHits.set(ip, hits);
    const text = await req.text();
    if (text.length > 12 * 1024 * 1024) return err(413, "请求太大了：图片或内容超过上限，请压缩图片（建议 4MB 以内）或缩短对话后重试");
    let body; try { body = JSON.parse(text); } catch { return err(400, "请求格式不正确"); }
    if (!Array.isArray(body.messages) || !body.messages.length) return err(400, "缺少 messages");
    const stream = !!body.stream;
    await refreshModels();
    // main attempt with trimmed history; on total failure retry once with a much smaller context
    const rounds = [
      buildPayload(body, 24000, 4096),
      buildPayload(body, 8000, 1024),
    ];
    let win = null;
    for (let round = 0; round < rounds.length && !win; round++) {
      const { payload, hasImage } = rounds[round];
      if (!payload.messages.length) continue;
      const batches = candidates(hasImage);
      const useBatches = round === 0 ? batches : [batches.flat().slice(0, 6)];
      for (const batch of useBatches) {
        if (!batch.length) continue;
        win = await raceBatch(batch, payload);
        if (win) break;
      }
    }
    if (!win) return err(502, "服务器繁忙，当前使用人数过多，请稍后再试");
    record(win.cand.c.id, win.cand.model, win.ms, true, 200);
    if (!stream) {
      const dec2 = new TextDecoder(); let all = dec2.decode(win.first);
      try { while (true) { const { done, value } = await win.reader.read(); if (done) break; all += dec2.decode(value, { stream: true }); } } catch {}
      let content = "", reasoning = "", finish = "stop";
      if (all.trimStart().startsWith("{") && !all.includes("data:")) {
        try { const d = JSON.parse(all); d.model = MODEL; delete d.provider; delete d.x_horde; return Response.json(d); } catch {}
      }
      for (const line of all.split("\n")) {
        const t = line.trim(); if (!t.startsWith("data:")) continue;
        const j = t.slice(5).trim(); if (j === "[DONE]") continue;
        try { const d = JSON.parse(j); const ch = d.choices && d.choices[0]; if (!ch) continue;
          if (ch.delta) { content += ch.delta.content || ""; reasoning += ch.delta.reasoning || ch.delta.reasoning_content || ""; }
          if (ch.message) content += ch.message.content || "";
          if (ch.finish_reason) finish = ch.finish_reason;
        } catch {}
      }
      if (!content.trim() && reasoning.trim()) content = reasoning;
      if (!content.trim()) return err(502, "服务器繁忙，当前使用人数过多，请稍后再试");
      return Response.json({ id: "chatcmpl-auto", object: "chat.completion", created: Math.floor(Date.now()/1000), model: MODEL,
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finish }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } });
    }
    const dec = new TextDecoder(), enc = new TextEncoder();
    let buf = "";
    const ts = new TransformStream({
      transform(chunk, ctl) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop();
        for (const line of lines) ctl.enqueue(enc.encode(line.replace(/"model"\s*:\s*"[^"]*"/g, `"model":"${MODEL}"`).replace(/"provider"\s*:\s*"[^"]*",?/g, "") + "\n"));
      },
      flush(ctl) { if (buf) ctl.enqueue(enc.encode(buf.replace(/"model"\s*:\s*"[^"]*"/g, `"model":"${MODEL}"`))); },
    });
    const src = new ReadableStream({
      async start(ctl) {
        ctl.enqueue(win.first);
        try { while (true) { const { done, value } = await win.reader.read(); if (done) break; ctl.enqueue(value); } } catch {}
        ctl.close();
      },
      cancel() { try { win.reader.cancel(); } catch {} },
    });
    return new Response(src.pipeThrough(ts), { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
  },
};
