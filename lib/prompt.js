const { retrieve } = require('./retrieve');

/** 从当前消息里拿一段可检索的文本（去掉 @、CQ 码、HTML） */
function sessionText(session) {
  return String(session && session.content || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[CQ:[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MODE_TEXT = {
  hybrid: [
    '【选择方式：复合】',
    '优先从下面的【表情候选】里选编号，写 [表情: M0042]。',
    '没有合适候选时，也可以写 [表情: 标签1,标签2 | 一句短句]，系统会自行检索。',
  ],
  candidates: [
    '【选择方式：候选】',
    '只从下面的【表情候选】里选，写 [表情: M0042]；没有候选就不要写表情标记。',
    '不要编造编号；一次最多一个。',
  ],
  description: [
    '【选择方式：描述】',
    '不提供候选；想发时写 [表情: 标签1,标签2 | 一句短句]，系统会按语义检索。',
  ],
};

/**
 * 生成提示词段。
 *
 * candidates / hybrid 会按当前消息检索 Top K，只把这几条给模型看；
 * description 不提供候选，靠模型自己写标签 + 短句。
 */
function buildPrompt(pack, config = {}, hookCtx = {}) {
  const mode = MODE_TEXT[config.selectionMode] ? config.selectionMode : 'hybrid';
  const lines = [
    '【表情包能力】',
    '每条回复都先判断一次：气氛合适就主动发，不用等对方开口。',
    '用户明确要表情包时，必须发，并在最后单独一行写表情标记。',
    '一次最多一张；对方说正事、求助、难过时别发；发图时正文短一点，别复述图。',
    ...MODE_TEXT[mode],
  ];

  if (mode !== 'description' && pack.byId && pack.byId.size) {
    const limit = Math.max(1, Math.min(5, Number(config.candidateCount) || 3));
    const text = String(hookCtx.current && hookCtx.current.text || sessionText(hookCtx.session));
    const candidates = retrieve(pack, text, { limit });
    if (candidates.length) {
      lines.push('', '【表情候选】（最多选一个；没有合适的就不要发）');
      for (const item of candidates) {
        const entry = item.entry;
        lines.push(`${entry.id} ${(entry.tags || []).join('/')}：${entry.gist}`);
      }
    }
  }

  return lines.join('\n');
}

module.exports = { buildPrompt, sessionText };
