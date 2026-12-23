'use strict';
// 海斗助手 · Electron 悬浮窗主进程
// 透明置顶 + 默认点击穿透（不挡游戏操作）；Alt+X 切到可交互，Alt+Z 显隐；托盘可退出。
const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, nativeImage, screen, shell, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, spawnSync } = require('child_process');
const { PNG } = require('pngjs');
const { LcuWatcher, readGameWindowMode } = require('./src/lcu');
const recognizer = require('./src/recognizer');
const Screen = require('./src/screen');

// ---------- 诊断日志（logs/main.log，超过 300KB 自动轮转一份） ----------
const LOG_DIR = path.join(__dirname, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'main.log');
function dlog(msg) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const st = fs.statSync(LOG_FILE, { throwIfNoEntry: false });
    if (st && st.size > 300 * 1024) {
      try { fs.renameSync(LOG_FILE, LOG_FILE + '.old'); } catch (e) { /* 忽略 */ }
    }
    fs.appendFileSync(LOG_FILE, new Date().toISOString() + ' ' + msg + '\n');
  } catch (e) { /* 写日志失败不影响运行 */ }
}

const HOTKEY_INTERACTIVE = 'Alt+X';
const HOTKEY_VISIBLE = 'Alt+Z';
const HOTKEY_CAPTURE = 'Alt+C';
const HOTKEY_PICK = ['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4'];
const DEFAULT_W = 430;
const DEFAULT_H = 768;
const MIN_W = 370;
const MIN_H = 560;
const SMOKE = process.env.HD_SMOKE === '1';
const SMOKE_OUT = process.env.HD_SMOKE_OUT || '';
const MOCK_STATE = process.env.HD_MOCK_STATE || '';

// 国服 WeGame 启动的客户端常常是管理员权限，普通权限读不到它的命令行 → 需要时引导“以管理员身份重启”
function checkElevatedSync() {
  if (process.platform !== 'win32') return false;
  try {
    const r = spawnSync('whoami', ['/groups'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    return /S-1-16-(12288|16384)/.test(r.stdout || '');
  } catch (e) { return false; }
}
const IS_ELEVATED = checkElevatedSync();

let win = null;
let tray = null;
let hudWin = null, hudVisible = true, lastHudModel = null, lastHudLogSig = '';
let watcher = null;
let interactive = true; // 默认可点击：右上角按钮、列表、下拉框鼠标直接可用；Alt+X 可临时切到点击穿透
let isQuitting = false;
let prefs = { bounds: null };
let hotkeyState = { interactive: false, visible: false, capture: false };
let state = { connected: false, phase: 'None', championId: null, source: null, lcds: null, needAdmin: false, note: '启动中…' };
// 游戏窗口模式：0=独占全屏时任何悬浮层都盖不到游戏上，只能切回桌面才看得见
let winMode = null;
let winModeLoggedKey = '';
let lastStateKey = '';
let saveTimer = null;
let smokeTimer = null;

// ---------- 偏好（窗口位置） ----------
function prefsFile() { return path.join(app.getPath('userData'), 'prefs.json'); }
function loadPrefs() {
  try { prefs = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) || { bounds: null }; } catch (e) { prefs = { bounds: null }; }
}
function savePrefsSoon() {
  if (!win || win.isDestroyed()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (win.isDestroyed()) return;
      const b = win.getBounds();
      prefs.bounds = b;
      fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
      fs.writeFileSync(prefsFile(), JSON.stringify(prefs, null, 1));
    } catch (e) { /* 忽略存储失败 */ }
  }, 400);
}

// ---------- 状态推送 ----------
function pushState(next) {
  state = Object.assign({ connected: false, phase: 'None', championId: null, source: null, lcds: null, needAdmin: false, note: '' }, next);
  if (state.phase === 'InProgress') {
    winMode = readGameWindowMode() || winMode;
    const mk = state.phase + '|' + (winMode ? winMode.mode : '-');
    if (mk !== winModeLoggedKey) {
      winModeLoggedKey = mk;
      dlog('game window mode: ' + (winMode ? winMode.label + '(' + winMode.code + ') ' + winMode.file : '未找到 game.cfg'));
    }
  } else if (state.phase === 'ChampSelect' || state.phase === 'Lobby' || state.phase === 'None' || state.phase === 'Matchmaking') {
    winModeLoggedKey = '';
    winMode = readGameWindowMode() || winMode; // 选人阶段就读一次，进对局时立刻能提示
  }
  state.winMode = winMode ? winMode.mode : null;
  state.winModeLabel = winMode ? winMode.label : null;
  if (state.phase !== 'InProgress') endPickSession('phase');
  const key = JSON.stringify(state);
  if (key === lastStateKey) return;
  lastStateKey = key;
  dlog('state ' + key);
  if (win && !win.isDestroyed()) win.webContents.send('hd:state', state);
  if (tray) tray.setToolTip('海斗助手 · ' + (state.connected ? (state.championId || '已连接') : '等待客户端'));
}

function startWatcher() {
  if (watcher) { watcher.stop(); watcher = null; }
  if (MOCK_STATE) {
    try { pushState(JSON.parse(MOCK_STATE)); } catch (e) { /* 忽略无效 mock */ }
    return;
  }
  state = { connected: false, phase: 'None', championId: null, source: null, lcds: null, needAdmin: false, note: '等待客户端…' };
  lastStateKey = '';
  watcher = new LcuWatcher({ onState: (s) => pushState(s), log: (m) => dlog('lcu ' + m) });
  watcher.start();
}

// ---------- 悬浮窗 ----------
function pickInitialBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(DEFAULT_W, wa.width - 24);
  const h = Math.min(DEFAULT_H, wa.height - 40);
  const def = { x: Math.round(wa.x + wa.width - w - 18), y: Math.round(wa.y + 56), width: w, height: h };
  const b = prefs.bounds;
  if (!b || !b.width || !b.height) return def;
  const width = Math.max(MIN_W, Math.min(b.width, wa.width));
  const height = Math.max(MIN_H, Math.min(b.height, wa.height));
  // 窗口至少要有一半在某个显示器的工作区内，避免换显示器后跑出屏幕
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const visible = displays.some((a) =>
    b.x + width > a.x + 40 && b.x < a.x + a.width - 40 && b.y >= a.y - 20 && b.y < a.y + a.height - 60
  );
  return visible ? { x: Math.round(b.x), y: Math.round(b.y), width, height } : def;
}

function createWindow() {
  const b = pickInitialBounds();
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    minWidth: MIN_W, minHeight: MIN_H,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: true, maximizable: false, minimizable: true, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: '海斗助手',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'overlay.html'));
  win.once('ready-to-show', () => {
    // 详细面板默认隐藏（游戏内 HUD 承担日常提示，Alt+X 或托盘可打开面板）
    if (SMOKE || process.env.HD_SHOW_PANEL === '1') win.showInactive();
    applyClickThrough();
    if (process.env.HD_TEST_CAPTURE === '1') {
      setTimeout(async () => { await captureScreen(); setTimeout(quitApp, 400); }, 1200);
    }
    if (process.env.HD_RECOG_TEST) {
      setTimeout(async () => {
        try {
          const res = await recognizer.recognizeFile(path.resolve(__dirname, process.env.HD_RECOG_TEST));
          console.log('[recog-test] ok=' + res.ok, JSON.stringify((res.cards || []).map((c) => ({ ocr: c.ocr, name: c.name, score: c.score, conf: c.conf }))));
          sendAugmentDetect(res);
        } catch (e) { console.error('[recog-test] failed', e); }
      }, 1400);
    }
    // 仅测试用：把一份模拟的识别结果直接喂给渲染进程（验证四选一排版 / 浮层对齐，无需真实对局）
    if (process.env.HD_FAKE_DETECT) {
      setTimeout(() => {
        try {
          const payload = JSON.parse(fs.readFileSync(path.resolve(__dirname, process.env.HD_FAKE_DETECT), 'utf8'));
          sendAugmentDetect(payload, { force: true }); // 走与真实识别相同的路径（含提示条定位）
          dlog('[fake-detect] sent ' + ((payload.cards || []).length) + ' cards');
        } catch (e) { console.error('[fake-detect] failed', e); }
      }, Number(process.env.HD_FAKE_DETECT_DELAY || 1200));
    }
    if (SMOKE) {
      smokeTimer = setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          if (SMOKE_OUT) fs.writeFileSync(SMOKE_OUT, img.toPNG());
          if (process.env.HD_SMOKE_CAPTURE_ALL === '1' && SMOKE_OUT) {
            const base = SMOKE_OUT.replace(/.png$/i, '');
            for (const [name, w] of [['hud', hudWin], ['pick', pickWin]]) {
              if (w && !w.isDestroyed()) {
                try { const im = await w.webContents.capturePage(); fs.writeFileSync(base + '-' + name + '.png', im.toPNG()); } catch (e) { /* 忽略 */ }
              }
            }
          }
        } catch (e) { console.error('smoke capture failed', e); }
        quitApp();
      }, Number(process.env.HD_SMOKE_MS || (process.env.HD_RECOG_TEST ? 5200 : 2600)));
    }
  });
  win.on('move', savePrefsSoon);
  win.on('resize', savePrefsSoon);
  win.on('close', (e) => {
    if (!isQuitting) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  win.webContents.on('console-message', (...args) => {
    try {
      const d = args.length >= 2 && args[1] && typeof args[1] === 'object' && !Array.isArray(args[1]) && 'message' in args[1]
        ? args[1] : { level: args[1], message: args[2], lineNumber: args[3], sourceId: args[4] };
      const lvl = typeof d.level === 'number' ? d.level : String(d.level || '');
      if (lvl === 2 || lvl === 3 || lvl === 'warning' || lvl === 'error') {
        dlog('renderer[' + lvl + '] ' + (d.message || '') + ' @' + (d.lineNumber != null ? d.lineNumber : '') + ' ' + (d.sourceId || ''));
      }
    } catch (e) { /* 忽略 */ }
  });
  win.webContents.on('preload-error', (_e, preloadPath, err) => dlog('preload-error ' + preloadPath + ' -> ' + (err && err.stack ? err.stack : err)));
  win.webContents.on('did-fail-load', (_e, code, desc, url) => dlog('did-fail-load ' + code + ' ' + desc + ' ' + url));
  win.webContents.on('did-finish-load', () => dlog('did-finish-load; state=' + JSON.stringify(state)));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function applyClickThrough() {
  if (!win || win.isDestroyed()) return;
  if (interactive) win.setIgnoreMouseEvents(false);
  else win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.send('hd:mode', { interactive });
}

function setInteractive(v) {
  interactive = !!v;
  applyClickThrough();
  if (tray) updateTrayMenu();
}

function showHudHiddenHint() {
  // 游戏内提示隐藏后给托盘气泡说明如何找回
  if (SMOKE) return;
  try {
    if (tray && process.platform === 'win32') {
      tray.displayBalloon({ iconType: 'info', title: '游戏内提示已隐藏', content: '点击托盘图标，或按 ' + HOTKEY_VISIBLE + ' 重新显示游戏内提示' });
    }
  } catch (e) { /* 部分系统不支持气泡，忽略 */ }
}

// 详细面板（原生大面板：换英雄 / 手动三选一 / 完整出装）
function showPanel() {
  if (!win || win.isDestroyed()) return;
  if (!interactive) { interactive = true; applyClickThrough(); if (tray) updateTrayMenu(); } // 打开详细面板时恢复可点击
  if (!win.isVisible()) win.showInactive();
  try { win.focus(); } catch (e) { /* 忽略 */ }
  if (win && !win.isDestroyed()) win.webContents.send('hd:panel-visible', true);
}
function hideWindow() {
  if (!win || win.isDestroyed()) return;
  win.hide();
  if (win && !win.isDestroyed()) win.webContents.send('hd:panel-visible', false);
}
function togglePanel() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible()) hideWindow(); else showPanel();
}

// 游戏内 HUD 提示层显隐（Alt+Z / 托盘）
function setHudVisible(v) {
  hudVisible = !!v;
  const hasOffer = !!(lastHudModel && Array.isArray(lastHudModel.offer) && lastHudModel.offer.length >= 2);
  if (hudWin && !hudWin.isDestroyed()) {
    if (hudVisible && hasOffer) {
      try { hudWin.setBounds(pickHudBounds(pickDisplay())); } catch (e) { /* 忽略 */ }
      hudWin.webContents.send('hud:data', lastHudModel);
      hudWin.showInactive();
    } else try { hudWin.hide(); } catch (e) { /* 忽略 */ }
  }
  if (!hudVisible) hidePickBadges();
  if (tray) updateTrayMenu();
}
function toggleHudVisible() {
  setHudVisible(!hudVisible);
  if (!hudVisible) showHudHiddenHint();
}

// 以管理员身份重启自己（会弹一次 UAC）。
// 之前闪退的原因：旧实例还占着单实例锁，新的管理员实例拿不到锁就直接退出了；旧实例随后也退出。
// 现在：拉一个独立的 Node 辅助脚本（旧实例退出后它仍活着），等旧实例彻底退出释放锁，
// 再由它请求 UAC 启动新的管理员实例。
function relaunchAsAdmin() {
  if (process.platform !== 'win32') return { ok: false, error: '仅支持 Windows' };
  if (IS_ELEVATED) return { ok: false, error: '已经是以管理员身份运行' };
  const helper = path.join(__dirname, 'scripts', 'relaunch-helper.js');
  const env = Object.assign({}, process.env, {
    ELECTRON_RUN_AS_NODE: '1', // 用 Electron 自带的 Node 运行辅助脚本，不依赖系统 node
    HD_RELAUNCH_APP: __dirname,
    HD_RELAUNCH_EXE: process.execPath,
    HD_RELAUNCH_PID: String(process.pid),
  });
  try {
    const child = spawn(process.execPath, [helper], { detached: true, stdio: 'ignore', windowsHide: true, env });
    child.unref();
    setTimeout(() => quitApp(), 500);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

function quitApp() {
  isQuitting = true;
  clearTimeout(smokeTimer);
  hidePickBadges();
  if (pickWin && !pickWin.isDestroyed()) { try { pickWin.destroy(); } catch (e) { /* 忽略 */ } }
  if (hudWin && !hudWin.isDestroyed()) { try { hudWin.destroy(); } catch (e) { /* 忽略 */ } }
  if (watcher) watcher.stop();
  globalShortcut.unregisterAll();
  app.quit();
}

// ---------- 截屏（Alt+C）：隐藏全部提示层后截一张干净画面 ----------
async function captureScreen() {
  let wasWin = false, wasPick = false, wasHud = false;
  const restore = () => {
    try {
      if (wasHud && hudWin && !hudWin.isDestroyed()) hudWin.showInactive();
      if (wasPick && pickWin && !pickWin.isDestroyed()) pickWin.showInactive();
      if (wasWin && win && !win.isDestroyed()) win.showInactive();
    } catch (e) { /* 忽略 */ }
  };
  try {
    const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) || screen.getPrimaryDisplay();
    const size = {
      width: Math.round(disp.size.width * disp.scaleFactor),
      height: Math.round(disp.size.height * disp.scaleFactor),
    };
    wasWin = !!(win && !win.isDestroyed() && win.isVisible());
    wasPick = !!(pickWin && !pickWin.isDestroyed() && pickWin.isVisible());
    wasHud = !!(hudWin && !hudWin.isDestroyed() && hudWin.isVisible());
    if (wasWin) win.hide();
    if (wasPick) pickWin.hide();
    if (wasHud) hudWin.hide();
    if (wasWin || wasPick || wasHud) await new Promise((r) => setTimeout(r, 200));
    let pngBuf = null;
    try { pngBuf = await Screen.grabPng(disp); } catch (e) { pngBuf = null; }
    if (!pngBuf) {
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size, fetchWindowIcons: false });
      const src = sources.find((x) => String(x.display_id) === String(disp.id)) || sources[0];
      if (src && !src.thumbnail.isEmpty()) pngBuf = src.thumbnail.toPNG();
    }
    let file = null;
    if (pngBuf) {
      const dir = path.join(__dirname, 'calib');
      fs.mkdirSync(dir, { recursive: true });
      const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
      const name = 'shot-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + '.png';
      file = path.join(dir, name);
      fs.writeFileSync(file, pngBuf);
    }
    restore();
    console.log('[capture]', file || 'empty thumbnail');
    if (win && !win.isDestroyed()) win.webContents.send('hd:captured', file ? { ok: true, file } : { ok: false, error: '没有拿到屏幕画面' });
    return file;
  } catch (e) {
    restore();
    console.error('[capture] failed', e);
    if (win && !win.isDestroyed()) win.webContents.send('hd:captured', { ok: false, error: String((e && e.message) || e) });
    return null;
  }
}

// ---------- B：对局内海克斯自动识别（原生快速截屏 + 会话状态机） ----------
// 截屏走 node-screenshots（约 30ms），每 0.5 秒轻量找卡边；看到卡片才 OCR。
// 弹出后：立刻 OCR 并展示；翻牌动画造成漏字/错字时，等画面稳定自动重识别并更新；
// 选择界面消失（连续 1.7 秒看不到卡片）后才收起全部提示，避免闪烁。
let scanning = false, lastScanAt = 0, ocrWarmed = false;
let scanCountInProgress = 0, lastLevel = null, levelUrgentUntil = 0;
let pickWin = null, pickHideTimer = null;
let pickSession = null; // { sig, since, lastSeenAt, lastOcrAt, fp, good, total, sentKey, tries }
let lastCardGeom = null; // 当前这轮卡片的上/下沿（占屏幕高度比例），用来把提示条放到卡片外侧
let hudContentH = 0; // 提示条实际内容高度（渲染进程上报），窗口高度按它来定，避免裁切或留白

function sendAugmentDetect(res, opts) {
  opts = opts || {};
  const cards = ((res && res.cards) || []);
  const good = cards.filter((c) => c.id);
  if (good.length < 2) return false;
  const now = Date.now();
  const sig = good.map((c) => c.id).sort((a, b) => a - b).join(',');
  const first = !pickSession;
  if (first) {
    pickSession = { sig: '', since: now, lastSeenAt: now, lastOcrAt: now, fp: opts.fp || '', good: 0, total: cards.length, sentKey: '', tries: 0 };
  }
  const all = cards.length ? cards : good;
  let gyT = null, gyB = null;
  for (const c of all) {
    if (c.yt != null && (gyT == null || c.yt < gyT)) gyT = c.yt;
    if (c.yb != null && (gyB == null || c.yb > gyB)) gyB = c.yb;
  }
  if (gyT != null && gyB != null) lastCardGeom = { yt: gyT, yb: gyB };
  pickSession.sig = sig;
  pickSession.good = good.length;
  pickSession.total = Math.max(cards.length, good.length);
  pickSession.lastSeenAt = now;
  pickSession.lastOcrAt = now;
  if (opts.fp != null) pickSession.fp = opts.fp;
  const key = sig + '|' + good.length + '|' + pickSession.total;
  const isUpdate = !first && key !== pickSession.sentKey;
  if (!first && !isUpdate && !opts.force) return false;
  pickSession.sentKey = key;
  if (win && !win.isDestroyed()) {
    win.webContents.send('hd:augment-detect', {
      cards: good.map((c) => ({ id: c.id, name: c.name, score: c.score, cx: c.cx, xl: c.xl, xr: c.xr, yt: c.yt, yb: c.yb })),
      total: pickSession.total, w: res.w || 0, h: res.h || 0, update: isUpdate,
    });
  }
  dlog('augment-detect ' + (isUpdate ? 'update' : 'ok') + ' (' + good.length + '/' + pickSession.total + '): ' + good.map((c) => c.name + '(' + c.score + ')').join(' / '));
  return true;
}

// 结束当前海克斯选择会话：收起卡片浮层与 HUD，并通知渲染进程清空本轮选项
function endPickSession(reason) {
  if (!pickSession) { hidePickBadges(); return; }
  pickSession = null;
  lastCardGeom = null;
  hidePickBadges();
  if (hudWin && !hudWin.isDestroyed()) {
    try { hudWin.webContents.send('hud:data', { offer: [] }); hudWin.hide(); } catch (e) { /* 忽略 */ }
  }
  if (win && !win.isDestroyed()) win.webContents.send('hd:augment-end');
  dlog('augment session end (' + (reason || '') + ')');
}

function pickDisplay() {
  if (hudWin && !hudWin.isDestroyed()) {
    try { return screen.getDisplayMatching(hudWin.getBounds()); } catch (e) { /* 忽略 */ }
  }
  if (win && !win.isDestroyed()) {
    try { return screen.getDisplayMatching(win.getBounds()); } catch (e) { /* 忽略 */ }
  }
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) || screen.getPrimaryDisplay();
}

async function grabFrame(disp) {
  try {
    const raw = await Screen.grabRaw(disp);
    if (raw) return raw;
  } catch (e) { /* 落到桌面接口兜底 */ }
  try {
    const size = { width: Math.round(disp.size.width * disp.scaleFactor), height: Math.round(disp.size.height * disp.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size, fetchWindowIcons: false });
    const src = sources.find((x) => String(x.display_id) === String(disp.id)) || sources[0];
    if (!src || src.thumbnail.isEmpty()) return null;
    return PNG.sync.read(src.thumbnail.toPNG());
  } catch (e) { return null; }
}

function saveScanShot(name, buf) {
  try {
    const dir = path.join(__dirname, 'calib');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), buf);
    return true;
  } catch (e) { return false; }
}
function saveFramePng(name, frame) {
  try {
    const png = new PNG({ width: frame.width, height: frame.height });
    frame.data.copy(png.data);
    saveScanShot(name, PNG.sync.write(png));
  } catch (e) { /* 忽略 */ }
}

async function probeOnce() {
  if (scanning) return;
  scanning = true;
  try {
    const disp = pickDisplay();
    const frame = await grabFrame(disp);
    if (!frame) return;
    const cards = recognizer.findCards(frame);
    const now = Date.now();
    if (pickSession) {
      if (now - pickSession.since > 120000) { endPickSession('timeout'); return; }
      if (cards.length >= 2) {
        pickSession.lastSeenAt = now;
        const fp = recognizer.cardFingerprint(frame, cards);
        const changed = fp !== pickSession.fp;
        const incomplete = pickSession.good < pickSession.total || pickSession.total < cards.length;
        const sinceOcr = now - pickSession.lastOcrAt;
        if ((changed && sinceOcr > 160) || (incomplete && sinceOcr > 280 && pickSession.tries < 8)) {
          if (changed) { pickSession.fp = fp; pickSession.tries = 0; }
          if (incomplete) pickSession.tries++;
          pickSession.lastOcrAt = now;
          const res = await recognizer.recognizePng(frame);
          if (res && res.ok) sendAugmentDetect(res, { fp });
        }
      } else if (now - pickSession.lastSeenAt > 1700) {
        endPickSession('cards-gone');
      }
      return;
    }
    // 空闲状态：绝大多数帧没有卡片，直接跳过
    if (cards.length < 2) {
      if (scanCountInProgress === 0) {
        scanCountInProgress = 1;
        saveFramePng('auto-probe-first.png', frame);
        dlog('probe first frame ' + frame.width + 'x' + frame.height + ' cards=0');
      }
      return;
    }
    scanCountInProgress = 0;
    const fp = recognizer.cardFingerprint(frame, cards);
    const res = await recognizer.recognizePng(frame);
    const rcards = (res && res.cards) || [];
    dlog('scan cards=' + cards.length + ' ' + (Date.now() - now) + 'ms ' + rcards.map((c) => (c.ocr || '∅') + '→' + (c.name || '?') + '(' + c.score + ')').join(' / '));
    if (res && res.ok) {
      saveFramePng('auto-hit.png', frame);
      sendAugmentDetect(res, { fp, force: true });
    } else if (rcards.length > 0) {
      saveFramePng('auto-miss.png', frame);
    }
  } catch (e) {
    dlog('scan error: ' + (e && e.stack ? e.stack : e));
  } finally {
    scanning = false;
  }
}

function scanTick() {
  const force = process.env.HD_FORCE_SCAN === '1'; // 仅测试用
  if (!force) {
    if (state.phase !== 'InProgress') {
      if (scanCountInProgress) scanCountInProgress = 0;
      return;
    }
    if (SMOKE || MOCK_STATE) return;
    if (!state.connected || !state.lcds) return;
  }
  const now = Date.now();
  if (pickSession) {
    // 选择阶段：每 250ms 快照确认卡片是否还在 / 是否重抽 / 动画是否结束
    if (now - lastScanAt < 250) return;
    lastScanAt = now;
    probeOnce();
    return;
  }
  const lcds = state.lcds || {};
  const lv = lcds.level;
  if (lv != null && lv !== lastLevel) { lastLevel = lv; levelUrgentUntil = now + 9000; }
  const urgent = force || !!lcds.isDead || (lcds.gameTime != null && lcds.gameTime < 50) || now < levelUrgentUntil;
  if (now - lastScanAt < (urgent ? 480 : 1000)) return;
  lastScanAt = now;
  if (!ocrWarmed) { ocrWarmed = true; recognizer.warmup(); }
  probeOnce();
}

// ---------- 游戏内「选牌提示」浮层（透明、点击穿透、盖在游戏三张牌底部） ----------
function createPickWindow() {
  try {
    pickWin = new BrowserWindow({
      width: 640, height: 150,
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, show: false, focusable: false,
      title: '海斗助手 · 选牌提示',
      webPreferences: {
        preload: path.join(__dirname, 'pickpreload.js'),
        contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      },
    });
    pickWin.setIgnoreMouseEvents(true, { forward: false }); // 永远点击穿透，不挡选牌
    pickWin.setAlwaysOnTop(true, 'screen-saver');
    pickWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    try { pickWin.setContentProtection(true); } catch (e) { /* 不被自动截屏/录制抓到，避免干扰识别 */ }
    pickWin.loadFile(path.join(__dirname, 'pickoverlay.html'));
    pickWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    pickWin.webContents.on('will-navigate', (e) => e.preventDefault());
    pickWin.webContents.on('did-finish-load', () => dlog('pick window loaded'));
    pickWin.webContents.on('preload-error', (_e, pre, err) => dlog('pick preload-error ' + pre + ' -> ' + (err && err.message ? err.message : err)));
    pickWin.webContents.on('console-message', (...args) => {
      try {
        const d = args.length >= 2 && args[1] && typeof args[1] === 'object' && 'message' in args[1] ? args[1] : { level: args[1], message: args[2] };
        dlog('pick[' + d.level + '] ' + (d.message || ''));
      } catch (e) { /* 忽略 */ }
    });
    pickWin.on('closed', () => { pickWin = null; });
  } catch (e) { dlog('pick window create failed: ' + (e && e.stack ? e.stack : e)); pickWin = null; }
}

function showPickBadges(payload) {
  if (!pickWin || pickWin.isDestroyed() || !hudVisible) return;
  const badges = (payload && payload.badges) || [];
  if (!badges.length) { hidePickBadges(); return; }
  const disp = pickDisplay();
  const b = disp.bounds; // DIP，整屏铺满后每个提示按识别到的卡片框百分比定位（3 或 4 张都对齐）
  try { pickWin.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }); } catch (e) { /* 忽略 */ }
  pickWin.webContents.send('pick:data', { badges });
  pickWin.showInactive(); // 不抢焦点，点击仍直接穿过
  clearTimeout(pickHideTimer);
  pickHideTimer = setTimeout(hidePickBadges, 120000);
}

function hidePickBadges() {
  clearTimeout(pickHideTimer);
  if (!pickWin || pickWin.isDestroyed()) return;
  try {
    if (pickWin.isVisible()) {
      pickWin.webContents.send('pick:data', { badges: [] });
      pickWin.hide();
    }
  } catch (e) { /* 忽略 */ }
}

// ---------- 游戏内 HUD：只在海克斯选择时出现的横向提示条（透明置顶点击穿透，从自动截屏中排除） ----------
// 窗口高度 = 内容实际高度；位置紧贴卡片上沿之上（留 6px 缝），不压卡面也不压卡片徽标
function pickHudBounds(disp) {
  const b = disp.bounds;
  const fsWarn = !!(winMode && winMode.mode === 'fullscreen');
  const width = Math.max(720, Math.min(1200, Math.round(b.width * 0.62)));
  const baseH = hudContentH > 0 ? Math.ceil(hudContentH) : 128;
  const height = Math.min(Math.max(60, baseH), Math.round(b.height * 0.165)) + (fsWarn ? 28 : 0);
  const x = Math.round(b.x + (b.width - width) / 2);
  const g = lastCardGeom || { yt: 0.165, yb: 0.655 };
  const cardTop = Math.round(b.y + b.height * g.yt);
  const cardBot = Math.round(b.y + b.height * g.yb);
  const gap = 6;
  let y = cardTop - height - gap; // 优先放卡片正上方，底部与卡片上沿留 6px
  if (y < b.y + 4) {
    // 上方空间不足（卡片顶得太高）：放到卡片下方，仍不与卡面重叠
    y = cardBot + gap;
    if (y + height > b.y + b.height - 4) y = Math.max(b.y + 4, cardTop - height - 2);
  }
  return { x, y, width, height };
}

function createHudWindow() {
  try {
    const disp = screen.getPrimaryDisplay();
    const hb = pickHudBounds(disp);
    hudWin = new BrowserWindow({
      x: hb.x, y: hb.y, width: hb.width, height: hb.height,
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, show: false, focusable: false,
      title: '海斗助手 · 游戏内提示',
      webPreferences: {
        preload: path.join(__dirname, 'hudpreload.js'),
        contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      },
    });
    hudWin.setIgnoreMouseEvents(true, { forward: false }); // 整个 HUD 永远点击穿透，不挡操作
    hudWin.setAlwaysOnTop(true, 'screen-saver');
    hudWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    try { hudWin.setContentProtection(true); } catch (e) { /* 不进入自动截屏/录屏 */ }
    hudWin.loadFile(path.join(__dirname, 'hud.html'));
    hudWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    hudWin.webContents.on('will-navigate', (e) => e.preventDefault());
    hudWin.webContents.on('did-finish-load', () => {
      dlog('hud window loaded');
      if (lastHudModel) hudWin.webContents.send('hud:data', lastHudModel);
      // 默认不显示：只有收到「本轮海克斯选项」时才弹出，选完自动隐藏
    });
    hudWin.webContents.on('preload-error', (_e, pre, err) => dlog('hud preload-error ' + pre + ' -> ' + (err && err.message ? err.message : err)));
    hudWin.webContents.on('console-message', (...args) => {
      try {
        const d = args.length >= 2 && args[1] && typeof args[1] === 'object' && 'message' in args[1] ? args[1] : { level: args[2], message: args[1] };
        const lvl = String(d.level);
        if (lvl === '3' || lvl === 'error') dlog('hud-error: ' + (d.message || ''));
      } catch (e) { /* 忽略 */ }
    });
    hudWin.on('closed', () => { hudWin = null; });
  } catch (e) {
    dlog('hud window create failed: ' + (e && e.stack ? e.stack : e));
    hudWin = null;
  }
}

// ---------- 托盘 ----------
function createTray() {
  try {
    let img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
    if (img.isEmpty()) img = nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip('海斗助手 · 游戏内提示');
    tray.on('click', togglePanel);
    updateTrayMenu();
  } catch (e) { tray = null; }
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: '详细面板 (' + HOTKEY_INTERACTIVE + ')', click: togglePanel },
    { label: '游戏内提示 (' + HOTKEY_VISIBLE + ')', type: 'checkbox', checked: hudVisible, click: (item) => setHudVisible(item.checked) },
    { label: '面板点击穿透', type: 'checkbox', checked: !interactive, click: (item) => setInteractive(!item.checked) },
    { label: '截屏保存当前画面 (' + HOTKEY_CAPTURE + ')', click: captureScreen },
    ...(IS_ELEVATED ? [{ label: '已以管理员身份运行', enabled: false }] : [{ label: '以管理员身份重启（读不到客户端时用）', click: relaunchAsAdmin }]),
    { type: 'separator' },
    { label: '打开完整网页版', click: () => shell.openPath(path.join(__dirname, 'index.html')) },
    { label: '重新连接客户端', click: startWatcher },
    { type: 'separator' },
    { label: '退出海斗助手', click: quitApp },
  ]);
  tray.setContextMenu(menu);
}

// ---------- 热键与 IPC ----------
function registerHotkeys() {
  hotkeyState.interactive = globalShortcut.register(HOTKEY_INTERACTIVE, () => togglePanel());
  hotkeyState.visible = globalShortcut.register(HOTKEY_VISIBLE, () => toggleHudVisible());
  hotkeyState.capture = globalShortcut.register(HOTKEY_CAPTURE, () => { captureScreen(); });
  // Alt+1/2/3：把刚才识别的三选一里第 1/2/3 张记入已选（用于后续联动）
  HOTKEY_PICK.forEach((k, i) => {
    hotkeyState['pick' + (i + 1)] = globalShortcut.register(k, () => {
      if (win && !win.isDestroyed()) win.webContents.send('hd:pick-index', i);
    });
  });
}

function bindIpc() {
  ipcMain.handle('hd:init', () => ({
    interactive,
    elevated: IS_ELEVATED,
    winMode: winMode || readGameWindowMode(),
    panelVisible: !!(win && !win.isDestroyed() && win.isVisible()),
    hotkeys: { interactive: HOTKEY_INTERACTIVE, visible: HOTKEY_VISIBLE, capture: HOTKEY_CAPTURE, pick: HOTKEY_PICK },
    hotkeysOk: hotkeyState,
    state,
    version: app.getVersion(),
  }));
  ipcMain.handle('hd:relaunch-admin', () => relaunchAsAdmin());
  ipcMain.on('hd:set-interactive', (_e, v) => setInteractive(!!v));
  ipcMain.on('hd:hide', hideWindow);
  ipcMain.on('hd:quit', quitApp);
  ipcMain.on('hd:pick-badges', (_e, payload) => showPickBadges(payload));
  ipcMain.on('hd:pick-badges-hide', hidePickBadges);
  ipcMain.on('hd:hud-size', (_e, raw) => {
    const h = Math.round(Number(raw));
    if (!(h >= 30 && h <= 420)) return;
    if (h === hudContentH) return;
    hudContentH = h;
    if (hudWin && !hudWin.isDestroyed() && lastHudModel && Array.isArray(lastHudModel.offer) && lastHudModel.offer.length >= 2) {
      try {
        const hb = pickHudBounds(pickDisplay());
        const cb = hudWin.getBounds();
        if (cb.x !== hb.x || cb.y !== hb.y || cb.width !== hb.width || cb.height !== hb.height) {
          hudWin.setBounds(hb);
          dlog('hud bar sized: y=' + hb.y + ' ' + hb.width + 'x' + hb.height);
        }
      } catch (e) { /* 忽略 */ }
    }
  });

  ipcMain.on('hd:hud-data', (_e, rawModel) => {
    const fsNow = !!(winMode && winMode.mode === 'fullscreen');
    const model = Object.assign({}, rawModel, {
      fullscreenWarn: fsNow,
      winModeLabel: winMode ? winMode.label : null,
    });
    const hasOffer = Array.isArray(model.offer) && model.offer.length >= 2;
    lastHudModel = model;
    const sig = (hasOffer ? 'offer' + model.offer.length + ':' + model.offer.map((r) => r.name).join('+') : 'idle')
      + '|pk' + ((model.picked || []).length) + '|it' + (model.items ? 1 : 0);
    if (sig !== lastHudLogSig) { lastHudLogSig = sig; dlog('hud data: ' + sig); }
    if (hudWin && !hudWin.isDestroyed()) {
      if (hasOffer && hudVisible) {
        try {
          const hb = pickHudBounds(pickDisplay());
          const cb = hudWin.getBounds();
          if (cb.x !== hb.x || cb.y !== hb.y || cb.width !== hb.width || cb.height !== hb.height) { hudWin.setBounds(hb); dlog('hud bar bounds: x=' + hb.x + ' y=' + hb.y + ' ' + hb.width + 'x' + hb.height + ' geom=' + JSON.stringify(lastCardGeom)); }
        } catch (e) { /* 忽略 */ }
        hudWin.webContents.send('hud:data', model);
        if (!hudWin.isVisible()) { try { hudWin.showInactive(); } catch (e) { /* 忽略 */ } }
      } else {
        try { hudWin.webContents.send('hud:data', { offer: [] }); hudWin.hide(); } catch (e) { /* 忽略 */ }
      }
    }
    if (fsNow && win && !win.isDestroyed()) {
      const wKey = 'fs|' + state.phase + '|' + (state.championId || '');
      if (wKey !== win.webContents._fsWarnKey) {
        win.webContents._fsWarnKey = wKey;
        win.webContents.send('hd:winmode-warn', { mode: 'fullscreen', label: winMode.label });
      }
    }
  });
}

// 单实例：同一时间只保留一个悬浮窗（管理员实例也走同一把锁，不再用环境变量绕过）
const gotLock = SMOKE ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { showPanel(); });

  app.whenReady().then(() => {
    dlog('=== boot version=' + app.getVersion() + ' pid=' + process.pid + ' elevated=' + IS_ELEVATED
      + ' execPath=' + process.execPath + ' cwd=' + process.cwd()
      + ' runAsNode=' + process.env.ELECTRON_RUN_AS_NODE + ' smoke=' + SMOKE);
    const step = (name, fn) => {
      try { fn(); dlog('step ok: ' + name); } catch (e) { dlog('step FAIL: ' + name + ' -> ' + (e && e.stack ? e.stack : e)); }
    };
    app.setAppUserModelId('haidou.overlay');
    step('loadPrefs', loadPrefs);
    step('bindIpc', bindIpc);
    step('createWindow', createWindow);
    step('createHudWindow', createHudWindow);
    step('createPickWindow', createPickWindow);
    step('createTray', createTray);
    step('registerHotkeys', registerHotkeys);
    step('startWatcher', startWatcher);
    setInterval(scanTick, 150);
    if (process.env.HD_AUTO_QUIT_MS) setTimeout(quitApp, Number(process.env.HD_AUTO_QUIT_MS));
  });
  process.on('uncaughtException', (e) => { dlog('uncaughtException: ' + (e && e.stack ? e.stack : e)); });
  process.on('unhandledRejection', (e) => { dlog('unhandledRejection: ' + (e && e.stack ? e.stack : e)); });

  app.on('window-all-closed', (e) => { if (!isQuitting) e.preventDefault && e.preventDefault(); /* 保持托盘常驻 */ });
  app.on('before-quit', () => { isQuitting = true; });
  app.on('will-quit', () => { if (watcher) watcher.stop(); globalShortcut.unregisterAll(); });
}
