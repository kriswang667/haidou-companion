/* 海斗助手 · 界面逻辑（第一步：英雄适配） */
(function () {
  'use strict';

  const META = window.HD_META;
  const CHAMPIONS = window.HD_CHAMPIONS;
  const AUGMENTS = window.HD_AUGMENTS;
  const E = window.HDEngine;
  const AUG_BY_ID = new Map(AUGMENTS.map((a) => [a.id, a]));
  const CHAMP_BY_ID = new Map(CHAMPIONS.map((c) => [c.id, c]));

  const ROLE_FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'Mage', label: '法师' },
    { key: 'Fighter', label: '战士' },
    { key: 'Assassin', label: '刺客' },
    { key: 'Tank', label: '坦克' },
    { key: 'Marksman', label: '射手' },
    { key: 'Support', label: '辅助' },
  ];
  const RARITIES = ['全部', '白银', '黄金', '棱彩'];
  const PARTYPE_CN = { 法力: '法力', 能量: '能量', 无: '无消耗', 怒气: '怒气', 护盾: '护盾', 生命: '生命' };

  const state = {
    champId: CHAMPIONS[0] ? CHAMPIONS[0].id : null,
    role: 'all',
    search: '',
    rarity: '全部',
    tab: 'list',
    openId: null,
    slots: [null, null, null, null],
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const champ = () => CHAMP_BY_ID.get(state.champId);
  const tierClass = (t) => (/^T[0-4]$/.test(t) ? 'tier-' + t : 'tier-none');

  function scoreClass(score) {
    if (score >= 65) return 'score-hi';
    if (score >= 52) return 'score-mid';
    return 'score-lo';
  }

  let toastTimer = null;
  function toast(msg) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
  }

  // ---------- 静态区域 ----------

  function renderStaticText() {
    $('#patchPill').textContent = 'PATCH ' + META.patch;
    $('#datePill').textContent = '数据 ' + META.dataDate;
    $('#champCount').textContent = META.championCount + ' 位英雄';
    $('#formula').textContent = `推荐分 = 英雄契合 ${Math.round(E.WEIGHTS.fit * 100)}% + 版本强度 ${Math.round(E.WEIGHTS.prior * 100)}%`;
    $('#disclaimer').textContent =
      `本工具为第三方玩家辅助工具，与 Riot Games 无隶属关系。` +
      `当前收录 ${META.augmentCount} 个有公开统计的海克斯（${META.modeName}，队列 ${META.queueId}），另有 ${META.skippedAugments.length} 个新增强化暂无公开数据暂未纳入。` +
      `英雄与图标素材来自 Riot Data Dragon ${META.ddragonVersion} 与 CommunityDragon；胜率、选择率等来自公开对局统计整理（${META.dataDate}），会随版本变化。` +
      `推荐结果仅为参考，不保证胜负；程序不会读取游戏内存、不会注入客户端，也不会替你做出选择。`;
  }

  function renderRoleChips() {
    $('#roleChips').innerHTML = ROLE_FILTERS.map((r) =>
      `<button class="chip${state.role === r.key ? ' active' : ''}" data-role="${r.key}">${r.label}</button>`
    ).join('');
  }

  function renderRarityChips() {
    $('#rarityChips').innerHTML = RARITIES.map((r) => {
      const n = r === '全部' ? AUGMENTS.length : AUGMENTS.filter((a) => a.rarity === r).length;
      return `<button class="chip${state.rarity === r ? ' active' : ''}" data-rarity="${r}">${r} <span style="opacity:.65">${n}</span></button>`;
    }).join('');
  }

  function filteredChampions() {
    const q = state.search.trim().toLowerCase();
    return CHAMPIONS.filter((c) => {
      if (state.role !== 'all' && !c.tags.includes(state.role)) return false;
      if (!q) return true;
      return (c.name + ' ' + c.title + ' ' + c.id + ' ' + c.roles.join(' ')).toLowerCase().includes(q);
    });
  }

  function renderChampionGrid() {
    const list = filteredChampions();
    const grid = $('#champGrid');
    if (!list.length) {
      grid.innerHTML = '<div class="empty" style="grid-column:1/-1">没有匹配的英雄，换个关键词试试</div>';
      return;
    }
    grid.innerHTML = list.map((c) =>
      `<button class="champ-item${c.id === state.champId ? ' active' : ''}" data-champ="${c.id}" title="${esc(c.title)} · ${esc(c.name)}">
        <img src="${c.icon}" alt="${esc(c.name)}" loading="lazy"><span>${esc(c.name)}</span>
      </button>`
    ).join('');
  }

  function renderHero() {
    const c = champ();
    if (!c) return;
    $('#heroAvatar').src = c.icon;
    $('#heroAvatar').alt = c.name;
    $('#heroName').textContent = c.name;
    $('#heroName').title = c.title + ' ' + c.name;
    const rangeTxt = c.range >= 325 ? '远程' : '近战';
    $('#heroSub').innerHTML =
      c.roles.map((r) => `<span class="role-tag">${r}</span>`).join('') +
      `<span>称号：${esc(c.title)}</span><span>${rangeTxt} · 射程 ${c.range} · ${PARTYPE_CN[c.partype] || esc(c.partype)}</span>`;
  }

  function renderDossier() {
    const c = champ();
    const box = $('#dossier');
    if (!c) { box.innerHTML = ''; return; }
    const skip = new Set(['ranged', 'melee', 'ult']);
    const traits = Object.entries(c.traits)
      .filter(([k, v]) => !skip.has(k) && v > 0.05)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    box.innerHTML = `
      <div class="dossier-top">
        <span class="dossier-title">${esc(c.name)} 的收益画像</span>
        <span class="dossier-tag">${c.tags[0] === 'Mage' ? '法系' : c.roles[0]}</span>
      </div>
      ${traits.map(([k, v]) => `
        <div class="trait-row">
          <span class="tl">${E.TRAIT_LABEL[k]}</span>
          <span class="tb"><i style="width:${Math.round(v * 100)}%"></i></span>
          <span class="tv">${Math.round(v * 100)}</span>
        </div>`).join('')}
      <div class="dossier-meta">
        <span>数值越高，对应方向的海克斯越容易吃到收益</span>
      </div>`;
  }

  // ---------- 推荐列表 ----------

  function reasonHtml(reasons, limit) {
    const list = (reasons || []).slice(0, limit || 2);
    if (!list.length) return '';
    return `<ul class="reasons">${list.map((r) =>
      `<li class="${r.startsWith('注意') ? 'warn' : ''}">${esc(r)}</li>`).join('')}</ul>`;
  }

  function pickCard(row, rank) {
    const a = row.aug, r = row.result;
    return `
      <article class="pick-card r-${a.rarity}" data-id="${a.id}">
        <span class="pick-rank">TOP ${rank}</span>
        <div class="pick-head">
          <img class="aug-icon lg" src="${a.icon}" alt="" loading="lazy">
          <div>
            <div class="name">${esc(a.name)}</div>
            <div class="pick-tags">
              <span class="rarity rarity-${a.rarity}">${a.rarity}</span>
              <span class="tier ${tierClass(a.tier)}">${a.tier}</span>
              ${a.universal ? '<span class="alt-tag">万金油</span>' : ''}
            </div>
          </div>
        </div>
        <p class="pick-desc">${esc(a.desc)}</p>
        ${reasonHtml(r.reasons, 2)}
        <div class="pick-foot">
          <div>
            <div class="score-box ${scoreClass(r.score)}" style="text-align:left;display:flex;align-items:baseline;gap:6px">
              <b>${r.score.toFixed(1)}</b><span>推荐分</span>
            </div>
            <div class="stat-inline">契合 <b>${Math.round(r.fit * 100)}%</b> · 强度 <b>${Math.round(r.prior * 100)}%</b> · 胜率 <b>${a.win.toFixed(1)}%</b></div>
          </div>
          <button class="btn add-cmp" data-add="${a.id}">加入对比</button>
        </div>
      </article>`;
  }

  function recItem(row, rank) {
    const a = row.aug, r = row.result;
    const open = state.openId === a.id;
    const firstReason = r.reasons[0] || '';
    return `
      <div class="rec-item${open ? ' open' : ''}" data-id="${a.id}">
        <div class="rec-main" data-toggle="${a.id}">
          <span class="rec-rank">${rank}</span>
          <img class="aug-icon sm" src="${a.icon}" alt="" loading="lazy">
          <div class="rec-body">
            <div class="rec-line1">
              <span class="rec-name">${esc(a.name)}</span>
              <span class="rarity rarity-${a.rarity}">${a.rarity}</span>
              <span class="tier ${tierClass(a.tier)}">${a.tier}</span>
              ${a.universal ? '<span class="alt-tag">万金油</span>' : ''}
            </div>
            <div class="rec-desc">${esc(a.desc)}</div>
            ${firstReason ? `<div class="rec-reason">${esc(firstReason.replace(/^注意：/, '注意：'))}</div>` : ''}
          </div>
          <div class="score-box ${scoreClass(r.score)}"><b>${r.score.toFixed(1)}</b><span>推荐分</span></div>
          <div class="rec-actions"><button class="btn add-cmp" data-add="${a.id}">对比</button></div>
        </div>
        <div class="rec-detail">
          <p class="full-desc">${esc(a.desc)}</p>
          <div class="metric-row">
            <div class="metric"><span>英雄契合</span><b>${Math.round(r.fit * 100)}%</b></div>
            <div class="metric"><span>版本强度</span><b>${Math.round(r.prior * 100)}%</b></div>
            <div class="metric"><span>胜率</span><b>${a.win.toFixed(1)}%</b></div>
            <div class="metric"><span>选择率</span><b>${a.pick.toFixed(1)}%</b></div>
          </div>
          ${reasonHtml(r.reasons, 5)}
          <div class="stat-inline" style="margin-top:8px">
            数据：${a.tier} · 胜率 ${a.win.toFixed(1)}% · 选择率 ${a.pick.toFixed(1)}% · 适配 ${a.heroes} 位英雄 · 版本 Patch ${META.patch}
          </div>
        </div>
      </div>`;
  }

  function renderList() {
    const c = champ();
    if (!c) return;
    const picked = state.slots.map((id) => (id ? AUG_BY_ID.get(id) : null)).filter(Boolean);
    const rows = E.rankAugments(c, AUGMENTS, {
      rarity: state.rarity === '全部' ? null : state.rarity,
      picked: picked,
    });
    const top = rows.slice(0, 3);
    const rest = rows.slice(3);
    $('#topPicks').innerHTML = top.map((row, i) => pickCard(row, i + 1)).join('');
    $('#recList').innerHTML = rest.length
      ? rest.map((row, i) => recItem(row, i + 4)).join('')
      : '<div class="empty">这个稀有度下暂时没有更多海克斯了</div>';
    $('#listCount').textContent = `${c.name} · 共 ${rows.length} 个${state.rarity === '全部' ? '' : state.rarity}海克斯，按推荐分从高到低`;
  }

  // ---------- 三选一对比 ----------

  function buildSlotOptions() {
    const order = ['白银', '黄金', '棱彩'];
    return order.map((rar) => {
      const items = AUGMENTS.filter((a) => a.rarity === rar).sort((x, y) => {
        const t = (a) => (a.tier && a.tier[1] >= '0' && a.tier[1] <= '4' ? +a.tier[1] : 9);
        return t(x) - t(y) || y.pick - x.pick || x.name.localeCompare(y.name, 'zh-Hans-CN');
      });
      return `<optgroup label="${rar}">` + items.map((a) => `<option value="${a.id}">${esc(a.name)}${a.tier && a.tier !== '—' ? ' · ' + a.tier : ''}</option>`).join('') + '</optgroup>';
    }).join('');
  }

  function renderCompareSlots() {
    const opts = buildSlotOptions();
    $('#compareSlots').innerHTML = state.slots.map((id, i) =>
      `<label class="slot">
        <span class="slot-label"><span>选项 ${i + 1}${i < 3 ? '' : ' · 可选'}</span>${id ? `<a href="javascript:void(0)" data-clear-slot="${i}" style="color:var(--faint)">移除</a>` : ''}</span>
        <select class="slot-select${id ? ' filled' : ''}" data-slot="${i}">
          <option value="">— 选择海克斯 —</option>${opts}
        </select>
      </label>`
    ).join('');
    state.slots.forEach((id, i) => {
      const sel = $(`select[data-slot="${i}"]`);
      if (sel) sel.value = id ? String(id) : '';
    });
    const n = state.slots.filter(Boolean).length;
    const badge = $('#cmpBadge');
    badge.textContent = n;
    badge.classList.toggle('on', n > 0);
    $('#compareHint').textContent = n < 2
      ? `至少放入 2 个海克斯开始对比（已放入 ${n} 个）`
      : `已放入 ${n} 个选项 · 按当前英雄适配实时排序`;
  }

  function renderCompareResults() {
    const c = champ();
    const offered = state.slots.map((id) => (id ? AUG_BY_ID.get(id) : null)).filter(Boolean);
    const box = $('#compareResults');
    if (offered.length < 2) {
      box.innerHTML = `<div class="empty">${offered.length === 0 ? '还没有放入海克斯' : '再放入 1 个海克斯就能开始对比'}。<br>把游戏里出现的三个选项依次填进上面的「选项 1 / 2 / 3」，这里会给出排序和理由。</div>`;
      return;
    }
    const rows = E.compareAugments(c, offered, {});
    box.innerHTML = `
      <div class="list-head"><span>${esc(c.name)} 的对比结果</span><span class="dim">第一步仅按「英雄适配 + 版本强度」；已选海克斯联动将在第二步加入</span></div>` +
      rows.map((row, i) => {
        const a = row.aug, r = row.result, win = i === 0;
        return `
        <div class="cmp-card${win ? ' winner' : ''}">
          <div class="cmp-order">${win ? '1' : i + 1}</div>
          <img class="aug-icon md" src="${a.icon}" alt="" loading="lazy">
          <div class="cmp-body">
            <div class="cmp-title">
              <span class="name">${esc(a.name)}</span>
              <span class="rarity rarity-${a.rarity}">${a.rarity}</span>
              <span class="tier ${tierClass(a.tier)}">${a.tier}</span>
              ${win ? '<span class="winner-tag">推荐选它</span>' : '<span class="alt-tag">备选</span>'}
            </div>
            <div class="cmp-desc">${esc(a.desc)}</div>
            ${reasonHtml(r.reasons, 3)}
            <div class="cmp-metrics">
              <span>英雄契合 <b>${Math.round(r.fit * 100)}%</b></span>
              <span>版本强度 <b>${Math.round(r.prior * 100)}%</b></span>
              <span>胜率 <b>${a.win.toFixed(1)}%</b></span>
              <span>选择率 <b>${a.pick.toFixed(1)}%</b></span>
            </div>
          </div>
          <div class="score-box ${scoreClass(r.score)}"><b>${r.score.toFixed(1)}</b><span>推荐分</span></div>
        </div>`;
      }).join('');
  }

  function renderCompare() {
    renderCompareSlots();
    renderCompareResults();
  }

  // 把当前状态写进 URL hash，方便刷新保留 / 分享同一组对比（不经过服务器）
  function updateHash() {
    const parts = [];
    if (state.champId) parts.push('champ=' + encodeURIComponent(state.champId));
    if (state.tab === 'compare') parts.push('tab=compare');
    if (state.rarity !== '全部') parts.push('rarity=' + encodeURIComponent(state.rarity));
    const s = state.slots.filter(Boolean);
    if (s.length) parts.push('s=' + s.join(','));
    try { history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname + location.search); } catch (e) { /* file:// 下忽略 */ }
  }

  function applyHash() {
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return;
    const params = new URLSearchParams(raw);
    const cid = params.get('champ');
    if (cid && CHAMP_BY_ID.has(cid)) state.champId = cid;
    if (params.get('tab') === 'compare') state.tab = 'compare';
    const rar = params.get('rarity');
    if (rar && RARITIES.includes(rar)) state.rarity = rar;
    const s = params.get('s');
    if (s) {
      const ids = s.split(',').map(Number).filter((id) => AUG_BY_ID.has(id));
      state.slots = [ids[0] || null, ids[1] || null, ids[2] || null, ids[3] || null];
    }
  }

  function addToCompare(id, silent) {
    if (state.slots.includes(id)) { toast('这个海克斯已经在对比栏里了'); switchTab('compare'); return; }
    const idx = state.slots.findIndex((s) => !s);
    if (idx === -1) { toast('对比栏已满（4 个），先移除一个再添加'); switchTab('compare'); return; }
    state.slots[idx] = id;
    renderCompare();
    if (!silent) { switchTab('compare'); updateHash(); toast(`已加入对比（${state.slots.filter(Boolean).length}/4）`); }
  }

  function clearSlot(i) {
    state.slots[i] = null;
    renderCompare();
    renderList();
    updateHash();
  }

  // ---------- 切换与事件 ----------

  function switchTab(tab) {
    state.tab = tab;
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $('#tab-list').hidden = tab !== 'list';
    $('#tab-compare').hidden = tab !== 'compare';
    updateHash();
  }

  function setChampion(id) {
    if (!CHAMP_BY_ID.has(id)) return;
    state.champId = id;
    state.openId = null;
    renderChampionGrid();
    renderHero();
    renderDossier();
    renderList();
    renderCompareResults();
    if (state.tab === 'compare') renderCompare();
    updateHash();
  }

  function bindEvents() {
    $('#champSearch').addEventListener('input', (e) => { state.search = e.target.value; renderChampionGrid(); });

    $('#roleChips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-role]'); if (!btn) return;
      state.role = btn.dataset.role;
      renderRoleChips(); renderChampionGrid();
    });

    $('#rarityChips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rarity]'); if (!btn) return;
      state.rarity = btn.dataset.rarity;
      state.openId = null;
      renderRarityChips(); renderList();
    });

    $('#champGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-champ]'); if (!btn) return;
      setChampion(btn.dataset.champ);
    });

    $$('.tab').forEach((b) => b.addEventListener('click', () => {
      switchTab(b.dataset.tab);
      if (b.dataset.tab === 'compare') renderCompare();
    }));

    // 推荐区：展开详情 / 加入对比
    const listRoot = $('.content');
    listRoot.addEventListener('click', (e) => {
      const add = e.target.closest('[data-add]');
      if (add) { e.stopPropagation(); addToCompare(Number(add.dataset.add)); return; }
      const toggle = e.target.closest('[data-toggle]');
      if (toggle) {
        const id = Number(toggle.dataset.toggle);
        state.openId = state.openId === id ? null : id;
        renderList();
      }
    });

    // 对比区：下拉选择 / 清空 / 移除单个
    $('#compareSlots').addEventListener('change', (e) => {
      const sel = e.target.closest('select[data-slot]'); if (!sel) return;
      const idx = Number(sel.dataset.slot);
      const val = sel.value ? Number(sel.value) : null;
      if (val) {
        const dup = state.slots.indexOf(val);
        if (dup !== -1 && dup !== idx) state.slots[dup] = null;
      }
      state.slots[idx] = val;
      renderCompare();
      renderList();
      updateHash();
    });
    $('#compareSlots').addEventListener('click', (e) => {
      const a = e.target.closest('[data-clear-slot]'); if (!a) return;
      e.preventDefault();
      clearSlot(Number(a.dataset.clearSlot));
    });
    $('#clearCompare').addEventListener('click', () => {
      state.slots = [null, null, null, null];
      renderCompare();
      renderList();
      updateHash();
      toast('已清空对比栏');
    });
  }

  function init() {
    applyHash();
    renderStaticText();
    renderRoleChips();
    renderRarityChips();
    renderChampionGrid();
    renderHero();
    renderDossier();
    renderList();
    renderCompare();
    bindEvents();
    switchTab(state.tab);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
