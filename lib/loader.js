const fs = require('node:fs');
const path = require('node:path');
const { loadCatalog, normalizeFile } = require('./catalog');

/** 读取单个表情包目录（memes.json + 图片），跳过缺失/坏条目。 */
function readPack(dir) {
  const file = path.join(dir, 'memes.json');
  if (!fs.existsSync(file)) return null;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const memes = [];
  for (const item of data.memes || []) {
    if (!item || !item.path || !item.caption) continue;
    const rel = String(item.path).replace(/\\/g, '/');
    const abs = path.join(dir, rel);
    if (!fs.existsSync(abs)) continue;
    memes.push({
      path: rel,
      abs,
      pack: String(data.id || path.basename(dir)),
      packName: String(data.name || data.id || path.basename(dir)),
      hash: String(item.file_hash || ''),
      tag: String(item.tag || '').trim(),
      caption: String(item.caption).trim(),
      keywords: String(item.keywords || '').trim(),
    });
  }
  return {
    id: String(data.id || path.basename(dir)),
    name: String(data.name || data.id || path.basename(dir)),
    memes,
  };
}

/**
 * 加载一个根目录下的所有表情包：
 * - root/memes.json 存在 → 当成单个图库（向后兼容）
 * - 否则扫描 root 的子目录，每个含 memes.json 的子目录是一个图库
 * 按 file_hash（没有则按绝对路径）去重。
 */
function loadPacks(rootDir) {
  const dirs = [];
  if (fs.existsSync(path.join(rootDir, 'memes.json'))) {
    dirs.push(rootDir);
  } else if (fs.existsSync(rootDir)) {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(path.join(rootDir, entry.name));
    }
  }

  const packs = [];
  const memes = [];
  const seen = new Set();
  for (const dir of dirs) {
    let pack;
    try {
      pack = readPack(dir);
    } catch {
      continue;
    }
    if (!pack || !pack.memes.length) continue;
    let added = 0;
    for (const meme of pack.memes) {
      const key = meme.hash || meme.abs;
      if (seen.has(key)) continue;
      seen.add(key);
      memes.push(meme);
      added += 1;
    }
    if (added) packs.push({ id: pack.id, name: pack.name, count: added });
  }

  const tags = new Map();
  for (const meme of memes) {
    if (!meme.tag) continue;
    if (!tags.has(meme.tag)) tags.set(meme.tag, []);
    tags.get(meme.tag).push(meme);
  }

  // catalog.md：编号 → 图片 + 2 标签 + 抽象短句；没有就保持旧标签模式
  const catalog = loadCatalog(rootDir);
  const warnings = [...catalog.warnings];
  const byFile = new Map();
  for (const entry of catalog.entries) {
    const key = normalizeFile(entry.file);
    if (!key) continue;
    if (byFile.has(key)) {
      warnings.push(`catalog 文件重复：${key}`);
      continue;
    }
    byFile.set(key, entry);
  }

  const memesByKey = new Map();
  for (const meme of memes) {
    memesByKey.set(normalizeFile(`${meme.pack}/${meme.path}`), meme);
  }

  const byId = new Map();
  const catalogEntries = [];
  for (const [key, entry] of byFile) {
    const meme = memesByKey.get(key);
    if (!meme) {
      warnings.push(`catalog 条目没有对应图片：${key}`);
      continue;
    }
    meme.id = entry.id;
    meme.tags = entry.tags;
    meme.gist = entry.gist;
    meme.kind = entry.kind;
    meme.panels = entry.panels;
    const item = { ...entry, meme };
    byId.set(entry.id, item);
    catalogEntries.push(item);
  }

  const missing = memes.filter((meme) => !meme.id).length;
  if (catalog.file && missing) warnings.push(`有 ${missing} 张图片没有 catalog 条目`);

  return {
    packs,
    memes,
    tags,
    byId,
    catalogEntries,
    catalog: {
      file: catalog.file,
      count: catalogEntries.length,
      warnings,
    },
  };
}

module.exports = { loadPacks, readPack };
