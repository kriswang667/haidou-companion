// 海斗助手 · 出装引擎（纯函数，无依赖）
// 按「英雄收益画像 × 装备收益画像」打分，给出：出门装 / 鞋子 / 核心三件 / 情境装 / 下一件。
// 敌方阵容来自对局内接口识别到的敌方英雄（可为空：此时只给通用建议）。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HDItemEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const clamp01 = (n) => Math.max(0, Math.min(1, n));

  const BENEFIT = {
    ad: '攻击力', ap: '法强', as: '攻速', crit: '暴击', skill: '技能急速', tank: '双抗血量',
    bruiser: '能打能扛', enchanter: '治疗护盾', engage: '开团', mana: '法力', mobility: '移速',
    sustain: '续航', execute: '穿透收割', hpstack: '叠血',
  };

  // 升级/进阶形态装备的 id → 视为已拥有其基础成装
  const OWNED_ALIAS = {
    3040: [3003], 3042: [3004], 3121: [3119],
  };

  // 每件装备对英雄画像的加权收益（单项 0~1 的偏好度）
  const BOOT_PREF = {
    3006: { as: 1.05, crit: 0.35, ad: 0.2, bruiser: 0.15 },
    3008: { enchanter: 1.05, sustain: 0.35, skill: 0.2, ap: 0.1 },
    3009: { mobility: 1.0, tank: 0.25, engage: 0.15 },
    3020: { ap: 1.0, skill: 0.4, execute: 0.2 },
    3047: { tank: 0.45, bruiser: 0.25 },
    3111: { tank: 0.4, enchanter: 0.2, bruiser: 0.15 },
    3117: { engage: 0.55, mobility: 0.35, enchanter: 0.25 },
    3158: { skill: 1.0, ap: 0.25, enchanter: 0.3, tank: 0.15 },
  };

  const BOOT_REASON = {
    3006: '攻速 / 暴击流派', 3008: '治疗护盾流', 3009: '移速支援、抗减速',
    3020: '法穿配合法系输出', 3047: '对面物伤多，补护甲', 3111: '对面控制 / 法伤多',
    3117: '游走支援', 3158: '减冷却，技能转得快',
  };

  const STARTER_REASON = {
    2051: '坦克 / 前排开局，抗伤更稳', 3112: '法系开局，补法强',
    3177: '物理开局，补攻击力', 3184: '战士开局，带一点续航',
  };

  const SITUATION = {
    antiheal: { label: '重伤', reason: '对面回复多，压治疗' },
    antitank: { label: '打坦', reason: '对面前排肉，补百分比 / 穿透' },
    vsAD: { label: '护甲', reason: '对面物伤多，补护甲' },
    vsAP: { label: '魔抗', reason: '对面法伤多，补魔抗' },
    protect: { label: '保命', reason: '对面控制 / 爆发多，补保命' },
  };

  // 英雄收益画像与装备收益画像的余弦相似度（0~1）：装备补齐的方向越多、越贴合核心收益越高
  // extra.itemRank: Map<装备名, 站方推荐位次(0 起)>；该英雄站方推荐的核心装额外加权
  function scoreItem(champ, item, extra) {
    const t = champ.traits || {};
    const p = item.profile || {};
    let dot = 0, n1 = 0, n2 = 0;
    const keys = {};
    for (const k in t) keys[k] = 1;
    for (const k in p) keys[k] = 1;
    for (const k in keys) {
      const a = t[k] || 0, b = p[k] || 0;
      dot += a * b; n1 += a * a; n2 += b * b;
    }
    let s = n1 > 0 && n2 > 0 ? clamp01(dot / Math.sqrt(n1 * n2)) : 0;
    // 暴击是专精流派：不太吃暴击的英雄，不优先推荐暴击装（避免刺客/战士被暴击弓类顶上位）
    const ic = p.crit || 0, cc = t.crit || 0;
    if (ic >= 0.45 && cc < 0.45) s *= 0.6 + 0.55 * cc;
    if (extra && extra.itemRank && extra.itemRank.has(item.name)) {
      const r = extra.itemRank.get(item.name);
      s = clamp01(s + 0.10 * Math.max(0.22, 1 - r * 0.11));
    }
    return s;
  }

  function itemReasons(champ, item) {
    const t = champ.traits || {}, p = item.profile || {};
    const arr = Object.keys(p).map((k) => ({ k, v: p[k] * (t[k] || 0) }))
      .filter((x) => x.v > 0.04).sort((a, b) => b.v - a.v);
    if (!arr.length) return ['通用补强'];
    return arr.slice(0, 2).map((x) => '补' + (BENEFIT[x.k] || x.k));
  }

  function bootScore(boot, champ, enemy, heroBoots) {
    const t = champ.traits || {};
    const pref = BOOT_PREF[boot.id] || {};
    let s = 0, wsum = 0;
    for (const k in pref) { s += pref[k] * (t[k] || 0); wsum += pref[k]; }
    s = wsum ? s / wsum : 0;
    const e = enemy || { ad: 0.45, ap: 0.45, cc: 0.4 };
    if (boot.id === 3047) s += 0.42 * (e.ad - 0.3);
    if (boot.id === 3111) s += 0.2 * (e.ap - 0.3) + 0.36 * (e.cc - 0.3);
    if (boot.id === 3009) s += 0.12 * Math.max(0, e.cc - 0.35);
    if (boot.id === 3117) s -= 0.1;
    if (boot.id === 3006 || boot.id === 3020) s -= 0.16 * Math.max(0, e.cc - 0.45);
    if (heroBoots && heroBoots.has(boot.name)) s += 0.3; // 该英雄站方常用鞋
    return s;
  }

  // 敌方阵容画像：物理 / 法术 / 前排 / 回复 / 控制（0~1，越高越偏向该类型）
  function analyzeEnemies(enemyChamps) {
    if (!enemyChamps || !enemyChamps.length) return null;
    let ad = 0, ap = 0, tank = 0, heal = 0, cc = 0;
    for (const c of enemyChamps) {
      const t = (c && c.traits) || {};
      ad += clamp01((t.ad || 0) * 0.7 + (t.as || 0) * 0.25 + (t.ranged || 0) * 0.08);
      ap += (t.ap || 0);
      tank += clamp01((t.tank || 0) * 0.7 + (t.bruiser || 0) * 0.35 + (t.hpstack || 0) * 0.2);
      heal += clamp01((t.sustain || 0) * 0.45 + (t.enchanter || 0) * 0.75);
      cc += clamp01((t.immobilize || 0) * 0.5 + (t.engage || 0) * 0.5);
    }
    const n = enemyChamps.length;
    const e = { n, ad: ad / n, ap: ap / n, tank: tank / n, heal: heal / n, cc: cc / n };
    e.adHeavy = e.ad >= 0.52;
    e.apHeavy = e.ap >= 0.46;
    e.tankHeavy = e.tank >= 0.38;
    e.healHeavy = e.heal >= 0.36;
    e.ccHeavy = e.cc >= 0.36;
    return e;
  }

  function enemySummary(enemy) {
    if (!enemy) return '';
    const tags = [];
    if (enemy.adHeavy) tags.push('物伤多');
    if (enemy.apHeavy) tags.push('法伤多');
    if (enemy.tankHeavy) tags.push('前排肉');
    if (enemy.healHeavy) tags.push('回复强');
    if (enemy.ccHeavy) tags.push('控制多');
    return tags.length ? tags.join(' · ') : '阵容均衡';
  }

  function isOwned(item, ownedRaw) {
    if (ownedRaw.has(item.id)) return true;
    for (const id of ownedRaw) {
      const alias = OWNED_ALIAS[id];
      if (alias && alias.indexOf(item.id) !== -1) return true;
    }
    return false;
  }

  // 纯功能/解控装：只作情境装，不占核心三件位置
  const SIT_ONLY = new Set([3139, 3156, 3222, 3190, 3107]);

  function buildGuide(champ, data, opts) {
    opts = opts || {};
    data = data || {};
    const completed = data.completed || [], boots = data.boots || [], starters = data.starters || [];
    const ownedRaw = new Set((opts.ownedIds || []).map(Number).filter((n) => n > 0));
    const enemy = analyzeEnemies(opts.enemyChamps);

    // 该英雄的站方推荐出装（装备名前 8、常用鞋），用来给「英雄实战常见出装」加权
    const hf = opts.heroFit || (typeof window !== 'undefined' && window.HD_HERO_FIT) || null;
    const hrec = hf && hf.champs ? hf.champs[champ.id] : null;
    const heroItemRank = new Map();
    if (hrec && Array.isArray(hrec.items)) {
      hrec.items.forEach((e, i) => { if (e && e[0] && !heroItemRank.has(e[0])) heroItemRank.set(e[0], i); });
    }
    const heroBoots = new Set((hrec && hrec.boots) || []);
    const hExtra = { itemRank: heroItemRank };

    // 1) 鞋子
    let bestBoot = null, bestB = -Infinity;
    for (const b of boots) {
      const s = bootScore(b, champ, enemy, heroBoots);
      if (s > bestB) { bestB = s; bestBoot = b; }
    }
    const bootsRow = bestBoot ? {
      item: bestBoot, owned: isOwned(bestBoot, ownedRaw),
      reason: BOOT_REASON[bestBoot.id] || '常规移速',
    } : null;

    // 2) 出门装
    let bestStart = null, bestS = -Infinity;
    for (const st of starters) {
      const sc = scoreItem(champ, st, hExtra);
      if (sc > bestS) { bestS = sc; bestStart = st; }
    }
    const starterRow = bestStart ? {
      item: bestStart, owned: isOwned(bestStart, ownedRaw),
      reason: STARTER_REASON[bestStart.id] || '常规开局',
    } : null;

    // 3) 核心三件：先按契合分排序；同类定位最多拿两件，腾位置给互补装
    const scored = completed.map((it) => ({ it, fit: scoreItem(champ, it, hExtra) }))
      .sort((a, b) => b.fit - a.fit);
    const core = [];
    for (const row of scored) {
      if (core.length >= 3) break;
      if (SIT_ONLY.has(row.it.id)) continue;
      core.push({
        item: row.it, score: Math.round(row.fit * 1000) / 10,
        owned: isOwned(row.it, ownedRaw),
        reason: itemReasons(champ, row.it).join('、') + (heroItemRank.has(row.it.name) && heroItemRank.get(row.it.name) <= 4 ? '（该英雄常用）' : ''),
      });
    }
    const usedIds = new Set(core.map((x) => x.item.id));
    if (bestBoot) usedIds.add(bestBoot.id);

    // 4) 情境装
    const picks = [];
    function pickFor(flag) {
      const t = champ.traits || {};
      let best = null, bs = -1;
      for (const it of completed) {
        if (usedIds.has(it.id)) continue;
        if ((it.flags || []).indexOf(flag) === -1) continue;
        const p = it.profile || {};
        // 情境装也要跟英雄的伤害类型对得上：坦克不补纯法系打坦装、物理英雄不补法系装
        if ((p.ap || 0) >= 0.45 && (t.ap || 0) < 0.45) continue;
        if ((p.ad || 0) >= 0.55 && (t.ad || 0) < 0.35) continue;
        if ((p.crit || 0) >= 0.5 && (t.crit || 0) < 0.45) continue;
        const s = scoreItem(champ, it, hExtra);
        if (s > bs) { bs = s; best = it; }
      }
      return bs >= 0.3 ? best : null;
    }
    function addSitu(flag) {
      if (picks.some((p) => p.tag === flag)) return;
      const it = pickFor(flag);
      if (!it) return;
      picks.push({
        tag: flag, item: it, label: SITUATION[flag].label, reason: SITUATION[flag].reason,
        owned: isOwned(it, ownedRaw), score: Math.round(scoreItem(champ, it, hExtra) * 1000) / 10,
      });
      usedIds.add(it.id);
    }
    if (enemy) {
      if (enemy.healHeavy) addSitu('antiheal');
      if (enemy.tankHeavy) addSitu('antitank');
      if (enemy.apHeavy) addSitu('vsAP');
      if (enemy.adHeavy) addSitu('vsAD');
      if (enemy.ccHeavy) addSitu('protect');
    }
    // 没有敌方信息或情境不足两件：补通用备选（优先保命/打坦）
    if (picks.length < 2) {
      for (const flag of ['protect', 'antitank', 'vsAP', 'vsAD']) {
        if (picks.length >= 2) break;
        if (picks.some((p) => p.tag === flag)) continue;
        const it = pickFor(flag);
        if (!it) continue;
        picks.push({
          tag: flag, item: it, label: SITUATION[flag].label,
          reason: enemy ? SITUATION[flag].reason : '阵容未知，先备一件',
          owned: isOwned(it, ownedRaw), score: Math.round(scoreItem(champ, it, hExtra) * 1000) / 10,
        });
        usedIds.add(it.id);
      }
    }

    // 5) 下一件：按核心顺序找第一件没拥有的，核心齐了再看情境装
    const nextCore = core.find((x) => !x.owned);
    const nextSitu = picks.find((x) => !x.owned);
    const nextItem = nextCore ? nextCore.item : (nextSitu ? nextSitu.item : null);
    const gold = opts.gold != null && !isNaN(opts.gold) ? Math.max(0, Math.round(Number(opts.gold))) : null;
    const next = nextItem ? {
      item: nextItem, from: nextCore ? 'core' : 'situational',
      reason: nextCore ? nextCore.reason : nextSitu.reason,
      gold, diff: gold != null ? Math.max(0, nextItem.price - gold) : null,
      affordable: gold != null && gold >= nextItem.price,
    } : null;

    return {
      boots: bootsRow, starter: starterRow, core, situational: picks, next,
      enemy, enemyText: enemySummary(enemy),
    };
  }

  return {
    BENEFIT, SITUATION, OWNED_ALIAS,
    scoreItem, itemReasons, bootScore, analyzeEnemies, enemySummary, buildGuide,
  };
});
