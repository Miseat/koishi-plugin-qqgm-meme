/**
 * 生成 data/memes/catalog.md。
 *
 * 用法（在 Koishi 容器内）：
 *   MEME_ROOT=/koishi/data/memes KOISHI_YML=/koishi/koishi.yml \
 *   node /tmp/build-catalog.mjs
 *
 * 默认调用主插件的 DeepSeek 配置，把现有 memes.json 的 caption 压成
 * 「2 个标签 + 1 句抽象含义」；--no-llm 时用 caption 截断做兜底。
 *
 * 已存在的 catalog 会保留编号，只给新增图片分配新号。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseCatalog } = require('../lib/catalog.js');

const ROOT = process.env.MEME_ROOT || 'data/memes';
const YML = process.env.KOISHI_YML || '/koishi/koishi.yml';
const OUT = process.env.OUT || path.join(ROOT, 'catalog.md');
const NO_LLM = process.argv.includes('--no-llm');

const TAG_CN = {
  happy: '开心', like: '喜欢', color: '花痴', meow: '猫', daily: '日常',
  sleep: '睡觉', morning: '早安', work: '摸鱼', cpu: '累', sad: '难过',
  sigh: '无语', confused: '困惑', surprised: '震惊', see: '看戏',
  fool: '拒绝', givemoney: '打钱', baka: '嫌弃', angry: '生气', shy: '害羞',
};

function log(...args) {
  console.log(`[catalog]`, ...args);
}

function readMainConfig() {
  const cfg = { apiKey: '', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' };
  try {
    const text = fs.readFileSync(YML, 'utf8');
    const pick = (key) => {
      const m = new RegExp(`^\\s*${key}:\\s*(.+)$`, 'm').exec(text);
      if (!m) return '';
      return m[1].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '');
    };
    cfg.apiKey = pick('aiApiKey');
    cfg.baseUrl = pick('aiBaseUrl') || cfg.baseUrl;
    cfg.model = pick('aiModel') || cfg.model;
  } catch (error) {
    log(`读取 ${YML} 失败：${String(error)}`);
  }
  return cfg;
}

function readItems() {
  const dirs = [];
  if (fs.existsSync(path.join(ROOT, 'memes.json'))) dirs.push(ROOT);
  else if (fs.existsSync(ROOT)) {
    for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(path.join(ROOT, entry.name));
    }
  }

  const items = [];
  const seen = new Set();
  for (const dir of dirs) {
    const file = path.join(dir, 'memes.json');
    if (!fs.existsSync(file)) continue;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const packId = String(data.id || path.basename(dir));
    const packName = String(data.name || packId);
    for (const meme of data.memes || []) {
      if (!meme || !meme.path) continue;
      const rel = String(meme.path).replace(/\\/g, '/');
      if (!fs.existsSync(path.join(dir, rel))) continue;
      const key = `${packId}/${rel}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        pack: packId,
        packName,
        path: rel,
        file: key,
        tag: String(meme.tag || '').trim(),
        caption: String(meme.caption || '').trim(),
        keywords: String(meme.keywords || '').trim(),
        hash: String(meme.file_hash || ''),
      });
    }
  }
  items.sort((a, b) => a.file.localeCompare(b.file, 'en'));
  return items;
}

function fallbackEntry(item) {
  const tag = TAG_CN[item.tag] || item.tag || '日常';
  const keyword = String(item.keywords || '').split(/[\s,，]+/).find(Boolean) || tag;
  const tags = [tag, keyword === tag ? '表情' : keyword].slice(0, 2);
  while (tags.length < 2) tags.push('日常');
  const gist = (item.caption || item.keywords || '群聊常用表情').replace(/\s+/g, ' ').slice(0, 30);
  const four = /四格|多格|漫画/.test(item.caption) ? 'four-panel' : 'single';
  return { path: item.file, tags, gist, kind: four };
}

function cleanEntry(raw, item) {
  const entry = fallbackEntry(item);
  if (!raw || typeof raw !== 'object') return entry;
  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  if (tags.length >= 1) entry.tags = tags.slice(0, 2);
  while (entry.tags.length < 2) entry.tags.push('日常');
  const gist = String(raw.gist || '').replace(/\s+/g, ' ').trim();
  if (gist) entry.gist = gist.slice(0, 30);
  entry.kind = ['single', 'four-panel'].includes(String(raw.kind || '')) ? String(raw.kind) : entry.kind;
  return entry;
}

function parseJsonArray(text) {
  const cleaned = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('没有 JSON 数组');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callLLM(items, cfg) {
  const payload = items.map((item, index) => ({
    index,
    path: item.file,
    tag: item.tag,
    caption: item.caption,
    keywords: item.keywords,
    pack: item.packName,
  }));
  const system = [
    '你是 QQ 群表情包目录编辑。为每条表情生成目录信息：',
    '- tags：恰好两个中文短标签（2~6 字），描述使用场景/情绪/梗，避免只写“开心/生气”这种泛词；',
    '- gist：一句不超过 30 字的抽象含义，说明“什么时候用、表达什么态度”，不要复述画面细节；',
    '- kind：caption 明确是多格/四格漫画时写 four-panel，否则 single。',
    '只输出 JSON 数组，元素字段：path、tags、gist、kind。不要 Markdown，不要解释。',
  ].join('\n');
  const res = await fetch(`${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.2,
      max_tokens: 2000,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(payload) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '';
  return parseJsonArray(content);
}

function loadExisting() {
  if (!fs.existsSync(OUT)) return { entries: [], next: 1 };
  try {
    const { entries } = parseCatalog(fs.readFileSync(OUT, 'utf8'));
    const max = entries.reduce((m, item) => {
      const n = Number(String(item.id).replace(/\D/g, ''));
      return Number.isFinite(n) ? Math.max(m, n) : m;
    }, 0);
    return { entries, next: max + 1 };
  } catch {
    return { entries: [], next: 1 };
  }
}

function render(items, entriesByFile) {
  const lines = [
    '# Meme Catalog v1',
    `# generated: ${new Date().toISOString()}`,
    `# 共 ${items.length} 条；每条 tags=2、gist<=30 字`,
    '',
  ];
  for (const item of items) {
    const entry = entriesByFile.get(item.file) || fallbackEntry(item);
    lines.push(`## ${entry.id}`);
    lines.push(`file: ${item.file}`);
    lines.push(`tags: ${entry.tags.join(', ')}`);
    lines.push(`gist: ${entry.gist}`);
    lines.push(`kind: ${entry.kind}`);
    if (entry.kind === 'four-panel') lines.push('panels: 4');
    if (item.tag) lines.push(`emotion: ${item.tag}`);
    if (item.hash) lines.push(`hash: ${item.hash}`);
    lines.push('');
  }
  return lines.join('\n');
}

async function main() {
  const items = readItems();
  if (!items.length) throw new Error(`没有在 ${ROOT} 找到表情`);
  log(`图片 ${items.length} 张`);

  const existing = loadExisting();
  const byFile = new Map(existing.entries.map((entry) => [entry.file, entry]));
  let next = existing.next;
  for (const item of items) {
    if (byFile.has(item.file)) continue;
    byFile.set(item.file, { id: `M${String(next).padStart(4, '0')}`, ...fallbackEntry(item) });
    next += 1;
  }

  if (!NO_LLM) {
    const cfg = readMainConfig();
    if (!cfg.apiKey) {
      log('没有读到 aiApiKey，退回 caption 兜底');
    } else {
      log(`使用模型 ${cfg.model} 生成标签/gist`);
      const batchSize = 8;
      for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        let raw = null;
        for (let attempt = 0; attempt < 2 && !raw; attempt += 1) {
          try {
            raw = await callLLM(batch, cfg);
          } catch (error) {
            log(`批次 ${i / batchSize + 1} 失败（第 ${attempt + 1} 次）：${String(error)}`);
          }
        }
        if (!raw) {
          log(`批次 ${i / batchSize + 1} 使用兜底`);
          continue;
        }
        const byPath = new Map(raw.map((item) => [String(item.path || ''), item]));
        for (const item of batch) {
          const entry = byFile.get(item.file);
          const generated = cleanEntry(byPath.get(item.file), item);
          entry.tags = generated.tags;
          entry.gist = generated.gist;
          entry.kind = generated.kind;
        }
        log(`批次 ${i / batchSize + 1}/${Math.ceil(items.length / batchSize)} 完成`);
      }
    }
  }

  // 排序后按 file 稳定输出
  const output = items.map((item) => {
    const entry = byFile.get(item.file);
    return { ...entry, id: entry.id, file: item.file };
  });
  const entriesByFile = new Map(output.map((entry) => [entry.file, entry]));
  fs.writeFileSync(OUT, `${render(items, entriesByFile)}\n`, 'utf8');
  log(`已写入 ${OUT}`);
}

main().catch((error) => {
  console.error(`[catalog] 失败：${String(error)}`);
  process.exit(1);
});
