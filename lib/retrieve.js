/**
 * 表情包检索：标签粗筛 + gist 精排。
 *
 * 旧逻辑只看 tag，导致“无语”永远抽同几张、四格漫画的含义也表达不出来。
 * 这里把 tags（2 个）和 gist（一句抽象含义）一起打分：
 *   - 编号精确命中：直接返回
 *   - 标签命中：2.2~3 分
 *   - gist / 旧 caption / keywords 的 token 重合：最高 3 分
 *   - 最近发过：扣 2 分，让图轮换
 */
const { normalize, tokenize, memeKey } = require('./match');

function scoreEntry(entry, query, recentSet) {
  const q = normalize(query);
  if (!q) return 0;
  if (entry.id && q.toUpperCase() === entry.id) return 100;

  let score = 0;
  for (const tag of entry.tags || []) {
    const t = normalize(tag);
    if (!t) continue;
    if (q === t) score += 3;
    else if (q.includes(t)) score += 2.2;
    else if (t.includes(q) && q.length >= 2) score += 1.2;
  }

  const queryTokens = tokenize(q);
  if (queryTokens.length) {
    const doc = normalize([
      entry.gist,
      entry.meme && entry.meme.caption,
      entry.meme && entry.meme.keywords,
    ].filter(Boolean).join(' '));
    const docTokens = new Set(tokenize(doc));
    let hit = 0;
    for (const token of queryTokens) {
      if (docTokens.has(token)) hit += 1;
    }
    score += (3 * hit) / queryTokens.length;
  }

  if (entry.emotion && q.includes(normalize(entry.emotion))) score += 0.8;
  if (recentSet.has(memeKey(entry.meme))) score -= 2;
  return score;
}

/** 返回按分数降序的候选；entries 为空时返回 []。 */
function retrieve(pack, query, options = {}) {
  const entries = Array.isArray(pack && pack.catalogEntries) ? pack.catalogEntries : [];
  const limit = Math.max(1, Number(options.limit) || 3);
  const recentSet = new Set(Array.isArray(options.recent) ? options.recent : []);
  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry, query, recentSet) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function pickById(pack, id) {
  const key = String(id || '').trim().toUpperCase();
  if (!pack || !pack.byId || !key) return null;
  return pack.byId.get(key) || null;
}

/** 描述兜底：分数达到阈值才认，避免“随便发一张”。 */
function pickBest(pack, query, options = {}) {
  const minScore = Number.isFinite(Number(options.minScore)) ? Number(options.minScore) : 1.2;
  const list = retrieve(pack, query, { limit: 1, recent: options.recent });
  if (!list.length || list[0].score < minScore) return null;
  return list[0].entry;
}

module.exports = {
  scoreEntry,
  retrieve,
  pickById,
  pickBest,
};
