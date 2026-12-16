/* 翻译核心：三种引擎 + 缓存 + 失败降级（从浏览器版 background.js 移植）
 *   mymemory  免密钥，国内可直连（默认）
 *   deepseek  需 API Key，长句质量最好
 *   google    非官方端点，国内多数网络不通，仅作备用
 */
const store = require('./store');

const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/single';
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
const TIMEOUT_MS = 12000;

const LANG_NAMES = {
  'zh-CN': '简体中文', 'zh-TW': '繁体中文', 'en': '英语',
  'ja': '日语', 'ko': '韩语', 'fr': '法语', 'de': '德语', 'ru': '俄语'
};

async function fetchWithTimeout(url, options) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, Object.assign({ signal: ctrl.signal }, options || {}));
  } finally {
    clearTimeout(timer);
  }
}

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function decodeEntities(s) {
  if (!s) return '';
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function detectLang(text) {
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const visible = text.replace(/\s/g, '').length || 1;
  if (cjk / visible > 0.25) return 'zh-CN';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  return 'en';
}

/* ---------------- 引擎 1：MyMemory（免密钥，单次上限约 500 字符，按句子切块） ---------------- */
function chunkText(text, size) {
  if (text.length <= size) return [text];
  const parts = text.match(/[^.!?。！？\n]+[.!?。！？\n]?/g) || [text];
  const out = [];
  let buf = '';
  for (const p of parts) {
    if ((buf + p).length > size && buf) { out.push(buf); buf = ''; }
    buf += p;
  }
  if (buf) out.push(buf);
  return out;
}

async function translateMyMemory(text, target, email) {
  const source = detectLang(text);
  // 原文已经是目标语言时，反向翻成英文，避免"中文译中文"
  const pairTarget = (source === target) ? 'en' : target;
  const langpair = `${source}|${pairTarget}`;

  const chunks = chunkText(text, 480);
  const results = [];

  for (const chunk of chunks) {
    const params = new URLSearchParams({ q: chunk, langpair });
    if (email) params.set('de', email);

    const resp = await fetchWithTimeout(`${MYMEMORY_URL}?${params}`, {
      headers: { 'Accept': 'application/json' }
    });
    if (!resp.ok) throw new Error(`MyMemory HTTP ${resp.status}`);

    const data = await resp.json();
    const status = data && data.responseStatus;
    const out = data && data.responseData && data.responseData.translatedText;

    if (String(status) !== '200' || !out) {
      const detail = (data && data.responseDetails) || '无返回内容';
      throw new Error(`MyMemory：${detail}（免费额度可能已用完，换 DeepSeek 更稳）`);
    }
    if (/MYMEMORY WARNING/i.test(out)) {
      throw new Error('MyMemory：超出免费额度，请明天再试或改用 DeepSeek');
    }
    results.push(decodeEntities(out));
  }

  return results.join('');
}

/* ---------------- 引擎 2：DeepSeek ---------------- */
async function translateDeepSeek(text, target, key, model) {
  if (!key) throw new Error('未配置 DeepSeek API Key，请在设置中填写');

  const langName = LANG_NAMES[target] || target;

  const resp = await fetchWithTimeout(DEEPSEEK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`
    },
    body: JSON.stringify({
      model: model || 'deepseek-chat',
      temperature: 0.2,
      messages: [
        {
          role: 'system',
          content: `你是翻译引擎。把用户输入翻译成${langName}。` +
                   '只输出译文本身，不要解释、不要加引号、不要保留原文。' +
                   '如果原文已经是该语言，原样返回。保留原文的换行和段落结构。'
        },
        { role: 'user', content: text }
      ]
    })
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`DeepSeek HTTP ${resp.status} ${body.slice(0, 120)}`);
  }

  const data = await resp.json();
  const out = data && data.choices && data.choices[0] &&
              data.choices[0].message && data.choices[0].message.content;
  if (!out) throw new Error('DeepSeek 返回为空');
  return out.trim();
}

/* ---------------- 引擎 3：Google 非官方端点 ---------------- */
async function translateGoogle(text, target) {
  const params = new URLSearchParams({
    client: 'gtx', sl: 'auto', tl: target, dt: 't', dj: '1', q: text
  });

  const resp = await fetchWithTimeout(`${GOOGLE_URL}?${params}`, {
    headers: { 'Accept': 'application/json' }
  });
  if (!resp.ok) throw new Error(`Google HTTP ${resp.status}（可能被限流）`);

  const data = await resp.json();
  if (data && Array.isArray(data.sentences)) {
    return data.sentences.map(s => s.trans || '').join('');
  }
  if (Array.isArray(data) && Array.isArray(data[0])) {
    return data[0].map(seg => (seg && seg[0]) || '').join('');
  }
  throw new Error('Google 返回格式无法解析');
}

/* ---------------- 调度 + 降级 ---------------- */
const ENGINES = {
  mymemory: (text, s) => translateMyMemory(text, s.target, s.mymemoryEmail),
  deepseek: (text, s) => translateDeepSeek(text, s.target, s.deepseekKey, s.deepseekModel),
  google:   (text, s) => translateGoogle(text, s.target)
};

const PROVIDER_LABEL = {
  mymemory: 'MyMemory',
  deepseek: 'DeepSeek',
  google: 'Google'
};

async function runEngine(name, text, s) {
  const fn = ENGINES[name];
  if (!fn) throw new Error('未知引擎：' + name);
  return fn(text, s);
}

async function translate(text) {
  const s = store.getSettings();
  if (!s.enabled) return { ok: false, error: '翻译已暂停，可在托盘菜单恢复' };

  const clean = String(text || '').trim();
  if (!clean) return { ok: false, error: '没有选中文字' };

  const key = `${s.provider}|${s.target}|${hash(clean)}`;
  const cached = store.cacheGet(key);
  if (cached) {
    return { ok: true, text: cached, provider: PROVIDER_LABEL[s.provider] || s.provider, cached: true };
  }

  // 首选引擎，失败后按 mymemory → deepseek → google 顺序兜底（跳过没配 key 的 deepseek）
  const order = [s.provider, 'mymemory', 'deepseek', 'google']
    .filter((v, i, a) => a.indexOf(v) === i)
    .filter(p => p !== 'deepseek' || !!s.deepseekKey);

  const errors = [];
  for (const p of order) {
    try {
      const out = await runEngine(p, clean, s);
      if (!out || !out.trim()) throw new Error('返回空译文');
      store.cacheSet(key, out);
      return {
        ok: true,
        text: out,
        provider: PROVIDER_LABEL[p] + (p !== s.provider ? '（降级）' : ''),
        cached: false
      };
    } catch (e) {
      errors.push(`${PROVIDER_LABEL[p]}: ${e.message}`);
    }
  }

  return { ok: false, error: errors.join(' / ') || '全部引擎失败' };
}

module.exports = { translate };
