/* 海斗助手 · 游戏内「选海克斯」提示条（只在海克斯三选一/四选一出现时显示，选完自动消失） */
(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s) => document.getElementById(s);
  window.addEventListener('error', (ev) => { try { console.error('HUD-ERR ' + ev.message + ' @' + ev.lineno); } catch (e) { /* 忽略 */ } });

  function render(data) {
    data = data || {};
    const hud = $('hud'), pickBox = $('pickBox');
    if (!hud || !pickBox) return;
    const offer = Array.isArray(data.offer) ? data.offer : [];
    if (!offer.length) { hud.hidden = true; pickBox.hidden = true; return; }
    hud.hidden = false;

    // 独占全屏时任何悬浮层都盖不到游戏上（只能切回桌面才看得见）→ 明确告诉玩家怎么改
    const fw = $('fsWarn');
    if (fw) {
      if (data.fullscreenWarn) {
        fw.hidden = false;
        fw.innerHTML = '<b>提示盖不到游戏上？</b> 游戏是「独占全屏」：按 ESC → 设置 → 视频 → 窗口模式 改成「无边框」';
      } else fw.hidden = true;
    }

    pickBox.hidden = false;
    $('pkHero').textContent = data.hero ? (data.hero.name + ' · ' + data.hero.roles) : '';
    const picked = Array.isArray(data.picked) ? data.picked : [];
    $('pkPicked').innerHTML = picked.length
      ? '<span class="pk-pk-lab">已选</span>' + picked.map((a) => `<span class="pk-chip"><img src="${esc(a.icon)}" alt=""><span>${esc(a.name)}</span></span>`).join('')
      : '';

    $('pkCards').innerHTML = offer.map((r) => {
      const win = !!r.recommended;
      return `<div class="oc${win ? ' win' : ''}">
        <img class="oc-ico" src="${esc(r.icon)}" alt="">
        <div class="oc-body">
          <div class="oc-l1">
            <span class="oc-nm">${esc(r.name)}</span>
            <span class="oc-rar rar-${esc(r.rarity)}">${esc(r.rarity || '')}</span>
            ${r.tier ? `<span class="oc-tier">${esc(r.tier)}</span>` : ''}
          </div>
          <div class="oc-l2">
            ${win ? '<span class="oc-win">推荐选它</span>' : '<span class="oc-alt">备选</span>'}
            <span class="oc-sc"><b>${esc(String(r.score))}</b>分</span>
          </div>
          <div class="oc-rs">${esc(r.text || '')}</div>
        </div>
      </div>`;
    }).join('');

    const nx = data.items && data.items.next;
    const foot = $('pkFoot');
    if (nx) {
      foot.hidden = false;
      foot.innerHTML = `<span class="pf-k">下一件出装</span><img src="${esc(nx.icon)}" alt=""><span class="pf-nm">${esc(nx.name)}</span>` +
        `<span class="pf-price">${esc(String(nx.price))}</span><span class="pf-gold">${esc(nx.goldText || '')}</span>` +
        (nx.reason ? `<span class="pf-rs">· ${esc(nx.reason)}</span>` : '');
    } else { foot.hidden = true; foot.innerHTML = ''; }

    // 把实际内容高度告诉主进程（窗口高度与位置按它来算，保证整条稳稳落在卡片上方）
    const report = () => {
      try {
        const h = Math.ceil(hud.getBoundingClientRect().height);
        if (h > 0 && window.hud && window.hud.setHeight) window.hud.setHeight(h);
      } catch (e) { /* 忽略 */ }
    };
    report();
    requestAnimationFrame(report);
  }

  if (window.hud && window.hud.onData) window.hud.onData(render);
  else {
    // 浏览器预览：hud.html?demo=1[&n=4][&fs=1]
    const q = new URLSearchParams(location.search);
    if (q.get('demo') === '1') {
      document.body.classList.add('in-browser', 'demo');
      const n = Math.max(2, Math.min(4, Number(q.get('n') || 4)));
      const all = [
        { rank: 1, name: '关键暴击', icon: 'assets/aug-lg/1004.png', rarity: '黄金', tier: 'T0', score: '46.3', recommended: true, text: '契合暴击、攻击力 · 联动「小蜜蜂」+4.6' },
        { rank: 2, name: '闪现向前', icon: 'assets/aug-lg/1030.png', rarity: '白银', tier: 'T1', score: '45.4', recommended: false, text: '契合攻速、攻击力' },
        { rank: 3, name: '缩小射线', icon: 'assets/aug-lg/1415.png', rarity: '黄金', tier: 'T1', score: '41.2', recommended: false, text: '契合攻击力 · 注意：法强收益有限' },
        { rank: 4, name: '虚幻武器', icon: 'assets/aug-lg/3086.png', rarity: '棱彩', tier: 'T4', score: '38.9', recommended: false, text: '契合暴击、攻击力' },
      ];
      render({
        fullscreenWarn: q.get('fs') === '1',
        hero: { name: '蔚', roles: '战士/刺客' },
        picked: [{ name: '小蜜蜂！！！', icon: 'assets/aug-lg/3086.png' }],
        offer: all.slice(0, n),
        items: { next: { name: '岚切', icon: 'assets/items/3031.png', price: 3200, goldText: '还差 1592 金币（现有 1608）', reason: '补攻速、补攻击力' } },
      });
    }
  }
})();
