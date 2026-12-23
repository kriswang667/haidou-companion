'use strict';
// 客户端数据采集：LCU（选人阶段英雄 / 游戏阶段）+ Live Client Data API（对局内状态）
// 全部是只读的本机官方/客户端接口，不读内存、不注入、不修改任何游戏文件。

const { execFile } = require('child_process');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PHASE_LABEL = {
  None: '未开始',
  Lobby: '房间中',
  Matchmaking: '匹配中',
  ReadyCheck: '确认对局',
  ChampSelect: '选人阶段',
  GameStart: '游戏启动中',
  InProgress: '对局中',
  Reconnect: '重连中',
  WaitingForStats: '结算中',
  PreEndOfGame: '对局结束',
  EndOfGame: '对局结束',
  TerminatedInError: '对局异常结束',
};

const LCDS_HOST = '127.0.0.1';
const LCDS_PORT = 2999;

// 解析 LeagueClientUx.exe 命令行里的端口与认证令牌
function parseClientArgs(cmdline) {
  if (!cmdline) return null;
  const port = /--app-port=(\d+)/.exec(cmdline);
  const token = /--remoting-auth-token=([^\s"]+)/.exec(cmdline);
  if (!port || !token) return null;
  return { port: Number(port[1]), token: token[1] };
}

// 选人会话里取「自己」当前英雄的数值 id（海斗是随机英雄，myTeam[].championId 最直接）
function championFromSession(session) {
  if (!session) return null;
  const cell = session.localPlayerCellId;
  const me = (session.myTeam || []).find((m) => m.cellId === cell) || {};
  if (me.championId) return me.championId;
  const actions = (session.actions || []).flat();
  const picks = actions.filter((a) => a.actorCellId === cell && a.type === 'pick' && a.championId);
  if (picks.length) return picks[picks.length - 1].championId;
  if (me.championPickIntent) return me.championPickIntent;
  return null;
}

// 把字符串名字规整为可比较的 key（去空格、撇号、标点，转小写）
// 注意：必须保留中文等非 ASCII 字母数字 —— 否则中文英雄名会被全部清空成 ''，互相串号
function normName(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff\u3400-\u4dbf]/g, '');
}

// LCDS 的 rawChampionName 形如 game_character_displayname_Naafiri（与语言无关），取末尾英文 id
function rawChampionKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = /displayname_([A-Za-z0-9_]+)$/.exec(s);
  return m ? m[1] : null;
}

// 从 LCDS 的玩家对象解析截图为可用的英文英雄 id（raw 优先，其次本地化名如「纳亚菲利」）
function championIdFromLcdsPlayer(index, player) {
  if (!index || !player) return { championId: null, matchedBy: null };
  const rawKey = rawChampionKey(player.rawChampionName);
  if (rawKey) {
    const hit = index.byName.get(normName(rawKey));
    if (hit) return { championId: hit, matchedBy: 'raw:' + rawKey };
  }
  const nameKey = normName(player.championName || '');
  if (nameKey) {
    const hit = index.byName.get(nameKey);
    if (hit) return { championId: hit, matchedBy: 'name:' + player.championName };
  }
  return { championId: null, matchedBy: null };
}

function httpsJson(port, token, urlPath, timeoutMs) {
  return new Promise((resolve, reject) => {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Basic ' + Buffer.from('riot:' + token).toString('base64');
    const req = https.request(
      { host: LCDS_HOST, port, path: urlPath, method: 'GET', headers, rejectUnauthorized: false, timeout: timeoutMs || 2500 },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error('HTTP ' + res.statusCode));
          try { resolve(body ? JSON.parse(body) : null); } catch (e) { reject(new Error('bad json')); }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function readClientArgs() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const ps =
      'Get-CimInstance Win32_Process -Filter "Name=\'LeagueClientUx.exe\'" | Select-Object -First 1 -ExpandProperty CommandLine';
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(parseClientArgs(stdout || ''));
    });
  });
}

// 备选：从 lockfile 读端口与令牌（部分客户端安装会写入；国服 WeGame 版当前实测为空文件）
function lockfileCreds() {
  const files = [];
  if (process.env.HD_LOCKFILE) files.push(process.env.HD_LOCKFILE);
  for (const drive of ['C', 'D', 'E', 'F']) {
    const root = drive + ':\\';
    try {
      for (const name of fs.readdirSync(root)) {
        if (/英雄联盟|League of Legends|Riot Games/i.test(name)) {
          files.push(path.join(root, name, 'lockfile'));
          files.push(path.join(root, name, 'LeagueClient', 'lockfile'));
        }
      }
    } catch (e) { /* 盘符不存在或无权限，忽略 */ }
  }
  for (const f of files) {
    try {
      const st = fs.statSync(f);
      if (!st.size || st.size > 4096) continue;
      const m = /^LeagueClient:(\d+):(\d+):([^:]+):/.exec(fs.readFileSync(f, 'utf8').trim());
      if (m) return { port: Number(m[2]), token: m[3] };
    } catch (e) { /* 忽略单个文件 */ }
  }
  return null;
}

// 读取游戏窗口模式：game.cfg 的 WindowMode（0=独占全屏，1=窗口，2=无边框）
// 独占全屏下 Windows 不允许任何窗口叠加在游戏上，悬浮提示只能在切回桌面时看到。
function readGameWindowMode() {
  const cands = [];
  if (process.env.HD_GAME_CFG) cands.push(process.env.HD_GAME_CFG);
  const NAME_RE = /英雄联盟|League of Legends|Riot Games/i;
  const tryRoot = (root) => {
    let dirs = [];
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { return; }
    for (const name of dirs) {
      if (!NAME_RE.test(name)) continue;
      const base = path.join(root, name);
      cands.push(path.join(base, 'Game', 'Config', 'game.cfg'));
      cands.push(path.join(base, '英雄联盟', 'Game', 'Config', 'game.cfg'));
      cands.push(path.join(base, 'League of Legends', 'Game', 'Config', 'game.cfg'));
      try {
        for (const sub of fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
          if (NAME_RE.test(sub) || /^\d+$/.test(sub) && false) cands.push(path.join(base, sub, 'Game', 'Config', 'game.cfg'));
        }
      } catch (e) { /* 忽略 */ }
    }
  };
  for (const drive of ['C', 'D', 'E', 'F', 'G']) {
    for (const sub of ['', 'Program Files', 'Program Files (x86)', 'WeGameApps', 'Games', 'Riot Games', 'Tencent']) {
      tryRoot(sub ? drive + ':\\' + sub : drive + ':\\');
    }
  }
  for (const f of cands) {
    try {
      if (!fs.statSync(f).isFile()) continue;
      const m = /^\s*WindowMode\s*=\s*(\d+)/mi.exec(fs.readFileSync(f, 'utf8'));
      if (!m) continue;
      const code = Number(m[1]);
      return {
        code,
        mode: code === 0 ? 'fullscreen' : code === 2 ? 'borderless' : 'windowed',
        label: code === 0 ? '独占全屏' : code === 2 ? '无边框窗口' : '窗口',
        file: f,
      };
    } catch (e) { /* 忽略单个文件 */ }
  }
  return null;
}

// 客户端进程是否在运行（普通权限也能查，用于判断是否需要管理员权限）
function clientProcessRunning() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    execFile('tasklist', ['/FI', 'IMAGENAME eq LeagueClientUx.exe', '/NH'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      resolve(!err && /LeagueClientUx\.exe/i.test(stdout || ''));
    });
  });
}

function loadChampionIndex() {
  const file = path.join(__dirname, '..', 'data', 'champions.json');
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byKey = new Map();
  const byName = new Map();
  for (const c of list) {
    byKey.set(Number(c.key), c.id);
    const idKey = normName(c.id);
    const nameKey = normName(c.name);
    if (idKey) byName.set(idKey, c.id);
    if (nameKey) byName.set(nameKey, c.id);
  }
  // 以防万一：中文名/英文名归一后撞车的记录直接报出来，避免悄悄串号
  for (const c of list) {
    const nameKey = normName(c.name);
    const hit = byName.get(nameKey);
    if (nameKey && hit !== c.id) console.warn('champion name collision:', c.name, c.id, '->', hit);
  }
  // 个别接口返回的名字与 Data Dragon id 不一致时的别名
  const aliases = {
    fiddleSticks: 'Fiddlesticks', nunu: 'Nunu', nunuWillump: 'Nunu', reksai: 'RekSai', khazix: 'Khazix',
    monkeyKing: 'MonkeyKing', chogath: 'Chogath', kogmaw: 'KogMaw', jarvaniv: 'JarvanIV', leblanc: 'Leblanc',
    masteryi: 'MasterYi', missfortune: 'MissFortune', tahmkench: 'TahmKench', twistedfate: 'TwistedFate',
    velkoz: 'Velkoz', xinzhao: 'XinZhao', drmundo: 'DrMundo', aurelionsol: 'AurelionSol', belveth: 'Belveth',
    ksante: 'KSante', renataglasc: 'Renata', ambessa: 'Ambessa', caitlyn: 'Caitlyn', jhin: 'Jhin',
  };
  for (const [k, v] of Object.entries(aliases)) byName.set(normName(k), v);
  return { byKey, byName };
}

class LcuWatcher {
  constructor(options) {
    this.onState = options.onState;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.index = loadChampionIndex();
    this.creds = null;
    this.busy = false;
    this.timer = null;
    this.lastDiscover = 0;
    this.lastChampionId = null;
    this.lastSource = null;
    this.lastLcds = null;
    this.lastLcdsAt = 0;
    this.lastPhase = 'None';
    this.needAdmin = false;
    this.needNote = '';
    this.stopped = false;
  }

  start() {
    this.stopped = false;
    this.tick();
    this.timer = setInterval(() => this.tick(), 1200);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  emit(patch) {
    if (this.stopped) return;
    this.onState(Object.assign({ connected: false, phase: 'None', championId: null, source: null, lcds: null, needAdmin: false, note: '' }, patch));
  }

  async tick() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      const now = Date.now();
      if (!this.creds) {
        if (now - this.lastDiscover < 3500) {
          this.emit({ connected: false, needAdmin: this.needAdmin, note: this.needNote || '未发现客户端，等待启动 LeagueClientUx…' });
          return;
        }
        this.lastDiscover = now;
        const t0 = Date.now();
        const lf = lockfileCreds();
        this.log('discover lockfile=' + (lf ? 'ok port ' + lf.port : 'none'));
        this.creds = lf || (await readClientArgs());
        if (!this.creds) {
          const running = await clientProcessRunning();
          this.log('discover no creds (' + (Date.now() - t0) + 'ms) running=' + running);
          this.needAdmin = running;
          this.needNote = running
            ? '检测到客户端在运行，但读不到它的启动参数（客户端以管理员身份启动，需要管理员权限）'
            : '未发现客户端，等待启动 LeagueClientUx…';
          this.emit({ connected: false, needAdmin: this.needAdmin, note: this.needNote });
          return;
        }
        this.log('discover creds ok port=' + this.creds.port + ' (' + (Date.now() - t0) + 'ms)');
        this.needAdmin = false;
        this.needNote = '';
      }

      let phase;
      try {
        phase = await httpsJson(this.creds.port, this.creds.token, '/lol-gameflow/v1/gameflow-phase', 2500);
      } catch (e) {
        // 客户端关闭或令牌失效：清空凭据，下个周期重新发现
        this.log('lcu request failed: ' + (e && e.message));
        this.creds = null;
        this.lastChampionId = null;
        this.lastSource = null;
        this.lastLcds = null;
        this.needAdmin = false;
        this.needNote = '';
        this.emit({ connected: false, note: '客户端未响应，等待重连…' });
        return;
      }
      phase = typeof phase === 'string' ? phase : 'None';

      // 选择阶段结束进入别的阶段时，清掉上一局残留
      if (['None', 'Lobby', 'Matchmaking', 'ReadyCheck', 'EndOfGame', 'WaitingForStats'].includes(phase)) {
        if (this.lastPhase !== phase) this.lastLcds = null;
        if (phase === 'None' || phase === 'Lobby') {
          this.lastChampionId = null;
          this.lastSource = null;
          this.lastLcds = null;
        }
      }

      if (phase === 'ChampSelect') {
        try {
          const session = await httpsJson(this.creds.port, this.creds.token, '/lol-champ-select/v1/session', 2500);
          const key = championFromSession(session);
          const id = key ? this.index.byKey.get(Number(key)) : null;
          this.log('champSelect key=' + key + ' -> ' + id);
          if (id) { this.lastChampionId = id; this.lastSource = 'lcu'; }
        } catch (e) { this.log('champSelect failed: ' + (e && e.message)); }
      }

      let lcds = null;
      if (phase === 'InProgress' || phase === 'Reconnect') {
        if (!this.lastLcds || now - this.lastLcdsAt > 1500) {
          this.lastLcds = await this.pollLcds();
          this.lastLcdsAt = now;
        }
        lcds = this.lastLcds;
        if (lcds && lcds.championId) {
          if (this.lastChampionId !== lcds.championId) {
            this.log('lcds champion -> ' + lcds.championId + ' via ' + lcds.matchedBy + ' (was ' + this.lastChampionId + ')');
          }
          this.lastChampionId = lcds.championId;
          this.lastSource = 'lcds';
        }
      }
      if (phase !== this.lastPhase) this.log('phase -> ' + phase + ' champion=' + this.lastChampionId);
      this.lastPhase = phase;

      this.emit({
        connected: true,
        phase,
        championId: this.lastChampionId,
        source: this.lastSource,
        lcds: lcds ? {
          level: lcds.level, isDead: lcds.isDead, respawnTimer: lcds.respawnTimer,
          gameTime: lcds.gameTime, gameMode: lcds.gameMode,
          currentGold: lcds.currentGold, items: lcds.items, enemyChampions: lcds.enemyChampions,
        } : null,
        note: '',
      });
    } catch (e) {
      this.log('tick error: ' + (e && e.stack ? e.stack : e));
      this.emit({ connected: false, note: '读取失败：' + (e && e.message ? e.message : '未知错误') });
    } finally {
      this.busy = false;
    }
  }

  // Live Client Data API：对局内只读，用于确认英雄与显示等级/阵亡等状态
  async pollLcds() {
    try {
      const data = await httpsJson(LCDS_PORT, null, '/liveclientdata/allgamedata', 1800);
      if (!data) return null;
      const me = data.activePlayer || {};
      const players = data.allPlayers || [];
      const meName = normName(me.summonerName || '');
      // 优先按召唤师名找人；名字为空/重名时用 riotId 兜底
      let mine = me.summonerName ? players.find((p) => p.summonerName === me.summonerName) : null;
      if (!mine && meName) mine = players.find((p) => normName(p.summonerName) === meName) || null;
      if (!mine && me.riotId) mine = players.find((p) => p.riotId && p.riotId === me.riotId) || null;
      if (!mine && players.length === 1) mine = players[0];
      const champ = championIdFromLcdsPlayer(this.index, mine);
      if (mine && !champ.championId && this._lastUnresolvedLog !== (mine.rawChampionName || '') + '|' + (mine.championName || '')) {
        this._lastUnresolvedLog = (mine.rawChampionName || '') + '|' + (mine.championName || '');
        this.log('lcds champion unresolved raw=' + JSON.stringify(mine.rawChampionName || '') + ' name=' + JSON.stringify(mine.championName || '') + ' player=' + JSON.stringify(mine.summonerName || ''));
      }
      const ownedIds = mine && Array.isArray(mine.items)
        ? mine.items.map((x) => Number(x && x.itemID)).filter((n) => n > 0)
        : [];
      const enemyChampions = players
        .filter((p) => mine && p.team != null && mine.team != null && p.team !== mine.team)
        .map((p) => championIdFromLcdsPlayer(this.index, p).championId)
        .filter(Boolean);
      return {
        championId: champ.championId,
        matchedBy: champ.matchedBy,
        level: me.level != null ? me.level : (mine ? mine.level : null),
        isDead: mine ? !!mine.isDead : null,
        respawnTimer: mine && mine.respawnTimer != null ? mine.respawnTimer : 0,
        gameTime: data.gameData && data.gameData.gameTime != null ? data.gameData.gameTime : null,
        gameMode: data.gameData ? data.gameData.gameMode : null,
        currentGold: me.currentGold != null ? Number(me.currentGold) : null,
        items: ownedIds,
        enemyChampions: enemyChampions,
      };
    } catch (e) {
      return null;
    }
  }
}

module.exports = {
  LcuWatcher, parseClientArgs, championFromSession, normName, PHASE_LABEL,
  lockfileCreds, clientProcessRunning, readGameWindowMode, loadChampionIndex, rawChampionKey, championIdFromLcdsPlayer,
};
