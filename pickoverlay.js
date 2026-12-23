(function () {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.addEventListener('error', (ev) => { try { console.error('PICK-ERR ' + ev.message); } catch (e) { /* 忽略 */ } });

  const pct = (v) => (Math.max(0, Math.min(1, Number(v) || 0)) * 100).toFixed(3) + '%';

  function render(payload) {
    const badges = (payload && payload.badges) || [];
    const box = document.getElementById('badges');
    if (!box) return;
    box.innerHTML = badges.map((b) => {
      const win = !!b.recommended;
      // 位置由识别到的卡片框换算成屏幕百分比（l/t/w/h 为 0~1 比例）
      const style = (b.w != null && b.h != null)
        ? ` style="left:${pct(b.l)};top:${pct(b.t)};width:${pct(b.w)};height:${pct(b.h)}"`
        : '';
      return `<div class="pb ${win ? 'win' : 'alt'}"${style}>
        <div class="pb-top">
          <span class="pb-k">${win ? '推荐选它' : '备选'}</span>
          ${b.tier ? `<span class="pb-tier">${esc(b.tier)}</span>` : ''}
          <span class="pb-score"><b>${esc(String(b.score))}</b>分</span>
        </div>
        <div class="pb-rs">${esc(b.text || '')}</div>
      </div>`;
    }).join('');
  }

  if (window.pk && window.pk.onData) window.pk.onData(render);
  // 浏览器预览：?demo=1（&n=4 为四选一示例）
  else {
    const q = new URLSearchParams(location.search);
    if (q.get('demo') === '1') {
      const n = Number(q.get('n') || 3);
      const W = 1180, H = 160;
      const boxes = n === 4
        ? [[20, 80, 250], [295, 80, 250], [570, 80, 250], [845, 80, 250]]
        : [[60, 90, 320], [430, 90, 320], [800, 90, 320]];
      const texts = [
        { recommended: true, score: '64.2', tier: 'T0', text: '契合法强、技能循环 · 联动「小蜜蜂」+2.2' },
        { recommended: false, score: '60.5', tier: 'T0', text: '契合治疗护盾、法强 · 联动「小蜜蜂」+2.2' },
        { recommended: false, score: '46.6', tier: 'T1', text: '契合法力 · 注意：大招收益有限' },
        { recommended: false, score: '38.9', tier: 'T4', text: '契合暴击、攻击力' },
      ];
      render({ badges: boxes.map((b, i) => Object.assign({}, texts[i], { l: b[0] / W, t: 30 / H, w: b[2] / W, h: 115 / H })) });
      document.body.style.background = '#1b2434';
    }
  }
})();
