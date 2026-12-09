// Satu-satunya tempat yang tahu soal provider LLM. Ganti provider cukup di file ini.
const Groq = require('groq-sdk');
const env = require('../../config/env');

let client = null;

// Model "reasoning" (mis. openai/gpt-oss-120b) berpikir dulu sebelum menjawab,
// dan token berpikirnya ikut dihitung dalam batas token.
const isReasoningModel = () => /gpt-oss|qwen3/i.test(env.groqModel);

function isEnabled() {
  return Boolean(env.groqApiKey);
}

function getClient() {
  if (!isEnabled()) {
    const err = new Error('Fitur AI belum aktif: GROQ_API_KEY belum diset.');
    err.status = 503;
    err.expose = true;
    throw err;
  }
  if (!client) client = new Groq({ apiKey: env.groqApiKey, timeout: 60_000, maxRetries: 1 });
  return client;
}

async function chat({ max_tokens = 800, ...params }) {
  const extra = {};
  if (isReasoningModel()) {
    extra.reasoning_effort = 'low'; // cukup untuk tugas ini, lebih cepat & hemat token
    extra.include_reasoning = false; // proses berpikir tidak perlu dikirim balik
  }
  return getClient().chat.completions.create({
    model: env.groqModel,
    temperature: 0.3,
    ...extra,
    ...params,
    // Batas dilonggarkan untuk model reasoning supaya jawabannya tidak terpotong.
    max_completion_tokens: isReasoningModel() ? max_tokens * 4 : max_tokens,
  });
}

// Minta output JSON, lalu parse. Kalau model menyelipkan teks lain, ambil blok {...} pertama.
async function chatJson(messages, maxTokens = 800) {
  const res = await chat({ messages, response_format: { type: 'json_object' }, max_tokens: maxTokens });
  const raw = res.choices[0]?.message?.content || '';
  try {
    return JSON.parse(raw);
  } catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Respons AI bukan JSON yang valid.');
  }
}

module.exports = { isEnabled, chat, chatJson, model: () => env.groqModel };
