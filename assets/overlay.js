/* 海斗助手 · 悬浮窗渲染逻辑（Electron 内运行，也可带 ?demo=1&champ=Annie 在浏览器里预览） */
(function () {
  'use strict';

  const META = window.HD_META;
  const CHAMPS = window.HD_CHAMPIONS;
  const AUGS = window.HD_AUGMENTS;
  window.addEventListener('error', (ev) => { try { console.error('RENDERER-ERR ' + ev.message + ' @' + ev.lineno + ':' + ev.colno + ' ' + (ev.error && ev.error.stack ? ev.error.stack : '')); } catch (e) { /* 忽略 */ } });
  window.addEventListener('unhandledrejection', (ev) => { try { console.error('RENDERER-REJ ' + (ev.reason && ev.reason.stack ? ev.reason.stack : ev.reason)); } catch (e) { /* 忽略 */ } });
    const E = window.HDEngine;
  const SYN = window.HD_SYNERGY || null;
  const ITEMS_DATA = window.HD_ITEMS || null;
  const IE = window.HDItemEngine || null;
  const AUG_BY_ID = new Map(AUGS.map((a) => [a.id, a]));
  const CHAMP_BY_ID = new Map(CHAMPS.map((c) => [c.id, c]));
  const STORE_KEY = 'hd.picked.v1';

  const PHASE_CN = {
    None: '未开始', Lobby: '房间中', Matchmaking: '匹配中', ReadyCheck: '确认对局', ChampSelect: '选人阶段',
    GameStart: '游戏启动中', InProgress: '对局中', Reconnect: '重连中', WaitingForStats: '结算中',
    PreEndOfGame: '对局结束', EndOfGame: '对局结束', TerminatedInError: '对局异常结束',
  };
  const RARITIES = ['全部', '白银', '黄金', '棱彩'];
  let mockQ = null;
  const S = {
    interactive: false, connected: false, phase: 'None', note: '',
    autoChampionId: null, manualChampionId: null, manualOverride: false, source: null, lcds: null,
    rarity: '全部', tab: 'rec', openId: null, slots: [null, null, null, null],
    picked: [], pickedChampion: null, lastDetected: null, panelVisible: false,
    offer: null, offerModel: null, offerChampion: null,
    needAdmin: false, elevated: false,
  };

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tierCls = (t) => (/^T[0-4]$/.test(t) ? 'tier-' + t : 'tier-none');
  const champ = () => CHAMP_BY_ID.get(S.manualOverride ? S.manualChampionId : (S.autoChampionId || S.manualChampionId)) || null;
  const scoreCls = (n) => (n >= 65 ? '' : n >= 52 ? ' mid' : ' lo');
  const pickedAugs = () => S.picked.map((id) => AUG_BY_ID.get(id)).filter(Boolean);
  const reasonCls = (r) => (r.startsWith('注意') || r.startsWith('冲突') ? 'warn' : r.startsWith('联动') ? 'syn' : '');

  // 已选海克斯记录：按英雄存 localStorage，换英雄时自动清空
  function loadPicked() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (raw && Array.isArray(raw.ids)) return raw;
    } catch (e) { /* 无痕模式等场景忽略 */ }
    return null;
  }
  function savePicked() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ champId: S.pickedChampion, ids: S.picked })); } catch (e) { /* 忽略 */ }
  }

  // ---------- Electron 桥（浏览器预览时用 mock） ----------
  let hd = window.hd;
  let mockModeCb = null;
  if (!hd) {
    document.body.classList.add('in-browser');
    const q = new URLSearchParams((location.search + '&' + location.hash.replace(/^#/, '')).replace(/\?/g, '&'));
    mockQ = q;
    const demo = q.get('demo') === '1' || !!q.get('champ');
    const phase = q.get('phase') || (demo ? 'ChampSelect' : 'None');
    const mockState = {
      connected: demo || q.get('connected') === '1', phase,
      championId: q.get('champ') || null, source: 'lcu',
      lcds: phase === 'InProgress' ? {
        level: Number(q.get('lv') || 11), isDead: q.get('dead') === '1', respawnTimer: 12, gameTime: 505, gameMode: 'ARAM',
        currentGold: q.get('gold') != null ? Number(q.get('gold')) : 800,
        items: (q.get('items') || '').split(',').map(Number).filter(Boolean),
        enemyChampions: (q.get('en') || '').split(',').filter(Boolean),
      } : null,
      note: '',
    };
    hd = {
      getInit: async () => ({ interactive: q.get('interactive') === '1', elevated: false, panelVisible: true, hotkeys: { interactive: 'Alt+X', visible: 'Alt+Z' }, hotkeysOk: { interactive: true, visible: true }, state: mockState }),
      relaunchAdmin: async () => ({ ok: false, error: '浏览器预览模式下不可用' }),
      onState: () => {},
      onMode: (cb) => { mockModeCb = cb; },
      onCaptured: () => {},
      onAugmentDetect: () => {},
      onAugmentEnd: () => {},
      onWinModeWarn: () => {},
      showPickBadges: () => {},
      hidePickBadges: () => {},
      setHudData: () => {},
      onPanelVisible: () => {},
      onPickIndex: () => {},
      setInteractive: (v) => { if (mockModeCb) mockModeCb({ interactive: v }); },
      hide: () => {}, quit: () => {},
    };
  }

  let toastTimer = null;
  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 1900);
  }

  // ---------- 状态栏 / 英雄 / 模式 ----------
  function fmtTime(sec) {
    if (sec == null || isNaN(sec)) return '';
    const s = Math.max(0, Math.floor(sec));
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }

  function renderMode() {
    const app = $('#app');
    app.classList.toggle('interactive', S.interactive);
    app.classList.toggle('passthrough', !S.interactive);
    $('#modePill').textContent = S.interactive ? '可点击' : '穿透中';
    $('#btnMode').textContent = S.interactive ? '穿透' : '交互';
    $('#btnMode').title = S.interactive
      ? '切到点击穿透：之后鼠标点击会穿过详细面板'
      : '切回可点击模式';
  }

  function renderStatus() {
    const dot = $('#connDot');
    dot.className = 'dot';
    let txt;
    if (!S.connected) {
      txt = S.note || '等待客户端…';
      if (S.note && /未响应|失败|异常/.test(S.note)) dot.classList.add('warn');
    } else if (S.lcds) {
      dot.classList.add('live');
      const dead = S.lcds.isDead ? ` · 阵亡，复活 ${Math.ceil(S.lcds.respawnTimer || 0)} 秒` : ' · 存活';
      txt = `对局中 ${fmtTime(S.lcds.gameTime)}${dead}${S.lcds.level != null ? ' · Lv.' + S.lcds.level : ''}`;
    } else {
      if (S.phase === 'ChampSelect') dot.classList.add('ok');
      txt = '客户端已连接 · ' + (PHASE_CN[S.phase] || S.phase);
    }
    $('#connText').textContent = txt;
  }

  function syncPickedWithChampion() {
    const c = champ();
    if (!S.picked.length || !c) return;
    if (S.pickedChampion && S.pickedChampion !== c.id) {
      S.picked = []; S.pickedChampion = null; savePicked();
    } else if (!S.pickedChampion) {
      S.pickedChampion = c.id; savePicked();
    }
  }

  function renderAdminBar() {
    const bar = $('#adminBar');
    const btn = $('#btnAdmin');
    if (S.needAdmin && S.elevated) {
      // 已经是管理员却仍读不到：给出说明并隐藏重启按钮
      bar.hidden = false; btn.hidden = true;
      $('#adminText').textContent = '已以管理员身份运行，但仍读不到客户端启动参数：请完全退出并重启英雄联盟客户端后再试';
      return;
    }
    btn.hidden = false;
    const show = S.needAdmin && !S.elevated;
    bar.hidden = !show;
    if (show) {
      $('#adminText').textContent = '客户端以管理员身份运行，读不到对局数据：点右侧按钮重启（弹一次系统授权，点“是”）；或关掉后双击桌面「启动海斗悬浮窗」';
    }
  }

  function renderPicked() {
    const bar = $('#pickedBar');
    if (!S.picked.length) { bar.hidden = true; $('#pickedChips').innerHTML = ''; return; }
    bar.hidden = false;
    $('#pickedChips').innerHTML = pickedAugs().map((a) =>
      `<span class="pchip" title="${esc(a.desc)}"><img src="${a.icon}" alt=""><span>${esc(a.name)}</span><button data-unpick="${a.id}" title="移除">×</button></span>`).join('');
  }

  function pickAug(id) {
    const a = AUG_BY_ID.get(id); if (!a) return;
    if (S.picked.includes(id)) { toast('这个海克斯已经在已选里了'); return; }
    const c = champ();
    if (!c) { toast('先选择英雄，再记录已选海克斯'); return; }
    S.picked.push(id); S.pickedChampion = c.id;
    S.lastDetected = null;
    S.offer = null; S.offerModel = null;
    savePicked();
    if (S.slots.includes(id)) S.slots = [null, null, null, null];
    renderPicked(); renderList(); renderCompare();
    if (hd.hidePickBadges) hd.hidePickBadges();
    pushHud(true);
    if (S.tab === 'cmp') switchTab('rec');
    toast(`已记入已选：${a.name}，后续推荐已按联动刷新`);
  }
  function unpick(id) {
    S.picked = S.picked.filter((x) => x !== id);
    if (!S.picked.length) S.pickedChampion = null;
    savePicked(); renderPicked(); renderList(); renderCompare(); pushHud(true);
  }
  function clearPicked() {
    if (!S.picked.length) return;
    S.picked = []; S.pickedChampion = null;
    savePicked(); renderPicked(); renderList(); renderCompare(); pushHud(true);
    toast('已清空已选记录');
  }

  function renderHero() {
    const c = champ();
    const wrap = $('#avatarWrap');
    if (!c) {
      wrap.classList.add('empty');
      $('#heroAvatar').removeAttribute('src');
      $('#heroName').textContent = S.connected ? '等待识别英雄…' : '等待客户端…';
      $('#heroMeta').textContent = S.connected
        ? (S.phase === 'ChampSelect' ? '正在读取你本局的英雄' : '进入选人阶段后自动识别，也可手动选择')
        : '启动游戏客户端后会自动连接（只读本机接口）';
      $('#btnChange').textContent = '选英雄';
      return;
    }
    wrap.classList.remove('empty');
    $('#heroAvatar').src = c.icon;
    $('#heroAvatar').alt = c.name;
    $('#heroName').textContent = c.name;
    const srcTxt = S.manualOverride ? '手动选择' : S.source === 'lcds' ? '对局自动识别' : '选人自动识别';
    $('#heroMeta').textContent = `${c.roles.join(' / ')} · ${c.range >= 325 ? '远程' : '近战'} · ${srcTxt}`;
    $('#btnChange').textContent = '换英雄';
  }

  // ---------- 推荐列表 ----------
  function chipsHtml() {
    $('#rarityChips').innerHTML = RARITIES.map((r) =>
      `<button class="chip${S.rarity === r ? ' on' : ''}" data-rarity="${r}">${r}</button>`).join('');
  }

  function reasonHtml(reasons, limit) {
    const list = (reasons || []).slice(0, limit || 3);
    if (!list.length) return '';
    return `<ul class="rs">${list.map((r) => `<li class="${reasonCls(r)}">${esc(r)}</li>`).join('')}</ul>`;
  }

  function recRow(row) {
    const a = row.aug, r = row.result, open = S.openId === a.id;
    const inSlots = S.slots.includes(a.id);
    const isPicked = S.picked.includes(a.id);
    const first = r.reasons[0] || '';
    const synDelta = r.synergy ? r.synergy.delta : 0;
    return `
      <div class="rec${open ? ' open' : ''}" data-id="${a.id}">
        <div class="rec-main" data-toggle="${a.id}">
          <img class="ico" src="${a.icon}" alt="" loading="lazy">
          <div class="rec-txt">
            <div class="l1">
              <span class="nm">${esc(a.name)}</span>
              <span class="rar rar-${a.rarity}">${a.rarity}</span>
              <span class="tier ${tierCls(a.tier)}">${a.tier}</span>
              ${a.universal ? '<span class="uni">万金油</span>' : ''}
            </div>
            <div class="reason ${reasonCls(first)}">${esc(first)}</div>
          </div>
          <div class="score${scoreCls(r.score)}"><b>${r.score.toFixed(1)}</b><span>推荐分</span></div>
          <button class="plus${inSlots ? ' added' : ''}" data-add="${a.id}" title="${inSlots ? '已在对三选一里' : '加入三选一'}">${inSlots ? '✓' : '+'}</button>
        </div>
        <div class="detail">
          <p class="dd">${esc(a.desc)}</p>
          <div class="dm">
            <span>契合 <b>${Math.round(r.fit * 100)}%</b></span>
            <span>强度 <b>${Math.round(r.prior * 100)}%</b></span>
            <span>胜率 <b>${a.win.toFixed(1)}%</b></span>
            <span>选择率 <b>${a.pick.toFixed(1)}%</b></span>
            ${synDelta ? `<span>联动 <b class="${synDelta > 0 ? 'pos' : 'neg'}">${synDelta > 0 ? '+' : ''}${synDelta.toFixed(1)}</b></span>` : ''}
            <span>数据 ${a.tier} · Patch ${META.patch}</span>
          </div>
          ${reasonHtml(r.reasons, 6)}
          <div class="detail-actions">
            <button class="act-btn${isPicked ? ' on' : ' gold'}" data-pick="${a.id}">${isPicked ? '已记入已选 ✓' : '我选了它'}</button>
            <button class="act-btn${inSlots ? ' on' : ''}" data-add="${a.id}">${inSlots ? '已在三选一 ✓' : '加入三选一'}</button>
          </div>
        </div>
      </div>`;
  }

  function renderList() {
    const box = $('#recList');
    const panel = $('#panelRec');
    const sc = panel.scrollTop;
    const c = champ();
    if (!c) {
      box.innerHTML = `<div class="empty-box">还没有可推荐的英雄。<br>${S.connected
        ? '进入<b>选人阶段</b>后会自动识别你本局的英雄；对局中没认出来的话，点右上角<b>选英雄</b>手动选一个。'
        : '启动 <b>英雄联盟客户端</b> 后这里会自动连接；也可以点右上角<b>选英雄</b>先手动体验。'}</div>`;
      panel.scrollTop = 0;
      return;
    }
    // 已经拿过的海克斯不再出现在推荐榜里
    const rows = E.rankAugments(c, AUGS, { rarity: S.rarity === '全部' ? null : S.rarity, picked: pickedAugs(), synergy: SYN })
      .filter((x) => !S.picked.includes(x.aug.id));
    const MAX = 40;
    const shown = rows.slice(0, MAX);
    box.innerHTML = shown.map(recRow).join('') +
      (rows.length > MAX ? `<div class="cmp-hint" style="text-align:center;margin:6px 0 2px">仅显示前 ${MAX} 个 · 共 ${rows.length} 个${S.rarity === '全部' ? '' : S.rarity}海克斯</div>` : '');
    panel.scrollTop = sc;
  }

  // ---------- 简洁选择提示（强度 + 理由，口吻尽量自然，接近官方助手） ----------
  const TRAIT_NOUN = {
    ap: '法强', ad: '攻击力', as: '攻速', crit: '暴击', skill: '技能输出', tank: '承伤',
    bruiser: '近战缠斗', enchanter: '治疗护盾', engage: '开团控制', mana: '法力',
    mobility: '移速', sustain: '续航', summon: '召唤物', execute: '收割', hpstack: '叠血',
    ult: '大招', immobilize: '控制', spin: '旋转技能', ranged: '远程', melee: '近战',
  };
  // 返回 1~3 条自然短句（第一条最重要）
  function briefReasons(row) {
    const r = row.result || {};
    const out = [];
    // 已选海克斯时的联动/冲突优先
    const syn = r.synergy;
    if (syn && syn.delta) {
      const note = (syn.notes || [])[0] || {};
      const m = /「([^」]+)」/.exec(note.text || "");
      const nm = m ? m[1] : "已选海克斯";
      if (syn.delta > 0) out.push(/同属|收益方向/.test(note.text || "") ? "和「" + nm + "」很搭，一起拿更赚" : "和「" + nm + "」配合更好用");
      else out.push("和「" + nm + "」冲突，别一起拿");
    }
    // 契合点：口语化的收益描述
    if (row.aug && row.aug.universal) out.push("不挑英雄，通用强化");
    else {
      const keys = (r.drivers || []).filter((d) => d.c >= 0.35).slice(0, 2).map((d) => TRAIT_NOUN[d.key] || d.key);
      out.push(keys.length ? keys.join("、") + "收益高" : "主要靠版本强度");
    }
    // 需要注意的地方
    const cv = (r.caveats || [])[0];
    if (cv && cv.value >= 0.15) out.push("注意：" + (E.AVOID_PHRASE[cv.key] || "收益有限"));
    // 英雄实战：前 3 名才提一句
    if (r.heroRank != null && r.heroRank <= 3 && r.heroWin != null) out.push("该英雄胜率 " + Number(r.heroWin).toFixed(1) + "%");
    return out.slice(0, 3);
  }

  function calloutHtml(row) {
    const a = row.aug, r = row.result;
    const lines = briefReasons(row);
    return `<div class="pick-callout">
      <div class="pc-top"><span class="pc-kicker">这轮选它</span><span class="rar rar-${a.rarity}">${a.rarity}</span><span class="tier ${tierCls(a.tier)}">${a.tier}</span><span class="pc-score"><b>${r.score.toFixed(1)}</b>分</span></div>
      <div class="pc-name">${esc(a.name)}</div>
      <div class="pc-meta">版本${a.tier} · 胜率 ${a.win.toFixed(1)}%${r.heroRank != null && r.heroRank <= 3 ? " · 该英雄第 " + r.heroRank + " 推荐" : ""}</div>
      <ul class="pc-rs">${lines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>`;
  }
  function briefListHtml(row) {
    return `<ul class="rs">${briefReasons(row).map((x) => `<li class="${x.startsWith('注意') || x.startsWith('冲突') ? 'warn' : x.startsWith('联动') ? 'syn' : ''}">${esc(x)}</li>`).join('')}</ul>`;
  }

  // ---------- 游戏内 HUD 数据（只在海克斯选择时推送；平时推空模型让 HUD 隐藏） ----------
  let hudKey = '';
  let hudGuideCache = { key: '', items: null };
  function pushHud(force) {
    if (!hd || !hd.setHudData) return;
    const offer = S.offerModel;
    if (!offer || !offer.rows || !offer.rows.length) {
      if (!force && hudKey === 'idle') return;
      hudKey = 'idle';
      try { hd.setHudData({ idle: true, offer: [] }); } catch (e) { /* 忽略 */ }
      return;
    }
    const c = champ();
    const lc = S.lcds || {};
    const picked = pickedAugs();
    const enemyChamps = (lc.enemyChampions || []).map((id) => CHAMP_BY_ID.get(id)).filter(Boolean);
    const ownedIds = Array.isArray(lc.items) ? lc.items : [];
    const gold = lc.currentGold != null ? Number(lc.currentGold) : null;
    const guideKey = [
      c ? c.id : '', ownedIds.join(','), enemyChamps.map((x) => x.id).join(','),
      gold != null ? Math.round(gold) : '',
    ].join('|');
    const key = ['of', (S.offer || []).join(','), picked.map((a) => a.id).join(','), guideKey, offer.rows.map((r) => r.score).join(',')].join('|');
    if (!force && key === hudKey) return;
    hudKey = key;
    const model = {
      idle: false,
      phase: S.connected ? S.phase : 'None',
      hero: offer.hero || (c ? { name: c.name, roles: c.roles.join('/') } : null),
      total: offer.total || offer.rows.length,
      offer: offer.rows,
      picked: picked.map((a) => ({ name: a.name, icon: a.icon })),
    };
    if (S.phase === 'InProgress' && IE && ITEMS_DATA && c) {
      if (hudGuideCache.key !== guideKey) {
        try {
          const g = IE.buildGuide(c, ITEMS_DATA, { enemyChamps, ownedIds, gold });
          const nx = g.next;
          let goldText = '';
          if (nx) {
            if (nx.gold == null) goldText = '按推荐顺序购买';
            else if (nx.affordable) goldText = '金币够（现有 ' + nx.gold + '）';
            else goldText = '还差 ' + nx.diff + ' 金币（现有 ' + nx.gold + '）';
          }
          hudGuideCache = {
            key: guideKey,
            items: {
              enemyText: g.enemyText || '',
              next: nx ? { name: nx.item.name, icon: nx.item.icon, price: nx.item.price, goldText, reason: nx.reason || '' } : null,
            },
          };
        } catch (e) { hudGuideCache = { key: guideKey, items: null }; }
      }
      model.items = hudGuideCache.items;
    }
    try { hd.setHudData(model); } catch (e) { /* 忽略 */ }
  }

  // ---------- 三选一对比 ----------
  let slotOptionsCache = null;
  function slotOptions() {
    if (slotOptionsCache) return slotOptionsCache;
    const tierNum = (a) => (/^T[0-4]$/.test(a.tier) ? Number(a.tier[1]) : 9);
    slotOptionsCache = ['白银', '黄金', '棱彩'].map((rar) => {
      const list = AUGS.filter((a) => a.rarity === rar).sort((x, y) => tierNum(x) - tierNum(y) || y.pick - x.pick || x.name.localeCompare(y.name, 'zh-Hans-CN'));
      return `<optgroup label="${rar}">` + list.map((a) => `<option value="${a.id}">${esc(a.name)}${a.tier && a.tier !== '—' ? ' · ' + a.tier : ''}</option>`).join('') + '</optgroup>';
    }).join('');
    return slotOptionsCache;
  }

  function renderCompare() {
    const c = champ();
    const opts = slotOptions();
    $('#cmpSlots').innerHTML = S.slots.map((id, i) => `
      <div class="slot">
        <div class="slot-top"><span>选项 ${i + 1}</span>${id ? `<button class="slot-x" data-remove="${i}" title="移除">移除</button>` : ''}</div>
        <select class="slot-sel${id ? ' filled' : ''}" data-slot="${i}">
          <option value="">— 选择海克斯 —</option>${opts}
        </select>
      </div>`).join('');
    S.slots.forEach((id, i) => { const sel = $(`.slot-sel[data-slot="${i}"]`); if (sel) sel.value = id ? String(id) : ''; });

    const n = S.slots.filter(Boolean).length;
    const badge = $('#cmpBadge');
    badge.textContent = n;
    badge.classList.toggle('on', n > 0);

    const offered = S.slots.filter(Boolean).map((id) => AUG_BY_ID.get(id));
    const hint = $('#cmpHint');
    const results = $('#cmpResults');
    if (!c) {
      hint.textContent = '选好英雄后，把对局里弹出的选项（3 或 4 个）放进来';
      results.innerHTML = '<div class="empty-box">还没有识别到英雄，暂时无法判断这些海克斯对你的契合度。</div>';
      return;
    }
    if (offered.length < 2) {
      hint.textContent = `已放入 ${n} 个选项，再放 ${2 - n} 个就能开始对比`;
      results.innerHTML = '<div class="empty-box">把对局里弹出的海克斯依次填进上面的选项位（3 选 1 或 4 选 1），<br>这里会立刻按<b>当前英雄的适配度</b>给出排序和理由。</div>';
      return;
    }
    hint.textContent = `已放入 ${n} 个 · 按${c.name}排序${pickedAugs().length ? '（含已选联动）' : ''}`;
    const rows = E.compareAugments(c, offered, { picked: pickedAugs(), synergy: SYN });
    results.innerHTML = calloutHtml(rows[0]) + rows.map((row, i) => {
      const a = row.aug, r = row.result, win = i === 0;
      const isPicked = S.picked.includes(a.id);
      const synDelta = r.synergy ? r.synergy.delta : 0;
      return `
        <div class="cmp-card${win ? ' win' : ''}">
          <div class="ord">${i + 1}</div>
          <img class="ico" src="${a.icon}" alt="" loading="lazy">
          <div class="cmp-body">
            <div class="cmp-title">
              <span class="nm">${esc(a.name)}</span>
              <span class="rar rar-${a.rarity}">${a.rarity}</span>
              <span class="tier ${tierCls(a.tier)}">${a.tier}</span>
              ${win ? '<span class="win-tag">推荐选它</span>' : '<span class="alt-tag">备选</span>'}
            </div>
            <div class="cmp-desc">${esc(a.desc)}</div>
            ${briefListHtml(row)}
            <div class="cmp-meta">
              <span>契合 <b>${Math.round(r.fit * 100)}%</b></span>
              <span>强度 <b>${Math.round(r.prior * 100)}%</b></span>
              <span>胜率 <b>${a.win.toFixed(1)}%</b></span>
              ${synDelta ? `<span>联动 <b class="${synDelta > 0 ? 'pos' : 'neg'}">${synDelta > 0 ? '+' : ''}${synDelta.toFixed(1)}</b></span>` : ''}
            </div>
            <div class="cmp-actions">
              <button class="cmp-pick${isPicked ? ' on' : ''}" data-pick="${a.id}">${isPicked ? '已记入已选 ✓' : (win ? '就选它，记入已选' : '我选了它')}</button>
            </div>
          </div>
          <div class="score${scoreCls(r.score)} cmp-score"><b>${r.score.toFixed(1)}</b><span>推荐分</span></div>
        </div>`;
    }).join('');
  }

  function switchTab(tab) {
    S.tab = tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('#panelRec').hidden = tab !== 'rec';
    $('#panelCmp').hidden = tab !== 'cmp';
    $('#panelItems').hidden = tab !== 'items';
    $('#rarityChips').hidden = tab !== 'rec';
    if (tab === 'items') renderItems();
  }

  function addToCompare(id) {
    if (S.slots.includes(id)) { switchTab('cmp'); toast('这个海克斯已经在选项里了'); return; }
    const idx = S.slots.findIndex((x) => !x);
    if (idx === -1) { switchTab('cmp'); toast('四个选项位已满，先移除一个再添加'); return; }
    S.slots[idx] = id;
    switchTab('cmp');
    renderCompare();
    renderList();
    toast(`已加入选项 ${idx + 1}（${S.slots.filter(Boolean).length}/4）`);
  }

  // 自动识别到海克斯选择（三选一 / 四选一）：填入选项、算出排序、通知游戏内浮层与 HUD
  function onAugmentDetect(payload) {
    const raw = (payload && payload.cards) || [];
    const valid = raw.filter((c) => c && AUG_BY_ID.has(c.id));
    const seen = new Set(); const cards = [];
    for (const c of valid) { if (seen.has(c.id)) continue; seen.add(c.id); cards.push(c); }
    if (cards.length < 2) return;
    cards.sort((a, b) => (a.cx != null ? a.cx : 0) - (b.cx != null ? b.cx : 0));
    const ids = cards.map((c) => c.id);
    S.slots = [ids[0] || null, ids[1] || null, ids[2] || null, ids[3] || null];
    S.lastDetected = ids.slice();
    S.openId = null;
    switchTab('cmp');
    renderCompare(); renderList();
    const c0 = champ();
    let rows = null;
    if (c0) {
      try { rows = E.compareAugments(c0, ids.map((id) => AUG_BY_ID.get(id)), { picked: pickedAugs(), synergy: SYN }); } catch (e) { rows = null; }
    }
    let offerModel = null;
    const isUpdate = !!(payload && payload.update);
    let tip = '识别完成';
    if (rows && rows.length) {
      const byId = new Map(rows.map((r) => [r.aug.id, r]));
      const bestId = rows[0].aug.id;
      offerModel = {
        hero: c0 ? { name: c0.name, roles: c0.roles.join('/') } : null,
        total: cards.length,
        rows: rows.map((r, i) => ({
          rank: i + 1, id: r.aug.id, name: r.aug.name, icon: r.aug.icon, rarity: r.aug.rarity, tier: r.aug.tier || '',
          score: r.result.score.toFixed(1), recommended: i === 0,
          text: briefReasons(r).slice(0, 2).join(' · '),
        })),
      };
      tip = '推荐选「' + rows[0].aug.name + '」：' + (briefReasons(rows[0])[0] || '');
      // 游戏界面：每张牌下方浮现「推荐选它 / 备选 + 分数 + 短理由」，位置按实际卡框对齐（3、4 张都支持）
      if (hd.showPickBadges) {
        try {
          const badges = cards.map((c) => {
            const r = byId.get(c.id);
            if (!r) return null;
            const xl = c.xl != null ? c.xl : (c.xr != null ? c.xr - 0.16 : 0.1);
            const xr = c.xr != null ? c.xr : xl + 0.16;
            const yt = c.yt != null ? c.yt : 0.165, yb = c.yb != null ? c.yb : 0.655;
            const cw = Math.max(0.05, xr - xl), ch = Math.max(0.12, yb - yt);
            const w = cw * 0.88;
            let l = (xl + xr) / 2 - w / 2;
            l = Math.max(0.004, Math.min(0.996 - w, l));
            // 提示放到刷新键下方（3/4 选一的刷新键固定在屏幕 0.688~0.721 高度），且不压到底部技能栏
            const t = Math.max(yb + 0.012, 0.727);
            const h = Math.min(0.062, Math.max(0.045, 0.792 - t));
            return {
              id: c.id, recommended: c.id === bestId,
              score: r.result.score.toFixed(1), tier: r.aug.tier || '',
              text: briefReasons(r).slice(0, 2).join(' · '),
              l: Math.round(l * 10000) / 10000, t: Math.round(t * 10000) / 10000,
              w: Math.round(w * 10000) / 10000, h: Math.round(h * 10000) / 10000,
            };
          }).filter(Boolean);
          if (badges.length) hd.showPickBadges({ badges });
        } catch (e) { /* 浮层失败不影响其他提示 */ }
      }
    }
    S.offer = ids.slice();
    S.offerModel = offerModel;
    S.offerChampion = c0 ? c0.id : null;
    pushHud(true);
    if (!isUpdate) toast(tip, 4200); // 同一轮里识别补全 / 重抽只静默更新提示
  }

  // 卡片从屏幕消失（玩家已选定 / 关闭界面）→ 收起所有游戏内提示
  function onAugmentEnd() {
    if (!S.offer && !S.offerModel) { if (hd.hidePickBadges) { try { hd.hidePickBadges(); } catch (e) { /* 忽略 */ } } return; }
    S.offer = null; S.offerModel = null; S.lastDetected = null;
    if (hd.hidePickBadges) { try { hd.hidePickBadges(); } catch (e) { /* 忽略 */ } }
    pushHud(true);
  }

  // ---------- 第三步：辅助出装 ----------
  function igRow(x, opt) {
    const it = x.item; opt = opt || {};
    return `<div class="ig-item${x.owned ? ' owned' : ''}">
      <img src="${it.icon}" alt="" loading="lazy">
      <div class="ig-info">
        <div class="ig-name">${opt.rank ? `<span class="ig-rank">${opt.rank}</span>` : ''}${esc(it.name)}<span class="price">${it.price}</span>${x.owned ? '<span class="ig-owned">已有</span>' : ''}</div>
        <div class="ig-reason">${esc(x.reason || '')}</div>
      </div>
      ${opt.tag ? `<span class="ig-tag">${esc(opt.tag)}</span>` : ''}
    </div>`;
  }

  function renderItems() {
    const box = $('#itemGuide');
    const panel = $('#panelItems');
    if (!box) return;
    const sc = panel ? panel.scrollTop : 0;
    const c = champ();
    if (!c) {
      box._sig = '';
      box.innerHTML = `<div class="empty-box">还没有识别到英雄。<br>${S.connected ? '进入<b>选人阶段</b>后会自动识别，并给出这一局的出装。' : '启动 <b>英雄联盟客户端</b> 并进入选人后会识别英雄并自动给出出装。'}</div>`;
      return;
    }
    if (!ITEMS_DATA || !IE) {
      box.innerHTML = '<div class="empty-box">装备数据还没加载，请重新启动悬浮窗。</div>';
      return;
    }
    const lc = S.lcds || {};
    const enemyChamps = (lc.enemyChampions || []).map((id) => CHAMP_BY_ID.get(id)).filter(Boolean);
    const ownedIds = Array.isArray(lc.items) ? lc.items : [];
    const gold = lc.currentGold != null ? Number(lc.currentGold) : null;
    const sig = [c.id, ownedIds.join(','), enemyChamps.map((x) => x.id).join(','), gold != null ? Math.floor(gold / 50) : ''].join('|');
    if (box._sig === sig && box.innerHTML) { if (panel) panel.scrollTop = sc; return; }
    let g;
    try { g = IE.buildGuide(c, ITEMS_DATA, { enemyChamps, ownedIds, gold }); }
    catch (e) { console.error('ITEM-GUIDE-ERR ' + (e && e.stack ? e.stack : e)); box.innerHTML = '<div class="empty-box">出装计算失败，请重新启动悬浮窗。</div>'; return; }
    box._sig = sig;

    let nextHtml = '';
    if (g.next) {
      const nx = g.next, it = nx.item;
      let goldTxt;
      if (nx.gold == null) goldTxt = '按推荐顺序购买';
      else if (nx.affordable) goldTxt = `金币够（现有 ${nx.gold}）`;
      else goldTxt = `还差 ${nx.diff} 金币（现有 ${nx.gold}）`;
      nextHtml = `<div class="ig-next">
        <img src="${it.icon}" alt="" loading="lazy">
        <div class="ig-info">
          <div class="ig-next-k">下一件 · ${nx.from === 'core' ? '核心装' : '情境装'} · <span class="${nx.gold != null && nx.affordable ? 'ok' : nx.gold != null ? 'need' : ''}">${goldTxt}</span></div>
          <div class="ig-name">${esc(it.name)}<span class="price">${it.price}</span></div>
          <div class="ig-reason">${esc(nx.reason || '')}</div>
        </div>
      </div>`;
    } else {
      nextHtml = `<div class="ig-next done"><div class="ig-info"><div class="ig-next-k">出装完成</div><div class="ig-reason">核心三件与推荐情境装都已拥有</div></div></div>`;
    }

    const starterRows = [];
    if (g.starter) starterRows.push(igRow(g.starter, { tag: '出门' }));
    if (g.boots) starterRows.push(igRow(g.boots, { tag: '鞋子' }));
    const enemyLine = g.enemyText ? `敌方：${esc(g.enemyText)}` : '进对局后按敌方阵容自动调整';

    let html = nextHtml;
    html += `<div class="ig-sec"><div class="ig-h">出门装 ＋ 鞋子<span class="ig-sub">${g.enemy ? enemyLine : '通用开局'}</span></div>${starterRows.join('')}<div class="ig-note">出门可再带 生命药水 / 复用型药水</div></div>`;
    html += `<div class="ig-sec"><div class="ig-h">核心三件<span class="ig-sub">按顺序买</span></div>${g.core.map((x, i) => igRow(x, { rank: i + 1 })).join('')}</div>`;
    html += `<div class="ig-sec"><div class="ig-h">情境装<span class="ig-sub">${enemyLine}</span></div>${g.situational.map((x) => igRow(x, { tag: x.label })).join('') || '<div class="ig-note">暂无额外情境装</div>'}</div>`;
    html += `<div class="ig-note" style="text-align:center;padding:2px 0 4px">Patch ${esc(META.patch)} · 仅作建议，按对局实际调整</div>`;
    box.innerHTML = html;
    if (panel) panel.scrollTop = sc;
  }

  // ---------- 英雄选择器 ----------
  function renderPicker(filter) {
    const q = (filter || '').trim().toLowerCase();
    const list = CHAMPS.filter((c) => !q || (c.name + ' ' + c.title + ' ' + c.id).toLowerCase().includes(q));
    const cur = champ();
    $('#pickerGrid').innerHTML = list.length
      ? list.map((c) => `<button class="pitem${cur && cur.id === c.id ? ' on' : ''}" data-pick="${c.id}" title="${esc(c.title)} · ${esc(c.name)}">
          <img src="${c.icon}" alt="" loading="lazy"><span>${esc(c.name)}</span></button>`).join('')
      : '<div class="empty-box" style="grid-column:1/-1">没有匹配的英雄</div>';
  }

  function openPicker() {
    $('#picker').hidden = false;
    $('#pickerSearch').value = '';
    renderPicker('');
    setTimeout(() => $('#pickerSearch').focus(), 30);
  }
  function closePicker() { $('#picker').hidden = true; }

  // ---------- 数据绑定 ----------
  function applyState(s) {
    S.connected = !!s.connected;
    S.phase = s.phase || 'None';
    S.note = s.note || '';
    S.lcds = s.lcds || null;
    S.source = s.source || null;
    S.needAdmin = !!s.needAdmin;
    if (Array.isArray(s.picked) && s.picked.length && !S.picked.length) {
      S.picked = s.picked.map(Number).filter((id) => AUG_BY_ID.has(id));
      S.pickedChampion = s.championId || null;
    }
    const incoming = s.championId || null;
    if (incoming !== S.autoChampionId) {
      S.autoChampionId = incoming;
      if (incoming) S.manualOverride = false;
      S.openId = null;
      S.lastDetected = null;
      S.offer = null; S.offerModel = null;
      syncPickedWithChampion();
    }
    if (S.panelVisible) {
      renderStatus(); renderAdminBar(); renderPicked(); renderHero(); renderList(); renderCompare();
      if (S.tab === 'items') renderItems();
    }
    pushHud();
  }

  // 打开详细面板时一次性补齐所有页签（平时面板隐藏不重绘，避免 CPU 浪费）
  function refreshPanel() {
    S.panelVisible = true;
    renderMode(); renderStatus(); renderAdminBar(); renderPicked(); renderHero(); chipsHtml(); renderList(); renderCompare();
    if (S.tab === 'items') { const g = $('#itemGuide'); if (g) g._sig = ''; renderItems(); }
  }

  let modeReady = false;
  function applyMode(m) {
    const prev = S.interactive;
    S.interactive = !!(m && m.interactive);
    renderMode();
    if (modeReady && prev !== S.interactive) {
      toast(S.interactive ? '已恢复鼠标点击，按钮可用了' : '已切到点击穿透：用托盘菜单或重新打开面板恢复');
    }
  }

  function bind() {
    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    $('#rarityChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-rarity]'); if (!b) return;
      S.rarity = b.dataset.rarity; S.openId = null;
      chipsHtml(); renderList();
    });
    $('#recList').addEventListener('click', (e) => {
      const pk = e.target.closest('[data-pick]');
      if (pk) { e.stopPropagation(); pickAug(Number(pk.dataset.pick)); return; }
      const add = e.target.closest('[data-add]');
      if (add) { e.stopPropagation(); addToCompare(Number(add.dataset.add)); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) { const id = Number(tg.dataset.toggle); S.openId = S.openId === id ? null : id; renderList(); }
    });
    $('#cmpResults').addEventListener('click', (e) => {
      const pk = e.target.closest('[data-pick]');
      if (pk) pickAug(Number(pk.dataset.pick));
    });
    $('#pickedChips').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-unpick]');
      if (rm) unpick(Number(rm.dataset.unpick));
    });
    $('#pickedClear').addEventListener('click', clearPicked);
    $('#cmpSlots').addEventListener('change', (e) => {
      const sel = e.target.closest('.slot-sel'); if (!sel) return;
      const idx = Number(sel.dataset.slot);
      const val = sel.value ? Number(sel.value) : null;
      if (val) { const dup = S.slots.indexOf(val); if (dup !== -1 && dup !== idx) S.slots[dup] = null; }
      S.slots[idx] = val;
      renderCompare(); renderList();
    });
    $('#cmpSlots').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-remove]'); if (!rm) return;
      S.slots[Number(rm.dataset.remove)] = null;
      renderCompare(); renderList();
    });
    $('#btnMode').addEventListener('click', () => hd.setInteractive(!S.interactive));
    $('#btnAdmin').addEventListener('click', async () => {
      if (!hd.relaunchAdmin) return;
      try {
        const r = await hd.relaunchAdmin();
        if (r && r.ok) toast('正在以管理员身份重启，请在弹出的系统窗口点“是”');
        else toast((r && r.error) || '未能以管理员身份重启');
      } catch (e) { toast('未能以管理员身份重启'); }
    });
    $('#btnHide').addEventListener('click', () => hd.hide());
    $('#btnQuit').addEventListener('click', () => hd.quit());

    $('#btnChange').addEventListener('click', openPicker);
    $('#pickerClose').addEventListener('click', closePicker);
    $('#pickerSearch').addEventListener('input', (e) => renderPicker(e.target.value));
    $('#pickerGrid').addEventListener('click', (e) => {
      const it = e.target.closest('[data-pick]'); if (!it) return;
      const id = it.dataset.pick;
      if (S.manualOverride && S.manualChampionId === id) { S.manualOverride = false; S.manualChampionId = null; }
      else { S.manualChampionId = id; S.manualOverride = true; }
      S.openId = null;
      closePicker();
      syncPickedWithChampion();
      S.lastDetected = null;
      S.offer = null; S.offerModel = null;
      renderHero(); renderPicked(); renderList(); renderCompare();
      if (S.tab === 'items') { $('#itemGuide')._sig = ''; renderItems(); }
      pushHud(true);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#picker').hidden) closePicker(); });
  }

  async function boot() {
    bind();
    chipsHtml();
    let init = null;
    try { init = await hd.getInit(); } catch (e) { init = null; }
    if (init) {
      S.interactive = !!init.interactive;
      S.elevated = !!init.elevated;
      S.panelVisible = !!init.panelVisible;
      if (init.state) {
        S.connected = !!init.state.connected;
        S.phase = init.state.phase || 'None';
        S.note = init.state.note || '';
        S.autoChampionId = init.state.championId || null;
        S.source = init.state.source || null;
        S.lcds = init.state.lcds || null;
        S.needAdmin = !!init.state.needAdmin;
      }
      const hk = init.hotkeys || {};
      if (hk.interactive || hk.visible || hk.capture) {
        const kb = (k) => k.split('+').map((x) => '<kbd>' + esc(x) + '</kbd>').join('+');
        document.querySelectorAll('.foot span').forEach((sp) => {
          if (sp.textContent.includes('详细面板') && hk.interactive) sp.innerHTML = kb(hk.interactive) + ' 详细面板';
          if (sp.textContent.includes('显隐') && hk.visible) sp.innerHTML = kb(hk.visible) + ' 提示显隐';
          if (sp.textContent.includes('截图') && hk.capture) sp.innerHTML = kb(hk.capture) + ' 截图';
        });
      }
      if (init.hotkeysOk && init.hotkeysOk.interactive === false) {
        setTimeout(() => toast('Alt+X 热键被占用，可用顶栏按钮或托盘菜单切换'), 600);
      }
    }
    // 恢复本局已选记录（按英雄校验，换英雄自动清空）
    const saved = loadPicked();
    if (saved) { S.picked = saved.ids.filter((id) => AUG_BY_ID.has(id)); S.pickedChampion = saved.champId || null; }
    if (init && init.state && Array.isArray(init.state.picked) && init.state.picked.length) {
      S.picked = init.state.picked.map(Number).filter((id) => AUG_BY_ID.has(id));
      S.pickedChampion = S.autoChampionId || null;
    }
    syncPickedWithChampion();
    $('#patchMini').textContent = 'PATCH ' + META.patch;
    hd.onState(applyState);
    hd.onMode(applyMode);
    modeReady = true;
    if (hd.onAugmentDetect) hd.onAugmentDetect(onAugmentDetect);
    if (hd.onAugmentEnd) hd.onAugmentEnd(onAugmentEnd);
    if (hd.onPanelVisible) hd.onPanelVisible((v) => { if (v) refreshPanel(); else S.panelVisible = false; });
    if (hd.onWinModeWarn) hd.onWinModeWarn(() => {
      toast('游戏是「独占全屏」，提示盖不到游戏上：请把 设置 → 视频 → 窗口模式 改成「无边框」');
    });
    if (hd.onPickIndex) hd.onPickIndex((idx) => {
      const id = (S.lastDetected && S.lastDetected[idx]) || S.slots[idx];
      if (!id) { toast('还没有识别到三选一，或这张已记录过'); return; }
      pickAug(id);
    });
    if (hd.onCaptured) hd.onCaptured((info) => {
      if (info && info.ok) { const base = String(info.file || '').split(/[\\/]/).pop(); toast('截图已保存：haidou/calib/' + base); }
      else toast('截图失败：' + ((info && info.error) || '未知原因'));
    });
    renderMode(); renderStatus(); renderAdminBar(); renderPicked(); renderHero(); chipsHtml(); renderList(); renderCompare();
    pushHud(true);
    // 浏览器预览专用：?demo=1&champ=Annie&tab=cmp&s=1030,3086,1004&open=1048
    if (!window.hd && mockQ) {
      const sParam = mockQ.get('s');
      if (sParam) {
        const ids = sParam.split(',').map(Number).filter((id) => AUG_BY_ID.has(id)).slice(0, 4);
        S.slots = [ids[0] || null, ids[1] || null, ids[2] || null, ids[3] || null];
      }
      const pk = mockQ.get('picked');
      if (pk) { S.picked = pk.split(',').map(Number).filter((id) => AUG_BY_ID.has(id)); S.pickedChampion = champ() ? champ().id : null; renderPicked(); }
      const open = Number(mockQ.get('open'));
      if (open && AUG_BY_ID.has(open)) S.openId = open;
      if (mockQ.get('tab') === 'cmp') switchTab('cmp');
      if (mockQ.get('tab') === 'items') switchTab('items');
      renderList(); renderCompare();
      if (S.tab === 'items') renderItems();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
