// 海斗助手 · 推荐引擎（纯函数，无依赖）
// 第一步：按「英雄特质 × 海克斯收益画像」+ 版本先验强度打分。
// 第二步：在 ctx.picked（已选海克斯）上叠加「联动 / 冲突 / 同类收益叠加」的分数与理由。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HDEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const TRAIT_LABEL = {
    ap: '法强收益', ad: '攻击力收益', as: '普攻与攻速', crit: '暴击流', skill: '技能输出与循环',
    tank: '前排身板', bruiser: '近战持续作战', enchanter: '治疗与护盾', engage: '控制与开团',
    mana: '法力值', mobility: '位移与移速', sustain: '续航', summon: '召唤物', ranged: '远程作战',
    melee: '近战作战', execute: '残血收割', hpstack: '叠加生命', ult: '终极技能', immobilize: '定身与控制', spin: '旋转类技能',
  };

  const GAIN_PHRASE = {
    ap: '收益直接跟法术强度挂钩', ad: '收益跟攻击力挂钩', as: '强化普攻、攻速与攻击特效',
    crit: '服务于暴击流派', skill: '强化技能伤害与技能循环', tank: '按生命值、双抗或体型给收益',
    bruiser: '适合贴身缠斗的战士', enchanter: '强化治疗与护盾', engage: '配合控制与开团',
    mana: '把法力值转化为收益', mobility: '配合位移与移速', sustain: '补足吸血与回复',
    summon: '强化召唤物', ranged: '只对远程英雄生效', melee: '偏向近战英雄', execute: '服务残血收割',
    hpstack: '服务心之钢、叠加生命', ult: '围绕终极技能生效', immobilize: '需要定身、击飞等硬控来触发', spin: '只对旋转类技能生效',
  };

  const AVOID_PHRASE = {
    ap: '法强收益吃不满', ad: '攻击力收益吃不满', as: '攻速与攻击特效收益被浪费', crit: '暴击收益基本用不上',
    skill: '技能收益吃不满', tank: '身板收益用不上', bruiser: '近战缠斗收益用不上', enchanter: '没有治疗护盾可强化',
    engage: '缺少控制去触发', mana: '法力值收益吃不到', mobility: '位移收益有限', sustain: '续航收益有限',
    summon: '没有召唤物可强化', ranged: '只对远程英雄生效', melee: '只对近战英雄生效', execute: '收割收益有限',
    hpstack: '叠血收益用不上', ult: '终极技能收益有限', immobilize: '没有硬控去触发它', spin: '没有旋转类技能',
  };

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // 评分权重：英雄契合与版本先验的占比（界面公式文案与此保持一致）
  const WEIGHTS = { fit: 0.58, prior: 0.42 };

  // 版本先验：胜率 47.5% → 0，58.5% → 1；选取率作为小权重稳定性修正
  // 区间压得比较宽，避免一个「全场通用但略超模」的海克斯靠胜率压过真正的英雄专精契合
  function priorScore(aug) {
    const winS = clamp((aug.win - 47.5) / 11, 0, 1);
    const pickS = clamp((aug.pick || 0) / 50, 0, 1);
    return clamp(0.78 * winS + 0.22 * pickS, 0, 1);
  }

  // 画像相似度（余弦）：两条海克斯的收益方向越一致，同一套 build 里叠在一起越划算
  function profileSimilarity(p1, p2) {
    const keys = {};
    for (const k in p1) keys[k] = 1;
    for (const k in p2) keys[k] = 1;
    let dot = 0, n1 = 0, n2 = 0;
    for (const k in keys) {
      const a = p1[k] || 0, b = p2[k] || 0;
      dot += a * b; n1 += a * a; n2 += b * b;
    }
    return n1 > 0 && n2 > 0 ? dot / Math.sqrt(n1 * n2) : 0;
  }

  // 第二步：候选海克斯与「已选海克斯」的联动
  // syn = { groups:[{id,label,weight,reason}], pairs:[{a,b,delta,reason}], conflicts:[{tags:[t1,t2],delta,reason}] }
  function computeSynergy(aug, picked, syn) {
    const out = { delta: 0, notes: [] };
    if (!picked || !picked.length) return out;
    const at = aug.synergyTags || [];
    let raw = 0;
    const notes = [];
    for (const p of picked) {
      if (!p || p.id === aug.id) continue;
      const pt = p.synergyTags || [];
      let local = 0; // 仅这一对海克斯的机制分；若为负（冲突），就不再叠加「同类收益」的正分
      if (syn) {
        for (const g of syn.groups || []) {
          if (at.indexOf(g.id) !== -1 && pt.indexOf(g.id) !== -1) {
            raw += g.weight; local += g.weight;
            notes.push({ delta: g.weight, kind: 'syn', text: '与「' + p.name + '」同属' + g.label + '：' + g.reason });
          }
        }
        for (const pair of syn.pairs || []) {
          if ((pair.a === aug.id && pair.b === p.id) || (pair.b === aug.id && pair.a === p.id)) {
            raw += pair.delta; local += pair.delta;
            notes.push({ delta: pair.delta, kind: pair.delta < 0 ? 'conflict' : 'syn', text: '与「' + p.name + '」：' + pair.reason });
          }
        }
        for (const cf of syn.conflicts || []) {
          const t1 = cf.tags[0], t2 = cf.tags[1];
          if ((at.indexOf(t1) !== -1 && pt.indexOf(t2) !== -1) || (at.indexOf(t2) !== -1 && pt.indexOf(t1) !== -1)) {
            raw += cf.delta; local += cf.delta;
            notes.push({ delta: cf.delta, kind: 'conflict', text: '与「' + p.name + '」冲突：' + cf.reason });
          }
        }
      }
      if (local >= 0 && !aug.universal && !p.universal) {
        const sim = profileSimilarity(aug.profile || {}, p.profile || {});
        if (sim >= 0.55) {
          const d = Math.round((1.2 + (1.6 * (sim - 0.55)) / 0.45) * 10) / 10;
          raw += d;
          notes.push({ delta: d, kind: 'syn', text: '与「' + p.name + '」收益方向一致：同类海克斯叠在一起更赚' });
        }
      }
    }
    notes.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    out.delta = Math.round(clamp(raw, -12, 10) * 10) / 10;
    out.notes = notes;
    return out;
  }

  function scoreAugment(champ, aug, ctx) {
    ctx = ctx || {};
    const traits = champ.traits || {};
    const profile = aug.profile || {};
    const avoid = aug.avoid || {};

    let wsum = 0, fit = 0;
    const drivers = [];
    for (const k in profile) {
      const w = profile[k];
      const c = traits[k] || 0;
      wsum += w;
      fit += w * c;
      if (w * c > 0.03) drivers.push({ key: k, value: w * c, w: w, c: c });
    }
    fit = wsum > 0 ? fit / wsum : 0.5;
    // 证据收缩：画像覆盖的维度越少，越往中性 0.5 收缩，避免单一关键词撑起虚高契合度
    const SHRINK_K = 0.6;
    fit = (fit * wsum + 0.5 * SHRINK_K) / (wsum + SHRINK_K);

    let avoidRaw = 0;
    const caveats = [];
    for (const k in avoid) {
      const v = avoid[k] * (traits[k] || 0);
      if (v > 0.08) { avoidRaw += v; caveats.push({ key: k, value: v }); }
    }
    avoidRaw = Math.min(1, avoidRaw);

    const fitAdj = clamp(fit - 0.4 * avoidRaw, 0, 1);
    const priorGlobal = priorScore(aug);

    // 该英雄的实战数据（海斗实验室英雄页：推荐海克斯榜与对应胜率）
    const hf = (ctx && ctx.heroFit) || (typeof window !== 'undefined' && window.HD_HERO_FIT) || null;
    const hrec = hf && hf.champs ? hf.champs[champ.id] : null;
    let heroWin = null, heroRank = null;
    if (hrec && hrec.augs) {
      for (const e of hrec.augs) { if (e[0] === aug.id) { heroWin = e[1]; heroRank = e[2]; break; } }
    }
    let prior = priorGlobal, heroBonus = 0;
    if (heroWin != null) {
      const heroPrior = clamp((heroWin - 46.5) / 12, 0, 1);
      prior = 0.45 * priorGlobal + 0.55 * heroPrior; // 英雄自己的胜率权重更高
      heroBonus = clamp((15 - heroRank) / 14, 0, 1) * 0.065; // 该英雄榜单越靠前越加分（最高约 +6.5 分）
    }

    // 基础分 = 英雄契合 58% + 版本 / 英雄实战强度 42%（0~100）
    const baseScore = 100 * (WEIGHTS.fit * fitAdj + WEIGHTS.prior * prior) + heroBonus * 100;
    let synergy = null;
    if (ctx.picked && ctx.picked.length) {
      synergy = typeof ctx.synergyBonus === 'function'
        ? ctx.synergyBonus(champ, aug, ctx.picked)
        : computeSynergy(aug, ctx.picked, ctx.synergy);
      if (!synergy || !synergy.delta) synergy = null;
    }
    // 第二步：联动分直接加在总分上，上限 +10、下限 -12
    const score = clamp(baseScore + (synergy ? synergy.delta : 0), 0, 100);

    drivers.sort((a, b) => b.value - a.value);
    caveats.sort((a, b) => b.value - a.value);

    const synReasons = synergy
      ? synergy.notes.slice(0, 3).map((n) => (n.delta < 0 ? '冲突：' : '联动：') + n.text + '（' + (n.delta > 0 ? '+' : '') + n.delta.toFixed(1) + '）')
      : [];
    const heroReasons = (heroRank != null && heroRank <= 5) ? ['该英雄实战胜率 ' + heroWin.toFixed(1) + '%（第 ' + heroRank + ' 推荐）'] : [];
    const reasons = synReasons.concat(heroReasons, buildReasons(champ, aug, drivers.slice(0, 2), caveats.slice(0, 1)));

    let confidence = 'low';
    if (aug.universal) confidence = 'mid';
    else if (fitAdj >= 0.72) confidence = 'high';
    else if (fitAdj >= 0.5) confidence = 'mid';

    return {
      score: Math.round(score * 10) / 10,
      baseScore: Math.round(baseScore * 10) / 10,
      fit: Math.round(fitAdj * 100) / 100,
      fitRaw: Math.round(fit * 100) / 100,
      prior: Math.round(prior * 100) / 100,
      priorGlobal: Math.round(priorGlobal * 100) / 100,
      heroWin: heroWin,
      heroRank: heroRank,
      heroBonus: Math.round(heroBonus * 1000) / 10,
      universal: !!aug.universal,
      confidence: confidence,
      drivers: drivers.slice(0, 3),
      caveats: caveats.slice(0, 2),
      synergy: synergy,
      reasons: reasons,
    };
  }

  function buildReasons(champ, aug, drivers, caveats) {
    const reasons = [];
    if (aug.universal) {
      reasons.push('万金油强化：不挑英雄，直接按版本强度与选取率排序');
    } else {
      for (const d of drivers) {
        if (d.c < 0.35) continue;
        reasons.push('契合你的' + TRAIT_LABEL[d.key] + '：这条海克斯' + GAIN_PHRASE[d.key]);
      }
      if (!reasons.length) reasons.push('与你的英雄定位契合度一般，更多是靠版本强度进入候选');
    }
    for (const cv of caveats) {
      if (cv.value >= 0.15) reasons.push('注意：你' + AVOID_PHRASE[cv.key]);
    }
    return reasons;
  }

  function rankAugments(champ, augments, opts) {
    opts = opts || {};
    const ctx = { picked: opts.picked || [], synergy: opts.synergy || null, synergyBonus: opts.synergyBonus || null };
    return augments
      .filter((a) => !opts.rarity || a.rarity === opts.rarity)
      .map((a) => ({ aug: a, result: scoreAugment(champ, a, ctx) }))
      .sort((x, y) => y.result.score - x.result.score || y.aug.win - x.aug.win);
  }

  function compareAugments(champ, offered, opts) {
    opts = opts || {};
    const ctx = { picked: opts.picked || [], synergy: opts.synergy || null, synergyBonus: opts.synergyBonus || null };
    const rows = offered.filter(Boolean).map((a) => ({ aug: a, result: scoreAugment(champ, a, ctx) }));
    rows.sort((x, y) => y.result.score - x.result.score || y.aug.win - x.aug.win);
    return rows;
  }

  return {
    WEIGHTS: WEIGHTS,
    TRAIT_LABEL: TRAIT_LABEL, GAIN_PHRASE: GAIN_PHRASE, AVOID_PHRASE: AVOID_PHRASE,
    priorScore: priorScore, computeSynergy: computeSynergy, profileSimilarity: profileSimilarity,
    scoreAugment: scoreAugment, rankAugments: rankAugments, compareAugments: compareAugments,
  };
});
