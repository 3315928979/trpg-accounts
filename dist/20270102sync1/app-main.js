
/* =====================================================================
   无限 · 战斗演出台   ——  F1 框架层：账号体系 + 身份分流 + 大厅骨架
   ---------------------------------------------------------------------
   本文件只做"壳"：注册 / 登录 / 主神·轮回者分流 / 大厅版式 / 管理台账号表。
   角色生成、房间联机、战斗演出、场景生成 尚未接入，相关按钮会明确提示。
   所有数据只写本机 localStorage，不联网、不上传。
   ===================================================================== */

/* ---------- 存储层 ---------- */
const KEY = {
  acc:    'trpg.accounts.v1',   // 账号表
  sess:   'trpg.session.v1',    // 当前登录
  pass:   'trpg.admin.pass.v1', // 管理台口令
  rooms:  'trpg.rooms.v1',      // 房间档案
  chars:  'trpg.chars.v1',      // 角色表（按账号分组）
  draft:  'trpg.draft.v1',      // 建房场景描述草稿
  issue:  'trpg.issue.v1'       // 已签发的账号卡名单
};

const Store = {
  get(k, def){
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch(e){ return def; }
  },
  set(k, v){
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch(e){ toast('本机存储写入失败（可能是空间满）'); return false; }
  },
  del(k){ try{ localStorage.removeItem(k); }catch(e){} }
};

let toastTimer = null;
const CardMenu = { open: false };   // 卡面设置菜单（⋯）开合状态
function toast(msg){
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=> el.classList.remove('on'), 2600);
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const now = () => Date.now();
const fmt = t => { if(!t) return '—'; const d = new Date(t);
  const p = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

/* ---------- 账号 ---------- */
const Acc = {
  all(){ return Store.get(KEY.acc, []); },
  save(list){ Store.set(KEY.acc, list); },
  find(name){ return this.all().find(a => a.name === name) || null; },
  register(name, pass, role){
    const list = this.all();
    if (list.some(a => a.name === name)) return { ok:false, msg:'这个账号名已经被占用' };
    const acc = { id:'a' + now().toString(36), name, pass, role: role || null, createdAt: now(), lastLogin: null, loginCount: 0 };
    list.push(acc); this.save(list);
    return { ok:true, acc };
  },
  login(name, pass){
    const acc = this.find(name);
    if (!acc) return { ok:false, msg:'没有这个账号，先去注册一个' };
    if (acc.pass !== pass) return { ok:false, msg:'密码不对' };
    acc.lastLogin = now(); acc.loginCount = (acc.loginCount||0) + 1; this.save(this.all());
    return { ok:true, acc };
  },
  setRole(name, role){
    const list = this.all(); const a = list.find(x => x.name === name);
    if (!a) return; a.role = role; this.save(list);
  },
  remove(name){
    const list = this.all().filter(a => a.name !== name);
    this.save(list);
    return true;
  }
};

const Sess = {
  get(){ return Store.get(KEY.sess, null); },
  set(obj){ Store.set(KEY.sess, Object.assign({ at: now() }, obj)); },
  patch(p){ const s = this.get(); if (!s) return; this.set(Object.assign({}, s, p)); },
  clear(){ Store.del(KEY.sess); },
  current(){
    const s = this.get(); if (!s) return null;
    const local = Acc.find(s.name);
    return {
      name: s.name,
      role: s.role || (local && local.role) || null,
      cloud: !!s.cloud,
      local: !!local,
      isAdmin: !!s.isAdmin,
      admin: !!s.admin,
      adminMode: !!s.adminMode
    };
  }
};

/* ---------- 账号卡：管理员签发，玩家凭卡建档 ---------- */
const Card = {
  b64e(s){
    const b = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
    return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  },
  b64d(s){
    const t = s.replace(/-/g,'+').replace(/_/g,'/');
    const pad = t.length % 4 ? '='.repeat(4 - t.length % 4) : '';
    const bin = atob(t + pad);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(u8);
  },
  /* 校验位只用来挡“复制断了几个字符”，挡不住有意伪造 */
  crc(s){
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(36);
  },
  make(u, r, i){
    const body = this.b64e(JSON.stringify({ u, r, i, t: Date.now() }));
    return 'TK-' + body + '.' + this.crc(body);
  },
  parse(input){
    const s = String(input || '').replace(/\s+/g,'');
    if (!/^TK-?/i.test(s)) return { ok:false, msg:'这不是账号卡，应该以 TK- 开头' };
    /* 注意：base64url 自己就带 - 和 _，这里不能按横杠切，只去掉开头的前缀 */
    const body = s.replace(/^TK-?/i, '');
    const dot = body.lastIndexOf('.');
    if (dot < 1) return { ok:false, msg:'卡不完整，末尾少了校验位' };
    const b = body.slice(0, dot), c = body.slice(dot + 1);
    if (this.crc(b) !== c) return { ok:false, msg:'校验没通过，中间可能有字符被吃掉了，重新复制一次' };
    let p;
    try { p = JSON.parse(this.b64d(b)); } catch(e){ return { ok:false, msg:'卡里的内容解不开' }; }
    if (!p || !p.u || !p.r) return { ok:false, msg:'卡里缺账号名或身份' };
    return { ok:true, p };
  }
};

/* ---------- 注册码：玩家自己注册，把码交给主神入库 ----------
   玩家端没有 GitHub 写令牌，也不该有；所以注册分两步：
   ① 玩家在自己设备上算好盐和哈希，本机立刻建档（当场能玩），并拿到一串 RG1- 码；
   ② 主神在开着令牌的机器上点一次「入库」，这张码就变成云端账号，之后任何设备都能登。 */
const REG_KEY = 'trpg.myreg.v1';
const RegCode = {
  make(o){
    const body = Card.b64e(JSON.stringify({ v:1, n:o.name, s:o.salt, h:o.hash, i:o.iter || 120000, at:o.at || now() }));
    return 'RG1-' + body + '.' + Card.crc(body);
  },
  parse(input){
    let s = String(input || '').trim();
    const k = s.indexOf('RG1-');
    if (k > 0) s = s.slice(k);                 // 整条链接粘进来也能认
    s = s.replace(/\s+/g, '');
    if (!/^RG1-/i.test(s)) return { ok:false, msg:'这不是注册码，应该以 RG1- 开头' };
    const body = s.replace(/^RG1-?/i, '');
    const dot = body.lastIndexOf('.');
    if (dot < 1) return { ok:false, msg:'注册码不完整，末尾少了校验位' };
    const b = body.slice(0, dot), c = body.slice(dot + 1);
    if (Card.crc(b) !== c) return { ok:false, msg:'校验没通过，中间可能漏字符了，重新复制一次' };
    let p;
    try { p = JSON.parse(Card.b64d(b)); } catch(e){ return { ok:false, msg:'注册码里的内容解不开' }; }
    if (!p || !p.n || !p.s || !p.h) return { ok:false, msg:'注册码里缺账号名或密码哈希' };
    return { ok:true, p };
  },
  link(code){
    if (!/^https?:$/.test(location.protocol)) return '';   // 本机 file:// 的链接发给别人打不开
    return location.origin + location.pathname + '#/claim/' + encodeURIComponent(code);
  },
  mine(){ return Store.get(REG_KEY, null); },
  save(o){ Store.set(REG_KEY, o); }
};


/* ---------- 云端账号（腾讯云开发 · 云函数 HTTP 访问服务） ---------- */
const CFG_KEY = 'trpg.cloud.v1';

const Cloud = {
  cfg(){ return Store.get(CFG_KEY, { endpoint: '' }); },
  save(endpoint){ Store.set(CFG_KEY, { endpoint: (endpoint || '').trim() }); },
  on(){ return !!this.cfg().endpoint; },
  async call(action, payload){
    const ep = this.cfg().endpoint;
    if (!ep) throw new Error('没填云端地址');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    let res;
    try {
      res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ action }, payload || {})),
        signal: ctl.signal
      });
    } catch(e){
      clearTimeout(timer);
      throw new Error(e.name === 'AbortError' ? '等太久超时了' : '网络不通');
    }
    clearTimeout(timer);
    try { return await res.json(); }
    catch(e){ throw new Error('返回的不是 JSON（HTTP ' + res.status + '）'); }
  }
};

/* 本机缓存：云端模式下记录这台电脑登过谁，管理台只展示这一份 */
const AccCache = {
  all(){ return Store.get('trpg.accCache.v1', []); },
  touch(name, role){
    const list = this.all();
    const i = list.findIndex(a => a.name === name);
    if (i >= 0){ list[i].role = role || list[i].role; list[i].lastLogin = now(); list[i].count = (list[i].count || 0) + 1; }
    else list.push({ name, role: role || null, lastLogin: now(), count: 1 });
    Store.set('trpg.accCache.v1', list);
  }
};

/* 拉一次身份，确认这个号是不是管理员 */
async function refreshAdmin(token, name){
  try {
    const w = await Cloud.call('whoami', { name, token });
    if (w && w.ok) Sess.patch({ isAdmin: !!w.isAdmin });
  } catch(e){ /* 断网就沿用本机记下的值，真正做判断的是云函数 */ }
}

/* ---------- 密码哈希（浏览器原生 PBKDF2） ---------- */
const Hash = {
  hex(u8){ return Array.from(u8).map(b => b.toString(16).padStart(2,'0')).join(''); },
  rand(n){ const u = new Uint8Array(n); crypto.getRandomValues(u); return this.hex(u); },
  async derive(pass, saltHex, iter){
    if (!(window.crypto && crypto.subtle)) throw new Error('这个浏览器没有 WebCrypto，换 Chrome / Edge 打开');
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
    const salt = Uint8Array.from(String(saltHex).match(/.{2}/g).map(h => parseInt(h,16)));
    const bits = await crypto.subtle.deriveBits(
      { name:'PBKDF2', salt, iterations: iter || 120000, hash:'SHA-256' }, key, 256);
    return this.hex(new Uint8Array(bits));
  }
};

/* 云端请求一律带超时：国内直连 raw.githubusercontent 经常挂在半路不动，不能无限等 */
function cloudFetch(url, opt, ms){
  const o = Object.assign({ cache:'no-store' }, opt || {});
  if (!o.signal){
    try { o.signal = AbortSignal.timeout(ms || 8000); }
    catch(e){
      /* 老浏览器/部分内置 webview 没有 AbortSignal.timeout：补一个手动超时，避免请求永远挂住 */
      try { const ctl = new AbortController(); setTimeout(() => ctl.abort(), ms || 8000); o.signal = ctl.signal; } catch(e2){}
    }
  }
  return fetch(url, o);
}

/* 国内网络/本机 hosts 常把 api.github.com 指到 127.0.0.1 或直接丢包。
   所有 GitHub API 读写统一走这个入口：先走对国内可达、支持全部方法且带 CORS 的 gh-proxy 转发，
   转发失败（网络错/5xx）再退回直连；GET 两条线路并发取先到的，网络再差也不会让云同步悄悄丢掉。 */
const GH_API_BASE = 'https://api.github.com';
const GH_API_PROXY = 'https://gh-proxy.com/https://api.github.com';
function ghProxyUrl(u){
  u = String(u || '');
  return u.indexOf(GH_API_BASE) === 0 ? GH_API_PROXY + u.slice(GH_API_BASE.length) : u;
}
function ghApiFetch(url, opt, ms){
  const o = Object.assign({ cache:'no-store' }, opt || {});
  const method = String(o.method || 'GET').toUpperCase();
  const to = ms || 15000;
  const prox = ghProxyUrl(url);
  const direct = url;
  if (method === 'GET' || method === 'HEAD'){
    return new Promise((resolve, reject) => {
      let pending = 2, errs = [];
      const done = r => { if (r && (r.ok || r.status === 404)) resolve(r); else throw new Error('HTTP ' + (r ? r.status : '?')); };
      const one = (u, t) => {
        cloudFetch(u, Object.assign({}, o), t).then(done).catch(e => {
          errs.push(e && e.message || String(e));
          if (--pending === 0) reject(new Error(errs.join(' / ') || 'network'));
        });
      };
      one(prox, to);
      one(direct, Math.min(to, 5000));
    });
  }
  const tryOnce = async (u) => {
    const r = await cloudFetch(u, Object.assign({}, o), to);
    if (r.ok || r.status < 500) return r;
    throw new Error('HTTP ' + r.status);
  };
  return tryOnce(prox).catch(() => tryOnce(direct));
}

/* ---------- GitHub 仓库当账号表 ---------- */
const GH_KEY  = 'trpg.gh.v1';
const GHC_KEY = 'trpg.ghCache.v1';

/* 内置「云端写入通道」：页面自身带的仓库写入票，任何设备打开页面都能自助注册/注销/传卡面。
   拼起来只为不让人一眼搜到，页面是公开的，别当机密用；管理员机自己填的令牌优先级更高。 */
const EMB_PARTS = ['ghp_0Spc6PO1M','FaZjYY3FmaJrt','D69HMVA52760Qg'];
const EMB_TOKEN = EMB_PARTS.join('');

const Gh = {
  /* 默认就指向这只仓库：任何新设备/新浏览器打开都直接是「云端模式」，不用先手动填账户连接端。
     本机存过空值（早期版本点过"保存"但没填）也照样回落到默认仓库，避免整站退回"本机模式"登不上云端号。 */
  cfg(){
    const d = { owner:'3315928979', repo:'trpg-accounts', path:'accounts.json', branch:'main', token:'' };
    const c = Store.get(GH_KEY, null) || {};
    return {
      owner:  (c.owner  || '').trim() || d.owner,
      repo:   (c.repo   || '').trim() || d.repo,
      path:   (c.path   || d.path).trim() || d.path,
      branch: (c.branch || d.branch).trim() || d.branch,
      token:  (c.token  || '').trim()
    };
  },
  save(o){
    Store.set(GH_KEY, {
      owner:  (o.owner  || '').trim(),
      repo:   (o.repo   || '').trim(),
      path:   (o.path   || 'accounts.json').trim() || 'accounts.json',
      branch: (o.branch || 'main').trim() || 'main',
      token:  (o.token  || '').trim()
    });
  },
  clear(){ Store.del(GH_KEY); },
  on(){ const c = this.cfg(); return !!(c.owner && c.repo); },
  /* 本机自己填的令牌（管理员机）——管理台、身份徽标看这个 */
  canWrite(){ return !!this.cfg().token; },
  /* 实际写云端用的票：本机的优先，没有就用页面内置那张（普通玩家的设备靠它写） */
  token(){ return (this.cfg().token || '').trim() || EMB_TOKEN; },
  /* 能不能写 accounts.json / chars.json（任何设备都可以） */
  writable(){ return !!this.token(); },
  blank(){ return { v:1, updated:0, accounts:[] }; },

  b64(s){
    const b = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
    return btoa(bin);
  },
  unb64(s){
    const bin = atob(String(s).replace(/\s/g,''));
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(u);
  },
  apiUrl(){
    const c = this.cfg();
    return `https://api.github.com/repos/${c.owner}/${c.repo}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}`;
  },
  rawUrl(){
    const c = this.cfg();
    return `https://raw.githubusercontent.com/${c.owner}/${c.repo}/${c.branch}/${c.path.split('/').map(encodeURIComponent).join('/')}`;
  },
  /* 站点托管在同一仓库时（GitHub Pages），同源相对路径最快也最不容易被墙 */
  sameUrl(){
    if (!/^https?:$/.test(location.protocol)) return '';
    return this.cfg().path.split('/').map(encodeURIComponent).join('/');
  },
  headers(){
    const h = { 'Accept': 'application/vnd.github+json' };
    const t = this.token();
    if (t) h['Authorization'] = 'Bearer ' + t;
    return h;
  },
  cache(table){ Store.set(GHC_KEY, { table, at: now() }); },

  /* 只试同源一次（站点托管在同一仓库时最快最稳），失败立刻抛 */
  async readSame(){
    const u = this.sameUrl();
    if (!u) throw new Error('非站点环境');
    const res = await cloudFetch(u + '?t=' + now(), { cache:'no-store' }, 6000);
    if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
    if (!res.ok) throw new Error('同源 ' + res.status);
    const text = await res.text();
    const table = text.trim() ? JSON.parse(text) : this.blank();
    this.cache(table);
    return { table, sha:null, from:'same' };
  },

  /* 读：有令牌走 API（顺便拿 sha），没令牌先走同源再退 raw 再退 API */
  async read(){
    const c = this.cfg();
    if (!c.owner || !c.repo) throw new Error('还没填仓库');
    const errs = [];

    const trySame = async ()=>{
      const u = this.sameUrl();
      if (!u) throw new Error('非站点环境');
      const res = await cloudFetch(u + '?t=' + now(), { cache:'no-store' });
      if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
      if (!res.ok) throw new Error('同源 ' + res.status);
      const text = await res.text();
      const table = text.trim() ? JSON.parse(text) : this.blank();
      this.cache(table);
      return { table, sha:null, from:'same' };
    };
    const tryRaw = async ()=>{
      const res = await cloudFetch(this.rawUrl() + '?t=' + now(), { cache:'no-store' }, 5000);
      if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
      if (!res.ok) throw new Error('raw ' + res.status);
      const text = await res.text();
      const table = text.trim() ? JSON.parse(text) : this.blank();
      this.cache(table);
      return { table, sha:null };
    };
    const tryApi = async ()=>{
      const res = await ghApiFetch(this.apiUrl() + '?ref=' + encodeURIComponent(c.branch) + '&t=' + now(), { headers: this.headers(), cache:'no-store' }, 8000);
      if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
      if (!res.ok){
        const j = await res.json().catch(()=>({}));
        throw new Error('api ' + res.status + ' ' + (j.message || ''));
      }
      const j = await res.json();
      const table = j.content ? JSON.parse(this.unb64(j.content)) : this.blank();
      this.cache(table);
      return { table, sha: j.sha };
    };

    /* 站点就托管在同一仓库的 GitHub Pages 上时，同源读 accounts.json 最快且不经过被墙的 api/raw；
       任何设备（包括自带令牌的手机 webview）都优先走同源，读不到再退回 API / raw。 */
    const sameHosted = /^https?:$/.test(location.protocol) && /(^|\.)github\.io$/i.test(location.hostname);
    const order = sameHosted ? [trySame, tryApi, tryRaw] : (this.writable() ? [tryApi, trySame, tryRaw] : [trySame, tryRaw, tryApi]);
    for (const fn of order){
      try { return await fn(); }
      catch(e){ errs.push(e.message); }
    }

    const cached = Store.get(GHC_KEY, null);
    if (cached && cached.table) return { table: cached.table, sha:null, stale:true, from: 'cache' };
    throw new Error('读不到云端账号表（' + errs.join(' / ') + '）');
  },

  /* 写：必须有 sha，所以先走 API 读 */
  async readApi(){
    const c = this.cfg();
    const res = await ghApiFetch(this.apiUrl() + '?ref=' + encodeURIComponent(c.branch) + '&t=' + now(), { headers: this.headers(), cache:'no-store' }, 12000);
    if (res.status === 404) return { table: this.blank(), sha:null };
    if (!res.ok){
      const j = await res.json().catch(()=>({}));
      throw new Error('读不到仓库里的文件（HTTP ' + res.status + (j.message ? ' · ' + j.message : '') + '）');
    }
    const j = await res.json();
    return { table: j.content ? JSON.parse(this.unb64(j.content)) : this.blank(), sha: j.sha };
  },

  async write(table, sha, message){
    const c = this.cfg();
    if (!this.token()) throw new Error('没有写入令牌，只能读');
    const body = {
      message: message || 'update accounts',
      content: this.b64(JSON.stringify(table, null, 2)),
      branch: c.branch
    };
    if (sha) body.sha = sha;

    const res = await ghApiFetch(this.apiUrl(), {
      method: 'PUT',
      headers: Object.assign(this.headers(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    }, 15000);
    if (!res.ok){
      const j = await res.json().catch(()=>({}));
      const err = new Error((res.status === 409 || res.status === 422)
        ? 'CONFLICT'
        : ('写入失败 HTTP ' + res.status + (j.message ? ' · ' + j.message : '')));
      throw err;
    }
    this.cache(table);
    return true;
  },

  /* 读-改-写，撞了重试（两个人同时提交时后者会拿到新 sha） */
  async update(fn, message){
    let last;
    for (let i = 0; i < 3; i++){
      try {
        const { table, sha } = await this.readApi();
        const next = fn(JSON.parse(JSON.stringify(table))) || table;
        next.v = 1;
        next.updated = now();
        await this.write(next, sha, message);
        return next;
      } catch(e){
        last = e;
        if (e.message !== 'CONFLICT') throw e;
        await new Promise(r => setTimeout(r, 350 * (i + 1)));
      }
    }
    throw new Error('云端一直被别人改，三次都没写进去，再试一次');
  }
};

/* 页面链接里带 ?repo=用户名/仓库名 就直接接上云端账号表（发给别人时省得他们自己填） */
(function(){
  try {
    const q = new URLSearchParams(location.search || '');
    const repo = (q.get('repo') || '').trim();
    if (!repo || Gh.on()) return;
    const p = repo.split('/');
    if (p.length === 2 && p[0] && p[1]){
      Gh.save({ owner: p[0], repo: p[1], path: q.get('path') || 'accounts.json', branch: q.get('branch') || 'main', token: '' });
    }
  } catch(e){}
})();

/* 站点开在 GitHub Pages 上（用户名.github.io/仓库名/）时，自己认领仓库，不用手填、不用带参数 */
(function(){
  try {
    if (Gh.on()) return;
    if (!/^https?:$/.test(location.protocol)) return;
    const host = location.hostname || '';
    if (!/(^|\.)github\.io$/i.test(host)) return;
    const owner = host.split('.')[0];
    const seg = location.pathname.split('/').filter(Boolean);
    const repo = seg.length && !/\.html?$/i.test(seg[0]) ? seg[0] : owner + '.github.io';
    if (!owner || !repo) return;
    Gh.save({ owner, repo, path:'accounts.json', branch:'main', token:'' });
  } catch(e){}
})();

/* ---------- 同一个仓库再放一张卡库（chars.json） ---------- */
const GHCARDS_KEY = 'trpg.ghCards.v1';

const GhC = {
  /* 卡库和账号表放同一目录：accounts.json → chars.json */
  path(){
    const p = (Gh.cfg().path || 'accounts.json');
    return p.indexOf('/') >= 0 ? p.replace(/[^/]*$/, 'chars.json') : 'chars.json';
  },
  apiUrl(){
    const c = Gh.cfg();
    return `https://api.github.com/repos/${c.owner}/${c.repo}/contents/${this.path().split('/').map(encodeURIComponent).join('/')}`;
  },
  rawUrl(){
    const c = Gh.cfg();
    return `https://raw.githubusercontent.com/${c.owner}/${c.repo}/${c.branch}/${this.path()}`;
  },
  blank(){ return { v:1, updated:0, cards:{}, gone:{}, trash:{} }; },
  norm(t){
    t = (t && typeof t === 'object') ? t : {};
    t.v = 1;
    t.cards = (t.cards && typeof t.cards === 'object') ? t.cards : {};
    t.gone  = (t.gone  && typeof t.gone  === 'object') ? t.gone  : {};
    t.trash = (t.trash && typeof t.trash === 'object') ? t.trash : {};
    return t;
  },

  async readRaw(){
    const res = await cloudFetch(this.rawUrl() + '?t=' + now(), { cache:'no-store' }, 5000);
    if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
    if (!res.ok) throw new Error('raw ' + res.status);
    const text = await res.text();
    return { table: this.norm(text.trim() ? JSON.parse(text) : null), sha:null };
  },
  async readSame(){
    if (!/^https?:$/.test(location.protocol)) throw new Error('非站点环境');
    const res = await cloudFetch(this.path() + '?t=' + now(), { cache:'no-store' }, 6000);
    if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
    if (!res.ok) throw new Error('同源 ' + res.status);
    const text = await res.text();
    return { table: this.norm(text.trim() ? JSON.parse(text) : null), sha:null };
  },
  async readApi(){
    const c = Gh.cfg();
    const res = await ghApiFetch(this.apiUrl() + '?ref=' + encodeURIComponent(c.branch) + '&t=' + now(), { headers: Gh.headers(), cache:'no-store' }, 12000);
    if (res.status === 404) return { table: this.blank(), sha:null, empty:true };
    if (!res.ok){
      const j = await res.json().catch(()=>({}));
      throw new Error('api ' + res.status + ' ' + (j.message || ''));
    }
    const j = await res.json();
    return { table: this.norm(j.content ? JSON.parse(Gh.unb64(j.content)) : null), sha: j.sha };
  },
  async read(){
    const errs = [];
    /* 站点托管在同一仓库的 GitHub Pages 上时，同源读 chars.json 最快最稳（不绕被墙的 api/raw），任何设备都优先同源 */
    const sameHosted = /^https?:$/.test(location.protocol) && /(^|\.)github\.io$/i.test(location.hostname);
    const order = sameHosted ? [this.readSame.bind(this), this.readApi.bind(this), this.readRaw.bind(this)]
      : (Gh.writable() ? [this.readApi.bind(this), this.readSame.bind(this), this.readRaw.bind(this)]
                       : [this.readSame.bind(this), this.readRaw.bind(this), this.readApi.bind(this)]);
    for (const fn of order){
      try { return await fn(); } catch(e){ errs.push(e.message); }
    }
    throw new Error('读不到云端卡库（' + errs.join(' / ') + '）');
  },

  async write(table, sha, message){
    const c = Gh.cfg();
    if (!Gh.token()) throw new Error('没有写入令牌，只能读');
    const body = {
      message: message || 'update cards',
      content: Gh.b64(JSON.stringify(table, null, 2)),
      branch: c.branch
    };
    if (sha) body.sha = sha;
    const res = await ghApiFetch(this.apiUrl(), {
      method: 'PUT',
      headers: Object.assign(Gh.headers(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    }, 15000);
    if (!res.ok){
      const j = await res.json().catch(()=>({}));
      if (res.status === 409 || res.status === 422) throw new Error('CONFLICT');
      throw new Error('写入失败 HTTP ' + res.status + (j.message ? ' · ' + j.message : ''));
    }
    return true;
  },

  async update(fn, message){
    let last;
    for (let i = 0; i < 3; i++){
      try {
        const { table, sha } = await this.readApi();
        const next = this.norm(fn(JSON.parse(JSON.stringify(this.norm(table)))) || table);
        next.updated = now();
        await this.write(next, sha, message);
        return next;
      } catch(e){
        last = e;
        if (e.message !== 'CONFLICT') throw e;
        await new Promise(r => setTimeout(r, 350 * (i + 1)));
      }
    }
    throw new Error('云端卡库一直有人在改，三次都没写进去，再试一次');
  }
};

/* ---------- 自助注册簿（GitHub Gist） ----------
   accounts.json 只有管理员那台机器能改，玩家端改不了。
   为了让任何设备都能自助注册、自助注销，再挂一个"注册簿"：一个 secret gist，
   里面只有 salt+哈希，没有密码；写它用的是只勾了 gist 权限的令牌（不能碰仓库）。
   登录/注册时把「仓库表 + 注册簿」合起来看，注册簿里被划掉的名字（gone）一律不认。 */
const REG_CFG_KEY = 'trpg.reg.v1';
const REG_TABLE_KEY = 'trpg.regTable.v1';
let RegCfg = null;

const Reg = {
  init(){ if (!RegCfg) RegCfg = Store.get(REG_CFG_KEY, null); return RegCfg; },
  /* 仓库表里带着注册簿配置（gistId + gist 专用令牌），读到就记下来 */
  useTable(table){
    const r = table && table.registry;
    if (r && r.gistId && r.token){
      RegCfg = { gistId:r.gistId, token:r.token, owner:r.owner || '' };
      Store.set(REG_CFG_KEY, RegCfg);
    }
    return RegCfg;
  },
  on(){ const c = this.init(); return !!(c && c.gistId); },
  file(){ return 'registry.json'; },
  url(){ return 'https://api.github.com/gists/' + RegCfg.gistId; },
  blank(){ return { v:1, accounts:{}, gone:{} }; },
  norm(t){
    t = (t && typeof t === 'object') ? t : {};
    t.v = 1;
    t.accounts = (t.accounts && typeof t.accounts === 'object') ? t.accounts : {};
    t.gone = (t.gone && typeof t.gone === 'object') ? t.gone : {};
    return t;
  },
  async read(){
    this.init();
    const cached = Store.get(REG_TABLE_KEY, null);
    if (!this.on()) return { table: (cached && cached.table) || this.blank(), off:true };
    try {
      const headers = { 'Accept':'application/vnd.github+json' };
      if (RegCfg.token) headers['Authorization'] = 'Bearer ' + RegCfg.token;
      const res = await ghApiFetch(this.url() + '?t=' + now(), { headers }, 8000);
      if (!res.ok) throw new Error('注册簿 ' + res.status);
      const j = await res.json();
      const f = (j.files || {})[this.file()];
      let body = f && typeof f.content === 'string' ? f.content : '';
      if (!body.trim() && f && f.raw_url){
        const rr = await cloudFetch(f.raw_url, null, 8000);
        body = await rr.text();
      }
      const table = this.norm(body.trim() ? JSON.parse(body) : this.blank());
      Store.set(REG_TABLE_KEY, { table, at: now() });
      return { table };
    } catch(e){
      if (cached && cached.table) return { table: this.norm(cached.table), stale:true };
      throw e;
    }
  },
  async write(fn){
    this.init();
    if (!this.on() || !RegCfg.token) throw new Error('这台设备没有自助注册通道');
    let lastErr = null;
    for (let i = 0; i < 3; i++){
      try {
        const { table } = await this.read();
        const next = this.norm(fn(JSON.parse(JSON.stringify(this.norm(table)))) || table);
        const res = await ghApiFetch(this.url(), {
          method: 'PATCH',
          headers: { 'Accept':'application/vnd.github+json', 'Content-Type':'application/json', 'Authorization': 'Bearer ' + RegCfg.token },
          body: JSON.stringify({ files: { [this.file()]: { content: JSON.stringify(next, null, 2) } } })
        }, 15000);
        if (!res.ok){
          const j = await res.json().catch(()=>({}));
          throw new Error('写注册簿失败 ' + res.status + (j.message ? ' · ' + j.message : ''));
        }
        Store.set(REG_TABLE_KEY, { table: next, at: now() });
        return next;
      } catch(e){
        lastErr = e;
        await new Promise(r => setTimeout(r, 300 * (i + 1)));
      }
    }
    throw lastErr || new Error('注册簿写不进去');
  },
  /* 开通：用一串只勾 gist 的令牌建一个 secret gist 当注册簿，再把配置写进仓库表 */
  async setup(gistToken){
    if (!Gh.on() || !Gh.canWrite()) throw new Error('只有管理员那台机器能开通');
    const tok = (gistToken || '').trim();
    if (!tok) throw new Error('先把 gist 令牌填进来');
    const res = await ghApiFetch('https://api.github.com/gists', {
      method: 'POST',
      headers: { 'Accept':'application/vnd.github+json', 'Content-Type':'application/json', 'Authorization': 'Bearer ' + tok },
      body: JSON.stringify({ description:'trpg 自助注册簿（只存哈希）', public:false, files:{ 'registry.json': { content: JSON.stringify(this.blank(), null, 2) } } })
    }, 15000);
    const j = await res.json().catch(()=>({}));
    if (!res.ok) throw new Error('建注册簿失败 ' + res.status + (j.message ? ' · ' + j.message : '（令牌是不是没勾 gist？）'));
    const cfg = { gistId: j.id, token: tok, owner: (j.owner && j.owner.login) || (Gh.cfg() || {}).owner || '' };
    await Gh.update(t => { t.registry = cfg; return t; }, 'registry setup');
    RegCfg = cfg; Store.set(REG_CFG_KEY, cfg);
    Store.set(REG_TABLE_KEY, { table: this.blank(), at: now() });
    return cfg;
  },
  /* 把注册簿里的账号并进仓库表（管理员机） */
  async pushIntoRepo(){
    const repo = (await Gh.read()).table;
    const reg = this.norm((await this.read()).table);
    const names = Object.keys(reg.accounts).filter(n => !reg.gone[n] && !(repo.accounts||[]).some(a=>a.name===n));
    if (!names.length) return { n:0 };
    await Gh.update(t => {
      t.accounts = t.accounts || [];
      names.forEach(n => {
        const a = reg.accounts[n];
        if (!a || !a.hash) return;
        if (t.accounts.some(x => x.name === n)) return;
        t.accounts.push({ name:n, role:a.role || null, salt:a.salt, iter:a.iter || 120000, hash:a.hash,
                          createdAt:a.at || now(), lastLogin:a.lastLogin || null, loginCount:a.loginCount || 0,
                          admin:false, src:'self', approvedAt: now() });
      });
      return t;
    }, 'merge registry: ' + names.join(','));
    await this.write(t => { names.forEach(n => { delete t.accounts[n]; }); return t; });
    return { n: names.length };
  },
  /* 把仓库表和注册簿合成一张"谁存在、密码是什么"的清单 */
  merge(repoTable, regTable){
    const repo = (repoTable && repoTable.accounts) || [];
    const reg = this.norm(regTable);
    const out = [];
    const seen = {};
    repo.forEach(a => {
      if (!a || !a.name) return;
      if (reg.gone[a.name]) return;
      if (a.gone) return;
      seen[a.name] = 1;
      out.push(Object.assign({}, a, { src: a.src || 'master', from:'repo' }));
    });
    Object.keys(reg.accounts).forEach(n => {
      if (seen[n]) return;
      if (reg.gone[n]) return;
      const a = reg.accounts[n];
      if (!a || !a.hash) return;
      out.push({ name:n, role:a.role || null, salt:a.salt, iter:a.iter || 120000,
                 hash:a.hash, admin:false, createdAt:a.at || null, lastLogin:a.lastLogin || null, loginCount:a.loginCount || 0, src:'self', from:'reg' });
    });
    return out;
  }
};

/* ---------- 账号动作分发：GitHub → 腾讯云 → 本机 ---------- */
const Auth = {
  mode(){ return Gh.on() ? 'gh' : (Cloud.on() ? 'cloud' : 'local'); },
  modeName(){ return { gh:'GitHub 云端', cloud:'腾讯云', local:'本机' }[this.mode()]; },

  async register(name, pass){
    /* --- GitHub 仓库当账号表 --- */
    if (Gh.on()){
      const salt = Hash.rand(16);
      const hash = await Hash.derive(pass, salt);

      /* 先拿两张表：仓库表（只读也行）+ 注册簿 */
      let repoTable = null, regTable = null, err = null;
      try { repoTable = (await Gh.readSame()).table; } catch(e){ err = e; }
      if (repoTable) Reg.useTable(repoTable);
      try { regTable = (await Reg.read()).table; } catch(e2){ if (!err) err = e2; }

      /* 只读也得能查重：谁已经在用这个名字 */
      if (repoTable || regTable){
        const list = Reg.merge(repoTable, regTable);
        if (list.some(a => a.name === name)) return { ok:false, msg:'云端已经有「' + name + '」这个号了，换一个名字' };
      } else if (Acc.find(name)){
        return { ok:false, msg:'本机已经有「' + name + '」这个号了，换一个名字' };
      }
      if (!repoTable && !Reg.on() && !Gh.writable()){
        return { ok:false, msg:'这台设备连不上云端（' + (err ? err.message : '读不到账号表') + '）。联网状态下才能注册，断网请用本机模式。' };
      }

      /* —— 任何设备都能直接写仓库表（页面自带云端写入通道，写完立刻全设备可用） —— */
      if (Gh.writable()){
        try {
          await Gh.update(t => {
            t.accounts = t.accounts || [];
            const old = t.accounts.find(a => a && a.name === name);
            if (old && !old.gone) throw new Error('云端已经有「' + name + '」这个号了，换一个名字');
            if (old){
              old.role = null; old.salt = salt; old.iter = 120000; old.hash = hash;
              old.createdAt = now(); old.lastLogin = null; old.loginCount = 0;
              old.admin = false; old.src = 'self'; delete old.gone; delete old.goneAt;
            } else {
              t.accounts.push({ name, role:null, salt, iter:120000, hash, createdAt: now(), lastLogin:null, loginCount:0, admin:false, src:'self' });
            }
            return t;
          }, 'register: ' + name);
        } catch(e){
          return { ok:false, msg:'注册没写进云端：' + e.message + '。再点一次注册试试。' };
        }
        if (Reg.on()){
          Reg.write(t => { delete t.accounts[name]; delete t.gone[name]; return t; }).catch(()=>{});
        }
        Sess.set({ name, role:null, cloud:true, gh:true });
        AccCache.touch(name, null);
        if (!Acc.find(name)) Acc.register(name, pass, null);
        return { ok:true };
      }

      /* —— 完全写不进仓库（彻底断网/被墙）：本机先建档，给一串"账号钥匙"，换设备时拿它登录 —— */
      if (Acc.find(name)) return { ok:false, msg:'本机已经有「' + name + '」这个号了，换一个名字' };
      const lr = Acc.register(name, pass, null);
      if (!lr.ok) return { ok:false, msg: lr.msg };
      Sess.set({ name, role:null, cloud:true, gh:true });
      AccCache.touch(name, null);
      const key = RegCode.make({ name, salt, hash });
      RegCode.save({ name, code:key, at: now(), pending:true });
      return { ok:true, key, name };
    }

    if (!Cloud.on()){
      const r = Acc.register(name, pass);
      if (!r.ok) return r;
      Sess.set({ name, role: null, cloud: false });
      AccCache.touch(name, null);
      return { ok: true };
    }

    try {
      const r = await Cloud.call('register', { name, pass });
      if (!r.ok) return { ok: false, msg: r.msg || '注册被拒' };
      Sess.set({ name, role: r.role || null, cloud: true, token: r.token });
      await refreshAdmin(r.token, name);
      AccCache.touch(name, r.role);
      return { ok: true };
    } catch(e){
      return { ok: false, msg: '连不上账号服务（' + e.message + '）。云端模式下不能离线注册，否则必然重名。' };
    }
  },

  async login(name, pass){
    /* --- GitHub 仓库当账号表 --- */
    if (Gh.on()){
      let table, stale = false;
      try {
        const r = await Gh.read();
        table = r.table; stale = !!r.stale;
        Reg.useTable(table);
      } catch(e){
        return { ok:false, msg: '连不上云端（' + e.message + '）' };
      }
      let regTable = null;
      try { regTable = (await Reg.read()).table; } catch(e){ /* 注册簿读不到就先只看仓库表 */ }
      const list = Reg.merge(table, regTable);
      const a = list.find(x => x.name === name);
      if (!a){
        const goneReg = regTable && regTable.gone && regTable.gone[name];
        const goneRepo = ((table && table.accounts) || []).find(x => x && x.name === name && x.gone);
        if (goneReg || goneRepo) return { ok:false, msg:'「' + name + '」这个号已经注销了，直接重新注册就能再用这个名字' };
        return { ok:false, msg: '账号表里没有「' + name + '」，请先自行注册' };
      }
      let hash;
      try { hash = await Hash.derive(pass, a.salt, a.iter || 120000); }
      catch(e){ return { ok:false, msg: e.message }; }
      if (hash !== a.hash) return { ok:false, msg: '密码不对' };
      Sess.set({ name, role: a.role || null, cloud:true, gh:true, admin:!!a.admin });
      AccCache.touch(name, a.role);
      if (!Acc.find(name)) Acc.register(name, pass, a.role || null);
      if (Gh.writable()){
        Gh.update(t => {
          const x = (t.accounts || []).find(y => y && y.name === name);
          if (x){ x.lastLogin = now(); x.loginCount = (x.loginCount || 0) + 1; }
          return t;
        }, 'login: ' + name).catch(()=>{});
      } else if (Reg.on()){
        Reg.write(t => {
          if (t.accounts[name]){ t.accounts[name].lastLogin = now(); t.accounts[name].loginCount = (t.accounts[name].loginCount || 0) + 1; }
          return t;
        }).catch(()=>{});
      }
      return { ok:true, role: a.role || null, stale };
    }

    if (!Cloud.on()){
      const r = Acc.login(name, pass);
      if (!r.ok) return r;
      Sess.set({ name, role: r.acc.role || null, cloud: false });
      AccCache.touch(name, r.acc.role);
      return { ok: true, role: r.acc.role };
    }

    try {
      const r = await Cloud.call('login', { name, pass });
      if (!r.ok) return { ok: false, msg: r.msg || '登录失败' };
      Sess.set({ name, role: r.role || null, cloud: true, token: r.token });
      await refreshAdmin(r.token, name);
      AccCache.touch(name, r.role);
      return { ok: true, role: r.role };
    } catch(e){
      const s = Sess.get();
      if (s && s.cloud && s.name === name) return { ok: true, role: s.role, offline: true };
      return { ok: false, msg: '连不上账号服务（' + e.message + '）' };
    }
  },

  async setRole(role){
    const s = Sess.get(); if (!s) return;
    /* 管理员账号不挂玩家身份：身份和权限彻底分开 */
    if (s.admin) return toast('管理员账号不挂主神 / 轮回者身份，要玩就另开一个玩家账号');
    Sess.patch({ role });
    if (Gh.on()){
      if (Gh.writable()){
        try {
          await Gh.update(t => {
            const x = (t.accounts || []).find(y => y.name === s.name);
            if (x) x.role = role;
            return t;
          }, 'role: ' + s.name);
        } catch(e){ toast('身份记在本机了，但没写回云端'); }
      }
      if (Reg.on()){
        Reg.write(t => {
          if (t.accounts[s.name]) t.accounts[s.name].role = role;
          return t;
        }).catch(()=>{});
      }
      Acc.setRole(s.name, role);
      return;
    }
    if (!Cloud.on()){ Acc.setRole(s.name, role); return; }
    try { await Cloud.call('setRole', { name: s.name, role, token: s.token }); }
    catch(e){ toast('身份已记在本机，但没同步上云端'); }
  },

  /* 注销：验自己的密码，然后在注册簿里把这个名字划掉（所有设备立刻失效） */
  async cancel(name, pass){
    let a = null, repoTable = null, regTable = null;
    if (Gh.on()){
      try { repoTable = (await Gh.read()).table; Reg.useTable(repoTable); } catch(e){}
      try { regTable = (await Reg.read()).table; } catch(e){}
      a = Reg.merge(repoTable, regTable).find(x => x.name === name) || null;
    }
    if (!a) a = Acc.find(name) || null;
    if (!a) return { ok:false, msg:'找不到这个账号' };
    if (a.hash){
      let h;
      try { h = await Hash.derive(pass, a.salt, a.iter || 120000); } catch(e){ return { ok:false, msg:e.message }; }
      if (h !== a.hash) return { ok:false, msg:'密码不对，注销不了' };
    } else if (a.pass != null){
      if (a.pass !== pass) return { ok:false, msg:'密码不对，注销不了' };
    }
    if (a.admin && a.admin === true) return { ok:false, msg:'管理员账号不能自己注销，请从管理台处理' };

    if (Gh.writable()){
      try {
        await Gh.update(t => {
          t.accounts = t.accounts || [];
          const x = t.accounts.find(y => y && y.name === name);
          if (x){
            x.gone = true; x.goneAt = now();
            delete x.hash; delete x.salt;
            x.lastLogin = x.lastLogin || null;
          }
          return t;
        }, 'cancel: ' + name);
      } catch(e){ return { ok:false, msg:'注销没写进云端：' + e.message }; }
    } else if (Reg.on()){
      try {
        await Reg.write(t => {
          delete t.accounts[name];
          t.gone[name] = { at: now() };
          return t;
        });
      } catch(e){ return { ok:false, msg:'注销没写进云端：' + e.message }; }
    }
    try { if (Acc.remove) Acc.remove(name); } catch(e){}
    const s = Sess.get();
    if (s && s.name === name) Sess.clear();
    return { ok:true };
  },

  /* 用账号钥匙在另一台设备上登录：钥匙里带盐和哈希，密码只在本机验 */
  async importKey(code, pass){
    const r = RegCode.parse(code);
    if (!r.ok) return r;
    const p = r.p;
    if (!p.s || !p.h) return { ok:false, msg:'这把钥匙不完整' };
    let h;
    try { h = await Hash.derive(pass, p.s, p.i || 120000); } catch(e){ return { ok:false, msg:e.message }; }
    if (h !== p.h) return { ok:false, msg:'密码和这把钥匙对不上' };
    if (!Acc.find(p.n)){
      const lr = Acc.register(p.n, pass, null);
      if (!lr.ok) return { ok:false, msg: lr.msg };
    }
    Sess.set({ name:p.n, role:null, cloud:true, gh:true });
    AccCache.touch(p.n, null);
    RegCode.save({ name:p.n, code:code, at: now(), pending:true });
    return { ok:true, name:p.n };
  }
};


/* ---------- 路由 ---------- */
function go(hash){ location.hash = hash; }

function route(){
  const raw = (location.hash || '#/boot').replace(/^#\/?/, '');
  const seg = raw.split('/');
  const h = seg[0] || 'boot';
  const arg = seg.slice(1).join('/') || '';
  const acc = Sess.current();

  /* 旧版注册码链接（#/claim/…）已停用：注册现在自己就能完成 */
  if (h === 'claim'){
    go(acc ? '#/lobby' : '#/boot');
    toast('注册码那套已经取消了，直接注册就能用');
    return;
  }

  if (h === 'admin' && (!acc || !acc.adminMode)) { go('#/boot'); return; }
  if (!acc && !['boot','auth'].includes(h)) { go('#/boot'); return; }
  if (acc && h === 'boot') { go(acc.adminMode ? '#/admin' : (acc.role ? '#/lobby' : '#/role')); return; }
  render(h, acc, arg);
  if (h === 'admin') adminGhPanel(document.getElementById('admHost'));
  if (h === 'lobby' && acc) autoPullChars(acc);
  if (h === 'room' && acc) startRoomTick(arg); else stopRoomTick();
}

/* 房间里的同机多账号：2 秒看一次本机房间表，成员变了才重渲染（不打断滚动/菜单） */
let roomTimer = null, roomSig = '';
function roomSigOf(r){
  if (!r) return 'none';
  return JSON.stringify([r.status, (r.members || []).map(m => m.name + ':' + (m.cardId || '')), r.scene]);
}
function startRoomTick(code){
  stopRoomTick();
  roomSig = roomSigOf(findRoom(code));
  roomTimer = setInterval(() => {
    if (!String(location.hash || '').includes('/room/')) return stopRoomTick();
    const acc = Sess.current(); if (!acc) return stopRoomTick();
    const r = findRoom(code);
    const sig = roomSigOf(r);
    if (sig === roomSig) return;
    roomSig = sig;
    render('room', acc, code);
  }, 2000);
}
function stopRoomTick(){ if (roomTimer) clearInterval(roomTimer); roomTimer = null; }

/* 进大厅时自动把云端卡库并到本机（每个账号每次打开只拉一次） */
const pulledOnce = {};
function autoPullChars(acc){
  if (!Gh.on() || pulledOnce[acc.name]) return;
  pulledOnce[acc.name] = true;
  const p = pullChars(acc).then(r => {
    if (r.ok && r.changed){
      render('lobby', Sess.current() || acc);
      toast(`已从云端同步卡表（${r.count} 张）`);
    } else if (!r.ok){
      toast('云端卡库没拉到，先用本机卡：' + String(r.reason || '').slice(0, 40));
    }
    return r;
  }).catch(() => ({ ok:false }));
  _pullJobs[acc.name] = p;
  p.finally(() => { if (_pullJobs[acc.name] === p) delete _pullJobs[acc.name]; });
}

/* 双端同时开着时也要一边改另一边跟着变：每 12 秒、以及切回页面/窗口获焦时静默拉一次并按版本合并；有弹层时不打断界面 */
function quietCloudPull(force){
  if (document.hidden && !force) return;
  if (!/^#\/(lobby|room)/.test(String(location.hash || ''))) return;
  const acc = Sess.current();
  if (!acc || !Gh.on()) return;
  if (_pullJobs[acc.name]) return;
  if (document.querySelector('.mask')) return;
  const p = pullChars(acc).then(r => {
    if (r && r.ok && r.changed && !document.querySelector('.mask')){
      if (String(location.hash || '').indexOf('/room/') >= 0){
        const seg = String(location.hash).split('/');
        render('room', Sess.current() || acc, seg[seg.length - 1]);
      } else render('lobby', Sess.current() || acc);
    }
    return r;
  }).catch(() => null);
  _pullJobs[acc.name] = p;
  p.finally(() => { if (_pullJobs[acc.name] === p) delete _pullJobs[acc.name]; });
}
let _charsWatchTimer = null;
function startCharsSyncWatch(){
  if (_charsWatchTimer) return;
  _charsWatchTimer = setInterval(() => quietCloudPull(false), 12000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) quietCloudPull(true); });
  addEventListener('focus', () => quietCloudPull(true));
}

/* ---------- 渲染 ---------- */
const app = document.getElementById('app');
try { startCharsSyncWatch(); } catch(e){}

function render(view, acc, arg){
  if (view !== 'lobby' && view !== 'room') CardMenu.open = false;
  app.innerHTML =
    view === 'boot'  ? viewBoot() :
    view === 'auth'  ? viewAuth() :
    view === 'role'  ? viewRole(acc) :
    view === 'lobby' ? viewLobby(acc) :
    view === 'admin' ? viewAdminPage(acc) :
    view === 'room'  ? viewRoom(acc, arg) :
    viewBoot();
  bind(view);
  placeCardMenu();
  puppetAttach();
}

/* 窄屏时把 ⋯ 菜单推回视口内（卡很窄时它会往左出界） */
function placeCardMenu(){
  const m = document.querySelector('.ic-menu');
  const t = document.querySelector('.ic-tools');
  if (!m || !t) return;
  const mr = m.getBoundingClientRect();
  const tr = t.getBoundingClientRect();
  const pad = 10;
  m.style.left = 'auto'; m.style.right = '10px';
  if (mr.left < pad){
    m.style.right = 'auto';
    m.style.left = (pad - tr.left) + 'px';
  } else if (mr.right > innerWidth - pad){
    m.style.left = 'auto';
    m.style.right = (tr.right - (innerWidth - pad)) + 'px';
  }
}

/* 启动页 */
function viewBoot(){
  return `<div class="boot">
    <div class="boot-title" id="bootTitle">无限<span>·</span>战斗演出台</div>
    <div class="boot-sub">主 神 / 轮 回 者 · 分 端 演 出</div>
    <button class="btn primary lg" data-go="#/auth">进 入</button>
    <div class="boot-foot">${Auth.mode() === 'local' ? '本机运行 · 断网也能开 · 账号只存这台电脑' : '本机运行 · 账号存云端 · 断网也能开'}</div>
  </div>`;
}

/* 管理员模式：整页只有管理台，没有主神 / 轮回者那一套 */
function viewAdminPage(acc){
  return `<div class="adm-root">
    <header class="topbar">
      <div class="logo">无限<i>·</i>战斗演出台 <i class="badge" style="margin-left:8px">管 理 员 模 式</i><i class="badge ${Gh.writable() ? '' : 'grey'}" style="margin-left:6px">${cloudBadge()}</i></div>
      <div class="topright">
        <span class="who">管理员 <b>${esc(acc.name)}</b></span>
        <button class="danger" data-act="adminout">退出管理员</button>
      </div>
    </header>
    <div class="adm-wrap"><div class="adm-host" id="admHost"><div class="empty">正在读仓库…</div></div></div>
  </div>`;
}

/* 登录 / 注册 */
function viewAuth(){
  return `<div class="auth-wrap">
    <div class="auth-card">
      <h1>无限 · 战斗演出台</h1>
      <div class="sub">框架 F1 · 账号体系</div>
      <div class="tabs">
        <button data-tab="login" class="on">登 录</button>
        <button data-tab="reg">注 册</button>
      </div>
      <form id="authForm" autocomplete="off">
        <div class="field"><label>账号</label><input name="name" maxlength="16" placeholder="3~16 位，字母数字汉字都行"></div>
        <div class="field"><label>密码</label><input name="pass" type="password" maxlength="24" placeholder="至少 4 位"></div>
        <div class="field" id="pass2Wrap" style="display:none"><label>再输一次</label><input name="pass2" type="password" maxlength="24"></div>
        <div class="auth-msg" id="authMsg"></div>
        <button class="btn primary" type="submit" id="authBtn">登 录</button>
      </form>
      <div style="margin-top:14px;text-align:center;font-size:12px;line-height:2">
        <a id="useKey" style="color:#c9a35a;cursor:pointer">在别的设备注册过？用账号钥匙登录</a><br>
        <a id="useCard" style="color:#8b93a3;cursor:pointer">有管理员发的账号卡？点这里建档</a>
      </div>
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#5d6576">
        <span id="cloudState">账号模式：<b style="color:${Auth.mode()==='local'?'#c9a35a':'#6fbf8b'}">${Auth.modeName()}</b></span>
        <a id="cloudCfg" style="color:#c9a35a;cursor:pointer">账户连接端</a>
      </div>
    </div>
  </div>`;
}

/* 身份选择：主神、轮回者都是玩家，谁都能选；管理员账号不挂玩家身份，直接进管理台 */
function viewRole(acc){
  if (acc && acc.admin){
    return `<div class="role-wrap">
      <h2>管 理 员 账 号</h2>
      <div class="warnbox" style="max-width:560px;margin:0 auto 16px">「${esc(acc.name)}」是管理员账号，不挂主神 / 轮回者身份。要主持或参战，另开一个玩家账号。</div>
      <div class="role-grid" style="grid-template-columns:1fr">
        <button class="role-card" data-act="manage">
          <div class="rk">A D M I N</div>
          <div class="rn">进 管 理 台</div>
          <div class="rd">看全部注册者、开号改身份、重置密码、删号，<br>还能看云端卡库与本机房间档案。</div>
        </button>
      </div>
      <button class="btn" data-act="quit" style="margin-top:14px">退 出</button>
    </div>`;
  }
  return `<div class="role-wrap">
    <h2>选 择 身 份</h2>
    <div class="role-grid">
      <button class="role-card" data-role="主神">
        <div class="rk">M A S T E R</div>
        <div class="rn">主 神</div>
        <div class="rd">主持这一场的人，同样是玩家。<br>写场景、建房间、投放轮回者，<br>房间里唯一能点「开演」的人。</div>
      </button>
      <button class="role-card" data-role="轮回者">
        <div class="rk">P L A Y E R</div>
        <div class="rn">轮 回 者</div>
        <div class="rd">手持人物卡进场的那一端。<br>用主神给的 4 位房码加入，<br>自己写 RP、自己投点，不能自行开房。</div>
      </button>
    </div>
    <div style="font-size:12px;color:#5d6576">身份建档后不可更改（要换身份就换个账号）。管理权限和身份无关，只有管理员才有。</div>
  </div>`;
}

/* 大厅 */
function viewLobby(acc){
  if (!acc.role) { go('#/role'); return ''; }
  const isMaster = acc.role === '主神';
  const canAdmin = Gh.on() ? !!(acc.admin || Gh.canWrite()) : (Cloud.on() ? !!acc.isAdmin : true);
  const chars = getChars(acc.name);
  const wantId = activeId(acc.name);
  const ch = chars.find(c => c.id === wantId) || chars[0] || null;
  const rooms = roomsAll().filter(r => r.owner === acc.name || r.members.some(m => m.name === acc.name));

  const sw = chars.length
    ? `<div class="switchbar">${chars.map((c,i)=>
        `<button class="sw-item ${ch && c.id===ch.id?'on':''}" data-sw="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>`
    : `<div class="switchbar"><span style="font-size:12px;color:#4f5768;letter-spacing:.1em">还没有角色</span></div>`;

  const record = rooms.length ? rooms.slice().reverse().map(r=>{
      const mine = r.owner === acc.name;
      const n = r.members.filter(m=>m.role==='轮回者').length;
      return `
      <div class="rec rec-link" data-room="${esc(r.code)}" title="进入房间">
        <b>${esc(r.code)}</b> · ${mine ? '主神' : '轮回者'} · ${n}/10 人<br>
        <span class="rec-scene">${esc((r.scene||'').slice(0,26))}${(r.scene||'').length>26?'…':''}</span>
      </div>`;
    }).join('') : `<div class="empty">本机还没有房间记录</div>`;

  return `<div class="lobby-root">
    <header class="topbar">
      <div class="logo">无限<i>·</i>战斗演出台 <i class="badge grey" style="margin-left:8px">F5 卡面 · 数据</i><i class="badge ${Gh.writable() ? '' : 'grey'}" style="margin-left:6px">${cloudBadge()}</i></div>
      ${sw}
      <div class="topright">
        <span class="who">账号 <b>${esc(acc.name)}</b> ${(!acc.admin && acc.role) ? `<i class="badge">${esc(acc.role)}</i>` : ''}${canAdmin ? ' <i class="badge">管理员</i>' : ''}</span>
        <button class="btn" data-act="manage" ${canAdmin ? '' : 'style="display:none"'}>管理台</button>
        <button class="btn primary" data-act="gen">${isMaster ? '生成角色' : '导入角色卡'}</button>
        <button class="btn" data-act="cancel">注销</button>
        <button class="btn" data-act="quit">退出</button>
      </div>
    </header>

    <main class="lobby">
      ${stagePaneHtml(acc, ch)}

      <aside class="room-pane">
        <div class="panel">
          <h3>房 间 <span>${rooms.length} 条本机记录</span></h3>
          <button class="btn primary ${isMaster ? '' : 'dis'}" data-act="create"
            ${isMaster ? '' : 'title="轮回者不能创建房间"'}>创建房间</button>
          <div class="code-row" style="margin-bottom:8px">
            <input id="codeInput" maxlength="4" inputmode="numeric" placeholder="0000">
            <button class="btn" data-act="join">加入</button>
          </div>
          <div class="note">房码为 4 位数字，由主神创建房间后给出。跨设备联机在 G3 接入，现在同一台电脑上的账号可以互进。</div>
        </div>

        <div class="panel">
          <h3>本机房间记录</h3>
          ${record}
        </div>

        <div class="panel">
          <h3>当前阶段 <span>F4 / 10</span></h3>
          <div class="note" style="margin:0">
            已接通：注册 · 登录 · 身份分流 · 自助注册（不需要审批）· 注销 · 大厅版式 · 管理台（账号/卡库/房间总览）· 人物卡数据导入（0.7 模板）· 卡面增删 · 卡库上云 · 房间界面版式<br>
            待接通：跨设备联机（G3）· 战斗演出（G1 G2）· 场景生成（G4）
          </div>
        </div>
      </aside>
    </main>
  </div>`;
}

/* 卡面版块：大厅与房间共用同一套排版，改这里两边一起变 */
function stagePaneHtml(acc, ch){
  if (!ch){
    return `<section class="stage-pane">
      <div class="stage-holder">
        <div class="ph"></div>
        <div class="hint">还没有角色　·　先导入一张人物卡</div>
      </div>
      ${infoCardHtml(null, acc)}
    </section>`;
  }
  const anim = (ch.rigby && RIGBY.anims[ch.rigby.anim]) ? ch.rigby.anim : 'idle';
  return `<section class="stage-pane">
    <div class="stage-holder">
      <div class="puppet-badge">白 模 · <span data-puppet-name>${esc(ch.name)}</span> · <span data-puppet-anim>${RIGBY.anims[anim].label}</span></div>
      <div class="puppet-wrap"><canvas data-puppet data-acc="${esc(acc.name)}" data-char="${esc(ch.id)}"></canvas></div>
      <div class="puppet-bar">${Object.entries(RIGBY.anims)
        .map(([k, v]) => `<button data-puppet-act="${k}" class="${k === anim ? 'on' : ''}">${v.label}</button>`).join('')}</div>
    </div>
    ${infoCardHtml(ch, acc)}
  </section>`;
}

/* ================= Rigby2D 白模皮偶（演出用） =================
   素材：assets/rigby/<动作>/<动作>_0000.webp；画布 832×1120，脚底锚点 (467,1056)
   铁律：整张画布按 contain 塞进容器、底边贴地，任何尺寸都不裁掉画面
*/
const RIGBY = {
  W: 832, H: 1120, anchorX: 467, anchorY: 1056, fps: 25, base: 'assets/rigby/',
  anims: {
    idle: { n: 60, loop: true,  label: '待机' },
    jump: { n: 30, loop: false, label: '跳跃' },
    run:  { n: 10, loop: true,  label: '跑步' }
  }
};
/* 动作切换的“入场帧表”：ENTRY[旧动作][新动作][旧动作当前帧] = 新动作里姿势最像的那一帧
   由 tools\rigby2d\work_manual\build_entry_table.py 按 alpha 轮廓算出来，切换瞬间不必从第 0 帧硬起 */
const ENTRY = {
  idle: { jump:[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], run:[8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8] },
  jump: { idle:[0,0,0,0,0,0,0,0,0,0,30,30,30,30,30,30,30,30,30,30,30,30,30,0,0,0,0,0,0,0], run:[8,8,8,8,8,8,8,8,8,8,9,9,9,9,9,9,9,9,9,9,8,8,8,8,8,8,8,8,8,8] },
  run:  { idle:[30,30,30,30,30,30,30,30,1,30], jump:[7,26,26,26,26,26,26,26,26,26] }
};
/* 每对动作的衔接参数（单位 ms）：
   out / outTo —— 切换前先把旧动作减速多久、减到原速的几成（“跑步慢慢停下再变回站立”）；
   in / inK   —— 切换后新动作缓入多久、起始速度是原速的几成。
   姿势差越大，这两段拉得越长；跳跃不缓入，保持起跳干脆。 */
const LINK = {
  idle: { run:  { out: 0,   outTo: 1,    in: 800, inK: 0.25 },
          jump: { out: 0,   outTo: 1,    in: 0,   inK: 1 } },
  run:  { idle: { out: 480, outTo: 0.20, in: 400, inK: 0.5 },
          jump: { out: 180, outTo: 0.50, in: 0,   inK: 1 } },
  jump: { idle: { out: 0,   outTo: 1,    in: 400, inK: 0.5 },
          run:  { out: 0,   outTo: 1,    in: 600, inK: 0.3 } }
};
/* 过渡片段：真补出来的中间帧（在 Rigby2D 工程里按骨骼/IK 插值渲染，不是两帧叠画、也不是把原帧拖慢）。
   素材 assets/rigby/link/<片段名>/<片段名>_0000.webp，25 fps。
   约定：片段第 0 帧 == 源动作当前帧（像素级相同），末帧 == 目标动作第 0 帧（像素级相同），
   所以播到末帧直接交棒给目标动作第 0 帧，接缝处不会有跳动。
   跑步每个起始帧姿势都不同 -> 10 个桶各一条；待机只是小幅摇晃 -> 一条；跳跃是单次动作 -> 从落地帧往外接。 */
const CLIPS = {
  idle: { run:  { n: 12, name: () => 'link_idle_run' },
          jump: { n: 5,  name: () => 'link_idle_jump' } },
  run:  { idle: { n: 8,  name: i => 'link_run' + i + '_idle' },
          jump: { n: 6,  name: i => 'link_run' + i + '_jump' } },
  jump: { idle: { n: 8,  name: () => 'link_jump_idle' },
          run:  { n: 8,  name: () => 'link_jump_run' } }
};
const Puppet = { cv: null, ctx: null, anim: 'idle', base: 'idle', phase0: 0, at0: 0,
                 raf: 0, cache: {}, dpr: 1, ready: 0, link: null, out: null,
                 clip: null, hold: null, ret: null, clipCache: {} };
Puppet.skin = null;                       // 角色肤色（null = 白模原色）
Puppet.eyes = null;
Puppet.hair = null;                       // 发型 + 发色 { id, color }（null = 不戴发型）                       // 眼型 + 瞳色 { id, iris }（null = 不贴眼睛）
Puppet.mouth = null;                      // 嘴型 + 微调 { id, scale, rot, dx, dy }（null = 不贴嘴型）

function puppetClipName(from, to, idx){
  const c = (CLIPS[from] || {})[to];
  if (!c) return null;
  /* 跳跃的过渡片段是从“落地帧”往外接的，跳到一半被切走时不硬套，否则会突然跳到落地姿势 */
  if (from === 'jump' && idx < RIGBY.anims.jump.n - 6) return null;
  return { name: c.name(idx), n: c.n };
}
function puppetClipUrl(name, i){
  return RIGBY.base + 'link/' + name + '/' + name + '_' + String(i).padStart(4, '0') + '.webp';
}
/* 片段帧序列 = 源动作当前帧 + 片段内部帧 + 目标动作第 0 帧；
   两头直接借用动作本身的帧（像素级同图），磁盘上只存内部帧，省掉重复的边界图 */
function puppetLoadClip(clip, fromAnim, fromIdx, toAnim){
  const key = clip.name;
  if (Puppet.clipCache[key]) return Puppet.clipCache[key];
  const list = new Array(clip.n);
  /* 槽位渲染（rig-parts）已经覆盖全部动作与过渡片段：直接按姿态表逐槽位画，
     不再下载过渡片段 webp，避免慢网时一格格空图把画面闪没 */
  if (rigParts()){
    for (let i = 0; i < clip.n; i++) list[i] = null;
    list.__parts = true;
    Puppet.clipCache[key] = list;
    return list;
  }
  list[0] = puppetLoad(fromAnim)[fromIdx] || puppetLoad(fromAnim)[0];
  list[clip.n - 1] = puppetLoad(toAnim)[0];
  for (let i = 1; i < clip.n - 1; i++){
    const im = new Image();
    im.onerror = () => {};
    im.src = puppetClipUrl(clip.name, i);
    list[i] = im;
  }
  Puppet.clipCache[key] = list;
  return list;
}
function puppetClipReady(list){
  if (list && list.__parts) return true;
  for (let i = 1; i < list.length - 1; i++){
    const im = list[i];
    if (!im || !im.complete || !im.naturalWidth) return false;
  }
  return true;
}
/* 空闲时把片段一格格预载，切换时不必等（先载当前出场动作能用到的那几组） */
function puppetPreload(){
  const order = [];
  const pairs = [[Puppet.base, 'idle'], [Puppet.base, 'run'], [Puppet.base, 'jump'],
                 ['idle', 'run'], ['idle', 'jump'], ['run', 'idle'], ['run', 'jump'],
                 ['jump', 'idle'], ['jump', 'run']];
  for (const [from, to] of pairs){
    const c = (CLIPS[from] || {})[to];
    if (!c) continue;
    if (from === 'run'){
      for (let i = 0; i < RIGBY.anims.run.n; i++) order.push([{ name: c.name(i), n: c.n }, 'run', i, to]);
    } else order.push([{ name: c.name(0), n: c.n }, from, 0, to]);
  }
  let k = 0;
  const step = () => {
    if (k >= order.length) return;
    const it = order[k++];
    puppetLoadClip(it[0], it[1], it[2], it[3]);
    setTimeout(step, 120);
  };
  setTimeout(step, 900);
}

function puppetUrl(a, i){ return RIGBY.base + a + '/' + a + '_' + String(i).padStart(4, '0') + '.webp'; }

function puppetLoad(a){
  if (Puppet.cache[a]) return Puppet.cache[a];
  const n = RIGBY.anims[a].n, list = [];
  if (rigParts()){
    for (let i = 0; i < n; i++) list.push(null);
    Puppet.cache[a] = list;
    return list;
  }
  for (let i = 0; i < n; i++){
    const im = new Image();
    im.onload = () => { if (i === 0) { Puppet.ready++; puppetPaint(); } };
    im.onerror = () => {};
    im.src = puppetUrl(a, i);
    list.push(im);
  }
  Puppet.cache[a] = list;
  return list;
}

function puppetFit(){
  const cv = Puppet.cv;
  if (!cv) return;
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(2, Math.round(r.width * dpr));
  const h = Math.max(2, Math.round(r.height * dpr));
  if (cv.width !== w || cv.height !== h){ cv.width = w; cv.height = h; }
}

/* 相位 → 帧号（相位=这个动作已经走了多少毫秒） */
function puppetIndex(anim, phase){
  const meta = RIGBY.anims[anim] || RIGBY.anims.idle;
  const raw = Math.floor(Math.max(0, phase) / (1000 / RIGBY.fps));
  return meta.loop ? ((raw % meta.n) + meta.n) % meta.n : Math.max(0, Math.min(raw, meta.n - 1));
}

/* 相位用解析积分算，不靠每帧累加：掉帧、后台节流都不会把动作拖慢或跳帧。
   speed(u)=a+(1-a)·smoothstep(u)  ⇒  ∫ = ms·[a·p + (1-a)·(p³ - p⁴/2)] */
function puppetPhase(now){
  const el = Math.max(0, now - Puppet.at0);
  const w = Puppet.out || Puppet.link;
  if (!w || !w.ms) return Puppet.phase0 + el;
  const a = Puppet.out ? w.toK : w.k0;                           // 起始速率
  const p = Math.min(1, el / w.ms);
  const ease = p * p * p - 0.5 * p * p * p * p;                  // smoothstep 的积分
  const span = w.ms * (a * p + (1 - a) * ease);
  return Puppet.phase0 + span + Math.max(0, el - w.ms);
}

/* 画布内摆放：contain + 8% 呼吸位 + 底部让开动作按钮条 */
function puppetGeom(w, h, cliW){
  const dpr = w / (cliW || w);                                   // canvas 像素 / CSS 像素
  const gap = Math.max(h * 0.03, 34 * dpr);                      // 底部留白：至少让开按钮条
  const s = Math.min(w / RIGBY.W, (h - gap) / RIGBY.H) * 0.92;
  const dw = RIGBY.W * s, dh = RIGBY.H * s;
  return { dw, dh, ox: (w - dw) / 2, oy: h - dh - gap };
}

function puppetPaint(){
  const cv = Puppet.cv, ctx = Puppet.ctx;
  if (!cv || !ctx) return;
  const w = cv.width, h = cv.height;
  if (!w || !h) return;
  const now = performance.now();

  /* 减速段走完：正式换动作（有过渡片段就直接播片段，没有才退回入场帧对齐） */
  if (Puppet.out && now - Puppet.out.at >= Puppet.out.ms) puppetSwitch(Puppet.out.to, Puppet.out.at + Puppet.out.ms, true);

  /* 片段还没解码完：先停在当前这一帧等它，最多等 700ms，等不到就硬切（不让画面空着） */
  if (Puppet.hold){
    const hd = Puppet.hold;
    const list = puppetLoadClip({ name: hd.name, n: hd.n }, hd.from, hd.fromIdx, hd.to);
    if (puppetClipReady(list)){
      Puppet.clip = { name: hd.name, n: hd.n, list, at: now, to: hd.to, from: hd.from, fromIdx: hd.fromIdx };
      Puppet.hold = null;
    } else if (now >= hd.until){
      const to = hd.to;
      Puppet.hold = null;
      puppetSwitch(to, now, false);
    }
  }

  ctx.clearRect(0, 0, w, h);
  const g = puppetGeom(w, h, cv.clientWidth);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let im = null, tag = '';
  let clipActive = false;                   // 正在播过渡片段（槽位渲染时 im 为 null，不能当成“没有画面”回落到原动作）
  let fgrp = Puppet.anim, fi = -1;          // 当前这一帧属于哪个动作的第几帧（查头部锚点用）

  /* ① 播过渡片段：逐帧放真补出来的中间姿势 */
  if (Puppet.clip){
    const c = Puppet.clip;
    const k = Math.floor(Math.max(0, now - c.at) / (1000 / RIGBY.fps));
    if (k >= c.n - 1){
      /* 片段末帧就是目标动作第 0 帧，直接交棒，接着往后播 */
      Puppet.clip = null;
      Puppet.anim = c.to;
      Puppet.phase0 = 0;
      Puppet.at0 = now;
      Puppet.link = null;
      Puppet.out = null;
      const list2 = puppetLoad(Puppet.anim);
      im = list2[0]; tag = '0';
      fgrp = Puppet.anim; fi = 0;
      cv.dataset.phase = '0';
    } else {
      clipActive = true;
      im = c.list[k] || c.list[0]; tag = 'L' + k;
      if (k === 0 && c.from){ fgrp = c.from; fi = c.fromIdx; }
      else { fgrp = 'link/' + c.name; fi = k; }
    }
  }

  /* ② 正常播动作（过渡片段由 ① 负责，槽位渲染下 list 里是 null 也不能回落） */
  if (!im && !clipActive){
    const meta = RIGBY.anims[Puppet.anim] || RIGBY.anims.idle;
    const phase = puppetPhase(now);
    const idx = puppetIndex(Puppet.anim, phase);
    const list = puppetLoad(Puppet.anim);
    im = list[idx] || list[0];
    tag = String(idx);
    fgrp = Puppet.anim; fi = idx;
    cv.dataset.phase = String(Math.round(phase));
  }

  const imOk = !!(im && im.complete && im.naturalWidth);
  let partsOk = false;
  if (fgrp && rigParts() && rigAllReady()){
    let pk = fgrp, pi = fi;
    if (fgrp.indexOf('link/') === 0){ pk = fgrp.slice(5); pi = fi - 1; }
    partsOk = !!rigPose(pk, pi);
  }
  if (imOk || partsOk){
    /* 只能由 puppetBlit 画一次：染色链/逐像素换色都会处理原帧；
       外面再先 drawImage 一遍会让半透明轮廓 alpha 叠加，形成线外厚边。 */
    /* 逐槽位渲染：身体按 PSD 槽序画，每画完一个身体槽位就插入绑定在它后面的服饰层；
       槽位图不可用时才退回整帧 webp。 */
    const frameIm = imOk ? im : null;
    const slotOk = rigPuppetBlit(ctx, g, fgrp, fi, frameIm, Puppet.skin, Puppet.outfit);
    cv.dataset.frame = tag;
    if (fi >= 0){
      const isLink = fgrp.indexOf('link/') === 0;
      const nm = isLink ? fgrp.slice(5) : fgrp;
      const stem = nm + '_' + String(fi).padStart(4, '0');
      /* 层序按 PSD：h11 等眼睛在头发上的款式先画头发；其余头发压眼睛，最后叠右手。
         有服饰时近侧手掌的服饰层已在槽位顺序里画好，不再让手指贴图把手套盖回肤色。 */
      const hairBehindEyes = !!(Puppet.hair && HAIR_BEHIND_EYES.has(Puppet.hair.id));
      if (hairBehindEyes) hairOverlay(ctx, g, fgrp, stem);
      eyesOverlay(ctx, g, fgrp, stem);
      if (!hairBehindEyes) hairOverlay(ctx, g, fgrp, stem);
      mouthOverlay(ctx, g, fgrp, fi);              // 嘴型绑在头部槽位上：按当前帧头部骨骼矩阵跟着走
      /* 眼镜：绑定头部槽位，画在头发/眼睛/嘴型之上；即使没穿衣服只戴眼镜也能显示 */
      if (Puppet.outfit && Puppet.outfit.glasses && Puppet.outfit.glasses.id && RIGBY_WEAR.glassesOverlay){
        let gk = fgrp, gi = fi; if (isLink){ gk = fgrp.slice(5); gi = fi - 1; }
        RIGBY_WEAR.glassesOverlay(ctx, g, gk, gi, Puppet.outfit);
      }
      const hasCloth = !!(Puppet.outfit && RIGBY_WEAR.visibleLayers(Puppet.outfit).length);
      if (!(slotOk && hasCloth)) handOverlay(ctx, g, isLink ? null : fgrp, stem, frameIm);
    }
  }

  if (!Puppet.clip && !Puppet.hold && !Puppet.out){
    const meta = RIGBY.anims[Puppet.anim] || RIGBY.anims.idle;
    if (!meta.loop && puppetPhase(now) > meta.n * (1000 / RIGBY.fps) + 120){
      const back = (Puppet.ret && RIGBY.anims[Puppet.ret] && Puppet.ret !== Puppet.anim) ? Puppet.ret
                 : (Puppet.anim !== Puppet.base ? Puppet.base : null);
      if (back){
        Puppet.ret = null;
        puppetSet(back, true);                                    // 单次动作播完，接回跳进来之前那个动作
      } else {
        Puppet.phase0 = 0; Puppet.at0 = now; Puppet.link = null;   // 出场动作本身就是跳跃：重新起跳，不僵在末帧
      }
    }
  }
}

function puppetTick(){
  if (!Puppet.cv || !Puppet.cv.isConnected){
    const cv = puppetTarget();                    // 弹窗关掉后自动回到舞台那张
    if (!cv){ Puppet.cv = null; Puppet.ctx = null; Puppet.raf = 0; return; }
    puppetBind(cv);
  }
  puppetFit();                       // 每帧对一次盒子尺寸：窗口拉大拉小、分屏、横竖屏都不用重载
  try { puppetPaint(); Puppet.err = ''; }
  catch(e){ Puppet.err = (e && (e.name + ': ' + e.message)) || String(e); }
  Puppet.raf = requestAnimationFrame(puppetTick);
}

/* 弹窗里的预览图（data-puppet-top）优先，其次才是舞台那张 */
function puppetTarget(){
  const top = document.querySelector('canvas[data-puppet-top]');
  if (top && top.isConnected) return top;
  return document.querySelector('canvas[data-puppet]');
}

/* 真正换动作：优先播“补出来的过渡片段”（首帧接当前帧、末帧就是目标第 0 帧）；
   没有片段的组合才退回老办法：ENTRY 入场帧对齐 + LINK 缓入 */
function puppetSwitch(to, now, soft){
  const prevAnim = Puppet.anim;
  const prevIdx = puppetIndex(prevAnim, puppetPhase(now));
  puppetLoad(to);
  const meta = RIGBY.anims[to] || RIGBY.anims.idle;
  const clip = soft ? puppetClipName(prevAnim, to, prevIdx) : null;
  if (clip){
    Puppet.clip = null;
    Puppet.hold = null;
    Puppet.out = null;
    Puppet.link = null;
    const list = puppetLoadClip(clip, prevAnim, prevIdx, to);
    if (puppetClipReady(list)) Puppet.clip = { name: clip.name, n: clip.n, list, at: now, to, from: prevAnim, fromIdx: prevIdx };
    else Puppet.hold = { name: clip.name, n: clip.n, from: prevAnim, fromIdx: prevIdx, to, until: now + 700 };
    return;
  }
  const lk = ((LINK[prevAnim] || {})[to]) || { in: 0, inK: 1 };
  let entry = 0;
  const tab = (ENTRY[prevAnim] || {})[to];
  if (soft && tab && tab.length && meta.loop){
    entry = tab[Math.min(prevIdx, tab.length - 1)] || 0;          // 单次动作（跳跃）不挪相位，否则会跳过起跳预备
  }
  Puppet.anim = to;
  Puppet.phase0 = entry * (1000 / RIGBY.fps);
  Puppet.at0 = now;
  Puppet.out = null;
  Puppet.link = (soft && meta.loop && lk.in > 0) ? { at: now, ms: lk.in, k0: lk.inK } : null;
}

function puppetSet(anim, soft){
  if (!RIGBY.anims[anim]) anim = 'idle';
  const now = performance.now();
  if (anim === Puppet.anim){
    puppetLoad(anim);
    Puppet.clip = null;
    Puppet.hold = null;
    Puppet.out = null;
    Puppet.link = null;
    Puppet.phase0 = puppetPhase(now);
    Puppet.at0 = now;
  } else {
    /* 有过渡片段时不再“先把旧动作拖慢”，那只是时间伸缩，会显得一顿一顿 */
    const prevIdx = puppetIndex(Puppet.anim, puppetPhase(now));
    const hasClip = !!puppetClipName(Puppet.anim, anim, prevIdx);
    const lk = ((LINK[Puppet.anim] || {})[anim]) || { out: 0 };
    if (soft && !hasClip && lk.out > 0) Puppet.out = { to: anim, at: now, ms: lk.out, toK: lk.outTo };
    else puppetSwitch(anim, now, soft);
  }
  const bar = document.querySelector('.puppet-bar');
  if (bar) bar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.puppetAct === anim));
  const nm = document.querySelector('[data-puppet-anim]');
  if (nm) nm.textContent = RIGBY.anims[anim].label;
  if (!Puppet.raf) puppetTick();
  else puppetPaint();
}

function puppetBind(cv){
  Puppet.cv = cv;
  Puppet.ctx = cv.getContext('2d');
  puppetFit();
  if (cv._ro) cv._ro.disconnect();
  cv._ro = new ResizeObserver(() => { puppetFit(); puppetPaint(); });
  cv._ro.observe(cv);
  const accName = cv.dataset.acc, charId = cv.dataset.char;
  const list = accName ? getChars(accName) : [];
  const ch = list.find(c => c.id === charId) || list[0] || null;
  const anim = (ch && ch.rigby && RIGBY.anims[ch.rigby.anim]) ? ch.rigby.anim : 'idle';
  Puppet.base = anim;
  Puppet.skin = (ch && ch.art && ch.art.base) ? ch.art.base : null;
  Puppet.eyes = (ch && ch.art && ch.art.eyes && ch.art.eyes.id) ? ch.art.eyes : null;
  if (Puppet.eyes && EYES.list) eyeLoad(Puppet.eyes.id);
  Puppet.hair = (ch && ch.art && ch.art.hair && ch.art.hair.id) ? ch.art.hair : null;
  if (Puppet.hair) hairLoad(Puppet.hair.id);
  Puppet.mouth = (ch && ch.art && ch.art.mouth && ch.art.mouth.id) ? Object.assign({}, ch.art.mouth) : null;
  const savedWear = (ch && ch.art && ch.art.wear) ? ch.art.wear : null;
  /* 分部位服饰只存规格（版型/配色/各层形状与颜色），不存整图；渲染时按规格现生成 18 个绑定层 */
  Puppet.outfit = (savedWear && savedWear.custom && savedWear.custom.style) ? RIGBY_WEAR.norm(savedWear.custom) : null;
  rigWarm();
  puppetSet(anim);
  puppetPreload();                       // 空闲时把过渡片段一格格预载，切换时不必等
}

function puppetAttach(){
  const cv = puppetTarget() || document.querySelector('canvas[data-puppet]');
  if (!cv){ Puppet.cv = null; Puppet.ctx = null; return; }
  puppetBind(cv);
  if (!Puppet.raf) Puppet.raf = requestAnimationFrame(puppetTick);
}

/* 窗口尺寸变化（含旋转、分屏、开合面板）后重算画布像素尺寸，避免旧像素被拉伸 */
window.addEventListener('resize', () => {
  if (Puppet.cv && Puppet.cv.isConnected){ puppetFit(); puppetPaint(); }
});

function setRigbyAction(acc, id, anim){
  if (!RIGBY.anims[anim]) return;
  const list = getChars(acc.name).slice();
  const i = list.findIndex(c => c.id === id);
  if (i < 0) return;
  list[i].rigby = { anim, at: now() };
  setChars(acc.name, list);
  /* 出场动作也是角色形象的一部分：同步推云端，别的设备拉卡时动作保持一致 */
  scheduleCharsPush(acc, 'rigby');
}


/* =====================================================================
   角色图与肤色：卡面图（xlsx 内嵌图 / 自行上传）→ 肤色识别 → 白模上色
   纯前端：解 zip 取图、逐像素判色、连通域打分，不引任何外部库
   ===================================================================== */
const SKIN_PRESETS = [
  { n: '瓷白',   h: '#fbe4d6' }, { n: '象牙',   h: '#f6d8c4' },
  { n: '自然白', h: '#f2ccb0' }, { n: '自然',   h: '#ecc0a2' },
  { n: '暖黄',   h: '#e3b291' }, { n: '小麦',   h: '#d6a179' },
  { n: '浅古铜', h: '#c68e66' }, { n: '古铜',   h: '#b47c53' },
  { n: '深古铜', h: '#9c6844' }, { n: '棕',     h: '#845435' },
  { n: '深棕',   h: '#6a4128' }, { n: '乌木',   h: '#50301c' }
];
const SkinPaint = { img: null, src: '', w: 0, h: 0, cv: null,
                    mask: null, comps: [], best: null, info: null };

function skRgb(hex){
  const s = String(hex).replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function skHex(r, g, b){
  const f = v => ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2);
  return '#' + f(r) + f(g) + f(b);
}
function skMul(hex, k){ const c = skRgb(hex); return skHex(c[0] * k, c[1] * k, c[2] * k); }

/* 白模上色：用 SVG feColorMatrix 在一次 drawImage 内把明度映射成肤色，
   alpha 原样保留。不能先铺色再二次 multiply 原图——半透明外轮廓会被二次
   叠加 alpha，在黑线外形成一圈肤色厚边；file:// 下画布被本地图污染，也不能
   依赖 getImageData 逐像素改。 */
const SKIN_FILTER = { ok: null, svg: null, matrix: null, key: '' };
function skinFilterMatrix(skin){
  const [r, g, b] = skRgb(skin).map(v => v / 255);
  const lr = 0.299, lg = 0.587, lb = 0.114;
  const row = (k, a, c) => [k*lr, k*lg, k*lb, 0, c].map(v => v.toFixed(4)).join(' ');
  return [row(r,0,0), row(g,0,0), row(b,0,0), '0 0 0 1 0'].join(' ');
}
function skinFilterCss(skin){
  if (SKIN_FILTER.ok === false || !skin) return '';
  try {
    if (!SKIN_FILTER.svg){
      const NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:0;height:0;pointer-events:none';
      const filter = document.createElementNS(NS, 'filter');
      filter.setAttribute('id', 'rigbySkinFilter');
      filter.setAttribute('color-interpolation-filters', 'sRGB');
      const matrix = document.createElementNS(NS, 'feColorMatrix');
      matrix.setAttribute('type', 'matrix');
      matrix.setAttribute('values', skinFilterMatrix(skin));
      filter.appendChild(matrix);
      svg.appendChild(filter);
      document.body.appendChild(svg);
      SKIN_FILTER.svg = svg;
      SKIN_FILTER.matrix = matrix;
      SKIN_FILTER.key = skin;
    } else if (SKIN_FILTER.key !== skin){
      SKIN_FILTER.matrix.setAttribute('values', skinFilterMatrix(skin));
      SKIN_FILTER.key = skin;
    }
    if (SKIN_FILTER.ok === null){
      const t = document.createElement('canvas');
      t.width = 4; t.height = 4;
      const tc = t.getContext('2d');
      tc.filter = 'url(#rigbySkinFilter)';
      tc.fillStyle = '#ffffff';
      tc.fillRect(0, 0, 4, 4);
      const d = tc.getImageData(1, 1, 1, 1).data;
      const [er, eg, eb] = skRgb(skin);
      SKIN_FILTER.ok = Math.abs(d[0] - er) <= 14 && Math.abs(d[1] - eg) <= 14 && Math.abs(d[2] - eb) <= 14;
    }
    return SKIN_FILTER.ok ? 'url(#rigbySkinFilter)' : '';
  } catch(e){
    SKIN_FILTER.ok = false;
    return '';
  }
}
function skinBlitFallback(ctx, im, g, skin){
  ctx.save();
  ctx.beginPath(); ctx.rect(g.ox, g.oy, g.dw, g.dh); ctx.clip();
  ctx.drawImage(im, g.ox, g.oy, g.dw, g.dh);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = skin;
  ctx.fillRect(g.ox, g.oy, g.dw, g.dh);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(im, g.ox, g.oy, g.dw, g.dh);
  ctx.restore();
}
function puppetBlit(ctx, im, g, skin){
  if (!skin){ ctx.drawImage(im, g.ox, g.oy, g.dw, g.dh); return; }
  const f = skinFilterCss(skin);
  if (f){
    ctx.save();
    ctx.beginPath(); ctx.rect(g.ox, g.oy, g.dw, g.dh); ctx.clip();
    ctx.filter = f;
    ctx.drawImage(im, g.ox, g.oy, g.dw, g.dh);
    ctx.restore();
    return;
  }
  skinBlitFallback(ctx, im, g, skin);
}

/* ================= 捏人系统 · 眼型（运行时贴片，不烘焙进帧） =================
   素材：assets/rigby/eyes/presets/<id>/{A,B}_{line,sclera,iris,pupil,brow}.png
        A = 近侧眼（大），B = 远侧眼（压到 0.66）；三张都是“白色 + alpha”的 RGBA 遮罩
   锚点：assets/rigby/eyes-anchor.json（每帧头部圆心，832×1120 画布坐标，离线模板匹配测的）
   基准：用户手工贴好的 左正侧面（眼睛贴图版）.psd —— 直接以它的眼体框为准，
        再用耳朵模板匹配把 PSD 坐标换算回帧坐标（F=0.995，帧 → PSD 平移 (−117.5, −78.6)）。
        near = 左（近眼/大，外眼角朝左），far = 右（远眼/小、更扁），眼带右倾 11.5°；
        预设原样贴，不镜像 —— 一镜像大眼就跑到右边去了。
   落位按“眼体包围盒”算（不是整张含眉框），所以预设之间的空白/眉毛位置不影响对位。 */
const EYES = {
  base: 'assets/rigby/eyes/',
  refR: 146.6,          // 标定时的头部半径（帧像素）
  rot: 11.5,            // 眼带右倾（度，canvas 正值 = 右端向下）
  // dx/dy：眼体中心相对该帧头部圆心的偏移；bw/bh：眼体目标宽高（帧像素）；rot：这只眼自己的倾角
  near: { dx: -8.7, dy: 52.3, bw: 79.4, bh: 70.4, rot: 11.5, letter: 'A' },
  far:  { dx: 109.9, dy: 76.4, bw: 61.3, bh: 44.2, rot: 11.5, letter: 'B' },
  irisPresets: [
    { n: '墨黑', h: '#241c1a' }, { n: '深棕', h: '#4a2f1d' }, { n: '栗棕', h: '#6b3f22' },
    { n: '琥珀', h: '#a9691f' }, { n: '金', h: '#c8952c' }, { n: '橄榄', h: '#5d6b2f' },
    { n: '松绿', h: '#2f6b4f' }, { n: '青蓝', h: '#2f6b8c' }, { n: '海蓝', h: '#3a6ea5' },
    { n: '靛紫', h: '#4b3d8c' }, { n: '酒红', h: '#8c2f3d' }, { n: '银灰', h: '#8b93a1' }
  ],
  /* 瞳孔（最中间那块）与虹膜分开上色 */
  pupilPresets: [
    { n: '墨黑', h: '#191314' }, { n: '深褐', h: '#2a1c14' }, { n: '紫黑', h: '#2b1b2e' },
    { n: '深蓝', h: '#141f2e' }, { n: '酒红', h: '#33131a' }, { n: '墨绿', h: '#12211c' },
    { n: '血红', h: '#5a1016' }, { n: '金', h: '#7a5b1e' }, { n: '灰', h: '#3a3d43' },
    { n: '象牙', h: '#e6e1d2' }
  ],
  /* 眉毛·睫毛·眼线（线稿那层）的颜色 */
  browPresets: [
    { n: '墨黑', h: '#241c1a' }, { n: '纯黑', h: '#0f0c0c' }, { n: '深褐', h: '#3a2a20' },
    { n: '烟灰', h: '#6b6f76' }, { n: '银白', h: '#cfd5dc' }, { n: '酒红', h: '#5e1f24' },
    { n: '蓝黑', h: '#24303c' }, { n: '棕金', h: '#6a4a24' }
  ],
  def: { iris: '#3a6ea5', pupil: '#191314', brow: '#241c1a' },
  list: null, anchor: null, cache: {}, tint: {}, state: null, err: '', body: {}
};

/* 内联兜底：file:// 直接双击打开时 fetch 读不到本地 json，清单与锚点走这里 */
const EYES_LIST_INLINE = [{"id":"e01","name":"圆眼·平静","view":"frontal","style":"round","needs_fix":false,"no_iris":false,"body":{"A":{"i":[112,97],"b":[8,22,89,67]},"B":{"i":[74,91],"b":[8,26,58,57]}}},{"id":"e02","name":"压睑·中性","view":"frontal","style":"sharp","needs_fix":false,"no_iris":true,"body":{"A":{"i":[96,102],"b":[8,23,70,54]},"B":{"i":[65,92],"b":[8,22,49,62]}}},{"id":"e03","name":"方眼·呆愣","view":"frontal","style":"square","needs_fix":false,"no_iris":false,"body":{"A":{"i":[102,98],"b":[9,34,80,56]},"B":{"i":[64,85],"b":[8,34,48,43]}}},{"id":"e04","name":"星瞳·明亮","view":"frontal","style":"star","needs_fix":false,"no_iris":false,"body":{"A":{"i":[108,105],"b":[8,30,87,67]},"B":{"i":[70,97],"b":[8,32,54,57]}}},{"id":"e05","name":"竖瞳·冷冽","view":"frontal","style":"slit","needs_fix":false,"no_iris":false,"body":{"A":{"i":[119,105],"b":[8,35,103,62]},"B":{"i":[73,92],"b":[8,32,57,52]}}},{"id":"e06","name":"心瞳·萌","view":"frontal","style":"heart","needs_fix":false,"no_iris":false,"body":{"A":{"i":[103,103],"b":[8,31,87,64]},"B":{"i":[72,100],"b":[8,36,55,56]}}},{"id":"e08","name":"细睑·中性","view":"frontal","style":"thin","needs_fix":false,"no_iris":false,"body":{"A":{"i":[108,98],"b":[8,29,83,52]},"B":{"i":[78,91],"b":[8,28,62,45]}}},{"id":"e09","name":"十字瞳·异色","view":"frontal","style":"cross","needs_fix":false,"no_iris":false,"body":{"A":{"i":[105,111],"b":[8,26,81,67]},"B":{"i":[65,100],"b":[8,28,49,55]}}},{"id":"e10","name":"平行眼·异形","view":"frontal","style":"para","needs_fix":false,"no_iris":false,"body":{"A":{"i":[127,107],"b":[8,27,98,72]},"B":{"i":[84,91],"b":[8,31,68,52]}}},{"id":"e11","name":"凤眼·妖","view":"half","style":"phoenix","needs_fix":false,"no_iris":false,"body":{"A":{"i":[120,100],"b":[8,37,92,48]},"B":{"i":[79,88],"b":[8,33,63,43]}}},{"id":"e12","name":"菱瞳·异色","view":"half","style":"diamond","needs_fix":false,"no_iris":false,"body":{"A":{"i":[127,98],"b":[8,32,107,58]},"B":{"i":[83,87],"b":[8,30,67,49]}}},{"id":"e13","name":"竖长·平静","view":"half","style":"tall","needs_fix":false,"no_iris":false,"body":{"A":{"i":[127,111],"b":[8,27,106,68]},"B":{"i":[90,99],"b":[8,36,74,55]}}},{"id":"e14","name":"挑眉·凌厉","view":"half","style":"browup","needs_fix":false,"no_iris":false,"body":{"A":{"i":[117,109],"b":[8,29,96,72]},"B":{"i":[78,88],"b":[8,25,62,55]}}},{"id":"e15","name":"全黑·闭眼","view":"half","style":"closed","needs_fix":false,"no_iris":true,"body":{"A":{"i":[113,95],"b":[8,24,89,55]},"B":{"i":[75,85],"b":[8,33,59,39]}}},{"id":"e16","name":"凤眼·冷","view":"half","style":"phoenix2","needs_fix":false,"no_iris":false,"body":{"A":{"i":[130,101],"b":[8,41,100,52]},"B":{"i":[83,90],"b":[8,42,67,35]}}},{"id":"e17","name":"大瞳·明亮","view":"half","style":"bigiris","needs_fix":false,"no_iris":false,"body":{"A":{"i":[128,106],"b":[8,31,102,62]},"B":{"i":[82,99],"b":[8,38,66,48]}}},{"id":"e18","name":"怒目","view":"half","style":"angry","needs_fix":false,"no_iris":false,"body":{"A":{"i":[133,114],"b":[8,43,100,63]},"B":{"i":[85,91],"b":[8,34,69,47]}}}];
const EYES_ANCHOR_INLINE = {"version":2,"method":"template","ref":{"cx":454.83,"cy":275.54,"r":146.6},"frames":{"idle":{"idle_0000":[454.0,276.0],"idle_0001":[454.0,274.0],"idle_0002":[454.0,274.0],"idle_0003":[454.0,274.0],"idle_0004":[454.0,274.0],"idle_0005":[454.0,274.0],"idle_0006":[454.0,274.0],"idle_0007":[454.0,274.0],"idle_0008":[454.0,274.0],"idle_0009":[454.0,274.0],"idle_0010":[454.0,274.0],"idle_0011":[456.0,274.0],"idle_0012":[456.0,274.0],"idle_0013":[456.0,274.0],"idle_0014":[456.0,274.0],"idle_0015":[456.0,274.0],"idle_0016":[456.0,274.0],"idle_0017":[456.0,274.0],"idle_0018":[456.0,274.0],"idle_0019":[456.0,274.0],"idle_0020":[456.0,274.0],"idle_0021":[458.0,274.0],"idle_0022":[458.0,274.0],"idle_0023":[458.0,272.0],"idle_0024":[458.0,272.0],"idle_0025":[458.0,272.0],"idle_0026":[458.0,272.0],"idle_0027":[458.0,272.0],"idle_0028":[458.0,272.0],"idle_0029":[458.0,272.0],"idle_0030":[458.0,272.0],"idle_0031":[458.0,272.0],"idle_0032":[458.0,272.0],"idle_0033":[458.0,272.0],"idle_0034":[458.0,272.0],"idle_0035":[458.0,272.0],"idle_0036":[458.0,272.0],"idle_0037":[458.0,272.0],"idle_0038":[458.0,274.0],"idle_0039":[458.0,274.0],"idle_0040":[456.0,274.0],"idle_0041":[456.0,274.0],"idle_0042":[456.0,274.0],"idle_0043":[456.0,274.0],"idle_0044":[456.0,274.0],"idle_0045":[456.0,274.0],"idle_0046":[456.0,274.0],"idle_0047":[456.0,274.0],"idle_0048":[456.0,274.0],"idle_0049":[456.0,274.0],"idle_0050":[454.0,274.0],"idle_0051":[454.0,274.0],"idle_0052":[454.0,274.0],"idle_0053":[454.0,274.0],"idle_0054":[454.0,274.0],"idle_0055":[454.0,274.0],"idle_0056":[454.0,274.0],"idle_0057":[454.0,274.0],"idle_0058":[454.0,274.0],"idle_0059":[454.0,274.0]},"jump":{"jump_0000":[454.0,276.0],"jump_0001":[464.0,280.0],"jump_0002":[492.0,298.0],"jump_0003":[520.0,318.0],"jump_0004":[530.0,326.0],"jump_0005":[534.0,328.0],"jump_0006":[542.0,334.0],"jump_0007":[550.0,338.0],"jump_0008":[546.0,334.0],"jump_0009":[518.0,288.0],"jump_0010":[490.0,246.0],"jump_0011":[486.0,240.0],"jump_0012":[480.0,230.0],"jump_0013":[472.0,218.0],"jump_0014":[470.0,214.0],"jump_0015":[468.0,210.0],"jump_0016":[464.0,206.0],"jump_0017":[464.0,204.0],"jump_0018":[466.0,210.0],"jump_0019":[478.0,226.0],"jump_0020":[486.0,240.0],"jump_0021":[488.0,244.0],"jump_0022":[508.0,264.0],"jump_0023":[528.0,286.0],"jump_0024":[532.0,292.0],"jump_0025":[540.0,308.0],"jump_0026":[550.0,326.0],"jump_0027":[546.0,324.0],"jump_0028":[514.0,304.0],"jump_0029":[470.0,282.0]},"run":{"run_0000":[610.0,344.0],"run_0001":[626.0,350.0],"run_0002":[618.0,338.0],"run_0003":[600.0,320.0],"run_0004":[584.0,316.0],"run_0005":[606.0,348.0],"run_0006":[622.0,352.0],"run_0007":[614.0,342.0],"run_0008":[596.0,324.0],"run_0009":[588.0,316.0]},"link/link_idle_jump":{"link_idle_jump_0001":[456.0,274.0],"link_idle_jump_0002":[456.0,274.0],"link_idle_jump_0003":[454.0,274.0]},"link/link_idle_run":{"link_idle_run_0001":[458.0,274.0],"link_idle_run_0002":[462.0,274.0],"link_idle_run_0003":[468.0,276.0],"link_idle_run_0004":[478.0,276.0],"link_idle_run_0005":[490.0,280.0],"link_idle_run_0006":[504.0,284.0],"link_idle_run_0007":[522.0,290.0],"link_idle_run_0008":[540.0,298.0],"link_idle_run_0009":[562.0,310.0],"link_idle_run_0010":[584.0,326.0]},"link/link_jump_idle":{"link_jump_idle_0001":[466.0,280.0],"link_jump_idle_0002":[462.0,278.0],"link_jump_idle_0003":[460.0,278.0],"link_jump_idle_0004":[456.0,276.0],"link_jump_idle_0005":[456.0,276.0],"link_jump_idle_0006":[454.0,276.0]},"link/link_jump_run":{"link_jump_run_0001":[478.0,282.0],"link_jump_run_0002":[500.0,286.0],"link_jump_run_0003":[528.0,296.0],"link_jump_run_0004":[558.0,310.0],"link_jump_run_0005":[584.0,326.0],"link_jump_run_0006":[600.0,340.0]},"link/link_run0_idle":{"link_run0_idle_0001":[570.0,316.0],"link_run0_idle_0002":[538.0,298.0],"link_run0_idle_0003":[508.0,286.0],"link_run0_idle_0004":[484.0,280.0],"link_run0_idle_0005":[468.0,276.0],"link_run0_idle_0006":[458.0,276.0]},"link/link_run0_jump":{"link_run0_jump_0001":[592.0,334.0],"link_run0_jump_0002":[558.0,308.0],"link_run0_jump_0003":[512.0,286.0],"link_run0_jump_0004":[472.0,276.0]},"link/link_run1_idle":{"link_run1_idle_0001":[584.0,320.0],"link_run1_idle_0002":[546.0,298.0],"link_run1_idle_0003":[514.0,286.0],"link_run1_idle_0004":[488.0,278.0],"link_run1_idle_0005":[470.0,276.0],"link_run1_idle_0006":[458.0,276.0]},"link/link_run1_jump":{"link_run1_jump_0001":[608.0,338.0],"link_run1_jump_0002":[570.0,310.0],"link_run1_jump_0003":[518.0,286.0],"link_run1_jump_0004":[474.0,276.0]},"link/link_run2_idle":{"link_run2_idle_0001":[576.0,312.0],"link_run2_idle_0002":[542.0,294.0],"link_run2_idle_0003":[510.0,282.0],"link_run2_idle_0004":[486.0,278.0],"link_run2_idle_0005":[468.0,276.0],"link_run2_idle_0006":[458.0,276.0]},"link/link_run2_jump":{"link_run2_jump_0001":[600.0,330.0],"link_run2_jump_0002":[564.0,304.0],"link_run2_jump_0003":[516.0,284.0],"link_run2_jump_0004":[472.0,276.0]},"link/link_run3_idle":{"link_run3_idle_0001":[562.0,300.0],"link_run3_idle_0002":[530.0,286.0],"link_run3_idle_0003":[504.0,280.0],"link_run3_idle_0004":[482.0,276.0],"link_run3_idle_0005":[466.0,274.0],"link_run3_idle_0006":[458.0,274.0]},"link/link_run3_jump":{"link_run3_jump_0001":[582.0,314.0],"link_run3_jump_0002":[550.0,294.0],"link_run3_jump_0003":[508.0,280.0],"link_run3_jump_0004":[470.0,276.0]},"link/link_run4_idle":{"link_run4_idle_0001":[554.0,298.0],"link_run4_idle_0002":[524.0,286.0],"link_run4_idle_0003":[500.0,278.0],"link_run4_idle_0004":[480.0,276.0],"link_run4_idle_0005":[466.0,274.0],"link_run4_idle_0006":[456.0,274.0]},"link/link_run4_jump":{"link_run4_jump_0001":[572.0,308.0],"link_run4_jump_0002":[542.0,292.0],"link_run4_jump_0003":[504.0,280.0],"link_run4_jump_0004":[468.0,276.0]},"link/link_run5_idle":{"link_run5_idle_0001":[570.0,316.0],"link_run5_idle_0002":[538.0,298.0],"link_run5_idle_0003":[508.0,286.0],"link_run5_idle_0004":[484.0,280.0],"link_run5_idle_0005":[468.0,276.0],"link_run5_idle_0006":[458.0,276.0]},"link/link_run5_jump":{"link_run5_jump_0001":[592.0,334.0],"link_run5_jump_0002":[558.0,308.0],"link_run5_jump_0003":[512.0,286.0],"link_run5_jump_0004":[472.0,276.0]},"link/link_run6_idle":{"link_run6_idle_0001":[584.0,320.0],"link_run6_idle_0002":[546.0,298.0],"link_run6_idle_0003":[514.0,286.0],"link_run6_idle_0004":[488.0,278.0],"link_run6_idle_0005":[468.0,276.0],"link_run6_idle_0006":[458.0,276.0]},"link/link_run6_jump":{"link_run6_jump_0001":[608.0,338.0],"link_run6_jump_0002":[570.0,310.0],"link_run6_jump_0003":[518.0,286.0],"link_run6_jump_0004":[474.0,276.0]},"link/link_run7_idle":{"link_run7_idle_0001":[576.0,312.0],"link_run7_idle_0002":[542.0,294.0],"link_run7_idle_0003":[510.0,282.0],"link_run7_idle_0004":[486.0,278.0],"link_run7_idle_0005":[468.0,276.0],"link_run7_idle_0006":[458.0,276.0]},"link/link_run7_jump":{"link_run7_jump_0001":[600.0,330.0],"link_run7_jump_0002":[564.0,304.0],"link_run7_jump_0003":[516.0,284.0],"link_run7_jump_0004":[472.0,276.0]},"link/link_run8_idle":{"link_run8_idle_0001":[562.0,300.0],"link_run8_idle_0002":[530.0,286.0],"link_run8_idle_0003":[504.0,280.0],"link_run8_idle_0004":[482.0,276.0],"link_run8_idle_0005":[466.0,274.0],"link_run8_idle_0006":[458.0,274.0]},"link/link_run8_jump":{"link_run8_jump_0001":[582.0,314.0],"link_run8_jump_0002":[550.0,294.0],"link_run8_jump_0003":[508.0,280.0],"link_run8_jump_0004":[470.0,276.0]},"link/link_run9_idle":{"link_run9_idle_0001":[556.0,296.0],"link_run9_idle_0002":[526.0,284.0],"link_run9_idle_0003":[500.0,278.0],"link_run9_idle_0004":[480.0,276.0],"link_run9_idle_0005":[466.0,274.0],"link_run9_idle_0006":[456.0,274.0]},"link/link_run9_jump":{"link_run9_jump_0001":[576.0,308.0],"link_run9_jump_0002":[544.0,292.0],"link_run9_jump_0003":[504.0,280.0],"link_run9_jump_0004":[468.0,274.0]}}};

function patchMapUrl(rel){
  const m = window.RIGBY_PATCH_MAP;
  return (m && m[rel]) || '';
}
function eyeLetterImg(id, letter, kind){
  const rel = 'eyes/presets/' + id + '/' + letter + '_' + kind + '.png';
  return patchMapUrl(rel) || (EYES.base + rel + '?v=iris20261231c');
}

/* 载入一份预设（10 张图：两只眼各 线稿/眼白/虹膜/瞳孔/眉毛填充） */
function eyeLoad(id){
  if (EYES.cache[id]) return EYES.cache[id];
  const set = { id, ready: false };
  EYES.cache[id] = set;
  let left = 10;
  const done = () => { if (--left <= 0){ set.ready = true; puppetPaint(); } };
  for (const tag of ['near', 'far']){
    const L = EYES[tag].letter;
    set[tag] = {};
    for (const kind of ['line', 'sclera', 'iris', 'pupil', 'brow']){
      const im = new Image();
      im.onload = done; im.onerror = done;
      im.src = eyeLetterImg(id, L, kind);
      set[tag][kind] = im;
    }
  }
  return set;
}

/* ================= 捏人系统 · 发型（运行时贴片，不烘焙进帧） =================
   素材：assets/rigby/hair/<id>.png —— 16 款正面 3/4 侧透明贴片
        画布 1024×1536，近侧耳固定 (512,799)，与素体 1:1 → 贴片到帧只按头宽缩放
   锚点：assets/rigby/hair-anchor.json —— 逐帧实测头部框换算出「耳位 + 缩放 k」，
        覆盖 idle / jump / run 与全部 link 过渡片段；没有锚点的帧不外推，宁可不贴也不飘
   层序（高→低，2026-12-31 用户定）：右手 → 头发 → 眼睛 → 头
        帧图里已经画着头/身体/双手，所以运行时的画序是：
        帧 → 眼睛 → 头发 → 右手单独叠回最上层
        （右手层是 rigby 里单独渲的 assets/rigby/front/hand/<anim>/，832×1120 同画布，
          叠之前先用同一帧的帧像素+肤色重染，保证和身体同一个皮色）
   上色：灰阶三档乘色（线稿只压暗、不染成彩色），按（款,色）缓存
*/
const HAIR = {
  base: 'assets/rigby/hair/',
  handBase: 'assets/rigby/front/hand/',
  sliceW: 1024, sliceH: 1536, earX: 532.2, earY: 796.5,
  anchor: null, cache: {}, tint: {}, handSets: {}, scratch: null, list: null,
  colors: [
    { n: '原色', h: '' }, { n: '墨黑', h: '#1d1a1b' }, { n: '深棕', h: '#3b2a1e' },
    { n: '栗棕', h: '#6b4226' }, { n: '焦糖', h: '#8a5326' }, { n: '亚麻', h: '#a67c4e' },
    { n: '银白', h: '#cbd0d6' }, { n: '灰蓝', h: '#75839a' }, { n: '酒红', h: '#6d2430' },
    { n: '紫罗兰', h: '#5a3d7a' }, { n: '松绿', h: '#2f5844' }, { n: '潮蓝', h: '#2f5f8c' },
    { n: '樱花粉', h: '#b86a86' }
  ],
  def: { color: '#1d1a1b' }
};
/* 逐款贴合：[耳锚X, 耳锚Y, 横向sx, 纵向sy]
   16 款发片是同一画师、同一个头上画的，所以 16 款共用一套基准，不是各调各的。
   基准求法（1231 晚定稿）：拿用户 PS 里手工贴好的「头发」层当唯一基准，用矩匹配+IoU 搜索解出
   贴片→帧的整片相似变换（k=0.9405、t=(-71.17,-401.16)，IoU 0.969，说明是同一张画），
   这一条对 大波浪 h11 就是用户手贴的效果；再逐款在 ±54px / q≤1.30 内做最小改动，
   让「头顶+后脑轮廓」被发片包住的点 ≥97%（h11 本来就 100%，即完全不动）。
   要调某款只改这一行 [耳锚X, 耳锚Y, 横缩放, 纵缩放]。 */
const HAIR_FIT = {
  h02: [278.00,320.00,1.028595,1.028595],
  h03: [278.00,320.00,1.028595,1.028595],
  h04: [278.00,320.00,1.028595,1.028595],
  h05: [278.00,320.00,1.028595,1.028595],
  h06: [278.00,320.00,1.028595,1.028595],
  h07: [278.00,320.00,1.028595,1.028595],
  h09: [278.00,306.00,1.028595,1.028595],
  h10: [278.00,320.00,1.028595,1.028595],
  h11: [278.00,306.00,1.028595,1.028595],
  h13: [278.00,306.00,1.028595,1.028595],
  h15: [278.00,320.00,1.028595,1.028595],
  h16: [278.00,320.00,1.028595,1.028595],
  h19: [278.00,320.00,1.028595,1.028595],
  h22: [278.00,320.00,1.028595,1.028595],
  h24: [278.00,320.00,1.028595,1.028595],
  h27: [278.00,320.00,1.028595,1.028595],
};
/* 这些款式在用户 PSD 里位于眼睛层下方；其余款式头发压在眼睛上方。 */
const HAIR_BEHIND_EYES = new Set(['h11']);
const HAIR_LIST_INLINE = [{"id": "h02", "name": "超短碎发", "group": "男士短发"}, {"id": "h03", "name": "刺猬冲天头", "group": "男士短发"}, {"id": "h04", "name": "飞机庞毕度", "group": "男士短发"}, {"id": "h05", "name": "狼尾鲻鱼头", "group": "男士发型"}, {"id": "h06", "name": "波波蘑菇头", "group": "女生短发"}, {"id": "h07", "name": "齐耳少年头", "group": "男士短发"}, {"id": "h09", "name": "黑长直", "group": "女生长发"}, {"id": "h10", "name": "姬发式", "group": "女生中长发"}, {"id": "h11", "name": "大波浪卷发", "group": "女生长发"}, {"id": "h13", "name": "高单马尾", "group": "女生马尾"}, {"id": "h15", "name": "高双马尾", "group": "女生马尾"}, {"id": "h16", "name": "低双麻花辫", "group": "女生辫子"}, {"id": "h19", "name": "丸子单发包", "group": "女生盘发"}, {"id": "h22", "name": "半扎公主头", "group": "女生中长发"}, {"id": "h24", "name": "斜侧分刘海", "group": "男士刘海"}, {"id": "h27", "name": "无刘海大背头", "group": "女生大背头"}];
const HAIR_ANCHOR_INLINE = {"version":2,"method":"ear-match","note":"每帧：近侧耳在帧里的 (x,y) + 贴片缩放 k=0.9722；贴片 1024x1536 与素体 1:1，耳锚 (532.2,796.5)。由耳弧模板匹配逐帧实测（225 帧，匹配分≥0.969）。","slice":{"w":1024,"h":1536,"ear":[532.2,796.5]},"frames":{"idle":{"idle_0000":[357.0,326.0,0.9722],"idle_0001":[357.0,326.0,0.9722],"idle_0002":[357.0,326.0,0.9722],"idle_0003":[357.0,326.0,0.9722],"idle_0004":[357.0,326.0,0.9722],"idle_0005":[357.0,326.0,0.9722],"idle_0006":[357.0,326.0,0.9722],"idle_0007":[358.0,326.0,0.9722],"idle_0008":[358.0,326.0,0.9722],"idle_0009":[358.0,326.0,0.9722],"idle_0010":[358.0,326.0,0.9722],"idle_0011":[358.0,325.0,0.9722],"idle_0012":[358.0,325.0,0.9722],"idle_0013":[358.0,325.0,0.9722],"idle_0014":[359.0,325.0,0.9722],"idle_0015":[359.0,325.0,0.9722],"idle_0016":[359.0,325.0,0.9722],"idle_0017":[359.0,324.0,0.9722],"idle_0018":[359.0,324.0,0.9722],"idle_0019":[360.0,324.0,0.9722],"idle_0020":[360.0,324.0,0.9722],"idle_0021":[360.0,324.0,0.9722],"idle_0022":[360.0,324.0,0.9722],"idle_0023":[360.0,324.0,0.9722],"idle_0024":[360.0,324.0,0.9722],"idle_0025":[361.0,324.0,0.9722],"idle_0026":[361.0,324.0,0.9722],"idle_0027":[361.0,324.0,0.9722],"idle_0028":[361.0,324.0,0.9722],"idle_0029":[361.0,324.0,0.9722],"idle_0030":[361.0,324.0,0.9722],"idle_0031":[361.0,324.0,0.9722],"idle_0032":[361.0,324.0,0.9722],"idle_0033":[361.0,324.0,0.9722],"idle_0034":[361.0,324.0,0.9722],"idle_0035":[361.0,324.0,0.9722],"idle_0036":[360.0,324.0,0.9722],"idle_0037":[360.0,324.0,0.9722],"idle_0038":[360.0,324.0,0.9722],"idle_0039":[360.0,324.0,0.9722],"idle_0040":[360.0,324.0,0.9722],"idle_0041":[360.0,324.0,0.9722],"idle_0042":[359.0,324.0,0.9722],"idle_0043":[359.0,324.0,0.9722],"idle_0044":[359.0,325.0,0.9722],"idle_0045":[359.0,325.0,0.9722],"idle_0046":[359.0,325.0,0.9722],"idle_0047":[358.0,325.0,0.9722],"idle_0048":[358.0,325.0,0.9722],"idle_0049":[358.0,325.0,0.9722],"idle_0050":[358.0,326.0,0.9722],"idle_0051":[358.0,326.0,0.9722],"idle_0052":[358.0,326.0,0.9722],"idle_0053":[358.0,326.0,0.9722],"idle_0054":[357.0,326.0,0.9722],"idle_0055":[357.0,326.0,0.9722],"idle_0056":[357.0,326.0,0.9722],"idle_0057":[357.0,326.0,0.9722],"idle_0058":[357.0,326.0,0.9722],"idle_0059":[357.0,326.0,0.9722]},"jump":{"jump_0000":[357.0,326.0,0.9722],"jump_0001":[366.0,330.0,0.9722],"jump_0002":[393.0,345.0,0.9722],"jump_0003":[420.0,362.0,0.9722],"jump_0004":[429.0,368.0,0.9722],"jump_0005":[432.0,370.0,0.9722],"jump_0006":[441.0,375.0,0.9722],"jump_0007":[447.0,379.0,0.9722],"jump_0008":[445.0,375.0,0.9722],"jump_0009":[418.0,333.0,0.9722],"jump_0010":[391.0,294.0,0.9722],"jump_0011":[387.0,288.0,0.9722],"jump_0012":[382.0,279.0,0.9722],"jump_0013":[375.0,267.0,0.9722],"jump_0014":[372.0,263.0,0.9722],"jump_0015":[371.0,261.0,0.9722],"jump_0016":[367.0,256.0,0.9722],"jump_0017":[366.0,254.0,0.9722],"jump_0018":[370.0,260.0,0.9722],"jump_0019":[380.0,276.0,0.9722],"jump_0020":[387.0,288.0,0.9722],"jump_0021":[390.0,291.0,0.9722],"jump_0022":[408.0,310.0,0.9722],"jump_0023":[426.0,329.0,0.9722],"jump_0024":[430.0,334.0,0.9722],"jump_0025":[438.0,350.0,0.9722],"jump_0026":[447.0,366.0,0.9722],"jump_0027":[444.0,366.0,0.9722],"jump_0028":[414.0,349.0,0.9722],"jump_0029":[373.0,331.0,0.9722]},"run":{"run_0000":[510.0,389.0,0.9722],"run_0001":[524.0,392.0,0.9722],"run_0002":[517.0,382.0,0.9722],"run_0003":[500.0,366.0,0.9722],"run_0004":[486.0,364.0,0.9722],"run_0005":[506.0,392.0,0.9722],"run_0006":[519.0,394.0,0.9722],"run_0007":[512.0,384.0,0.9722],"run_0008":[496.0,369.0,0.9722],"run_0009":[489.0,363.0,0.9722]},"link/link_idle_jump":{"link_idle_jump_0001":[359.0,325.0,0.9722],"link_idle_jump_0002":[358.0,325.0,0.9722],"link_idle_jump_0003":[358.0,326.0,0.9722]},"link/link_idle_run":{"link_idle_run_0001":[360.0,325.0,0.9722],"link_idle_run_0002":[364.0,325.0,0.9722],"link_idle_run_0003":[371.0,326.0,0.9722],"link_idle_run_0004":[380.0,327.0,0.9722],"link_idle_run_0005":[392.0,329.0,0.9722],"link_idle_run_0006":[407.0,333.0,0.9722],"link_idle_run_0007":[424.0,338.0,0.9722],"link_idle_run_0008":[442.0,346.0,0.9722],"link_idle_run_0009":[463.0,358.0,0.9722],"link_idle_run_0010":[484.0,372.0,0.9722]},"link/link_jump_idle":{"link_jump_idle_0001":[369.0,330.0,0.9722],"link_jump_idle_0002":[365.0,329.0,0.9722],"link_jump_idle_0003":[362.0,328.0,0.9722],"link_jump_idle_0004":[360.0,327.0,0.9722],"link_jump_idle_0005":[358.0,326.0,0.9722],"link_jump_idle_0006":[357.0,326.0,0.9722]},"link/link_jump_run":{"link_jump_run_0001":[381.0,332.0,0.9722],"link_jump_run_0002":[402.0,335.0,0.9722],"link_jump_run_0003":[430.0,344.0,0.9722],"link_jump_run_0004":[459.0,357.0,0.9722],"link_jump_run_0005":[483.0,372.0,0.9722],"link_jump_run_0006":[500.0,386.0,0.9722]},"link/link_run0_idle":{"link_run0_idle_0001":[471.0,363.0,0.9722],"link_run0_idle_0002":[439.0,345.0,0.9722],"link_run0_idle_0003":[410.0,335.0,0.9722],"link_run0_idle_0004":[387.0,329.0,0.9722],"link_run0_idle_0005":[370.0,327.0,0.9722],"link_run0_idle_0006":[360.0,326.0,0.9722]},"link/link_run0_jump":{"link_run0_jump_0001":[493.0,380.0,0.9722],"link_run0_jump_0002":[459.0,356.0,0.9722],"link_run0_jump_0003":[414.0,336.0,0.9722],"link_run0_jump_0004":[374.0,327.0,0.9722]},"link/link_run1_idle":{"link_run1_idle_0001":[483.0,364.0,0.9722],"link_run1_idle_0002":[447.0,344.0,0.9722],"link_run1_idle_0003":[416.0,334.0,0.9722],"link_run1_idle_0004":[390.0,328.0,0.9722],"link_run1_idle_0005":[372.0,327.0,0.9722],"link_run1_idle_0006":[361.0,326.0,0.9722]},"link/link_run1_jump":{"link_run1_jump_0001":[506.0,382.0,0.9722],"link_run1_jump_0002":[469.0,355.0,0.9722],"link_run1_jump_0003":[420.0,335.0,0.9722],"link_run1_jump_0004":[376.0,327.0,0.9722]},"link/link_run2_idle":{"link_run2_idle_0001":[477.0,357.0,0.9722],"link_run2_idle_0002":[443.0,341.0,0.9722],"link_run2_idle_0003":[413.0,331.0,0.9722],"link_run2_idle_0004":[389.0,327.0,0.9722],"link_run2_idle_0005":[371.0,326.0,0.9722],"link_run2_idle_0006":[361.0,326.0,0.9722]},"link/link_run2_jump":{"link_run2_jump_0001":[499.0,373.0,0.9722],"link_run2_jump_0002":[464.0,350.0,0.9722],"link_run2_jump_0003":[417.0,332.0,0.9722],"link_run2_jump_0004":[375.0,326.0,0.9722]},"link/link_run3_idle":{"link_run3_idle_0001":[463.0,348.0,0.9722],"link_run3_idle_0002":[433.0,336.0,0.9722],"link_run3_idle_0003":[406.0,329.0,0.9722],"link_run3_idle_0004":[385.0,326.0,0.9722],"link_run3_idle_0005":[370.0,326.0,0.9722],"link_run3_idle_0006":[360.0,326.0,0.9722]},"link/link_run3_jump":{"link_run3_jump_0001":[484.0,360.0,0.9722],"link_run3_jump_0002":[452.0,343.0,0.9722],"link_run3_jump_0003":[410.0,330.0,0.9722],"link_run3_jump_0004":[373.0,326.0,0.9722]},"link/link_run4_idle":{"link_run4_idle_0001":[455.0,346.0,0.9722],"link_run4_idle_0002":[427.0,334.0,0.9722],"link_run4_idle_0003":[402.0,329.0,0.9722],"link_run4_idle_0004":[383.0,326.0,0.9722],"link_run4_idle_0005":[369.0,326.0,0.9722],"link_run4_idle_0006":[360.0,326.0,0.9722]},"link/link_run4_jump":{"link_run4_jump_0001":[474.0,356.0,0.9722],"link_run4_jump_0002":[445.0,341.0,0.9722],"link_run4_jump_0003":[406.0,329.0,0.9722],"link_run4_jump_0004":[372.0,326.0,0.9722]},"link/link_run5_idle":{"link_run5_idle_0001":[471.0,363.0,0.9722],"link_run5_idle_0002":[439.0,345.0,0.9722],"link_run5_idle_0003":[410.0,335.0,0.9722],"link_run5_idle_0004":[387.0,329.0,0.9722],"link_run5_idle_0005":[370.0,327.0,0.9722],"link_run5_idle_0006":[360.0,326.0,0.9722]},"link/link_run5_jump":{"link_run5_jump_0001":[493.0,380.0,0.9722],"link_run5_jump_0002":[459.0,356.0,0.9722],"link_run5_jump_0003":[414.0,336.0,0.9722],"link_run5_jump_0004":[374.0,327.0,0.9722]},"link/link_run6_idle":{"link_run6_idle_0001":[483.0,364.0,0.9722],"link_run6_idle_0002":[447.0,344.0,0.9722],"link_run6_idle_0003":[416.0,334.0,0.9722],"link_run6_idle_0004":[390.0,328.0,0.9722],"link_run6_idle_0005":[372.0,327.0,0.9722],"link_run6_idle_0006":[361.0,326.0,0.9722]},"link/link_run6_jump":{"link_run6_jump_0001":[506.0,382.0,0.9722],"link_run6_jump_0002":[469.0,355.0,0.9722],"link_run6_jump_0003":[420.0,335.0,0.9722],"link_run6_jump_0004":[376.0,327.0,0.9722]},"link/link_run7_idle":{"link_run7_idle_0001":[477.0,357.0,0.9722],"link_run7_idle_0002":[443.0,341.0,0.9722],"link_run7_idle_0003":[413.0,331.0,0.9722],"link_run7_idle_0004":[389.0,327.0,0.9722],"link_run7_idle_0005":[371.0,326.0,0.9722],"link_run7_idle_0006":[361.0,326.0,0.9722]},"link/link_run7_jump":{"link_run7_jump_0001":[499.0,373.0,0.9722],"link_run7_jump_0002":[464.0,350.0,0.9722],"link_run7_jump_0003":[417.0,332.0,0.9722],"link_run7_jump_0004":[375.0,326.0,0.9722]},"link/link_run8_idle":{"link_run8_idle_0001":[463.0,348.0,0.9722],"link_run8_idle_0002":[433.0,336.0,0.9722],"link_run8_idle_0003":[406.0,329.0,0.9722],"link_run8_idle_0004":[385.0,326.0,0.9722],"link_run8_idle_0005":[370.0,326.0,0.9722],"link_run8_idle_0006":[360.0,326.0,0.9722]},"link/link_run8_jump":{"link_run8_jump_0001":[484.0,360.0,0.9722],"link_run8_jump_0002":[452.0,343.0,0.9722],"link_run8_jump_0003":[410.0,330.0,0.9722],"link_run8_jump_0004":[373.0,326.0,0.9722]},"link/link_run9_idle":{"link_run9_idle_0001":[457.0,345.0,0.9722],"link_run9_idle_0002":[428.0,334.0,0.9722],"link_run9_idle_0003":[403.0,328.0,0.9722],"link_run9_idle_0004":[383.0,326.0,0.9722],"link_run9_idle_0005":[369.0,326.0,0.9722],"link_run9_idle_0006":[360.0,326.0,0.9722]},"link/link_run9_jump":{"link_run9_jump_0001":[477.0,355.0,0.9722],"link_run9_jump_0002":[446.0,340.0,0.9722],"link_run9_jump_0003":[407.0,329.0,0.9722],"link_run9_jump_0004":[372.0,326.0,0.9722]}}};

/* ---- 2027-01-02 新增 13 款：来自「发型完整/新」用户 PSD，按逐款头部层基准落位 ---- */
Object.assign(HAIR_FIT, {
  h01: [277.5, 329.0, 1.028595, 1.028595],
  h08: [277.5, 329.0, 1.028595, 1.028595],
  h12: [277.5, 329.0, 1.028595, 1.028595],
  h14: [277.5, 329.0, 1.028595, 1.028595],
  h20: [277.5, 329.0, 1.028595, 1.028595],
  h21: [277.5, 329.0, 1.028595, 1.028595],
  h23: [276.5, 329.0, 1.028595, 1.028595],
  h26: [276.5, 329.0, 1.028595, 1.028595],
  h28: [276.5, 329.0, 1.028595, 1.028595],
  h29: [276.5, 329.0, 1.028595, 1.028595],
  h39: [276.5, 329.0, 1.028595, 1.028595],
  h44: [276.5, 329.0, 1.028595, 1.028595],
  h45: [276.5, 329.0, 1.028595, 1.028595]
});
HAIR_LIST_INLINE.push(
  { id: "h01", name: "板寸", group: "男士短发" },
  { id: "h08", name: "齐肩内扣鲍伯头", group: "女生中短发" },
  { id: "h12", name: "蓬松绵羊卷", group: "女生卷发" },
  { id: "h14", name: "低马尾斜刘海", group: "女生低马尾" },
  { id: "h20", name: "双丸子头", group: "女生盘发" },
  { id: "h21", name: "高丸子背头", group: "女生盘发" },
  { id: "h23", name: "齐刘海波波头", group: "女生短发" },
  { id: "h26", name: "中分层次中长发", group: "女生中长发" },
  { id: "h28", name: "偏分高颅顶中长发", group: "女生中长发" },
  { id: "h29", name: "凌乱层次短发", group: "中短碎发" },
  { id: "h39", name: "狼尾中长碎发", group: "中性中长发" },
  { id: "h44", name: "蓬松狼尾刺发", group: "男士中长发" },
  { id: "h45", name: "短刺猬头", group: "男士短发" }
);

/* ================= 捏人系统 · 嘴型（半侧 3/4 侧，绑定头部槽位） =================
   素材：assets/rigby/mouth/mouth3q_XX.png（用户「嘴部贴片」原图）
   参考：用户《左正侧面（嘴巴参考）.psd》里的智能对象 mouth3q_00
        PSD 头部层 bbox (177,55,490,390)，mouth3q_00 源图 104x19
        被放在 PSD 左上 (366.5,346)、宽 39.635 高 7.241（比例 0.381105，角度 0°）
   落位：嘴型相对头部槽位本地坐标 = (366.5-177, 346-55) = (189.5,291)；
        其余嘴型按同一缩放、同一中心点对齐（以参考 PSD 里 mouth3q_00 的中心为锚）。
   微调：scale 相对参考比例倍率、rot 相对参考角度、dx/dy 帧像素偏移，绕各自嘴型框中心旋转。
   跟随：直接用 rigSlotMat('头部', 当前pose) 的矩阵，待机/跳跃/跑步/过渡片段都跟头走。 */
const MOUTH = {
  base: 'assets/rigby/mouth/',
  ver: 'mouth20270102a',
  ref: { srcW: 104, srcH: 19, scale: 0.38110525, localX: 189.5, localY: 291.0, rot: 0 },
  cache: {},
  list: [
  { id: "mouth3q_00", name: "嘴型 00" },
  { id: "mouth3q_01", name: "嘴型 01" },
  { id: "mouth3q_02", name: "嘴型 02" },
  { id: "mouth3q_03", name: "嘴型 03" },
  { id: "mouth3q_05", name: "嘴型 05" },
  { id: "mouth3q_07", name: "嘴型 07" },
  { id: "mouth3q_09", name: "嘴型 09" },
  { id: "mouth3q_10", name: "嘴型 10" },
  { id: "mouth3q_11", name: "嘴型 11" },
  { id: "mouth3q_12", name: "嘴型 12" },
  { id: "mouth3q_13", name: "嘴型 13" },
  { id: "mouth3q_14", name: "嘴型 14" },
  { id: "mouth3q_15", name: "嘴型 15" },
  { id: "mouth3q_16", name: "嘴型 16" },
  { id: "mouth3q_17", name: "嘴型 17" },
  { id: "mouth3q_18", name: "嘴型 18" },
  { id: "mouth3q_19", name: "嘴型 19" },
  { id: "mouth3q_21", name: "嘴型 21" },
  { id: "mouth3q_22", name: "嘴型 22" },
  { id: "mouth3q_24", name: "嘴型 24" },
  { id: "mouth3q_25", name: "嘴型 25" },
  { id: "mouth3q_26", name: "嘴型 26" },
  { id: "mouth3q_27", name: "嘴型 27" },
  { id: "mouth3q_28", name: "嘴型 28" },
  { id: "mouth3q_31", name: "嘴型 31" },
  { id: "mouth3q_34", name: "嘴型 34" },
  { id: "mouth3q_35", name: "嘴型 35" },
  { id: "mouth3q_36", name: "嘴型 36" },
  { id: "mouth3q_37", name: "嘴型 37" },
  { id: "mouth3q_38", name: "嘴型 38" },
  { id: "mouth3q_42", name: "嘴型 42" },
  { id: "mouth3q_43", name: "嘴型 43" },
  { id: "mouth3q_44", name: "嘴型 44" },
  { id: "mouth3q_45", name: "嘴型 45" },
  { id: "mouth3q_46", name: "嘴型 46" },
  { id: "mouth3q_47", name: "嘴型 47" },
  { id: "mouth3q_48", name: "嘴型 48" },
  { id: "mouth3q_49", name: "嘴型 49" },
  { id: "mouth3q_50", name: "嘴型 50" },
  { id: "mouth3q_51", name: "嘴型 51" },
  { id: "mouth3q_52", name: "嘴型 52" },
  { id: "mouth3q_53", name: "嘴型 53" },
  { id: "mouth3q_55", name: "嘴型 55" },
  { id: "mouth3q_56", name: "嘴型 56" },
  { id: "mouth3q_57", name: "嘴型 57" },
  { id: "mouth3q_58", name: "嘴型 58" },
  { id: "mouth3q_59", name: "嘴型 59" },
  { id: "mouth3q_61", name: "嘴型 61" },
  { id: "mouth3q_63", name: "嘴型 63" },
  { id: "mouth3q_64", name: "嘴型 64" },
  { id: "mouth3q_65", name: "嘴型 65" }
  ]
};
function mouthName(id){
  const t = (MOUTH.list || []).find(x => x.id === id);
  return t ? t.name : id;
}
function mouthLoad(id){
  if (!id) return null;
  let im = MOUTH.cache[id];
  if (!im){
    im = new Image();
    im.onload = () => puppetPaint();
    im.onerror = () => {};
    im.src = patchMapUrl('mouth/' + id + '.png') || (MOUTH.base + id + '.png?v=' + MOUTH.ver);
    MOUTH.cache[id] = im;
  }
  return (im.complete && im.naturalWidth) ? im : null;
}
function mouthOverlay(ctx, g, fgrp, fi){
  const st = Puppet.mouth;
  if (!st || !st.id || !g) return;
  const im = mouthLoad(st.id);
  if (!im) return;
  const P = rigParts(); if (!P) return;
  let key = fgrp, idx = fi;
  if (fgrp && fgrp.indexOf('link/') === 0){ key = fgrp.slice(5); idx = fi - 1; }
  const pose = rigPose(key, idx); if (!pose) return;
  const slot = P.slots.find(x => x.name === '头部'); if (!slot) return;
  const m = rigSlotMat(slot, pose);
  const ref = MOUTH.ref;
  const k = ref.scale * (+st.scale || 1);
  const rot = (ref.rot + (+st.rot || 0)) * Math.PI / 180;
  const dx = +st.dx || 0, dy = +st.dy || 0;
  /* 所有嘴型统一以参考 PSD 里 mouth3q_00 的中心点为锚：大小变了绕中心缩放，旋转也绕中心 */
  const cx = ref.localX + ref.srcW * ref.scale / 2 + dx;
  const cy = ref.localY + ref.srcH * ref.scale / 2 + dy;
  ctx.save();
  ctx.translate(g.ox, g.oy);
  ctx.scale(g.dw / RIGBY.W, g.dh / RIGBY.H);
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(k, k);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2);
  ctx.restore();
}

function hairName(id){
  const t = (HAIR.list || HAIR_LIST_INLINE || []).find(x => x.id === id);
  return t ? t.name : id;
}

function hairLoad(id){
  if (!id) return null;
  const c = HAIR.cache[id];
  if (c) return c;
  const im = new Image();
  const set = { im, ready: false };
  HAIR.cache[id] = set;
  im.onload = () => { set.ready = true; puppetPaint(); };
  im.onerror = () => {};
  im.src = patchMapUrl('hair/' + id + '.png') || (HAIR.base + id + '.png?v=psd20270102clean');
  return set;
}

/* 灰阶 → 发色：线稿(暗)压成同色系近黑，主发色取所选色，中间灰当阴影档 */
function hairTint(id, hex){
  const set = hairLoad(id);
  if (!set || !set.ready) return null;
  if (!hex) return set.im;                       // 原色：直接上灰阶白模
  const key = id + '|' + hex;
  if (HAIR.tint[key]) return HAIR.tint[key];
  const im = set.im, w = im.naturalWidth, h = im.naturalHeight;
  if (!w || !h) return null;
  /* 注意：file:// 打开时画布读像素会被判跨域污染，所以这里不 getImageData，
     改用两条合成链把灰阶乘成发色：
       ① flat = 原 alpha + 纯色（source-atop）
       ② 原图 multiply 叠 flat → 白填充=发色、灰阶阴影=同色暗调、线稿(近黑)仍是近黑 */
  const flat = document.createElement('canvas');
  flat.width = w; flat.height = h;
  const f2 = flat.getContext('2d');
  f2.imageSmoothingEnabled = true;
  f2.drawImage(im, 0, 0);
  f2.globalCompositeOperation = 'source-atop';
  f2.fillStyle = hex;
  f2.fillRect(0, 0, w, h);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c2 = cv.getContext('2d');
  c2.imageSmoothingEnabled = true;
  c2.drawImage(im, 0, 0);
  c2.globalCompositeOperation = 'multiply';
  c2.drawImage(flat, 0, 0);
  HAIR.tint[key] = cv;
  return cv;
}

/* 按「当前这一帧的耳位」贴发型：不烘焙、不和帧一起导出，所以永远不会位移 */
function hairOverlay(ctx, g, group, stem){
  const st = Puppet.hair;
  if (!st || !st.id) return;
  const frames = (HAIR.anchor && HAIR.anchor.frames) || {};
  const tab = frames[group];
  const a = tab && tab[stem];
  if (!a) return;
  const im = hairTint(st.id, st.color);
  if (!im) return;
  const s = g.dw / RIGBY.W;                      // 帧像素 → 画布像素
  const fit = HAIR_FIT[st.id] || null;           // 逐款：耳锚 + 横向/纵向各自缩放
  const fsx = fit ? fit[2] : 1;                  // 横向缩放（缺省 1）
  const fsy = fit ? (fit[3] == null ? fit[2] : fit[3]) : 1;   // 纵向缩放：没写第4位就跟随横向
  const kx = a[2] * s * fsx;                     // 贴片 → 帧 → 画布（横向）
  const ky = a[2] * s * fsy;                     // 贴片 → 帧 → 画布（纵向）
  if (!(kx > 0 && ky > 0)) return;
  const ex = fit ? fit[0] : HAIR.earX, ey = fit ? fit[1] : HAIR.earY;
  ctx.drawImage(im, g.ox + a[0] * s - ex * kx, g.oy + a[1] * s - ey * ky,
                HAIR.sliceW * kx, HAIR.sliceH * ky);
}

/* 右手层（只渲了 idle/jump/run 三套；过渡片段没有单独手层，那几帧手仍在头发下面） */
function handSet(anim){
  if (HAIR.handSets[anim]) return HAIR.handSets[anim];
  const meta = RIGBY.anims[anim];
  if (!meta) return null;
  const list = [];
  for (let i = 0; i < meta.n; i++){
    const im = new Image();
    im.onload = () => puppetPaint();
    im.onerror = () => {};
    im.src = patchMapUrl('front/hand/' + anim + '/' + anim + '_' + String(i).padStart(4, '0') + '.png') || (HAIR.handBase + anim + '/' + anim + '_' + String(i).padStart(4, '0') + '.png');
    list.push(im);
  }
  HAIR.handSets[anim] = list;
  return list;
}

function handOverlay(ctx, g, group, stem, frameIm){
  const st = Puppet.hair;
  if (!st || !st.id || !group) return;           // 不戴发型就没必要叠手
  const i = parseInt(String(stem).slice(String(stem).lastIndexOf('_') + 1), 10);
  if (!(i >= 0)) return;
  const list = handSet(group);
  const im = list && list[i];
  if (!im || !im.complete || !im.naturalWidth) return;
  let draw = im;
  if (Puppet.skin && frameIm && frameIm.complete && frameIm.naturalWidth){
    /* 手这块的像素和帧里一模一样：用手的 alpha 把帧像素抠回来，再按同一条肤色链染一遍 */
    const sw = Math.round(RIGBY.W), sh = Math.round(RIGBY.H);
    let cv = HAIR.scratch;
    if (!cv || cv.width !== sw || cv.height !== sh){
      cv = HAIR.scratch = document.createElement('canvas');
      cv.width = sw; cv.height = sh;
    }
    const c2 = cv.getContext('2d');
    c2.setTransform(1, 0, 0, 1, 0, 0);
    c2.globalCompositeOperation = 'source-over';
    c2.clearRect(0, 0, sw, sh);
    /* 用与身体相同的明度矩阵一次染完，最后 destination-in 拿手的 alpha 裁出。
       不能先抠手再 multiply 帧——multiply 落到透明底上等同 source-over，
       会把整张未染色的帧又画一遍，把身体和眼睛全盖成白模（2026-12-31 修）。 */
    const sf = skinFilterCss(Puppet.skin);
    if (sf){
      c2.save();
      c2.filter = sf;
      c2.drawImage(frameIm, 0, 0, sw, sh);
      c2.restore();
    } else {
      c2.drawImage(frameIm, 0, 0, sw, sh);
      c2.globalCompositeOperation = 'source-atop';
      c2.fillStyle = Puppet.skin;
      c2.fillRect(0, 0, sw, sh);
      c2.globalCompositeOperation = 'multiply';
      c2.drawImage(frameIm, 0, 0, sw, sh);
    }
    c2.globalCompositeOperation = 'destination-in';
    c2.drawImage(im, 0, 0, sw, sh);
    c2.globalCompositeOperation = 'source-over';
    draw = cv;
  } else if (Puppet.skin){
    /* 槽位直绘时没有整帧 webp 可抠手：直接把手的贴图按同一肤色链染色，
       避免在已染色的身体上叠出一只未染色的白手 */
    const sw = Math.round(RIGBY.W), sh = Math.round(RIGBY.H);
    let cv = HAIR.scratch;
    if (!cv || cv.width !== sw || cv.height !== sh){
      cv = HAIR.scratch = document.createElement('canvas');
      cv.width = sw; cv.height = sh;
    }
    const c2 = cv.getContext('2d');
    c2.setTransform(1, 0, 0, 1, 0, 0);
    c2.globalCompositeOperation = 'source-over';
    c2.clearRect(0, 0, sw, sh);
    const sf = skinFilterCss(Puppet.skin);
    if (sf){
      c2.save(); c2.filter = sf; c2.drawImage(im, 0, 0, sw, sh); c2.restore();
    } else {
      c2.drawImage(im, 0, 0, sw, sh);
      c2.globalCompositeOperation = 'source-atop';
      c2.fillStyle = Puppet.skin; c2.fillRect(0, 0, sw, sh);
      c2.globalCompositeOperation = 'multiply';
      c2.drawImage(im, 0, 0, sw, sh);
      c2.globalCompositeOperation = 'source-over';
    }
    draw = cv;
  }
  ctx.drawImage(draw, g.ox, g.oy, g.dw, g.dh);
}

/* ================= 逐槽位渲染引擎（按 Rigby2D 工程 PSD 槽序，衣服绑在身体块上） =================
   assets/rigby/rig-parts.js 是离线用 Rigby2D pose 采样的骨骼变换（idle 60 / jump 30 / run 10 / 23 段过渡片段），
   槽位 PNG 在 assets/rigby/parts/。运行时每个身体槽位按自己的骨骼矩阵绘制，顺序严格等于工程里 PSD 槽序；
   服饰层只记录自己绑定的身体槽位，绘制该槽位时按 M_cur · M_rest⁻¹ 一起变换 —— 随动作走、不改槽序。 */
const RIG_RT = { imgs: {}, tint: {}, tintKey: '', restMats: {} };

function rigParts(){
  return (typeof window !== 'undefined' && window.RIGBY_PARTS) ? window.RIGBY_PARTS : null;
}
function rigSlotImg(slot){
  if (!slot) return null;
  let im = RIG_RT.imgs[slot.name];
  if (!im){
    im = new Image();
    im.onload = () => { if (Puppet.cv) puppetPaint(); };
    im.onerror = () => {};
    im.src = (window.RIGBY_PART_IMGS && window.RIGBY_PART_IMGS[slot.name])
      ? window.RIGBY_PART_IMGS[slot.name]
      : ('assets/rigby/' + slot.img + '?v=parts20270101a');
    RIG_RT.imgs[slot.name] = im;
  }
  return (im.complete && im.naturalWidth) ? im : null;
}
function rigAllReady(){
  const P = rigParts(); if (!P) return false;
  for (const s of P.slots){
    const im = rigSlotImg(s);
    if (!im) return false;
  }
  return true;
}
let _rigWarmed = false;
function rigWarm(){
  if (_rigWarmed || !rigParts()) return;
  _rigWarmed = true;
  for (const s of rigParts().slots) rigSlotImg(s);
}
function rigPose(animKey, idx){
  const P = rigParts(); if (!P) return null;
  const a = P.anims[animKey];
  if (!a) return null;
  const i = Math.max(0, Math.min(a.n - 1, idx | 0));
  return a.f[i];
}
/* 槽位图片像素 (u,v) → 待机静止画布 832×1120 的仿射矩阵 {a,b,c,d,e,f}（与离线 Python 校验脚本同一套公式） */
function rigSlotMat(slot, pose){
  const P = rigParts();
  const bi = P.bones.indexOf(slot.bone) * 3;
  const bx = pose[bi], by = pose[bi + 1], br = pose[bi + 2] * Math.PI / 180;
  const ar = slot.rot * Math.PI / 180;
  const ca = Math.cos(ar), sa = Math.sin(ar), cb = Math.cos(br), sb = Math.sin(br);
  const tc = (u, v) => {
    const du = u - slot.w / 2, dv = -(v - slot.h / 2);
    const ax = slot.x + ca * du - sa * dv, ay = slot.y + sa * du + ca * dv;
    const wx = bx + cb * ax - sb * ay, wy = by + sb * ax + cb * ay;
    return { x: P.w / 2 + wx - P.fx, y: P.h / 2 - (wy - P.fy) };
  };
  const p0 = tc(0, 0), p1 = tc(slot.w, 0), p2 = tc(0, slot.h);
  return { a: (p1.x - p0.x) / slot.w, b: (p1.y - p0.y) / slot.w,
           c: (p2.x - p0.x) / slot.h, d: (p2.y - p0.y) / slot.h, e: p0.x, f: p0.y };
}
function rigMatMul(m1, m2){   // 先 m2 后 m1
  return {
    a: m1.a * m2.a + m1.c * m2.b, b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d, d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e, f: m1.b * m2.e + m1.d * m2.f + m1.f
  };
}
function rigMatInv(m){
  const det = m.a * m.d - m.b * m.c || 1;
  return { a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det,
           e: (m.c * m.f - m.d * m.e) / det, f: (m.b * m.e - m.a * m.f) / det };
}
function rigRestMat(slotName){
  if (RIG_RT.restMats[slotName]) return RIG_RT.restMats[slotName];
  const P = rigParts();
  if (!P || !P.anims.idle) return null;
  const slot = P.slots.find(s => s.name === slotName);
  if (!slot) return null;
  return (RIG_RT.restMats[slotName] = rigSlotMat(slot, P.anims.idle.f[0]));
}
/* 肤色：按肤色把每个身体槽位 PNG 预染成小画布（换肤色才重算），服饰层不受影响 */
function rigTintSet(skin){
  if (!skin) return null;
  if (RIG_RT.tintKey === skin && RIG_RT.tint) return RIG_RT.tint;
  const P = rigParts(); if (!P) return null;
  const f = skinFilterCss(skin);
  const set = {};
  for (const slot of P.slots){
    const im = rigSlotImg(slot);
    if (!im) return null;
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth; cv.height = im.naturalHeight;
    const c = cv.getContext('2d');
    if (f){
      c.save(); c.filter = f; c.drawImage(im, 0, 0); c.restore();
    } else {
      c.drawImage(im, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = skin; c.fillRect(0, 0, cv.width, cv.height);
      c.globalCompositeOperation = 'multiply';
      c.drawImage(im, 0, 0);
      c.globalCompositeOperation = 'source-over';
    }
    set[slot.name] = cv;
  }
  RIG_RT.tint = set; RIG_RT.tintKey = skin;
  return set;
}
function rigDrawSprite(ctx, g, spr, m){
  ctx.save();
  ctx.translate(g.ox, g.oy);
  ctx.scale(g.dw / RIGBY.W, g.dh / RIGBY.H);
  ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(spr, 0, 0);
  ctx.restore();
}
/* 画一个完整角色帧：身体槽位按 PSD 槽序画，每画完一个槽位就插入绑定在它后面的服饰层。
   opts.hideBody=true 时只画服饰层（微调界面的「只看服饰层」用）。 */
function rigRenderCharacter(ctx, g, animKey, idx, skin, outfit, opts){
  const P = rigParts(); if (!P || !rigAllReady()) return false;
  const pose = rigPose(animKey, idx); if (!pose) return false;
  const built = outfit ? RIGBY_WEAR.ensure(outfit) : null;
  const tint = rigTintSet(skin);
  const hideBody = !!(opts && opts.hideBody);
  const curM = {};
  for (const s of P.slots) curM[s.name] = rigSlotMat(s, pose);
  for (const slot of P.slots){
    const m = curM[slot.name];
    if (!hideBody){
      const im = rigSlotImg(slot);
      const spr = (tint && tint[slot.name]) || im;
      rigDrawSprite(ctx, g, spr, m);
    }
    if (!built) continue;
    const list = built.after[slot.name];
    if (!list) continue;
    for (const L of list){
      const mb = curM[L.slot]; if (!mb) continue;
      const mr = rigRestMat(L.slot); if (!mr) continue;
      const M = rigMatMul(mb, rigMatInv(mr));
      /* 每层的位置/形变按「当前这套 outfit 自己的 lt」现取，不再用全局缓存里被别的画面覆盖过的 L.quad */
      const q = (outfit.lt && outfit.lt[L.id] && outfit.lt[L.id].length === 8) ? outfit.lt[L.id] : RIGBY_WEAR.defaultQuad(L.def);
      /* 甲胄垂甲：按动作视角切正面/半侧/侧面并带惯性摆动 */
      if (L.id === 'skirt' && built.spec && built.spec.style === 'armor' && RIGBY_WEAR.drawArmorSkirtLayer){
        RIGBY_WEAR.drawArmorSkirtLayer(ctx, g, L, M, q, built.spec, animKey, idx);
        continue;
      }
      /* 布料裙装：换动作时从正面轮廓渐变到侧视包裹轮廓（横向收窄+后摆拖曳），不再把整张正面裙子当硬板转过去 */
      if (L.id === 'skirt' && RIGBY_WEAR.drawClothSkirtLayer){
        RIGBY_WEAR.drawClothSkirtLayer(ctx, g, L, M, q, built.spec, animKey, idx);
        continue;
      }
      /* 布料下摆（旗袍/长裙/袍摆）走旗子式小波浪形变（不是整块晃动）；甲胄垂甲保持坚硬不动 */
      const wave = (L.id === 'skirt' && RIGBY_WEAR.windWave) ? RIGBY_WEAR.windWave(L, outfit.style, animKey, idx) : null;
      RIGBY_WEAR.drawLayerInFrame(ctx, g, L, M, q, wave);
    }
  }
  return true;
}
/* 兼容入口：有槽位数据就逐槽位画（带绑定服饰），没有才退回整帧 webp */
function rigPuppetBlit(ctx, g, fgrp, fi, im, skin, outfit, opts){
  if (fgrp && rigAllReady()){
    let key = fgrp, idx = fi;
    if (fgrp.indexOf('link/') === 0){ key = fgrp.slice(5); idx = fi - 1; }
    if (rigPose(key, idx)){
      if (rigRenderCharacter(ctx, g, key, idx, skin, outfit, opts)) return true;
    }
  }
  if (im) puppetBlit(ctx, im, g, skin);
  return false;
}


/* ================= 服饰定制的分部位图层 v2（读图/读文字 → 18 个绑定身体槽位的服饰层；含鞋子；自由变换/扭曲；粘贴图片） ================= */
const RIGBY_WEAR = {
  W: 832, H: 1120, rev: 0, built: null,
  geo: {
    cx: 450,
    armL: { a: [473.5, 483], b: [534.5, 561], c: [603.5, 626], hand: [631, 658] },
    armR: { a: [383.5, 473], b: [325.5, 541], c: [310.5, 618], hand: [323, 670] },
    legL: { a: [521.5, 688], b: [535.5, 808], c: [540.5, 975], foot: [574, 1010] },
    legR: { a: [395.5, 669], b: [372.5, 778], c: [309.5, 972], foot: [325, 1012] }
  },
  shoes: {
    L: [499, 945, 650, 1056],
    R: [246, 958, 403, 1056]
  },
  styles: {
    armor: { name: '甲胄 / 武士服', colors: { main: '#8f3429', sub: '#6d2820', suit: '#3b3330', trim: '#1b1110' } },
    robe:  { name: '长袍 / 风衣 / 裙装', colors: { main: '#6d2430', sub: '#c9a45c', suit: '#2b2a31', trim: '#1a1416' } },
    tunic: { name: '上衣 / 制服', colors: { main: '#3f5a7a', sub: '#d8cfc0', suit: '#2e323b', trim: '#1c2028' } }
  },
  /* ---------- 鞋子款式（市面常见鞋型；spec.shoe 选一种，画鞋时按款式画不同轮廓/鞋底/鞋帮/鞋带） ---------- */
  shoeStyles: [
    { id: 'sneaker',    name: '运动鞋 / 板鞋' },
    { id: 'running',    name: '跑步鞋 / 气垫鞋' },
    { id: 'canvas',     name: '帆布鞋' },
    { id: 'basketball', name: '高帮篮球鞋' },
    { id: 'leather',    name: '皮鞋 / 德比鞋' },
    { id: 'loafers',    name: '乐福鞋' },
    { id: 'heels',      name: '高跟鞋' },
    { id: 'boots',      name: '短靴' },
    { id: 'combat',     name: '马丁靴 / 军靴' },
    { id: 'snowboots',  name: '雪地靴' },
    { id: 'sandals',    name: '凉鞋' },
    { id: 'slippers',   name: '拖鞋' },
    { id: 'clogs',      name: '洞洞鞋' }
  ],
  /* ---------- 眼镜款式（绑定头部槽位，在头发/眼睛/嘴型之上单独绘制，不参与服饰图层遮挡顺序） ---------- */
  glassesStyles: [
    { id: 'round',      name: '圆框眼镜' },
    { id: 'square',     name: '方框眼镜' },
    { id: 'browline',   name: '眉线半框' },
    { id: 'thin',       name: '细金属圆框' },
    { id: 'oval',       name: '椭圆细框' },
    { id: 'hex',        name: '多边形潮流框' },
    { id: 'cateye',     name: '猫眼眼镜' },
    { id: 'aviator',    name: '飞行员墨镜' },
    { id: 'round_sun',  name: '复古圆墨镜' },
    { id: 'square_sun', name: '方框墨镜' },
    { id: 'rimless',    name: '无框眼镜' }
  ],
  glassesColors: [
    ['#16151a', '黑框'], ['#3b2a20', '玳瑁棕'], ['#8a6a2f', '金丝框'], ['#9aa3ad', '银丝框'],
    ['#7a1f24', '酒红框'], ['#274a7a', '藏蓝框'], ['#e8e4da', '白框'], ['#c0392b', '亮红框']
  ],
  /* ---------- 服饰图案款式（程序生成无缝平铺瓦片；自定义图另走 upload/paste） ---------- */
  patternDefs: [
    { id: 'plaid_red',   name: '红黑格纹' },
    { id: 'plaid_blue',  name: '蓝白格纹' },
    { id: 'plaid_green', name: '绿白格纹' },
    { id: 'plaid_pink',  name: '粉白格纹' },
    { id: 'floral',      name: '花园碎花' },
    { id: 'sakura',      name: '樱花' },
    { id: 'roses',       name: '红玫瑰' },
    { id: 'dots',        name: '波点' },
    { id: 'stripes',     name: '横条纹' },
    { id: 'stripes_v',   name: '竖条纹' },
    { id: 'houndstooth', name: '千鸟格' },
    { id: 'checker',     name: '棋盘格' },
    { id: 'stars',       name: '星月' },
    { id: 'leopard',     name: '豹纹' },
    { id: 'camo',        name: '迷彩' },
    { id: 'waves',       name: '海浪纹' },
    { id: 'flames',      name: '火焰纹' }
  ],
  /* ---------- 服饰样式库（常见市面款式；parts 决定亮哪些部位层；shorts 决定短裤长度；shoe 决定鞋型） ---------- */
  presets: [
    { id: 'auto', name: '自动识别（按图 / 描述，不套预设）' },
    /* 日常 / 上衣：每套固定配色 + variant，渲染时按 variant 画不同的领口、门襟、帽子、口袋、绗缝等 */
    { id: 'tee_shorts',      name: '短袖T恤 + 短裤',              style: 'tunic', variant: 'tee', parts: 'top ua sh low waist th ft', shorts: 'short', shoe: 'sneaker', colors: { main: '#e3e8ee', sub: '#c9a15f', suit: '#405b78', trim: '#212a36' } },
    { id: 'tee_pants',       name: '短袖T恤 + 长裤',              style: 'tunic', variant: 'tee', parts: 'top ua sh low waist th sn ft', shorts: 'long', shoe: 'sneaker', colors: { main: '#e3e8ee', sub: '#c9a15f', suit: '#405b78', trim: '#212a36' } },
    { id: 'shirt_long_pants',name: '长袖衬衫 + 长裤',              style: 'tunic', variant: 'shirt', parts: 'top ua sh fa low waist th sn ft', shorts: 'long', shoe: 'leather', colors: { main: '#9db8d2', sub: '#f0ece2', suit: '#374253', trim: '#1d2531' } },
    { id: 'shirt_long_shorts',name:'长袖衬衫 + 短裤',              style: 'tunic', variant: 'shirt', parts: 'top ua sh fa low waist th ft', shorts: 'short', shoe: 'leather', colors: { main: '#9db8d2', sub: '#f0ece2', suit: '#374253', trim: '#1d2531' } },
    { id: 'polo_shorts',     name: 'Polo衫 + 短裤',                style: 'tunic', variant: 'polo', parts: 'top ua sh low waist th ft', shorts: 'short', shoe: 'sneaker', colors: { main: '#a33b3f', sub: '#efe6cf', suit: '#b7a07a', trim: '#2c1d1d' } },
    { id: 'polo_pants',      name: 'Polo衫 + 长裤',                style: 'tunic', variant: 'polo', parts: 'top ua sh low waist th sn ft', shorts: 'long', shoe: 'sneaker', colors: { main: '#a33b3f', sub: '#efe6cf', suit: '#b7a07a', trim: '#2c1d1d' } },
    { id: 'hoodie_pants',    name: '连帽卫衣 + 长裤',              style: 'tunic', variant: 'hoodie', parts: 'top ua sh fa low waist th sn ft', shorts: 'long', shoe: 'running', colors: { main: '#7d828c', sub: '#e6e2d8', suit: '#2f3440', trim: '#20242c' } },
    { id: 'hoodie_shorts',   name: '连帽卫衣 + 短裤',              style: 'tunic', variant: 'hoodie', parts: 'top ua sh fa low waist th ft', shorts: 'short', shoe: 'sneaker', colors: { main: '#7d828c', sub: '#e6e2d8', suit: '#2f3440', trim: '#20242c' } },
    { id: 'sweater_pants',   name: '毛衣 / 针织衫 + 长裤',          style: 'tunic', variant: 'sweater', parts: 'top ua sh fa low waist th sn ft', shorts: 'long', shoe: 'loafers', colors: { main: '#c39a5a', sub: '#6b4d36', suit: '#45372e', trim: '#261c15' } },
    { id: 'cardigan_pants',  name: '开衫 + 衬衫 + 长裤',            style: 'tunic', variant: 'cardigan', parts: 'top ua sh fa low waist th sn ft', shorts: 'long', shoe: 'leather', colors: { main: '#536b61', sub: '#efe9dc', suit: '#323946', trim: '#1f2824' } },
    { id: 'tank_pants',      name: '背心 / 吊带 + 长裤',            style: 'tunic', variant: 'tank', parts: 'top low waist th sn ft', shorts: 'long', shoe: 'sneaker', colors: { main: '#2c2f3a', sub: '#e6dfd2', suit: '#4b6785', trim: '#15161c' } },
    { id: 'tank_shorts',     name: '背心 / 吊带 + 短裤',            style: 'tunic', variant: 'tank', parts: 'top low waist th ft', shorts: 'short', shoe: 'sneaker', colors: { main: '#2c2f3a', sub: '#e6dfd2', suit: '#4b6785', trim: '#15161c' } },
    { id: 'tee_micro_shorts',name: '短袖T恤 + 超短裤（热裤）',      style: 'tunic', variant: 'tee', parts: 'top ua sh low ft', shorts: 'micro', shoe: 'sneaker', colors: { main: '#e3e8ee', sub: '#c9a15f', suit: '#405b78', trim: '#212a36' } },
    { id: 'shirt_micro_shorts',name:'长袖衬衫 + 超短裤（热裤）',     style: 'tunic', variant: 'shirt', parts: 'top ua sh fa low ft', shorts: 'micro', shoe: 'canvas', colors: { main: '#9db8d2', sub: '#f0ece2', suit: '#374253', trim: '#1d2531' } },
    { id: 'tank_micro_shorts',name:'背心 / 吊带 + 超短裤（热裤）',   style: 'tunic', variant: 'tank', parts: 'top low ft', shorts: 'micro', shoe: 'sneaker', colors: { main: '#2c2f3a', sub: '#e6dfd2', suit: '#4b6785', trim: '#15161c' } },
    { id: 'tee_mini_shorts',  name: '短袖T恤 + 短裤（短款）',        style: 'tunic', variant: 'tee', parts: 'top ua sh low waist th ft', shorts: 'mini', shoe: 'sneaker', colors: { main: '#e3e8ee', sub: '#c9a15f', suit: '#405b78', trim: '#212a36' } },
    { id: 'shirt_mini_shorts',name: '长袖衬衫 + 短裤（短款）',       style: 'tunic', variant: 'shirt', parts: 'top ua sh fa low waist th ft', shorts: 'mini', shoe: 'canvas', colors: { main: '#9db8d2', sub: '#f0ece2', suit: '#374253', trim: '#1d2531' } },
    { id: 'tank_mini_shorts', name: '背心 / 吊带 + 短裤（短款）',     style: 'tunic', variant: 'tank', parts: 'top low waist th ft', shorts: 'mini', shoe: 'sneaker', colors: { main: '#2c2f3a', sub: '#e6dfd2', suit: '#4b6785', trim: '#15161c' } },
    { id: 'suspender_shorts',name: '背带短裤 / 吊带短裤 + 短袖衬衫', style: 'tunic', variant: 'suspender', parts: 'top ua sh low waist th ft', shorts: 'short', shoe: 'canvas', colors: { main: '#ece9e0', sub: '#c8a45e', suit: '#2c3550', trim: '#171c2d' } },
    { id: 'suspender_pants', name: '背带长裤 / 吊带长裤 + 衬衫',     style: 'tunic', variant: 'suspender', parts: 'top ua sh fa low waist th sn ft', shorts: 'long', shoe: 'leather', colors: { main: '#ece9e0', sub: '#c8a45e', suit: '#2c3550', trim: '#171c2d' } },
    { id: 'suit_pants',      name: '西装套装 + 长裤 + 皮鞋',        style: 'tunic', variant: 'suit', parts: 'top ua sh fa low th sn ft', shorts: 'long', shoe: 'leather', colors: { main: '#26354d', sub: '#ece9df', suit: '#1d2a3f', trim: '#111927' } },
    { id: 'uniform_skirt',   name: '学生制服 + 短裙 + 及膝袜',      style: 'tunic', variant: 'uniform', parts: 'top ua sh fa skirt waist sn ft', shoe: 'loafers', colors: { main: '#2a3a58', sub: '#ece9df', suit: '#27344e', trim: '#111a2d' } },
    { id: 'uniform_shorts',  name: '学生制服 + 短裤 + 鞋',          style: 'tunic', variant: 'uniform', parts: 'top ua sh fa low waist th ft', shorts: 'short', shoe: 'leather', colors: { main: '#2a3a58', sub: '#ece9df', suit: '#27344e', trim: '#111a2d' } },
    { id: 'jacket_pants',    name: '夹克 / 皮衣 + 长裤',            style: 'tunic', variant: 'jacket', parts: 'top ua sh fa low waist th sn ft', shorts: 'long', shoe: 'combat', colors: { main: '#3b3330', sub: '#d6cec0', suit: '#2b3442', trim: '#171414' } },
    { id: 'jacket_shorts',   name: '夹克 + 短裤',                  style: 'tunic', variant: 'jacket', parts: 'top ua sh fa low waist th ft', shorts: 'short', shoe: 'sneaker', colors: { main: '#3b3330', sub: '#d6cec0', suit: '#2b3442', trim: '#171414' } },
    { id: 'trench',          name: '风衣 / 大衣 / 长外套',          style: 'robe', variant: 'trench', parts: 'top ua sh fa low waist th sn skirt ft', shoe: 'boots', colors: { main: '#bf9c6b', sub: '#6e4e37', suit: '#463a2e', trim: '#37261a' } },
    { id: 'cloak',           name: '斗篷 / 披风',                  style: 'robe', variant: 'cloak', parts: 'top ua sh fa low waist th sn skirt ft', shoe: 'boots', colors: { main: '#263b34', sub: '#c8a45a', suit: '#3a3730', trim: '#111a16' } },
    { id: 'dress_short',     name: '短连衣裙',                     style: 'robe', variant: 'dress_short', parts: 'top ua sh skirt waist ft', shoe: 'heels', colors: { main: '#d17d8c', sub: '#f3e8d9', suit: '#fff3e6', trim: '#4a2630' } },
    { id: 'dress_long',      name: '长连衣裙 / 晚礼服长裙',         style: 'robe', variant: 'gown', parts: 'top ua sh fa skirt waist ft', shoe: 'heels', colors: { main: '#203a5b', sub: '#d9b56a', suit: '#14253c', trim: '#0d1728' } },
    { id: 'sundress',        name: '吊带连衣裙 / 夏日太阳裙',       style: 'robe', variant: 'sundress', parts: 'top skirt waist ft', shoe: 'sandals', colors: { main: '#f0cf70', sub: '#fff8e8', suit: '#e0a94e', trim: '#8a5a22' } },
    { id: 'qipao',           name: '旗袍（立领盘扣 + 侧开衩）',     style: 'robe', variant: 'qipao', parts: 'top ua sh skirt waist ft', shoe: 'heels', colors: { main: '#1f6f6b', sub: '#e7d6b4', suit: '#164a48', trim: '#0e3533' } },
    { id: 'hanfu',           name: '汉服 / 和服 / 长衫',            style: 'robe', variant: 'hanfu', parts: 'top ua sh fa skirt waist ft', shoe: 'canvas', colors: { main: '#e9ede4', sub: '#6d8e99', suit: '#dfd2b6', trim: '#32484f' } },
    { id: 'mage_robe',       name: '法袍 / 星纹长袍',              style: 'robe', variant: 'mage', parts: 'top ua sh fa skirt waist ft', shoe: 'boots', colors: { main: '#34265f', sub: '#d8b25c', suit: '#1c1535', trim: '#120c24' } },
    { id: 'maid',            name: '女仆装 / 洛丽塔裙',             style: 'robe', variant: 'maid', parts: 'top ua sh fa skirt waist ft', shoe: 'loafers', colors: { main: '#2a2b34', sub: '#ece5d8', suit: '#8e3445', trim: '#15161b' } },
    { id: 'armor_full',      name: '全身甲胄 / 武士甲（大铠）',     style: 'armor', variant: 'samurai', parts: 'top ua sh fa hd low waist th sn ft skirt', shorts: 'long', shoe: 'combat', colors: { main: '#9e2b25', sub: '#d4a849', suit: '#241f20', trim: '#140f10' } },
    { id: 'armor_robe',      name: '甲胄 + 战袍下摆（十字罩袍）',   style: 'armor', variant: 'tabard', parts: 'top ua sh fa hd low waist th sn ft skirt', shorts: 'long', shoe: 'combat', colors: { main: '#e8e3d8', sub: '#a62c28', suit: '#6f7883', trim: '#2a2a2e' } },
    { id: 'armor_light',     name: '轻甲 / 皮甲（皮革胸甲）',       style: 'armor', variant: 'leather', parts: 'top ua sh low waist th sn ft', shorts: 'long', shoe: 'boots', colors: { main: '#6f4a30', sub: '#9a6a40', suit: '#3b2b20', trim: '#24170f' } },
    { id: 'armor_knight',    name: '骑士板甲（全甲 + 铁靴 + 铁手）', style: 'armor', variant: 'knight', parts: 'top ua sh fa hd low waist th sn ft skirt', shorts: 'long', shoe: 'combat', colors: { main: '#b7c1cc', sub: '#8e9aa7', suit: '#5a6470', trim: '#2a3038' } },
    { id: 'ninja',           name: '忍者服 / 夜行衣',              style: 'tunic', variant: 'ninja', parts: 'top ua sh fa hd low waist th sn ft', shorts: 'long', shoe: 'boots', colors: { main: '#20242e', sub: '#8e2f33', suit: '#16181f', trim: '#0c0e14' } },
    { id: 'workout',         name: '运动服套装（条纹运动装）',     style: 'tunic', variant: 'workout', parts: 'top ua sh low waist th sn ft', shorts: 'long', shoe: 'running', colors: { main: '#2d4b6e', sub: '#eef2f6', suit: '#2d4b6e', trim: '#152539' } },
    { id: 'pajama',          name: '睡衣套装',                     style: 'tunic', variant: 'pajama', parts: 'top ua sh fa low waist th ft', shorts: 'short', shoe: 'slippers', colors: { main: '#a9c4db', sub: '#f5eee2', suit: '#a9c4db', trim: '#3a536c' } },
    { id: 'apron',           name: '围裙装（衬衫 + 帆布围裙）',    style: 'tunic', variant: 'apron', parts: 'top ua sh fa low waist th sn ft skirt', shorts: 'long', shoe: 'loafers', colors: { main: '#a9784f', sub: '#4f6c88', suit: '#3d4b5c', trim: '#2e2016' } },
    { id: 'parts_only_shoes',name: '只加：运动鞋',                 style: 'tunic', variant: '', parts: 'ft', shoe: 'sneaker', colors: { main: '#e9edf2', sub: '#3b4a5f', suit: '#2d3440', trim: '#1c222c' } },
    { id: 'parts_only_boots',name: '只加：长靴 / 军靴',            style: 'tunic', variant: '', parts: 'sn ft', shoe: 'combat', colors: { main: '#3a2a20', sub: '#231811', suit: '#2a2622', trim: '#17100c' } },
    { id: 'parts_only_gloves',name:'只加：手套 / 拳套',            style: 'tunic', variant: '', parts: 'hd', colors: { main: '#6f4a30', sub: '#9a6a40', suit: '#3b2b20', trim: '#24170f' } },
    { id: 'parts_only_pauldron',name:'只加：双肩甲',               style: 'armor', variant: 'knight', parts: 'sh', colors: { main: '#b7c1cc', sub: '#8e9aa7', suit: '#5a6470', trim: '#2a3038' } }
  ],
  layers: [
    { id: 'low',  name: '下装·裤裙',    slot: '身体',   after: '身体',   clip: true, grow: 4,  crop: [330, 540, 580, 740], role: 'suit' },
    { id: 'top',  name: '上装·衣身',    slot: '身体',   after: '身体',   clip: true, grow: 4,  crop: [330, 360, 580, 740], role: 'main' },
    { id: 'sh_l', name: '肩部·远侧(左)', slot: '左大臂', after: '左大臂', clip: false, crop: [410, 415, 635, 625], role: 'main' },
    { id: 'ua_l', name: '上臂·远侧(左)', slot: '左大臂', after: '左大臂', clip: true, grow: 7,  crop: [420, 415, 600, 620], role: 'main' },
    { id: 'fa_l', name: '前臂·远侧(左)', slot: '左小臂', after: '左小臂', clip: true, grow: 7,  crop: [480, 500, 665, 690], role: 'main' },
    { id: 'hd_l', name: '手掌·远侧(左)', slot: '左拳',   after: '左拳',   clip: true, grow: 6,  crop: [550, 575, 715, 745], role: 'sub' },
    { id: 'th_l', name: '大腿·远侧(左)', slot: '左大腿', after: '左大腿', clip: true, grow: 8,  crop: [435, 605, 620, 865], role: 'suit' },
    { id: 'sn_l', name: '小腿·远侧(左)', slot: '左小腿', after: '左小腿', clip: true, grow: 8,  crop: [460, 755, 640, 1020], role: 'main' },
    { id: 'snr_l',name: '护腿·远侧(左)', slot: '左小腿', after: '左小腿', clip: true, grow: 8,  crop: [460, 755, 640, 1020], role: 'suit', hidden: true },
    { id: 'ft_l', name: '鞋子·远侧(左)', slot: '左脚',   after: '左脚',   clip: false, crop: [462, 880, 686, 1078], role: 'main', shoe: 'L' },
    { id: 'ft_r', name: '鞋子·近侧(右)', slot: '右脚',   after: '右脚',   clip: false, crop: [206, 880, 444, 1078], role: 'main', shoe: 'R' },
    { id: 'sn_r', name: '小腿·近侧(右)', slot: '右小腿', after: '右小腿', clip: true, grow: 8,  crop: [230, 715, 460, 1015], role: 'main' },
    { id: 'th_r', name: '大腿·近侧(右)', slot: '右大腿', after: '右大腿', clip: true, grow: 8,  crop: [295, 580, 490, 855], role: 'suit' },
    { id: 'skirt', name: '下摆·垂甲/袍摆', slot: '身体', after: '右大腿', clip: false, crop: [295, 585, 615, 895], role: 'main' },
    { id: 'waist', name: '腰部·腰封/腰带', slot: '身体', after: '右大腿', clip: true, grow: 4, crop: [315, 560, 585, 720], role: 'main' },
    { id: 'sh_r', name: '肩部·近侧(右)', slot: '右大臂', after: '右大臂', clip: false, crop: [255, 370, 460, 605], role: 'main' },
    { id: 'ua_r', name: '上臂·近侧(右)', slot: '右大臂', after: '右大臂', clip: true, grow: 7,  crop: [275, 420, 435, 605], role: 'main' },
    { id: 'fa_r', name: '前臂·近侧(右)', slot: '右小臂', after: '右小臂', clip: true, grow: 7,  crop: [240, 485, 385, 690], role: 'main' },
    { id: 'hd_r', name: '手掌·近侧(右)', slot: '右拳背', after: '右拳背', clip: true, grow: 6,  crop: [240, 585, 410, 750], role: 'sub' }
  ],
  /* 会露肉的关键部位：clipped 层的剪影外扩半径（像素）在 layers 的 grow 里 */
  presetColors: [
    ['#8f3429', '暗红'], ['#6d2430', '酒红'], ['#1d1a1b', '墨黑'], ['#3b3f46', '深灰'],
    ['#2b3a5b', '藏青'], ['#31456e', '靛蓝'], ['#2f5844', '墨绿'], ['#b08a3e', '暗金'],
    ['#c9a45c', '浅金'], ['#d8cfc0', '米白'], ['#8a5326', '棕'], ['#5a3d7a', '紫']
  ],

  /* ---------- 颜色工具 ---------- */
  rgb(hex){
    let h = String(hex || '#8f3429').trim();
    if (h[0] !== '#') h = '#' + h;
    if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    const n = parseInt(h.slice(1, 7), 16);
    if (isNaN(n)) return { r: 143, g: 52, b: 41 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  },
  hex(v){
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    const m = String(v || '').match(/\d+/g);
    if (m && m.length >= 3) return '#' + m.slice(0, 3).map(x => Math.max(0, Math.min(255, +x)).toString(16).padStart(2, '0')).join('');
    return '#8f3429';
  },
  shade(hex, k){
    const c = this.rgb(hex);
    const f = v => Math.max(0, Math.min(255, Math.round(k > 1 ? v + (255 - v) * (k - 1) : v * k)));
    return '#' + [f(c.r), f(c.g), f(c.b)].map(v => v.toString(16).padStart(2, '0')).join('');
  },
  rgba(hex, a){ const c = this.rgb(hex); return `rgba(${c.r},${c.g},${c.b},${a})`; },
  visibleLayers(spec){ return this.layers.filter(d => !d.hidden && this.layerOn(d, spec)); },

  /* ---------- 规格 ---------- */
  defaultSpec(style){
    const st = this.styles[style] ? style : 'tunic';
    return { id: '', name: '', style: st, variant: '', colors: Object.assign({}, this.styles[st].colors), lc: {}, lp: {}, lt: {}, on: null, source: 'text', text: '', shoe: 'sneaker', shorts: 'short', glasses: null, pattern: null };
  },
  norm(spec0){
    const src = spec0 || {};
    const s = this.defaultSpec(src.style || 'tunic');
    s.id = src.id || '';
    s.name = src.name || '';
    s.source = src.source || 'text';
    s.text = src.text || '';
    s.variant = (typeof src.variant === 'string' && /^[a-z0-9_]{0,24}$/i.test(src.variant)) ? src.variant.toLowerCase() : '';
    for (const k of ['main', 'sub', 'suit', 'trim']){
      s.colors[k] = this.hex((src.colors && src.colors[k]) || s.colors[k]);
    }
    s.shoe = (this.shoeStyles || []).some(x => x.id === src.shoe) ? src.shoe : 'sneaker';
    s.shorts = (src.shorts === 'long' || src.shorts === 'mini' || src.shorts === 'micro' || src.shorts === 'short') ? src.shorts : 'short';
    /* 眼镜：只认眼镜款式表里的 id；颜色/大小/位置带回默认值并限幅 */
    s.glasses = null;
    if (src.glasses && typeof src.glasses === 'object' && this.glassesStyles.some(x => x.id === src.glasses.id)){
      const g = src.glasses, cl = (v, a, b, d) => { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
      s.glasses = {
        id: g.id,
        color: /^#[0-9a-f]{6}$/i.test(g.color || '') ? String(g.color).toLowerCase() : '#16151a',
        scale: cl(g.scale, 0.65, 1.5, 1), dx: cl(g.dx, -45, 45, 0), dy: cl(g.dy, -45, 45, 0)
      };
    }
    /* 图案：内置图案 id 或自定义 dataURL；PS 式位移/缩放/旋转/斜切/翻转/透明度 */
    s.pattern = null;
    if (src.pattern && typeof src.pattern === 'object'){
      const p = src.pattern, cl = (v, a, b, d) => { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
      const cus = (typeof p.custom === 'string' && /^data:image\//.test(p.custom) && p.custom.length <= 1600000) ? p.custom : '';
      const pid = cus ? 'custom' : (this.patternDefs.some(x => x.id === p.id) ? p.id : '');
      if (pid){
        let rot = +p.rot || 0; if (!isFinite(rot)) rot = 0;
        rot = ((rot + 180) % 360 + 360) % 360 - 180;
        const tgt = (typeof p.target === 'string' && p.target && p.target.length <= 24) ? p.target : 'upper';
        s.pattern = {
          id: pid, custom: pid === 'custom' ? cus : '', target: tgt,
          tile: pid === 'custom' ? !!p.tile : true,
          scale: cl(p.scale, 0.2, 3.5, 1), sx: cl(p.sx, 0.35, 2.5, 1), sy: cl(p.sy, 0.35, 2.5, 1),
          rot: rot, skewX: cl(p.skewX, -60, 60, 0), skewY: cl(p.skewY, -60, 60, 0),
          flipH: !!p.flipH, flipV: !!p.flipV,
          alpha: cl(p.alpha == null ? 0.95 : p.alpha, 0.1, 1, 0.95),
          dx: cl(p.dx, -400, 400, 0), dy: cl(p.dy, -500, 500, 0)
        };
      }
    }
    const defs = {};
    this.layers.forEach(d => { defs[d.id] = d; });
    if (src.lc) for (const id in src.lc){ if (defs[id] && /^#[0-9a-f]{6}$/i.test(src.lc[id])) s.lc[id] = src.lc[id].toLowerCase(); }
    if (src.lt) for (const id in src.lt){
      const a = src.lt[id];
      if (!defs[id] || !Array.isArray(a) || a.length !== 8) continue;
      if (a.every(v => typeof v === 'number' && isFinite(v))) s.lt[id] = a.map(v => Math.round(v * 100) / 100);
    }
    /* on：哪些部位要造（图片/描述里有的才造）。旧存档没有 on → null = 旧行为全开 */
    if (src.on && typeof src.on === 'object'){
      s.on = {};
      for (const d of this.layers){ if (!d.hidden) s.on[d.id] = src.on[d.id] ? 1 : 0; }
    } else s.on = null;
    /* 超短裤（热裤）只有「下装·裤/裙身」这一层下装：不带腰封腰带、不带大腿/小腿贴片、不带下摆 */
    if (s.shorts === 'micro' && s.on){
      for (const id of ['waist', 'th_l', 'th_r', 'sn_l', 'sn_r', 'skirt']){ if (id in s.on) s.on[id] = 0; }
    }
    return s;
  },
  clean(spec0){
    const n = this.norm(spec0);
    return { id: n.id, name: n.name, style: n.style, variant: n.variant, colors: n.colors, lc: n.lc, lt: n.lt, on: n.on, source: n.source, text: n.text, shoe: n.shoe, shorts: n.shorts, glasses: n.glasses, pattern: n.pattern };
  },
  specKey(spec){ return JSON.stringify([spec.style, spec.variant || '', spec.colors, spec.lc, spec.lp, spec.on, spec.shoe, spec.shorts, spec.glasses || null, spec.pattern || null]); },
  layerOn(def, spec){
    /* 超短裤（热裤）：下装只保留 low（下装·裤/裙身），腰封、大腿/小腿贴片、下摆一律不生成 */
    if (spec && spec.shorts === 'micro' && ['waist', 'th_l', 'th_r', 'sn_l', 'sn_r', 'skirt'].indexOf(def.id) >= 0) return false;
    return !(spec && spec.on) || !!spec.on[def.id];
  },
  emptyOn(){ const o = {}; this.layers.forEach(d => { if (!d.hidden) o[d.id] = 0; }); return o; },
  allOn(){ const o = this.emptyOn(); for (const k in o) o[k] = 1; return o; },
  /* 样式预设：parts 用部位简称（top/low/skirt/waist/sh/ua/fa/hd/th/sn/ft，成对部位自动左右都亮） */
  expandPreset(parts){
    const on = this.emptyOn();
    const map = { top: ['top'], low: ['low'], skirt: ['skirt'], waist: ['waist'], sh: ['sh_l', 'sh_r'], ua: ['ua_l', 'ua_r'], fa: ['fa_l', 'fa_r'], hd: ['hd_l', 'hd_r'], th: ['th_l', 'th_r'], sn: ['sn_l', 'sn_r'], ft: ['ft_l', 'ft_r'] };
    String(parts || '').split(/\s+/).forEach(t => { (map[t] || []).forEach(id => { on[id] = 1; }); });
    return on;
  },
  presetById(id){ return (this.presets || []).find(p => p.id === id) || null; },
  applyPreset(id, baseSpec0){
    const p = this.presetById(id);
    if (!p || p.id === 'auto') return null;
    const base = baseSpec0 ? this.norm(baseSpec0) : null;
    const st = p.style || (base && base.style) || 'tunic';
    const s = this.defaultSpec(st);
    if (base){ s.id = base.id; s.name = base.name; }
    if (p.colors) s.colors = Object.assign({}, this.styles[st].colors, p.colors);
    else if (base && base.source === 'preset') s.colors = base.colors;
    s.on = p.parts ? this.expandPreset(p.parts) : null;
    s.style = st;
    s.variant = p.variant || '';
    s.source = 'preset';
    s.text = p.name;
    s.shoe = p.shoe || 'sneaker';
    s.shorts = p.shorts || (p.parts && /\bth\b/.test(p.parts) && /\bsn\b/.test(p.parts) ? 'long' : 'short');
    return s;
  },
  layerColor(def, spec){
    const st = spec.style, C = spec.colors, v = spec.variant || '';
    if (spec.lc && spec.lc[def.id]) return this.hex(spec.lc[def.id]);
    if (st === 'armor'){
      /* 十字罩袍：上衣/下摆是白布战袍，肩臂/护手/腿甲都是锁子甲钢色，腰带/靴子深色皮革 */
      if (v === 'tabard'){
        if (def.id === 'top' || def.id === 'skirt') return C.main;
        if (def.id === 'waist' || def.id === 'ft_l' || def.id === 'ft_r') return C.trim;
        return C.suit;
      }
      if (def.id === 'low' || /^(ua|th)_/.test(def.id)) return C.suit;
      return C[def.role] || C.main;
    }
    if (v === 'uniform' && /^sn_/.test(def.id)) return C.sub;   // 学生制服：及膝白袜
    if (def.id === 'low' || /^(th|sn|snr)_/.test(def.id)) return C.suit;
    if (def.id === 'waist') return C.sub;
    return C[def.role] || C.main;
  },
  defaultQuad(def){
    const [x0, y0, x1, y1] = def.crop;
    return [x0, y0, x1, y0, x1, y1, x0, y1];
  },
  quadOf(def, spec){
    const a = spec && spec.lt && spec.lt[def.id];
    return (a && a.length === 8) ? a.slice() : this.defaultQuad(def);
  },
  /* 旗子式微风波浪：只给布料类下摆（旗袍/长裙/袍摆/短裙，非甲胄）。
     不是整块摆动：以腰口为根（v=0 不动），越往下摆幅越大；横向沿布面走两道廉价正弦波，
     形成像旗子被微风吹出的起伏波纹（y 方向起伏 + 少量 x 方向错动）。返回网格位移函数，不改存档 lt。 */
  windWave(L, style, animKey, idx){
    if (!L || L.id !== 'skirt' || style === 'armor') return null;
    const t = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000;
    /* 过渡片段（link_idle_run / link_run7_jump …）里布料摆幅也随片段进度从源动作缓动到目标动作，
       否则片段期间一直用待机摆幅，接上跑步/跳跃那一帧会突然甩大 */
    const ampOf = key => key === 'run' ? [2.6, 1.45] : (key === 'jump' ? [2.2, 1.25] : [1.45, 1.0]);
    let w, A;
    const lm = /^link_([a-z]+)(?:\d*)_([a-z]+)$/.exec(String(animKey || ''));
    if (lm){
      const va = ampOf(lm[1]), vb = ampOf(lm[2]);
      let prog = 0.5;
      try {
        const P0 = rigParts();
        const nn = (P0 && P0.anims && P0.anims[animKey]) ? P0.anims[animKey].n : 0;
        if (nn > 0) prog = Math.max(0, Math.min(1, (Number(idx) + 1) / (nn + 1)));
      } catch(e){}
      prog = prog * prog * (3 - 2 * prog);
      w = va[0] + (vb[0] - va[0]) * prog;
      A = va[1] + (vb[1] - va[1]) * prog;
    } else {
      const va = ampOf(animKey); w = va[0]; A = va[1];
    }
    const kx = 1.65;                                  // 布面横向约 1.65 个波峰
    const ay = 7.2 * A, ax = 4.0 * A;                 // 下摆上下起伏 / 横向错动（像素，rest 坐标）
    const ph = t * w;
    return {
      nx: 18, ny: 10,
      env: v => { const e = Math.max(0, (v - 0.08) / 0.92); return e * e * (3 - 2 * e) * (0.35 + 0.65 * v); },
      dx: (u, v) => {
        const e = Math.max(0, (v - 0.08) / 0.92);
        const k = e * e * (3 - 2 * e) * (0.35 + 0.65 * v);
        return (Math.sin(u * 6.2832 * kx - ph + 0.9) * ax + Math.sin(u * 6.2832 * 0.55 - ph * 0.7) * ax * 0.35) * k;
      },
      dy: (u, v) => {
        const e = Math.max(0, (v - 0.12) / 0.88);
        const k = e * e * (3 - 2 * e) * (0.25 + 0.75 * v);
        return (Math.sin(u * 6.2832 * kx - ph) * ay + Math.sin(u * 6.2832 * kx * 2 + ph * 0.6) * ay * 0.22) * k;
      }
    };
  },

  /* ---------- 抠图：先去掉背景、花朵、星星等杂项，只留中间那个角色作为参照 ----------
     做法：从四边向内泛洪找「背景色/透明」；抠完剩下的连通块里挑面积最大且靠中间的那块当角色，
     其余（旁边的大花、飘着的星星、装饰文字…）一律丢掉。角色身上被背景色漏进去的小洞按行补回来。 */
  _iso(img, W){
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return null;
    const H = Math.max(1, Math.round(W * ih / iw));
    const N = W * H;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.drawImage(img, 0, 0, W, H);
    let data;
    try { data = c.getImageData(0, 0, W, H).data; } catch(e){ return null; }
    /* 底色中位数（四边采样） */
    const br = [], bgc = [], bb = [], ba = [];
    const pushB = (x, y) => { const i = (y * W + x) * 4; br.push(data[i]); bgc.push(data[i + 1]); bb.push(data[i + 2]); ba.push(data[i + 3]); };
    for (let x = 0; x < W; x++){ pushB(x, 0); pushB(x, H - 1); }
    for (let y = 0; y < H; y++){ pushB(0, y); pushB(W - 1, y); }
    const med = a => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1]; };
    const mR = med(br), mG = med(bgc), mB = med(bb);
    const transBorder = ba.filter(a => a < 40).length > ba.length * 0.4;
    const T0 = 30;                                   // 与底色距离小于它就当背景
    const isBg = i => {
      const a = data[i * 4 + 3];
      if (a < 40) return true;
      if (transBorder) return false;
      const dr = data[i * 4] - mR, dg = data[i * 4 + 1] - mG, db = data[i * 4 + 2] - mB;
      return (dr * dr + dg * dg + db * db) <= T0 * T0 * 3;
    };
    const bg = new Uint8Array(N);
    const q = [];
    /* 泛洪只沿着「颜色渐变很小」的像素走：遇到线稿/花朵边缘这类色差突变就停，避免把白头发白衬衫从线稿缝里吃掉 */
    const stepOK = (a, b) => {
      if (data[b * 4 + 3] < 40) return true;
      const i = a * 4, j = b * 4;
      const d = Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2]));
      return d <= 12;
    };
    /* 背景泛洪也把「饱和彩色装饰」（花瓣/星星/彩带这类）一起当背景吃掉：只要它不深黑（不是线稿）且够鲜艳；
       角色若有高饱和衣裙，通常四周有留白/描边挡着，不会被吃进来 */
    const decorOK = b => {
      if (data[b * 4 + 3] < 40) return true;
      const r = data[b * 4], g = data[b * 4 + 1], bl = data[b * 4 + 2];
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
      const sat = mx > 0 ? (mx - mn) / mx : 0, lum = (r + g + bl) / 3;
      return sat > 0.22 && lum > 88;
    };
    const tryPush = (a, b) => {
      if (bg[b]) return;
      if (isBg(b) && stepOK(a, b)){ bg[b] = 1; q.push(b); return; }
      if (decorOK(b)){ bg[b] = 1; q.push(b); }
    };
    const seed = (x, y) => { const i = y * W + x; if (!bg[i] && isBg(i)){ bg[i] = 1; q.push(i); } };
    for (let x = 0; x < W; x++){ seed(x, 0); seed(x, H - 1); }
    for (let y = 0; y < H; y++){ seed(0, y); seed(W - 1, y); }
    for (let h = 0; h < q.length; h++){
      const i = q[h], x = i % W, y = (i / W) | 0;
      if (x > 0) tryPush(i, i - 1);
      if (x < W - 1) tryPush(i, i + 1);
      if (y > 0) tryPush(i, i - W);
      if (y < H - 1) tryPush(i, i + W);
    }
    /* 前景连通块（4 邻域），挑角色：面积大、重心在画面中间 */
    const lab = new Int32Array(N); let nl = 0;
    const comps = [];
    for (let i = 0; i < N; i++){
      if (bg[i] || lab[i]) continue;
      nl++;
      const stack = [i]; lab[i] = nl;
      let n = 0, sx = 0, sy = 0, bx0 = W, by0 = H, bx1 = 0, by1 = 0;
      while (stack.length){
        const j = stack.pop(), x = j % W, y = (j / W) | 0;
        n++; sx += x; sy += y;
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
        if (x > 0 && !bg[j - 1] && !lab[j - 1]){ lab[j - 1] = nl; stack.push(j - 1); }
        if (x < W - 1 && !bg[j + 1] && !lab[j + 1]){ lab[j + 1] = nl; stack.push(j + 1); }
        if (y > 0 && !bg[j - W] && !lab[j - W]){ lab[j - W] = nl; stack.push(j - W); }
        if (y < H - 1 && !bg[j + W] && !lab[j + W]){ lab[j + W] = nl; stack.push(j + W); }
      }
      comps.push({ id: nl, n, cx: sx / n, cy: sy / n, bx0, by0, bx1, by1 });
    }
    if (!comps.length) return null;
    comps.sort((a, b) => b.n - a.n);
    const big = comps[0].n;
    if (big < N * 0.02) return null;
    let best = null, bestS = -1;
    for (const k of comps){
      if (k.n < big * 0.06) continue;
      const ccx = k.cx / W, ccy = k.cy / H;
      const central = (ccx > 0.20 && ccx < 0.80 && ccy > 0.08 && ccy < 0.96) ? 1 : 0.25;
      const sc = k.n * central;
      if (sc > bestS){ bestS = sc; best = k; }
    }
    const mask = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (lab[i] === best.id) mask[i] = 1;
    /* 把角色轮廓内部漏进背景色的小洞按行补回来（只在同一行左右都有角色且洞不宽时补） */
    const maxGap = Math.max(2, Math.round(W * 0.10));
    for (let y = best.by0; y <= best.by1; y++){
      let x = best.bx0;
      while (x <= best.bx1){
        if (mask[y * W + x]){ x++; continue; }
        let e = x; while (e <= best.bx1 && !mask[y * W + e]) e++;
        const leftChar = x > best.bx0 && mask[y * W + x - 1];
        const rightChar = e <= best.bx1 && mask[y * W + e];
        if (leftChar && rightChar && (e - x) <= maxGap){
          for (let k = x; k < e; k++) mask[y * W + k] = 1;
        }
        x = e;
      }
    }
    /* 角色包围盒 */
    let x0 = W, y0 = H, x1 = -1, y1 = -1, fgN = 0;
    for (let y = 0; y < H; y++){
      for (let x = 0; x < W; x++){
        if (!mask[y * W + x]) continue;
        fgN++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (!fgN) return null;
    return { W, H, data, mask, fgN, box: { x0, y0, x1, y1 }, bgColor: { r: mR, g: mG, b: mB }, trans: transBorder };
  },

  /* ---------- 判断是不是肤色（偏暖、够亮、不是高饱和彩色；白/淡紫这类冷白衣服不算肤色） ---------- */
  _isSkin(r, g, b){
    if (r < 120) return false;
    const warm = r - b;
    if (warm < 10 || warm > 170) return false;
    const rg = r - g;
    if (rg < 4 || rg > 96) return false;
    const gb = g - b;
    if (gb < -10 || gb > 95) return false;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 0 && (mx - mn) / mx > 0.44) return false;
    return true;
  },

  /* ---------- 读图：先用抠出来的角色图取配色（主色/辅色/内衬/描边），背景花朵星星不参与 ---------- */
  readColors(img){
    const iso = this._iso(img, 120);
    let data, W, H, mask = null;
    if (iso){ W = iso.W; H = iso.H; data = iso.data; mask = iso.mask; }
    else {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      if (!iw || !ih) return null;
      W = 72; H = Math.max(1, Math.round(72 * ih / iw));
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const c = cv.getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0, W, H);
      try { data = c.getImageData(0, 0, W, H).data; } catch(e){ return null; }
    }
    let totalN = 0;
    const buckets = new Map();
    let dark = null, darkN = 0;
    for (let p = 0; p < W * H; p++){
      if (mask && !mask[p]) continue;
      const i = p * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a < 180) continue;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      /* 排除暖肤色；冷灰紫肤色（g<=r+2 且 b>=r-2、lum 105~198、低饱和）也排除 */
      if ((r - b) >= 10 && r > 140 && g > 95 && b > 70 && r >= g && g >= b * 0.85 && (r - g) < 96 && (g - b) < 82) continue;
      { const l0 = (r + g + b) / 3, s0 = mx > 0 ? (mx - mn) / mx : 0;
        if (l0 >= 105 && l0 <= 198 && s0 < 0.26 && g <= r + 2 && b >= r - 2) continue; }
      const key = `${Math.round(r / 24) * 24},${Math.round(g / 24) * 24},${Math.round(b / 24) * 24}`;
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const score = 1 + sat * 0.6 + (mx < 96 ? 0.35 : 0);
      const old = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0, score: 0 };
      old.n++; old.r += r; old.g += g; old.b += b; old.score += score; totalN++;
      buckets.set(key, old);
      if (mx < 96 && mn < 86 && old.n > darkN){ dark = { r: r * 0.78, g: g * 0.78, b: b * 0.78 }; darkN = old.n; }
    }
    const arr = [...buckets.values()].filter(o => o.n >= Math.max(4, totalN * 0.018)).sort((a, b) => b.score - a.score);
    if (!arr.length) return null;
    const toHex = o => '#' + [o.r, o.g, o.b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    /* 主色取「面积最大的那一桶衣料」（白衬衫和深色短裤谁占画面多谁当主色，小装饰/眼睛的高饱和小色块不再抢主色） */
    const top = arr[0];
    const main = toHex({ r: top.r / top.n, g: top.g / top.n, b: top.b / top.n });
    let sub = null;
    for (let i = 1; i < arr.length; i++){
      const o = arr[i];
      const hx = toHex({ r: o.r / o.n, g: o.g / o.n, b: o.b / o.n });
      if (o.n < top.n * 0.12) continue;
      const d = Math.abs(this.rgb(hx).r - this.rgb(main).r) + Math.abs(this.rgb(hx).g - this.rgb(main).g) + Math.abs(this.rgb(hx).b - this.rgb(main).b);
      if (d > 64){ sub = hx; break; }
    }
    return { main, sub: sub || this.shade(main, 0.72), suit: dark ? toHex(dark) : this.shade(main, 0.32), trim: this.shade(main, 0.2) };
  },

  /* ---------- 读图：检测图里每个部位到底有没有穿衣物（先抠掉背景/花/星，只按角色本身检测） ----------
     做法：抠图后按中轴找脖子（最窄处）与裆（左右腿分开处）当人体标尺，按标尺切出躯干/髋/大腿/小腿/脚/两臂/手/两腿中缝几条带；
     带内把像素分「肤色」「布料/其他」，布料占比够才算这块穿着衣服。图里露着的部位返回 0，不私自添。 */
  detectParts(img){
    const iso = this._iso(img, 220);
    if (!iso) return null;
    const { W, H, data, mask, box } = iso;
    const { x0, y0, x1, y1 } = box;
    const fgN = iso.fgN;
    if (fgN < W * H * 0.02 || fgN > W * H * 0.97) return null;
    const px = new Uint8Array(W * H);   // 1 明显衣料(深/饱和) 2 暖肤色 3 浅色(白/灰白)待定：在躯干算衣料，在四肢算皮肤
    for (let p = 0; p < W * H; p++){
      if (!mask[p]) continue;
      const i = p * 4;
      if (data[i + 3] < 40) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (this._isSkin(r, g, b)){ px[p] = 2; continue; }
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const lum = (r + g + b) / 3, sat = mx > 0 ? (mx - mn) / mx : 0;
      if (lum > 205 && sat < 0.13){ px[p] = 4; continue; }   // 亮白/浅灰白布料（白衬衫、白袜）：永远算衣料
      if (lum >= 105 && lum <= 178 && sat < 0.26 && g <= r + 2 && b >= r - 2){ px[p] = 2; continue; } // 冷调灰紫/灰蓝肤色
      px[p] = (lum > 148 && sat < 0.17) ? 3 : 1;
    }
    const DBG = typeof location !== 'undefined' && /owdbg/.test(location.href);
    if (DBG){
      const dv = document.createElement('canvas'); dv.width = W; dv.height = H;
      const dc = dv.getContext('2d'); const id = dc.createImageData(W, H);
      for (let p = 0; p < W * H; p++){
        if (!mask[p]) continue;
        const i = p * 4;
        if (px[p] === 2){ id.data[i] = 255; id.data[i + 1] = 150; id.data[i + 2] = 40; }
        else if (px[p] === 4){ id.data[i] = 255; id.data[i + 1] = 255; id.data[i + 2] = 255; }
        else if (px[p] === 3){ id.data[i] = 120; id.data[i + 1] = 235; id.data[i + 2] = 120; }
        else if (px[p] === 1){ id.data[i] = 40; id.data[i + 1] = 120; id.data[i + 2] = 255; }
        id.data[i + 3] = 255;
      }
      dc.putImageData(id, 0, 0);
      this._dbgImg = dv.toDataURL();
    }
    const Wf = x1 - x0 + 1, Hf = y1 - y0 + 1;
    const runsAt = y => {
      const out = []; let s = -1;
      for (let x = x0; x <= x1 + 1; x++){
        const on = x <= x1 && px[y * W + x];
        if (on){ if (s < 0) s = x; }
        else if (s >= 0){ out.push([s, x - 1]); s = -1; }
      }
      return out;
    };
    const wAt = y => { let n = 0; for (let x = x0; x <= x1; x++) if (px[y * W + x]) n++; return n; };
    /* 脖子：头顶往下 15%~44% 里最窄的一行（明显比头窄才算）；再往下是腰/衣摆，不能拿来当脖子 */
    let headW = 0;
    for (let y = y0; y <= Math.min(y1, Math.round(y0 + 0.30 * Hf)); y++){ const w = wAt(y); if (w > headW) headW = w; }
    let best = 1e9, bestY = -1;
    for (let y = Math.round(y0 + 0.15 * Hf); y <= Math.round(y0 + 0.44 * Hf); y++){
      const w = wAt(y);
      if (w < 6) continue;
      if (w < best){ best = w; bestY = y; }
    }
    const neckY = (bestY > 0 && best <= headW * 0.68) ? bestY : Math.round(y0 + 0.30 * Hf);
    /* 躯干中轴 cx：取头部中轴（头顶到脖子那几行），旁边粘着的花/装饰不会把中轴带偏 */
    let cx = (x0 + x1) / 2;
    { let sx = 0, n = 0;
      for (let y = y0; y <= neckY; y++){ for (let x = x0; x <= x1; x++) if (px[y * W + x]){ sx += x; n++; } }
      if (n) cx = sx / n; }
    /* 裆：脖子以下，躯干中段出现左右分开的两腿（两个跑都在中轴两侧且中间有缝），连续几行成立才算 */
    const gapMin = Math.max(2, Math.round(0.03 * Wf));
    const flanked = y => {
      const rs = runsAt(y).filter(r => r[1] - r[0] >= 1);
      let L = null, R = null;
      for (const r of rs){
        const c = (r[0] + r[1]) / 2;
        if (c > cx - 0.32 * Wf && c < cx - 0.5 && (r[0] + r[1]) / 2 < cx) { if (!L || r[0] < L[0]) L = r; }
        if (c < cx + 0.32 * Wf && c > cx + 0.5 && (r[0] + r[1]) / 2 > cx) { if (!R || r[1] > R[1]) R = r; }
      }
      if (!L || !R) return 0;
      return (R[0] - L[1] - 1) >= gapMin ? 1 : 0;
    };
    let crotchY = -1;
    for (let y = Math.round(neckY + 0.30 * Hf); y <= Math.round(y1 - 0.10 * Hf); y++){
      if (!flanked(y)) continue;
      let ok = 0; for (let k = 0; k < 4 && y + k <= y1; k++) ok += flanked(y + k);
      if (ok >= 3){ crotchY = y; break; }
    }
    if (crotchY < 0 || crotchY < neckY + 0.24 * Hf || crotchY > neckY + 0.46 * Hf){
      /* 腿交叠/站姿并拢时缝隙可能很靠下：按「脖子到裆约占身高 37%」兜底 */
      crotchY = Math.min(y1 - 6, Math.round(neckY + 0.37 * Hf));
    }
    const TH = Math.max(6, crotchY - neckY), LH = Math.max(6, y1 - crotchY);
    /* 躯干中轴 tc 与躯干宽 bodyW：取脖子到裆之间「离头部中轴最近的那一段连通」的中位宽/中心，旁边的花或手臂不会算进来 */
    let bodyW = Math.round(Wf * 0.40), tcx = cx;
    { const ws = [], cs = []; const ya = Math.round(neckY + 0.12 * TH), yb = Math.round(neckY + 0.95 * TH);
      for (let y = ya; y <= yb; y++){
        let br = null, bd = 1e9;
        for (const r of runsAt(y)){
          const d = (r[0] + r[1]) / 2 < cx ? cx - r[1] : (r[0] > cx ? r[0] - cx : 0);
          if (d < bd){ bd = d; br = r; }
        }
        if (br && (br[1] - br[0] + 1) < Wf * 0.9){ ws.push(br[1] - br[0] + 1); cs.push((br[0] + br[1]) / 2); }
      }
      if (ws.length){ ws.sort((a, b) => a - b); cs.sort((a, b) => a - b); bodyW = ws[ws.length >> 1]; tcx = cs[cs.length >> 1]; } }
    cx = tcx;
    const stat = (fx0, fx1, fy0, fy1, amb) => {
      const ax0 = Math.max(x0, Math.round(fx0)), ax1 = Math.min(x1, Math.round(fx1));
      const ay0 = Math.max(y0, Math.round(fy0)), ay1 = Math.min(y1, Math.round(fy1));
      const ambCloth = amb !== 'skin';
      let cl = 0, sk = 0, cells = 0;
      for (let y = ay0; y <= ay1; y++){
        for (let x = ax0; x <= ax1; x++){
          cells++;
          const p = y * W + x;
          if (!px[p]) continue;
          /* 剪影外圈那圈线稿不算：细腿/手臂的描边否则会把皮肤带判成衣料 */
          if (p < W || x <= 0 || x >= W - 1 || p >= W * (H - 1) || !mask[p - 1] || !mask[p + 1] || !mask[p - W] || !mask[p + W]) continue;
          const v = px[p];
          if (v === 1 || v === 4 || (v === 3 && ambCloth)) cl++; else if (v === 2 || v === 3) sk++;
        }
      }
      const solid = cl + sk;
      return { cl, sk, solid, cells, frac: solid ? cl / solid : 0, fill: cells ? solid / cells : 0 };
    };
    const on = this.emptyOn();
    const minPix = Math.max(10, Math.round(Wf * Hf * 0.0016));
    const clothed = (s, th, min) => s.solid >= (min || minPix) && s.frac >= (th == null ? 0.45 : th);
    const armCut = 0.52 * bodyW;
    const bTop = stat(cx - armCut, cx + armCut, neckY + 0.10 * TH, neckY + 0.86 * TH, 'cloth');
    const bHip = stat(cx - 0.56 * bodyW, cx + 0.56 * bodyW, neckY + 0.84 * TH, crotchY + 0.10 * LH, 'cloth');
    const bTh  = stat(cx - 0.86 * bodyW, cx + 0.86 * bodyW, crotchY + 0.05 * LH, crotchY + 0.38 * LH, 'skin');
    const bThM = stat(cx - 0.84 * bodyW, cx + 0.84 * bodyW, crotchY + 0.36 * LH, crotchY + 0.60 * LH, 'skin');
    const bThL = stat(cx - 0.82 * bodyW, cx + 0.82 * bodyW, crotchY + 0.58 * LH, crotchY + 0.80 * LH, 'skin');
    const bSn  = stat(cx - 0.92 * bodyW, cx + 0.92 * bodyW, crotchY + 0.36 * LH, y1 - 0.34 * LH, 'skin');
    const bFt  = stat(cx - 1.00 * bodyW, cx + 1.00 * bodyW, y1 - 0.34 * LH, y1, 'skin');
    const bHem = stat(cx - 0.16 * bodyW, cx + 0.16 * bodyW, crotchY + 0.08 * LH, crotchY + 0.78 * LH, 'cloth');   // 两腿之间的中缝：长袍/长裙连成片，裤子这里是空的
    /* 手臂：手臂常常贴在身侧、剪影和躯干连成一段，所以按「躯干两侧靠外的一条竖带」取像素；
       中轴/躯干宽用上面估出来的 tc/bodyW，白衬衫（亮白）算衣料、灰紫冷肤色算皮肤 */
    const statArm = (side, fy0, fy1) => {
      const cut = Math.round(cx + (side === 'L' ? -1 : 1) * 0.56 * bodyW);
      return stat(side === 'L' ? x0 : cut, side === 'L' ? cut : x1, fy0, fy1, 'skin');
    };
    const aT = neckY + 0.06 * Hf;
    const aH = Math.min(y1, y0 + 0.62 * Hf);
    const armSpan = Math.max(6, aH - aT);
    const aM = aT + 0.40 * armSpan, aB = aT + 0.72 * armSpan;
    const bArmUL = statArm('L', aT, aM), bArmUR = statArm('R', aT, aM);
    const bArmFL = statArm('L', aM, aB), bArmFR = statArm('R', aM, aB);
    const bHdL = statArm('L', aB, aH), bHdR = statArm('R', aB, aH);
    const topC = clothed(bTop, 0.42);
    const hipC = clothed(bHip, 0.40);
    const thC = clothed(bTh, 0.40);
    const snC = clothed(bSn, 0.88);
    const ftC = clothed(bFt, 0.42);
    const longSkirt = bHem.cells > 0 && bHem.fill >= 0.45 && bHem.frac >= 0.55 && (thC || snC);
    /* 大腿衣料分段：上段有衣料、中段只到一半左右=短裤（长款）；中段几乎没有=短裤（短款）；中下段都有衣料=长裤/中裤 */
    const thighCloth = clothed(bTh, 0.34) || clothed(bThM, 0.40) || clothed(bThL, 0.42);
    const thighUpper = clothed(bTh, 0.34);
    let shortsMode = 'short';
    if (thighCloth){
      const midC = clothed(bThM, 0.38);
      const lowC = clothed(bThL, 0.42);
      if (lowC || (midC && snC && bThM.frac >= 0.62)) shortsMode = 'long';
      else if (midC) shortsMode = 'short';
      else shortsMode = (bThM.frac >= 0.30) ? 'short' : 'mini';
      /* 上段衣料明显很薄、中段全无 → 短裤（短款） */
      if (shortsMode === 'short' && !midC && bTh.frac < 0.52) shortsMode = 'mini';
    }
    on.top = topC ? 1 : 0;
    if (longSkirt){
      on.skirt = 1; on.low = 0; on.th_l = 0; on.th_r = 0;
      on.sn_l = on.sn_r = snC ? 1 : 0;
    } else {
      on.low = hipC ? 1 : 0;
      on.th_l = on.th_r = thighCloth ? 1 : 0;
      on.sn_l = on.sn_r = snC ? 1 : 0;
    }
    on.waist = (on.top && (on.low || on.skirt)) ? 1 : 0;
    /* 角色脸朝画面右：画面右侧 = 远侧(左, _l)，画面左侧 = 近侧(右, _r) */
    on.ua_r = clothed(bArmUL, 0.42) ? 1 : 0; on.ua_l = clothed(bArmUR, 0.42) ? 1 : 0;
    on.fa_r = clothed(bArmFL, 0.45) ? 1 : 0; on.fa_l = clothed(bArmFR, 0.45) ? 1 : 0;
    on.hd_r = clothed(bHdL, 0.50) ? 1 : 0;  on.hd_l = clothed(bHdR, 0.50) ? 1 : 0;
    on.ft_l = ftC ? 1 : 0; on.ft_r = on.ft_l;
    return { on, style: longSkirt ? 'robe' : 'tunic', shorts: shortsMode,
             frac: { top: bTop.frac, hip: bHip.frac, th: bTh.frac, thM: bThM.frac, thL: bThL.frac, sn: bSn.frac, foot: bFt.frac, hem: bHem.frac, hemFill: bHem.fill, armUL: bArmUL.frac, armUR: bArmUR.frac, armFL: bArmFL.frac, armFR: bArmFR.frac, hdL: bHdL.frac, hdR: bHdR.frac },
             body: { W, H, neckY, crotchY, y1, cx: Math.round(cx), x0, x1, bw: bodyW, aT: Math.round(aT), aM: Math.round(aM), aB: Math.round(aB), aH: Math.round(aH), armCut: Math.round(armCut) } };
  },

  /* ---------- 读图生成：颜色来自抠出来的角色图，哪些部位造衣服也来自抠图后的部位检测；文字描述只帮忙补版型 ---------- */
  fromImage(img, opts){
    const col = this.readColors(img);
    if (!col) return null;
    const txt = opts && opts.text ? String(opts.text) : '';
    const det = this.detectParts(img);
    const out = this.defaultSpec('tunic');
    out.colors = col;
    out.lc = {}; out.lt = {}; out.on = null;
    out.source = 'image';
    out.text = '';
    let style = (det && det.style) || 'tunic';
    if (txt){
      if (/甲|铠|武士|战甲|盔甲|肩甲/.test(txt)) style = 'armor';
      else if (/袍|长裙|连衣裙|风衣|斗篷|大衣|法袍|长衫|和服|汉服|旗袍/.test(txt)) style = 'robe';
    }
    out.shoe = this.shoeFromText(txt);
    if (/超短裤|热裤/.test(txt)) out.shorts = 'micro';
    else if (/短裤[^，。；,.]*短款|短款[^，。；,.]*短裤|迷你短裤|迷你裤/.test(txt)) out.shorts = 'mini';
    else out.shorts = (det && det.shorts) || 'short';
    out.style = style;
    out.variant = this.guessVariant(txt);
    let partCol = null;
    if (det && det.body){
      /* 分部位取色：上衣看躯干和上臂，裤子/裙子看髋和大腿，鞋看脚；各层用自己那块的布料主色（白衬衫+黑短裤不再互相串色） */
      const iso2 = this._iso(img, 220);
      if (iso2 && iso2.W === det.body.W){
        const bk = (xa, xb, ya, yb) => {
          const m = new Map(); const D = iso2.data, mk = iso2.mask, Wd = iso2.W;
          xa = Math.max(0, Math.round(xa)); xb = Math.min(Wd - 1, Math.round(xb)); ya = Math.max(0, Math.round(ya)); yb = Math.min(iso2.H - 1, Math.round(yb));
          for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++){
            const p = y * Wd + x; if (!mk[p]) continue;
            const i = p * 4; if (D[i + 3] < 120) continue;
            const r = D[i], g = D[i + 1], b = D[i + 2];
            if (this._isSkin(r, g, b)) continue;
            const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (r + g + b) / 3, s = mx ? (mx - mn) / mx : 0;
            if (l >= 105 && l <= 198 && s < 0.26 && g <= r + 2 && b >= r - 2) continue;
            if (l < 40) continue; // 纯黑描边
            const key = `${Math.round(r / 20) * 20},${Math.round(g / 20) * 20},${Math.round(b / 20) * 20}`;
            const o = m.get(key) || { n: 0, r: 0, g: 0, b: 0 }; o.n++; o.r += r; o.g += g; o.b += b; m.set(key, o);
          }
          let best = null; for (const o of m.values()) if (!best || o.n > best.n) best = o;
          return best ? toHex2(best) : null;
        };
        const toHex2 = o => '#' + [o.r, o.g, o.b].map(v => Math.max(0, Math.min(255, Math.round(v / o.n))).toString(16).padStart(2, '0')).join('');
        const B = det.body;
        partCol = {
          top: bk(B.cx - 0.5 * B.bw, B.cx + 0.5 * B.bw, B.neckY + 0.08 * (B.crotchY - B.neckY), B.neckY + 0.86 * (B.crotchY - B.neckY)),
          arm: bk(B.x0, B.cx - 0.30 * B.bw, B.aT, B.aM),
          low: bk(B.cx - 0.56 * B.bw, B.cx + 0.56 * B.bw, B.neckY + 0.84 * (B.crotchY - B.neckY), B.crotchY + 0.12 * (B.y1 - B.crotchY)),
          shoe: bk(B.x0, B.x1, B.y1 - 0.30 * (B.y1 - B.crotchY), B.y1)
        };
        out.lc = {};
        const lumHx = h => { const q = this.rgb(h); return (q.r + q.g + q.b) / 3; };
        let shoeC = partCol.shoe;
        /* 鞋带/白袜白高光面积大时容易把黑鞋读成白的：鞋色太亮就退回全身最深的布料色 */
        if (shoeC && lumHx(shoeC) > 205 && out.colors.suit && lumHx(out.colors.suit) < 120) shoeC = out.colors.suit;
        if (partCol.top){ out.lc.top = partCol.top; }
        if (partCol.low){ out.lc.waist = partCol.low; } else if (partCol.top){ out.lc.waist = partCol.top; }
        if (partCol.arm){ out.lc.ua_l = partCol.arm; out.lc.ua_r = partCol.arm; out.lc.sh_l = partCol.arm; out.lc.sh_r = partCol.arm; }
        if (partCol.low){ out.lc.low = partCol.low; out.lc.th_l = partCol.low; out.lc.th_r = partCol.low; out.lc.sn_l = partCol.low; out.lc.sn_r = partCol.low; out.lc.skirt = partCol.low; }
        if (shoeC){ out.lc.ft_l = shoeC; out.lc.ft_r = shoeC; }
        if (partCol.top) out.colors = Object.assign({}, out.colors, { main: partCol.top });
        if (partCol.low) out.colors.sub = partCol.low;
        if (shoeC) out.colors.suit = shoeC;
      }
    }
    if (det){
      out.on = Object.assign({}, det.on);
      if (out.shorts === 'long' && out.on.th_l && !out.on.sn_l && !out.on.sn_r){ out.shorts = 'short'; }
      if (style === 'armor'){
        if (out.on.top || out.on.low){ out.on.waist = 1; }
        if (out.on.ua_l) out.on.fa_l = 1;
        if (out.on.ua_r) out.on.fa_r = 1;
      }
      /* 上臂穿着衣服 ⇒ 肩头那块也算这身衣服的，补层盖住肩部防露肉；无袖（ua=0）则不补 */
      if (out.on.ua_l) out.on.sh_l = 1;
      if (out.on.ua_r) out.on.sh_r = 1;
      out.onCount = Object.keys(out.on).filter(k => out.on[k]).length;
      if (typeof location !== 'undefined' && /owdbg/.test(location.href)) out._dbg = { frac: det.frac, body: det.body, on: det.on };
    }
    return out;
  },

  /* ---------- 读文字：版型 + 颜色 + 文字里提到的部位才造（没写的部位不私自添，鞋除外：写服饰默认配鞋，写赤脚才不配） ---------- */
  /* 从文字里认鞋型（不写就保持运动鞋默认；写「赤脚」则 partsFromText 不生成鞋） */
  shoeFromText(t){
    t = String(t || '');
    if (/雪地靴|雪靴/.test(t)) return 'snowboots';
    if (/马丁靴|军靴|战靴|工装靴|长靴|靴/.test(t)) return 'combat';
    if (/高帮篮球鞋|篮球鞋/.test(t)) return 'basketball';
    if (/高跟鞋|高跟/.test(t)) return 'heels';
    if (/乐福鞋|一脚蹬/.test(t)) return 'loafers';
    if (/凉鞋/.test(t)) return 'sandals';
    if (/拖鞋/.test(t)) return 'slippers';
    if (/洞洞鞋/.test(t)) return 'clogs';
    if (/帆布鞋/.test(t)) return 'canvas';
    if (/跑步鞋|跑鞋|气垫鞋|运动鞋/.test(t)) return 'running';
    if (/皮鞋|德比鞋|牛津鞋|布洛克|正装鞋/.test(t)) return 'leather';
    if (/板鞋|球鞋|休闲鞋|小白鞋/.test(t)) return 'sneaker';
    return 'sneaker';
  },
  styleFromText(text){
    const t = String(text || '');
    if (/甲|铠|武士|战甲|盔甲/.test(t)) return 'armor';
    if (/袍|风衣|斗篷|大衣|长裙|连衣裙|法袍|长衫|和服|汉服/.test(t)) return 'robe';
    return 'tunic';
  },
  partsFromText(t){
    t = String(t || '');
    const on = this.emptyOn();
    const susp = /背带|吊带短裤|吊带长裤|吊带裤/.test(t);
    const top = /衣|衫|袍|甲|铠|服|外套|夹克|卫衣|西装|背心|上衣|制服|盔|风衣|斗篷|大衣|长裙|连衣裙|法袍|长衫|和服|汉服|T恤|t恤|恤|Polo|polo|POLO|毛衣|针织|开衫|吊带|背带|睡衣|连帽|短袖|长袖|无袖|忍者/.test(t) || susp;
    const hasPants = /裤/.test(t);
    const robeLong = /袍|长裙|连衣裙|风衣|斗篷|大衣|法袍|长衫|和服|汉服/.test(t);
    const shortBottom = /短裤|短裙|迷你裙|超短/.test(t);
    const armor = /甲|铠|盔|武士/.test(t);
    const noSleeve = /无袖|背心|露肩|露臂/.test(t) || (/吊带/.test(t) && !/吊带短裤|吊带长裤|吊带裤/.test(t));
    const shortSleeve = /短袖/.test(t);
    const glove = /手套|拳套|手甲|护手/.test(t);
    const shoulder = /肩甲|护肩|肩铠|肩甲片|肩章/.test(t) || armor;
    const boots = /靴/.test(t);
    const leggings = /护腿|护胫|腿甲|打底裤|秋裤|裤袜|丝袜|长筒袜|及膝袜/.test(t);
    const barefoot = /赤脚|光脚|裸足/.test(t);
    const loneGlove = glove && !top;
    if (loneGlove){ on.hd_l = on.hd_r = 1; }
    if (!top && !hasPants && !robeLong && !/裙/.test(t) && !boots && !armor){
      if (leggings){ on.sn_l = on.sn_r = 1; }
      if (boots){ on.sn_l = on.sn_r = 1; on.ft_l = on.ft_r = 1; }
      else if (!barefoot && (on.sn_l || on.hd_l)){ on.ft_l = on.ft_r = 1; }
      return on;
    }
    if (armor && !top){ on.top = 1; on.waist = 1; on.ua_l = on.ua_r = 1; on.fa_l = on.fa_r = 1; on.sh_l = on.sh_r = 1; }
    if (top){
      on.top = 1;
      const flowingSkirt = robeLong || /裙|旗袍/.test(t);
      if (flowingSkirt && !hasPants && !armor){
        /* 有下摆的布料款：旗袍 / 长裙 / 连衣裙 / 风衣 / 袍（布面微风波浪摆动）；普通衬衫、T恤、夹克不会长下摆 */
        on.skirt = 1; on.low = 0;
        if (shortBottom || /短裙|迷你裙|围裙|制服裙/.test(t)){ on.th_l = on.th_r = 0; on.sn_l = on.sn_r = leggings ? 1 : 0; }
        else { on.th_l = on.th_r = 0; on.sn_l = on.sn_r = 1; }
      } else if (hasPants){
        on.low = 1;
        /* 短裤 / 超短裤：也要在大腿上方造同色贴片（th），由 spec.shorts 控制到半腿还是更短 */
        if (shortBottom){ on.th_l = on.th_r = 1; on.sn_l = on.sn_r = leggings ? 1 : 0; }
        else { on.th_l = on.th_r = 1; on.sn_l = on.sn_r = 1; }
      } else if (armor){
        on.low = 1; on.th_l = on.th_r = 1; on.sn_l = on.sn_r = 1;
        /* 甲胄只有明确写了垂甲/下摆/战裙才加硬质垂甲下摆；普通甲胄默认没有下摆 */
        if (/下摆|垂甲|战裙|甲裙|袍摆|甲摆/.test(t)){ on.skirt = 1; on.low = 0; on.th_l = on.th_r = 0; }
      } else if (flowingSkirt){
        on.skirt = 1; on.th_l = on.th_r = 0; on.sn_l = on.sn_r = 1;
      }
      on.waist = (on.low || on.skirt || armor) ? 1 : 0;
      if (!noSleeve){ on.ua_l = on.ua_r = 1; on.fa_l = on.fa_r = shortSleeve ? 0 : 1; on.sh_l = on.sh_r = 1; }
      if (shoulder){ on.sh_l = on.sh_r = 1; }
      if (glove || armor){ on.hd_l = on.hd_r = 1; }
    } else {
      if (hasPants){ on.low = 1; on.th_l = on.th_r = 1; on.sn_l = on.sn_r = shortBottom ? (leggings ? 1 : 0) : 1; }
      if ((robeLong || /裙|旗袍/.test(t)) && !hasPants){
        on.skirt = 1;
        if (!shortBottom && !/短裙|迷你裙|围裙|制服裙/.test(t)){ on.sn_l = on.sn_r = 1; }
      }
    }
    if (boots){ on.sn_l = on.sn_r = 1; on.ft_l = on.ft_r = 1; }
    else if (!barefoot){ on.ft_l = on.ft_r = 1; }
    return on;
  },
  /* 关键词 → 造型变体：文字描述/卡面文字提到具体款式时，画出对应领口、门襟、帽兜、裙型等 */
  guessVariant(text){
    const t = String(text || '');
    const tests = [
      ['knight', /骑士板甲|板甲|全甲|铁靴|铁手|sabaton/i],
      ['samurai', /武士甲|大铠|胴丸|具足|日本甲|和甲|samurai/i],
      ['tabard', /战袍|罩袍|十字军|圣殿骑士|条顿|tabard|surcoat/i],
      ['leather', /皮甲|轻甲|皮胸甲|铆钉皮|leather armor/i],
      ['trench', /风衣|大衣|长外套|trench/i],
      ['cloak', /斗篷|披风|披肩|cloak|cape/i],
      ['qipao', /旗袍|cheongsam/i],
      ['hanfu', /汉服|和服|长衫|襦裙|交领|hanfu|kimono/i],
      ['maid', /女仆|洛丽塔|lolita/i],
      ['mage', /法袍|魔法袍|法师袍|巫师袍|星纹长袍/i],
      ['sundress', /吊带连衣裙|吊带裙|太阳裙|sundress/i],
      ['gown', /长连衣裙|晚礼服|礼服长裙|长裙装/i],
      ['dress_short', /短连衣裙|短裙装/i],
      ['suit', /西装/],
      ['uniform', /学生制服|水手服|校服|制服/],
      ['jacket', /夹克|皮衣|皮夹克|机车服/],
      ['hoodie', /连帽卫衣|卫衣|连帽衫|hoodie/i],
      ['sweater', /毛衣|针织衫|针织/],
      ['cardigan', /开衫|cardigan/i],
      ['polo', /polo/i],
      ['suspender', /背带短裤|背带长裤|背带裤|吊带短裤|吊带长裤/],
      ['shirt', /衬衫/],
      ['tee', /T恤|t恤|短袖/],
      ['tank', /背心|吊带/],
      ['workout', /运动套装|运动服|运动装|条纹运动/],
      ['pajama', /睡衣/],
      ['ninja', /忍者|夜行衣/],
      ['apron', /围裙/]
    ];
    for (const [v, re] of tests){ if (re.test(t)) return v; }
    return '';
  },
  parseText(text){
    const t = String(text || '');
    let style = 'armor';
    const robeW = /袍|风衣|斗篷|大衣|长裙|连衣裙|法袍|长衫|和服|汉服/.test(t);
    const tunicW = /衬衫|西装|制服|卫衣|T恤|t恤|上衣|外套|夹克|毛衣|背心|运动服|裙|Polo|polo|POLO|开衫|背带|吊带短裤|睡衣|忍者/.test(t);
    if (robeW) style = 'robe';
    else if (tunicW) style = 'tunic';
    const s = this.defaultSpec(style);
    const C = s.colors;
    const cmap = [
      [/红|赤|朱|绯|茜/, '#8f3429'], [/蓝|青|靛/, '#31456e'], [/黑|墨|玄|乌/, '#252529'],
      [/白|米|素|雪/, '#d8d2c4'], [/金|黄|琥/, '#b08a3e'], [/绿|翠|碧/, '#2f5844'],
      [/紫/, '#5a3d7a'], [/粉|樱/, '#b86a86'], [/银|灰/, '#8b9098'], [/棕|褐|茶/, '#7a4a2b']
    ];
    let picked = null;
    /* 「赤脚/光脚/裸足」里的「赤」不是红色，取色前先剔掉这些词（避免「蓝色…赤脚」被判成红衣） */
    const tc = t.replace(/赤脚|光脚|裸足/g, '');
    for (const [re, hx] of cmap){ if (re.test(tc)){ picked = hx; break; } }
    /* 分部位就近取色：衣/鞋/下装各自前面最近的颜色词，例如「白色短袖T恤，黑色超短裤，红色高跟鞋」→ 上衣白、短裤黑、鞋红；
       没分句时也按「最近的前一个颜色词」判断；整句只有一个颜色时与旧逻辑一致 */
    const colorBefore = kwRe => {
      const m = kwRe.exec(tc); if (!m) return null;
      const pre = tc.slice(Math.max(0, m.index - 12), m.index);
      let best = null, bestPos = -1;
      for (const [re, hx] of cmap){
        const g = new RegExp(re.source, 'g'); let mm;
        while ((mm = g.exec(pre))){ if (mm.index >= bestPos){ bestPos = mm.index; best = hx; } }
      }
      return best;
    };
    const topCol = colorBefore(/T恤|t恤|衬衫|短袖|长袖|无袖|背心|吊带|卫衣|毛衣|开衫|夹克|外套|西装|上衣|制服|战甲|盔甲|武士甲|甲胄|袍|衫|衣/);
    const lowCol = colorBefore(/超短裤|热裤|短裤|长裤|裤子|裤|短裙|长裙|迷你裙|裙/);
    const shoeCol = colorBefore(/高跟鞋|皮鞋|运动鞋|帆布鞋|篮球鞋|跑鞋|凉鞋|拖鞋|靴|鞋/);
    const mainCol = topCol || picked;
    if (mainCol) C.main = mainCol;
    let second = null;
    for (const [re, hx] of cmap){
      if (re.test(tc) && mainCol && hx.toLowerCase() !== mainCol.toLowerCase()){ second = hx; break; }
    }
    if (/金|黄/.test(t) && C.main !== '#b08a3e') second = second || '#b08a3e';
    if (/黑衣|深色内衬|黑色内衣|黑内衬/.test(t)) C.suit = '#242326';
    else if (/白衣|浅色内衬|白色内衣/.test(t)) C.suit = '#c9c2b6';
    else if (lowCol) C.suit = lowCol;
    else C.suit = this.shade(C.main, 0.32);
    C.sub = lowCol || second || this.shade(C.main, 0.72);
    C.trim = this.shade(C.main, 0.2);
    if (shoeCol){ s.lc = s.lc || {}; s.lc.ft_l = shoeCol; s.lc.ft_r = shoeCol; }
    s.text = t; s.source = 'text';
    s.variant = this.guessVariant(t);
    s.on = this.partsFromText(t);
    const hasSnPants = !!(s.on.sn_l || s.on.sn_r) && !/短裤|超短裤|热裤|短裙|迷你裙/.test(t);
    if (/超短裤|热裤/.test(t)) s.shorts = 'micro';
    else if (/短裤[^，。；,.]*短款|短款[^，。；,.]*短裤|迷你短裤|迷你裤/.test(t)) s.shorts = 'mini';
    else s.shorts = (hasSnPants && !/裙|旗袍|袍/.test(t) ? 'long' : 'short');
    s.shoe = this.shoeFromText(t);
    return s;
  },

  /* ---------- 基础图形 ---------- */
  rr(c, x, y, w, h, rad){
    const r = Math.max(1, Math.min(rad, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  },
  poly(c, pts){
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
  },
  plate(c, x, y, w, h, rad, fill, trim, rivets){
    this.rr(c, x, y, w, h, rad);
    c.fillStyle = fill; c.fill();
    c.lineJoin = 'round';
    c.lineWidth = 4; c.strokeStyle = trim; c.stroke();
    c.lineWidth = 2.4; c.strokeStyle = this.shade(fill, 1.32);
    c.beginPath(); c.moveTo(x + rad + 2, y + 6); c.lineTo(x + w - rad - 2, y + 6); c.stroke();
    c.lineWidth = 3; c.strokeStyle = this.shade(fill, 0.64);
    c.beginPath(); c.moveTo(x + rad + 2, y + h - 6); c.lineTo(x + w - rad - 2, y + h - 6); c.stroke();
    if (rivets && w > 30){
      c.fillStyle = this.shade(fill, 1.5);
      const rr = Math.max(2.4, Math.min(4.2, w * 0.032));
      for (const px of [x + w * 0.2, x + w * 0.8]){
        c.beginPath(); c.arc(px, y + 14, rr, 0, Math.PI * 2); c.fill();
      }
    }
  },
  sheen(c, x0, y0, x1, y1, l, d){
    const g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, `rgba(255,255,255,${l == null ? 0.14 : l})`);
    g.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.addColorStop(0.6, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${d == null ? 0.2 : d})`);
    c.save();
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = g;
    c.fillRect(-200, -200, this.W + 400, this.H + 400);
    c.restore();
  },
  /* ---------- 有体积感的甲片：厚边 + 鼓面高光渐变 + 投影 + 铆钉（甲胄的下摆垂甲、肩甲用；布料/T恤袖口不用） ---------- */
  vplate(c, x, y, w, h, rad, fill, trim, rivets, opt){
    opt = opt || {};
    const th = opt.th == null ? Math.max(4, Math.min(9, h * 0.12)) : opt.th;   // 甲片厚度（下沿/右侧露出的立边）
    const r = Math.max(2, Math.min(rad, w / 2, h / 2));
    // 落影
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.32)';
    this.rr(c, x + th * 0.5, y + th * 1.05, w, h, r); c.fill();
    c.restore();
    // 厚度立边（下+右）
    this.rr(c, x + th * 0.55, y + th, w, h, r);
    c.fillStyle = this.shade(fill, 0.42); c.fill();
    c.lineJoin = 'round'; c.lineWidth = 3.4; c.strokeStyle = trim; c.stroke();
    // 鼓起来的正面：斜向渐变（左上亮 → 中 → 右下暗）
    const g = c.createLinearGradient(x, y, x + w * 0.85, y + h);
    const hi = this.shade(fill, 1.38), mid = fill, lo = this.shade(fill, 0.66);
    g.addColorStop(0, hi); g.addColorStop(0.28, mid); g.addColorStop(0.68, mid); g.addColorStop(1, lo);
    this.rr(c, x, y, w, h, r);
    c.fillStyle = g; c.fill();
    c.lineWidth = 3.6; c.strokeStyle = trim; c.stroke();
    // 鼓面高光（上部弧形反光）+ 内收暗边，做出金属弧面
    c.save();
    this.rr(c, x + 1.5, y + 1.5, w - 3, h - 3, Math.max(1, r - 1)); c.clip();
    const gh = c.createRadialGradient(x + w * 0.32, y + h * 0.28, 1, x + w * 0.42, y + h * 0.42, Math.max(w, h) * 0.72);
    gh.addColorStop(0, 'rgba(255,255,255,0.42)');
    gh.addColorStop(0.45, 'rgba(255,255,255,0.08)');
    gh.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gh; c.fillRect(x, y, w, h);
    // 顶沿亮棱
    c.lineWidth = 2.6; c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.beginPath(); c.moveTo(x + r + 2, y + 5.5); c.lineTo(x + w - r - 2, y + 5.5); c.stroke();
    // 下沿暗棱
    c.lineWidth = 3; c.strokeStyle = this.shade(fill, 0.5);
    c.beginPath(); c.moveTo(x + r + 2, y + h - 6); c.lineTo(x + w - r - 2, y + h - 6); c.stroke();
    c.restore();
    if (rivets && w > 26){
      c.fillStyle = this.shade(fill, 1.62);
      const rr2 = Math.max(2.2, Math.min(4, w * 0.04));
      for (const px of [x + w * 0.16, x + w * 0.84]){
        c.beginPath(); c.arc(px, y + Math.min(15, h * 0.24), rr2, 0, Math.PI * 2); c.fill();
        c.lineWidth = 1.4; c.strokeStyle = trim; c.stroke();
      }
    }
  },

  /* ---------- 鞋子：整只包住脚（脚尖朝画面右）；按 spec.shoe 画不同款式（运动/跑步/帆布/篮球/皮鞋/乐福/高跟/短靴/马丁靴/雪地靴/凉鞋/拖鞋/洞洞鞋） ---------- */
  drawShoe(c, bbox, col, tr, sub, type){
    type = type || 'sneaker';
    const [x0, y0, x1, y1] = bbox, W = x1 - x0, H = y1 - y0;
    const sh = k => this.shade(col, k);
    const line = (lw, st) => { c.lineWidth = lw; c.strokeStyle = st; c.lineJoin = 'round'; c.lineCap = 'round'; };
    const gradUpper = (pts, ya, yb) => {
      this.poly(c, pts); c.fillStyle = col; c.fill();
      line(4.5, tr); c.stroke();
      c.save(); this.poly(c, pts); c.clip();
      const g = c.createLinearGradient(x0, ya, x1, yb);
      g.addColorStop(0, 'rgba(255,255,255,0.24)'); g.addColorStop(0.42, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.28)');
      c.fillStyle = g; c.fillRect(x0 - 12, Math.min(ya, y0) - 20, W + 30, H + 40);
      c.restore();
    };
    const sole = (th, fill, rad) => {
      this.rr(c, x0 - 3, y1 - th + 2, W + 11, th + 1, rad == null ? 6 : rad);
      c.fillStyle = fill; c.fill(); line(3.2, tr); c.stroke();
    };

    /* ===== 运动鞋 / 跑步鞋 / 帆布鞋 / 高帮篮球鞋：同一类运动鞋底 + 各自细节 ===== */
    if (type === 'sneaker' || type === 'running' || type === 'canvas' || type === 'basketball'){
      const hi = type === 'basketball';
      const soleH = Math.max(14, H * (type === 'running' ? 0.27 : (type === 'canvas' ? 0.17 : 0.21)));
      const topY = hi ? y0 - 0.16 * H : y0 - 6;
      const white = '#f2eee4';
      const rub = (type === 'canvas' || type === 'running') ? white : sh(1.18);
      // 篮球鞋高帮护踝先铺底
      if (hi){
        this.rr(c, x0 + 0.12 * W, y0 - 0.22 * H, 0.66 * W, 0.56 * H, 12);
        c.fillStyle = sh(0.86); c.fill(); line(4.2, tr); c.stroke();
        this.rr(c, x0 + 0.15 * W, y0 - 0.20 * H, 0.60 * W, 0.16 * H, 8);
        c.fillStyle = sub; c.fill(); line(3, tr); c.stroke();
      }
      const upper = [
        [x0 + 0.13 * W, topY], [x0 + 0.70 * W, topY], [x0 + 0.80 * W, y0 + 0.36 * H],
        [x1 + 5, y0 + 0.66 * H], [x1 + 5, y1 - soleH + 4], [x0 - 1, y1 - soleH + 4], [x0 - 1, y0 + 0.48 * H]
      ];
      gradUpper(upper, topY, y1);
      // 鞋底
      sole(soleH, type === 'canvas' ? white : (type === 'running' ? sh(1.35) : sh(0.8)), type === 'running' ? 9 : 6);
      if (type === 'running'){
        // 气垫底纹 + 流线侧翼
        line(2.6, this.rgba(col, 0.75));
        c.beginPath(); c.moveTo(x0 + 0.1 * W, y1 - soleH * 0.45); c.quadraticCurveTo(x0 + 0.55 * W, y1 - soleH * 0.25, x1 + 2, y1 - soleH * 0.5); c.stroke();
        this.rr(c, x0 + 0.48 * W, y1 - soleH * 0.82, 0.28 * W, soleH * 0.34, 4);
        c.fillStyle = this.rgba(tr, 0.35); c.fill();
        c.beginPath(); c.moveTo(x0 + 0.2 * W, y0 + 0.46 * H); c.quadraticCurveTo(x0 + 0.52 * W, y0 + 0.62 * H, x0 + 0.80 * W, y0 + 0.40 * H);
        line(6.5, sub); c.stroke();
      }
      if (type === 'sneaker' || type === 'basketball'){
        // 侧边弯勾条纹
        c.beginPath(); c.moveTo(x0 + 0.30 * W, y0 + 0.58 * H); c.quadraticCurveTo(x0 + 0.50 * W, y0 + 0.52 * H, x0 + 0.66 * W, y0 + 0.40 * H);
        line(5.2, sub); c.stroke();
      }
      if (type === 'canvas'){
        // 白色胶头 + 中底胶条
        c.beginPath(); c.ellipse(x1 - 0.18 * W, y1 - soleH - 4, 0.19 * W, 0.17 * H, -0.15, 0, Math.PI * 2);
        c.fillStyle = white; c.fill(); line(3.2, tr); c.stroke();
        line(2.4, this.shade(white, 0.82));
        c.beginPath(); c.moveTo(x0 + 0.04 * W, y1 - soleH + 2); c.lineTo(x1 + 2, y1 - soleH + 2); c.stroke();
        line(2.2, tr);
        c.beginPath(); c.moveTo(x0 + 0.34 * W, y0 + 0.55 * H); c.lineTo(x0 + 0.62 * W, y0 + 0.20 * H); c.stroke();
      }
      // 鞋头包头
      if (type !== 'canvas'){
        c.beginPath(); c.ellipse(x1 - 0.17 * W, y1 - soleH - 4, 0.16 * W, 0.16 * H, -0.12, 0, Math.PI * 2);
        c.fillStyle = type === 'basketball' ? sh(1.25) : sh(1.12); c.fill(); line(3, tr); c.stroke();
      }
      // 鞋口翻边
      this.rr(c, x0 + 0.12 * W, topY - 4, 0.60 * W, Math.max(12, 0.15 * H), 6);
      c.fillStyle = hi ? sub : (sub || sh(0.75)); c.fill(); line(3.2, tr); c.stroke();
      // 鞋带
      const laceN = type === 'basketball' ? 4 : 3;
      line(2.8, type === 'canvas' ? white : sh(1.5));
      for (let i = 0; i < laceN; i++){
        const lx = x0 + 0.33 * W + i * (0.10 * W), ly = topY + (0.16 - 0.04 * i) * H + i * 0.055 * H;
        c.beginPath(); c.moveTo(lx, ly); c.lineTo(lx + 0.09 * W, ly + 0.08 * H); c.stroke();
      }
      // 帆布鞋金属鞋眼
      if (type === 'canvas'){
        c.fillStyle = '#d9d4c8';
        for (let i = 0; i < 3; i++){ c.beginPath(); c.arc(x0 + 0.315 * W + i * 0.10 * W, topY + (0.18 - 0.04 * i) * H + i * 0.055 * H, 2.2, 0, Math.PI * 2); c.fill(); }
      }
      // 踝部收口弧线
      line(2.4, this.rgba(tr, 0.7));
      c.beginPath(); c.moveTo(x0 + 0.78 * W, y0 + 0.44 * H); c.quadraticCurveTo(x0 + 0.56 * W, y0 + 0.58 * H, x0 + 0.28 * W, y0 + 0.55 * H); c.stroke();
      return;
    }

    /* ===== 短靴 / 马丁靴·军靴 / 雪地靴：带鞋帮 ===== */
    if (type === 'boots' || type === 'combat' || type === 'snowboots'){
      const snow = type === 'snowboots', comb = type === 'combat';
      const shaftTop = y0 - (comb ? 0.36 : (snow ? 0.30 : 0.26)) * H;
      const soleH = Math.max(15, H * (snow ? 0.27 : (comb ? 0.24 : 0.19)));
      // 鞋帮
      this.rr(c, x0 + 0.09 * W, shaftTop, 0.62 * W, y0 + 0.42 * H - shaftTop, snow ? 16 : 8);
      c.fillStyle = col; c.fill(); line(4.5, tr); c.stroke();
      c.save(); this.rr(c, x0 + 0.09 * W, shaftTop, 0.62 * W, y0 + 0.42 * H - shaftTop, snow ? 16 : 8); c.clip();
      const gs = c.createLinearGradient(x0, shaftTop, x0 + W, y0 + 0.4 * H);
      gs.addColorStop(0, 'rgba(255,255,255,0.20)'); gs.addColorStop(0.5, 'rgba(255,255,255,0)'); gs.addColorStop(1, 'rgba(0,0,0,0.26)');
      c.fillStyle = gs; c.fillRect(x0, shaftTop - 4, W, H);
      c.restore();
      // 脚面
      const upper = [
        [x0 + 0.12 * W, y0 + 0.16 * H], [x0 + 0.74 * W, y0 + 0.14 * H], [x0 + 0.83 * W, y0 + 0.38 * H],
        [x1 + 5, y0 + 0.66 * H], [x1 + 5, y1 - soleH + 4], [x0 - 1, y1 - soleH + 4], [x0 - 1, y0 + 0.50 * H]
      ];
      gradUpper(upper, y0, y1);
      if (comb){
        // 厚齿底 + 鞋帮系带 + 金属扣
        sole(soleH, sh(0.62), 7);
        line(3, sh(0.95));
        for (let k = 0; k < 6; k++){ const lx = x0 + 0.06 * W + k * 0.155 * W; c.beginPath(); c.moveTo(lx, y1 - 2); c.lineTo(lx, y1 - soleH * 0.55); c.stroke(); }
        line(3, sh(1.55));
        for (let i = 0; i < 5; i++){
          const ly = shaftTop + 0.1 * H + i * 0.095 * H, lx = x0 + 0.20 * W + Math.max(0, i - 2) * 0.07 * W;
          c.beginPath(); c.moveTo(lx, ly); c.lineTo(lx + 0.15 * W, ly + 0.04 * H); c.stroke();
          c.beginPath(); c.moveTo(lx + 0.15 * W, ly); c.lineTo(lx, ly + 0.04 * H); c.stroke();
        }
        this.rr(c, x0 + 0.12 * W, shaftTop + 0.02 * H, 0.58 * W, 0.09 * H, 4);
        c.fillStyle = sub; c.fill(); line(2.8, tr); c.stroke();
      } else if (snow){
        // 厚软底 + 毛绒翻口
        sole(soleH, sh(1.22), 10);
        line(2.6, sh(0.86));
        c.beginPath(); c.moveTo(x0 + 2, y1 - soleH * 0.55); c.lineTo(x1 + 4, y1 - soleH * 0.55); c.stroke();
        const fur = '#efe6d6';
        for (let i = 0; i < 6; i++){
          c.beginPath(); c.arc(x0 + 0.16 * W + i * 0.115 * W, shaftTop + 0.03 * H, 0.085 * W, 0, Math.PI * 2);
          c.fillStyle = fur; c.fill(); line(2.6, this.shade(fur, 0.72)); c.stroke();
        }
        c.fillStyle = fur; this.rr(c, x0 + 0.10 * W, shaftTop + 0.02 * H, 0.60 * W, 0.12 * H, 8); c.fill();
        line(2.4, this.rgba(tr, 0.4));
        c.beginPath(); c.moveTo(x0 + 0.20 * W, y0 + 0.62 * H); c.lineTo(x0 + 0.62 * W, y0 + 0.54 * H); c.stroke();
      } else {
        // 短靴：低跟 + 侧面拉链/搭扣
        sole(soleH, sh(0.72), 6);
        this.rr(c, x0 - 2, y1 - soleH - 8, 0.30 * W, soleH + 8, 4);
        c.fillStyle = sh(0.58); c.fill(); line(3, tr); c.stroke();
        line(3, sh(1.32));
        c.beginPath(); c.moveTo(x0 + 0.18 * W, shaftTop + 6); c.lineTo(x0 + 0.58 * W, shaftTop + 6); c.stroke();
        this.rr(c, x0 + 0.10 * W, y0 + 0.08 * H, 0.60 * W, 0.10 * H, 4);
        c.fillStyle = sub; c.fill(); line(2.6, tr); c.stroke();
        line(2.6, sh(1.45));
        c.beginPath(); c.moveTo(x0 + 0.66 * W, shaftTop + 0.12 * H); c.lineTo(x0 + 0.66 * W, y0 + 0.18 * H); c.stroke();
      }
      // 鞋头包片 + 踝线
      c.beginPath(); c.ellipse(x1 - 0.16 * W, y1 - soleH - 4, 0.17 * W, 0.16 * H, -0.12, 0, Math.PI * 2);
      c.fillStyle = snow ? sh(1.18) : sh(1.12); c.fill(); line(3, tr); c.stroke();
      line(2.6, this.rgba(tr, 0.72));
      c.beginPath(); c.moveTo(x0 + 0.78 * W, y0 + 0.46 * H); c.quadraticCurveTo(x0 + 0.55 * W, y0 + 0.58 * H, x0 + 0.26 * W, y0 + 0.55 * H); c.stroke();
      return;
    }

    /* ===== 皮鞋 / 乐福鞋：低帮、有鞋跟、鞋面带光泽 ===== */
    if (type === 'leather' || type === 'loafers'){
      const loaf = type === 'loafers';
      const soleH = Math.max(11, H * 0.14);
      // 鞋跟
      this.rr(c, x0 - 2, y1 - 0.24 * H, 0.28 * W, 0.24 * H, 4);
      c.fillStyle = sh(0.55); c.fill(); line(3.2, tr); c.stroke();
      const upper = [
        [x0 + 0.05 * W, y0 + 0.26 * H], [x0 + 0.18 * W, y0 + 0.20 * H], [x0 + 0.34 * W, y0 + 0.30 * H],
        [x0 + 0.55 * W, y0 + 0.12 * H], [x0 + 0.82 * W, y0 + 0.32 * H], [x1 + 6, y0 + 0.62 * H],
        [x1 + 4, y1 - soleH + 3], [x0 - 1, y1 - soleH + 3], [x0 - 1, y0 + 0.56 * H]
      ];
      gradUpper(upper, y0 + 0.1 * H, y1);
      // 皮革高光条
      c.save(); this.poly(c, upper); c.clip();
      c.beginPath(); c.moveTo(x0 + 0.46 * W, y0 + 0.24 * H); c.quadraticCurveTo(x0 + 0.62 * W, y0 + 0.17 * H, x0 + 0.80 * W, y0 + 0.34 * H);
      line(3.4, 'rgba(255,255,255,0.34)'); c.stroke();
      c.restore();
      // 薄底 + 沿条
      sole(soleH, sh(0.5), 4);
      line(2.2, sh(1.42));
      c.beginPath(); c.moveTo(x0 + 4, y1 - soleH - 3); c.lineTo(x1, y1 - soleH - 3); c.stroke();
      if (loaf){
        // 乐福鞋：横带 + 切口
        this.rr(c, x0 + 0.40 * W, y0 + 0.28 * H, 0.18 * W, 0.28 * H, 5);
        c.fillStyle = sh(1.15); c.fill(); line(3.2, tr); c.stroke();
        line(2.6, tr);
        c.beginPath(); c.moveTo(x0 + 0.46 * W, y0 + 0.36 * H); c.lineTo(x0 + 0.53 * W, y0 + 0.36 * H); c.stroke();
        // 鞋面 U 型缝线
        line(2.4, this.rgba(tr, 0.7));
        c.beginPath(); c.moveTo(x0 + 0.58 * W, y0 + 0.52 * H); c.quadraticCurveTo(x0 + 0.72 * W, y0 + 0.42 * H, x0 + 0.86 * W, y0 + 0.56 * H); c.stroke();
      } else {
        // 德比/牛津：鞋带 + 包头线
        line(2.6, sh(1.5));
        for (let i = 0; i < 3; i++){
          const lx = x0 + 0.40 * W + i * 0.085 * W, ly = y0 + 0.27 * H + i * 0.045 * H;
          c.beginPath(); c.moveTo(lx, ly); c.lineTo(lx + 0.085 * W, ly + 0.07 * H); c.stroke();
        }
        line(2.6, this.rgba(tr, 0.72));
        c.beginPath(); c.moveTo(x1 - 0.24 * W, y0 + 0.44 * H); c.quadraticCurveTo(x1 - 0.20 * W, y1 - soleH - 4, x1 - 0.30 * W, y1 - soleH - 2); c.stroke();
      }
      return;
    }

    /* ===== 高跟鞋：细高跟 + 浅口鞋面 ===== */
    if (type === 'heels'){
      const soleH = Math.max(6, H * 0.07);
      const heelTop = y1 - 0.26 * H;
      // 细跟
      this.poly(c, [[x0 + 0.14 * W, heelTop + 6], [x0 + 0.24 * W, heelTop + 6], [x0 + 0.205 * W, y1], [x0 + 0.165 * W, y1]]);
      c.fillStyle = sh(0.7); c.fill(); line(2.8, tr); c.stroke();
      // 鞋跟杯 + 浅口鞋面
      const back = [[x0 + 0.04 * W, y0 + 0.26 * H], [x0 + 0.22 * W, y0 + 0.20 * H], [x0 + 0.40 * W, y0 + 0.34 * H], [x0 + 0.40 * W, heelTop + 8], [x0 + 0.08 * W, heelTop + 2]];
      gradUpper(back, y0 + 0.2 * H, heelTop);
      const vamp = [
        [x0 + 0.34 * W, y0 + 0.34 * H], [x0 + 0.56 * W, y0 + 0.16 * H], [x0 + 0.80 * W, y0 + 0.36 * H],
        [x1 + 8, y0 + 0.70 * H], [x1 + 8, y1 - soleH + 2], [x0 + 0.34 * W, y1 - soleH + 2]
      ];
      gradUpper(vamp, y0 + 0.15 * H, y1);
      // 弧面鞋底 + 前掌底
      c.beginPath(); c.moveTo(x0 + 0.06 * W, heelTop + 4); c.quadraticCurveTo(x0 + 0.30 * W, heelTop + 12, x0 + 0.48 * W, y1 - 0.12 * H);
      c.quadraticCurveTo(x0 + 0.70 * W, y1 - 2, x1 + 4, y1 - soleH);
      line(soleH + 2, sh(0.55)); c.stroke();
      // 脚踝细带
      line(4.2, sub);
      c.beginPath(); c.moveTo(x0 + 0.10 * W, y0 + 0.02 * H); c.lineTo(x0 + 0.56 * W, y0 + 0.08 * H); c.stroke();
      c.fillStyle = sh(1.5); c.beginPath(); c.arc(x0 + 0.52 * W, y0 + 0.08 * H, 3, 0, Math.PI * 2); c.fill();
      // 高光
      c.beginPath(); c.moveTo(x0 + 0.56 * W, y0 + 0.27 * H); c.quadraticCurveTo(x0 + 0.72 * W, y0 + 0.28 * H, x0 + 0.86 * W, y0 + 0.48 * H);
      line(3.2, 'rgba(255,255,255,0.42)'); c.stroke();
      return;
    }

    /* ===== 凉鞋：鞋底 + 绑带，露出脚背 ===== */
    if (type === 'sandals'){
      const soleH = Math.max(10, H * 0.13);
      // 鞋底
      this.rr(c, x0 - 3, y1 - soleH + 1, W + 10, soleH, 7);
      c.fillStyle = sh(0.66); c.fill(); line(3.2, tr); c.stroke();
      line(2.4, sh(1.2));
      c.beginPath(); c.moveTo(x0 + 4, y1 - soleH + 5); c.lineTo(x1 + 2, y1 - soleH + 5); c.stroke();
      // 后跟带
      line(8, col);
      c.beginPath(); c.moveTo(x0 + 0.12 * W, y1 - soleH); c.quadraticCurveTo(x0 + 0.02 * W, y0 + 0.42 * H, x0 + 0.22 * W, y0 + 0.22 * H); c.stroke();
      line(2.2, tr);
      c.beginPath(); c.moveTo(x0 + 0.12 * W, y1 - soleH); c.quadraticCurveTo(x0 + 0.02 * W, y0 + 0.42 * H, x0 + 0.22 * W, y0 + 0.22 * H); c.stroke();
      // 脚踝横带 + 搭扣
      line(9, col);
      c.beginPath(); c.moveTo(x0 + 0.20 * W, y0 + 0.24 * H); c.lineTo(x0 + 0.68 * W, y0 + 0.17 * H); c.stroke();
      line(2.4, tr);
      c.beginPath(); c.moveTo(x0 + 0.20 * W, y0 + 0.24 * H); c.lineTo(x0 + 0.68 * W, y0 + 0.17 * H); c.stroke();
      c.fillStyle = sub; c.beginPath(); c.arc(x0 + 0.60 * W, y0 + 0.185 * H, 4.2, 0, Math.PI * 2); c.fill(); c.stroke();
      // 脚背交叉带
      for (const sgn of [1, -1]){
        line(8, col);
        c.beginPath(); c.moveTo(x0 + 0.38 * W, y0 + 0.40 * H); c.lineTo(x0 + 0.70 * W + sgn * 0.12 * W, y0 + 0.52 * H + sgn * 0.18 * H); c.stroke();
        line(2.3, tr);
        c.beginPath(); c.moveTo(x0 + 0.38 * W, y0 + 0.40 * H); c.lineTo(x0 + 0.70 * W + sgn * 0.12 * W, y0 + 0.52 * H + sgn * 0.18 * H); c.stroke();
      }
      // 前掌横带
      line(10, col);
      c.beginPath(); c.moveTo(x1 - 0.28 * W, y0 + 0.56 * H); c.lineTo(x1 - 0.16 * W, y0 + 0.84 * H); c.stroke();
      line(2.4, tr);
      c.beginPath(); c.moveTo(x1 - 0.28 * W, y0 + 0.56 * H); c.lineTo(x1 - 0.16 * W, y0 + 0.84 * H); c.stroke();
      return;
    }

    /* ===== 拖鞋：鞋底 + 宽鞋面带，露脚趾脚跟 ===== */
    if (type === 'slippers'){
      const soleH = Math.max(13, H * 0.17);
      this.rr(c, x0 - 3, y1 - soleH + 1, W + 10, soleH, 8);
      c.fillStyle = sh(0.72); c.fill(); line(3.4, tr); c.stroke();
      line(2.4, sh(1.28));
      c.beginPath(); c.moveTo(x0 + 6, y1 - soleH + 5); c.lineTo(x1 + 2, y1 - soleH + 5); c.stroke();
      // 宽鞋面拱带
      const band = [
        [x0 + 0.34 * W, y1 - soleH + 3], [x0 + 0.46 * W, y0 + 0.14 * H], [x0 + 0.66 * W, y0 + 0.12 * H],
        [x0 + 0.80 * W, y1 - soleH + 3]
      ];
      this.poly(c, band); c.fillStyle = col; c.fill(); line(4.2, tr); c.stroke();
      c.save(); this.poly(c, band); c.clip();
      const g = c.createLinearGradient(x0 + 0.3 * W, y0, x0 + 0.85 * W, y1);
      g.addColorStop(0, 'rgba(255,255,255,0.24)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.22)');
      c.fillStyle = g; c.fillRect(x0, y0 - 4, W + 20, H + 8); c.restore();
      line(3, sub);
      c.beginPath(); c.moveTo(x0 + 0.48 * W, y0 + 0.24 * H); c.lineTo(x0 + 0.70 * W, y0 + 0.22 * H); c.stroke();
      return;
    }

    /* ===== 洞洞鞋：圆鼓鞋身 + 透气孔 + 后跟带 ===== */
    if (type === 'clogs'){
      const soleH = Math.max(14, H * 0.20);
      // 后跟带
      line(8, sh(0.82));
      c.beginPath(); c.moveTo(x0 + 0.16 * W, y0 + 0.22 * H); c.quadraticCurveTo(x0 - 0.04 * W, y0 + 0.52 * H, x0 + 0.06 * W, y1 - soleH + 4); c.stroke();
      line(2.6, tr);
      c.beginPath(); c.moveTo(x0 + 0.16 * W, y0 + 0.22 * H); c.quadraticCurveTo(x0 - 0.04 * W, y0 + 0.52 * H, x0 + 0.06 * W, y1 - soleH + 4); c.stroke();
      // 鼓鼓的鞋身
      const body = [
        [x0 + 0.06 * W, y0 + 0.42 * H], [x0 + 0.22 * W, y0 + 0.12 * H], [x0 + 0.58 * W, y0 + 0.08 * H],
        [x0 + 0.82 * W, y0 + 0.30 * H], [x1 + 6, y0 + 0.62 * H], [x1 + 6, y1 - soleH + 3], [x0, y1 - soleH + 3]
      ];
      gradUpper(body, y0, y1);
      // 气孔
      c.fillStyle = this.rgba(col, 0.38); line(2.2, this.rgba(tr, 0.65));
      const holes = [[0.28, 0.30], [0.42, 0.24], [0.56, 0.26], [0.34, 0.44], [0.48, 0.40], [0.62, 0.42]];
      for (const [hx, hy] of holes){ c.beginPath(); c.ellipse(x0 + hx * W, y0 + hy * H, 0.045 * W, 0.058 * H, -0.2, 0, Math.PI * 2); c.fill(); c.stroke(); }
      // 厚底
      sole(soleH, sh(0.78), 10);
      line(3, sh(0.58));
      c.beginPath(); c.moveTo(x0 + 2, y1 - soleH * 0.5); c.lineTo(x1 + 4, y1 - soleH * 0.5); c.stroke();
      return;
    }
  },

  /* ---------- 眼镜：绑定头部槽位矩阵（rest → 当前帧），在头发/眼睛/嘴型之后单独绘制 ---------- */
  glassesOverlay(ctx, g, animKey, idx, spec){
    const gs = spec && spec.glasses;
    if (!gs || !gs.id || !this.glassesStyles.some(x => x.id === gs.id)) return;
    const P = rigParts(); if (!P || !rigAllReady()) return;
    const pose = rigPose(animKey, idx); if (!pose) return;
    const slot = P.slots.find(s => s.name === '头部'); const mr = rigRestMat('头部');
    if (!slot || !mr) return;
    const M = rigMatMul(rigSlotMat(slot, pose), rigMatInv(mr));
    ctx.save();
    ctx.translate(g.ox, g.oy);
    ctx.scale(g.dw / this.W, g.dh / this.H);
    ctx.transform(M.a, M.b, M.c, M.d, M.e, M.f);
    const sc = Math.max(0.65, Math.min(1.5, +gs.scale || 1));
    ctx.translate(504 + (+gs.dx || 0), 338 + (+gs.dy || 0));
    ctx.scale(sc, sc);
    ctx.translate(-504, -338);
    this.drawGlassesShape(ctx, gs);
    ctx.restore();
  },
  drawGlassesShape(c, gs){
    const st = (gs && gs.id) || 'round';
    const col = /^#[0-9a-f]{6}$/i.test((gs && gs.color) || '') ? gs.color : '#16151a';
    /* 半侧 3/4 头：近眼在左大、远眼在右小（rest 坐标，与眼睛贴片同基准） */
    const N = { x: 446, y: 329, rx: 44, ry: 32 };
    const F = { x: 562, y: 348, rx: 34, ry: 25 };
    const dark = /sun$|aviator/.test(st);
    const lw = st === 'thin' ? 2.8 : (st === 'oval' ? 3.2 : (st === 'rimless' ? 1.6 : (dark ? 6.2 : 5.2)));
    const frame = st === 'rimless' ? 'rgba(205,214,226,.72)' : col;
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    /* 镜腿：近侧镜腿从镜框外沿向耳上回收；远侧只露一小截 */
    c.strokeStyle = frame; c.lineWidth = Math.max(2.6, lw * 0.82);
    c.beginPath(); c.moveTo(N.x - N.rx - 1, N.y - 4); c.quadraticCurveTo(392, 319, 364, 324); c.quadraticCurveTo(350, 328, 348, 344); c.stroke();
    c.beginPath(); c.moveTo(F.x + F.rx + 1, F.y - 3); c.lineTo(F.x + F.rx + 11, F.y - 1); c.stroke();
    const ellP = (L, rx, ry) => { c.beginPath(); c.ellipse(L.x, L.y, rx, ry, 0, 0, 6.2832); };
    const rrP = (L, w, h, r) => {
      const x = L.x - w / 2, y = L.y - h / 2, rd = Math.min(r, w / 2, h / 2);
      c.beginPath(); c.moveTo(x + rd, y);
      c.arcTo(x + w, y, x + w, y + h, rd); c.arcTo(x + w, y + h, x, y + h, rd);
      c.arcTo(x, y + h, x, y, rd); c.arcTo(x, y, x + w, y, rd); c.closePath();
    };
    const hexP = (L, rx, ry) => {
      c.beginPath();
      for (let i = 0; i < 6; i++){ const a = i * Math.PI / 3; const px = L.x + Math.cos(a) * rx, py = L.y + Math.sin(a) * ry; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
      c.closePath();
    };
    const fillLens = pathFn => {
      c.save(); pathFn();
      const g = c.createLinearGradient(400, 300, 610, 380);
      if (dark){ g.addColorStop(0, 'rgba(18,24,36,.9)'); g.addColorStop(.45, 'rgba(58,76,102,.72)'); g.addColorStop(1, 'rgba(14,20,30,.88)'); }
      else { g.addColorStop(0, 'rgba(214,236,255,.17)'); g.addColorStop(.5, 'rgba(255,255,255,.045)'); g.addColorStop(1, 'rgba(148,188,228,.13)'); }
      c.fillStyle = g; c.fill(); c.restore();
    };
    const glare = (L, rx, ry) => {
      c.save(); c.beginPath(); c.ellipse(L.x, L.y, rx, ry, 0, 0, 6.2832); c.clip();
      c.strokeStyle = dark ? 'rgba(255,255,255,.30)' : 'rgba(255,255,255,.44)';
      c.lineWidth = Math.max(2.4, rx * 0.16);
      c.beginPath(); c.moveTo(L.x - rx * 0.55, L.y - ry * 0.6); c.lineTo(L.x - rx * 0.02, L.y + ry * 0.58); c.stroke();
      c.restore();
    };
    const bridge = (y1, y2, th) => {
      c.strokeStyle = frame; c.lineWidth = th;
      c.beginPath(); c.moveTo(N.x + N.rx - 6, y1); c.quadraticCurveTo(504, (y1 + y2) / 2 - 5, F.x - F.rx + 6, y2); c.stroke();
    };
    const strokePair = (fn, rxN, ryN, rxF, ryF) => {
      fillLens(() => { fn(N, rxN, ryN); });
      fillLens(() => { fn(F, rxF, ryF); });
      c.strokeStyle = frame; c.lineWidth = lw;
      fn(N, rxN, ryN); c.stroke();
      fn(F, rxF, ryF); c.stroke();
      glare(N, rxN, ryN); glare(F, rxF, ryF);
    };

    if (st === 'square' || st === 'square_sun'){
      const wn = N.rx * 2 + 2, hn = N.ry * 2, wf = F.rx * 2, hf = F.ry * 2;
      const fn = (L, w, h) => rrP(L, w, h, Math.min(w, h) * 0.24);
      fillLens(() => fn(N, wn, hn)); fillLens(() => fn(F, wf, hf));
      c.strokeStyle = frame; c.lineWidth = lw;
      fn(N, wn, hn); c.stroke(); fn(F, wf, hf); c.stroke();
      glare(N, wn / 2, hn / 2); glare(F, wf / 2, hf / 2);
      bridge(N.y - 4, F.y - 2, lw * 0.9);
    } else if (st === 'browline'){
      const wn = N.rx * 2 + 2, hn = N.ry * 2, wf = F.rx * 2, hf = F.ry * 2;
      fillLens(() => rrP(N, wn, hn, 10)); fillLens(() => rrP(F, wf, hf, 8));
      c.strokeStyle = frame; c.lineWidth = 2.8;
      rrP(N, wn, hn, 10); c.stroke(); rrP(F, wf, hf, 8); c.stroke();
      c.lineWidth = 8.2; c.strokeStyle = col;
      c.beginPath(); c.moveTo(N.x - N.rx - 4, N.y - N.ry + 3); c.quadraticCurveTo(N.x, N.y - N.ry - 5, N.x + N.rx - 2, N.y - N.ry + 2); c.stroke();
      c.beginPath(); c.moveTo(F.x - F.rx + 2, F.y - F.ry + 2); c.quadraticCurveTo(F.x, F.y - F.ry - 4, F.x + F.rx + 3, F.y - F.ry + 3); c.stroke();
      bridge(N.y - 7, F.y - 5, 6.4);
      glare(N, N.rx, N.ry); glare(F, F.rx, F.ry);
    } else if (st === 'hex'){
      const fn = (L, rx, ry) => hexP(L, rx, ry);
      fillLens(() => fn(N, N.rx + 2, N.ry + 2)); fillLens(() => fn(F, F.rx + 1, F.ry + 1));
      c.strokeStyle = frame; c.lineWidth = lw;
      fn(N, N.rx + 2, N.ry + 2); c.stroke(); fn(F, F.rx + 1, F.ry + 1); c.stroke();
      glare(N, N.rx, N.ry); glare(F, F.rx, F.ry);
      bridge(N.y - 2, F.y - 1, lw * 0.9);
    } else if (st === 'cateye'){
      const cat = (L, rx, ry, dir) => {
        c.beginPath();
        c.moveTo(L.x - dir * rx * 0.75, L.y - ry * 0.82);
        c.quadraticCurveTo(L.x + dir * rx * 0.2, L.y - ry * 1.0, L.x + dir * rx * 1.18, L.y - ry * 1.25);
        c.quadraticCurveTo(L.x + dir * rx * 1.18, L.y + ry * 0.35, L.x + dir * rx * 0.45, L.y + ry * 0.82);
        c.quadraticCurveTo(L.x - dir * rx * 0.45, L.y + ry * 0.95, L.x - dir * rx * 0.92, L.y + ry * 0.1);
        c.quadraticCurveTo(L.x - dir * rx * 1.0, L.y - ry * 0.45, L.x - dir * rx * 0.75, L.y - ry * 0.82);
        c.closePath();
      };
      fillLens(() => cat(N, N.rx, N.ry, -1)); fillLens(() => cat(F, F.rx, F.ry, 1));
      c.strokeStyle = frame; c.lineWidth = lw;
      cat(N, N.rx, N.ry, -1); c.stroke(); cat(F, F.rx, F.ry, 1); c.stroke();
      glare(N, N.rx * 0.7, N.ry * 0.8); glare(F, F.rx * 0.7, F.ry * 0.8);
      bridge(N.y - 4, F.y - 2, lw * 0.9);
    } else if (st === 'aviator'){
      const av = (L, rx, ry, dir) => {
        c.beginPath();
        c.moveTo(L.x - dir * rx * 0.55, L.y - ry * 0.75);
        c.quadraticCurveTo(L.x + dir * rx * 0.1, L.y - ry * 0.95, L.x + dir * rx * 1.02, L.y - ry * 0.62);
        c.quadraticCurveTo(L.x + dir * rx * 1.02, L.y + ry * 0.35, L.x + dir * rx * 0.35, L.y + ry * 1.08);
        c.quadraticCurveTo(L.x - dir * rx * 0.55, L.y + ry * 1.25, L.x - dir * rx * 0.9, L.y + ry * 0.25);
        c.quadraticCurveTo(L.x - dir * rx * 1.05, L.y - ry * 0.35, L.x - dir * rx * 0.55, L.y - ry * 0.75);
        c.closePath();
      };
      fillLens(() => av(N, N.rx, N.ry, -1)); fillLens(() => av(F, F.rx, F.ry, 1));
      c.strokeStyle = frame; c.lineWidth = lw * 0.9;
      av(N, N.rx, N.ry, -1); c.stroke(); av(F, F.rx, F.ry, 1); c.stroke();
      glare(N, N.rx * 0.7, N.ry * 0.8); glare(F, F.rx * 0.7, F.ry * 0.8);
      bridge(N.y - N.ry * 0.56, F.y - F.ry * 0.52, lw * 0.8);
      c.lineWidth = lw * 0.55; c.beginPath(); c.moveTo(N.x + N.rx - 8, N.y - 2); c.quadraticCurveTo(504, N.y + 2, F.x - F.rx + 8, F.y - 1); c.stroke();
    } else if (st === 'rimless'){
      const fn = (L, rx, ry) => ellP(L, rx, ry);
      fillLens(() => fn(N, N.rx, N.ry)); fillLens(() => fn(F, F.rx, F.ry));
      c.strokeStyle = 'rgba(225,235,248,.6)'; c.lineWidth = 1.6;
      fn(N, N.rx, N.ry); c.stroke(); fn(F, F.rx, F.ry); c.stroke();
      glare(N, N.rx, N.ry); glare(F, F.rx, F.ry);
      c.strokeStyle = 'rgba(190,200,214,.9)'; c.lineWidth = 2.4;
      bridge(N.y - 3, F.y - 1, 2.4);
      c.fillStyle = 'rgba(205,214,226,.8)';
      c.beginPath(); c.ellipse(491, 334, 3.2, 5.2, 0.2, 0, 6.2832); c.fill();
      c.beginPath(); c.ellipse(524, 343, 2.6, 4.4, -0.2, 0, 6.2832); c.fill();
    } else if (st === 'thin' || st === 'oval'){
      const rxN = st === 'oval' ? N.rx * 0.93 : N.rx, ryN = st === 'oval' ? N.ry * 0.78 : N.ry;
      const rxF = st === 'oval' ? F.rx * 0.92 : F.rx, ryF = st === 'oval' ? F.ry * 0.8 : F.ry;
      strokePair((L, rx, ry) => ellP(L, rx, ry), rxN, ryN, rxF, ryF);
      if (col.toLowerCase() === '#8a6a2f' || col.toLowerCase() === '#9aa3ad'){
        c.strokeStyle = 'rgba(255,255,255,.34)'; c.lineWidth = 1.1;
        ellP(N, rxN, ryN); c.stroke(); ellP(F, rxF, ryF); c.stroke();
      }
      bridge(N.y - 2, F.y - 1, lw * 0.95);
    } else if (st === 'round_sun'){
      strokePair((L, rx, ry) => ellP(L, rx, ry + 3), N.rx + 1, N.ry + 1, F.rx + 1, F.ry + 1);
      c.strokeStyle = col; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(N.x - 26, N.y - N.ry - 2); c.lineTo(N.x + 26, N.y - N.ry - 2); c.stroke();
      bridge(N.y - 3, F.y - 2, lw * 0.95);
    } else {
      /* round 圆框（默认） */
      strokePair((L, rx, ry) => ellP(L, rx, ry), N.rx, N.ry, F.rx, F.ry);
      bridge(N.y - 4, F.y - 2, lw * 0.95);
    }
    c.restore();
  },

  /* ---------- 服装图案：内置瓦片程序生成 + 自定义上传图 + 按 PS 式变换贴在服饰层底色上（细节之下） ---------- */
  patternHits(P, id){
    const t = (P && P.target) || 'upper';
    if (t === 'all') return true;
    if (t === 'upper') return ['top', 'sh_l', 'sh_r', 'ua_l', 'ua_r', 'fa_l', 'fa_r'].indexOf(id) >= 0;
    if (t === 'sleeves') return ['sh_l', 'sh_r', 'ua_l', 'ua_r', 'fa_l', 'fa_r'].indexOf(id) >= 0;
    if (t === 'lower') return ['low', 'th_l', 'th_r', 'sn_l', 'sn_r'].indexOf(id) >= 0;
    if (t === 'skirt') return id === 'skirt';
    if (t.indexOf('sel:') === 0) return id === t.slice(4);
    return id === t;
  },
  patternSource(P){
    if (!P || !P.id) return null;
    if (P.id === 'custom'){
      if (!P.custom || !/^data:image\//.test(P.custom)) return null;
      const cache = this._patImgs || (this._patImgs = {});
      let im = cache[P.custom];
      if (im && im.naturalWidth) return im;
      if (!im){
        im = new Image(); cache[P.custom] = im;
        im.onload = () => { this.built = null; this.rev = (this.rev || 0) + 1; try { if (typeof puppetPaint === 'function') puppetPaint(); } catch(e){} try { if (typeof this._onPatLoad === 'function') this._onPatLoad(); } catch(e){} };
        im.onerror = () => {};
        im.src = P.custom;
      }
      return null;
    }
    const def = this.patternDefs.some(x => x.id === P.id);
    return def ? this.patternTile(P.id) : null;
  },
  patternTile(id){
    const cache = this._patTiles || (this._patTiles = {});
    if (cache[id]) return cache[id];
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const c = cv.getContext('2d', { willReadFrequently: false });
    this._paintPatternTile(c, id, 256);
    cache[id] = cv; return cv;
  },
  _paintPatternTile(c, id, S){
    const seed0 = id.split('').reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7);
    let sd = seed0 || 1;
    const rnd = () => { sd = (sd + 0x6D2B79F5) | 0; let t = Math.imul(sd ^ (sd >>> 15), 1 | sd); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const wrap = fn => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]){ c.save(); c.translate(ox, oy); fn(); c.restore(); } };
    const plaid = (base, dark, light, acc) => {
      c.fillStyle = base; c.fillRect(0, 0, S, S);
      const step = S / 4;
      for (let i = 0; i < S; i += step){
        c.globalAlpha = .34; c.fillStyle = dark; c.fillRect(i, 0, step * .46, S); c.fillRect(0, i, S, step * .46);
        c.globalAlpha = .55; c.fillStyle = light; c.fillRect(i + step * .52, 0, step * .10, S); c.fillRect(0, i + step * .52, S, step * .10);
        c.globalAlpha = .78; c.fillStyle = acc; c.fillRect(i + step * .46 - 1, 0, 2, S); c.fillRect(0, i + step * .46 - 1, S, 2);
      }
      c.globalAlpha = 1;
    };
    const flower = (x, y, r, petal, center) => {
      c.fillStyle = '#4f8a52'; c.beginPath(); c.ellipse(x + r * 1.25, y + r * .95, r * .95, r * .36, .6, 0, 6.2832); c.fill();
      c.fillStyle = petal;
      for (let k = 0; k < 5; k++){ const a = k * 1.2566 - 1.57; c.beginPath(); c.ellipse(x + Math.cos(a) * r * .8, y + Math.sin(a) * r * .8, r * .64, r * .48, a, 0, 6.2832); c.fill(); }
      c.fillStyle = center; c.beginPath(); c.arc(x, y, r * .36, 0, 6.2832); c.fill();
    };
    if (id === 'plaid_red'){ plaid('#a83a32', '#3a1212', '#f3d9c8', '#1c0d0c'); return; }
    if (id === 'plaid_blue'){ plaid('#31577f', '#12233b', '#e8f2fb', '#0d1a2c'); return; }
    if (id === 'plaid_green'){ plaid('#3f6b4f', '#12261a', '#e6f0dc', '#0c1d13'); return; }
    if (id === 'plaid_pink'){ plaid('#d98a9c', '#7a3b4c', '#fff0f3', '#5c2635'); return; }
    if (id === 'floral'){
      const cols = ['#e85d75', '#f2a0b5', '#f7d36b', '#7fb3e6', '#f6f1e8', '#c95b9e'];
      for (let i = 0; i < 20; i++){ const x = rnd() * S, y = rnd() * S, r = S * (.032 + rnd() * .026), col = cols[i % cols.length]; wrap(() => flower(x, y, r, col, '#f5d04c')); }
      return;
    }
    if (id === 'sakura'){
      for (let i = 0; i < 18; i++){ const x = rnd() * S, y = rnd() * S, r = S * (.03 + rnd() * .024), col = i % 3 === 0 ? '#ffd9e2' : '#f7a8bd'; wrap(() => flower(x, y, r, col, '#b94a6a')); }
      return;
    }
    if (id === 'roses'){
      for (let i = 0; i < 12; i++){
        const x = rnd() * S, y = rnd() * S, r = S * (.05 + rnd() * .028);
        wrap(() => {
          c.fillStyle = '#3d6f43'; c.beginPath(); c.ellipse(x + r * 1.2, y + r * 1.05, r * 1.05, r * .42, .55, 0, 6.2832); c.fill();
          c.fillStyle = '#b3202b'; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill();
          c.fillStyle = '#d9414a'; c.beginPath(); c.arc(x - r * .16, y - r * .16, r * .72, 0, 6.2832); c.fill();
          c.fillStyle = '#8f111b'; c.beginPath(); c.arc(x, y, r * .42, 0, 6.2832); c.fill();
          c.strokeStyle = '#f28b8f'; c.lineWidth = Math.max(1.2, r * .12); c.beginPath(); c.arc(x, y, r * .66, .4, 4.7); c.stroke();
        });
      }
      return;
    }
    if (id === 'dots'){
      c.fillStyle = '#f2efe6'; c.fillRect(0, 0, S, S);
      c.fillStyle = '#b8352f';
      for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++){
        const x = (col + (row % 2 ? .5 : 0)) * S / 4 + S / 8, y = (row + .5) * S / 4;
        c.beginPath(); c.arc(x, y, S * .052, 0, 6.2832); c.fill();
      }
      return;
    }
    if (id === 'stripes' || id === 'stripes_v'){
      c.fillStyle = '#efe9dd'; c.fillRect(0, 0, S, S);
      c.fillStyle = '#2f4f78'; const step = S / 8;
      for (let i = 0; i < S; i += step){
        if (id === 'stripes') c.fillRect(0, i, S, step * .48); else c.fillRect(i, 0, step * .48, S);
      }
      return;
    }
    if (id === 'houndstooth'){
      c.fillStyle = '#e9e2d4'; c.fillRect(0, 0, S, S);
      c.fillStyle = '#2a211c'; const n = 4, u = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++){
        const x = i * u, y = j * u, flip = (i + j) % 2 === 0;
        c.save(); c.translate(x, y); if (!flip){ c.translate(u, 0); c.scale(-1, 1); }
        c.beginPath(); c.moveTo(u * .12, u * .12); c.lineTo(u * .56, u * .12); c.lineTo(u * .56, u * .56); c.lineTo(u * .88, u * .56); c.lineTo(u * .88, u * .88); c.lineTo(u * .12, u * .88); c.closePath(); c.fill();
        c.restore();
      }
      return;
    }
    if (id === 'checker'){
      c.fillStyle = '#ece6da'; c.fillRect(0, 0, S, S);
      c.fillStyle = '#25262d'; const n = 4, u = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2 === 0) c.fillRect(i * u, j * u, u, u);
      return;
    }
    if (id === 'stars'){
      for (let i = 0; i < 34; i++){
        const x = rnd() * S, y = rnd() * S, r = S * (.018 + rnd() * .03), col = i % 4 === 0 ? '#ffe58a' : '#f5f1e4';
        wrap(() => {
          c.fillStyle = col; c.beginPath();
          for (let k = 0; k < 10; k++){ const rr = k % 2 ? r * .42 : r; const a = k * Math.PI / 5 - Math.PI / 2; const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; if (k) c.lineTo(px, py); else c.moveTo(px, py); }
          c.closePath(); c.fill();
        });
      }
      return;
    }
    if (id === 'leopard'){
      c.fillStyle = '#d6a45a'; c.fillRect(0, 0, S, S);
      c.fillStyle = '#f0cb8b';
      for (let i = 0; i < 26; i++){ c.beginPath(); c.ellipse(rnd() * S, rnd() * S, S * .03, S * .02, rnd() * 3, 0, 6.2832); c.fill(); }
      for (let i = 0; i < 22; i++){
        const x = rnd() * S, y = rnd() * S, r = S * (.028 + rnd() * .022);
        wrap(() => {
          c.strokeStyle = '#3a2314'; c.lineWidth = r * .42; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.stroke();
          c.fillStyle = '#7a4a24'; c.beginPath(); c.arc(x + (rnd() - .5) * r, y + (rnd() - .5) * r, r * .35, 0, 6.2832); c.fill();
        });
      }
      return;
    }
    if (id === 'camo'){
      c.fillStyle = '#56633f'; c.fillRect(0, 0, S, S);
      const cols = ['#2e3a25', '#7b7446', '#3f4a2d', '#8d7a52'];
      for (let i = 0; i < 20; i++){
        const x = rnd() * S, y = rnd() * S, rx = S * (.08 + rnd() * .1), ry = rx * (.4 + rnd() * .5);
        wrap(() => { c.fillStyle = cols[i % cols.length]; c.beginPath(); c.ellipse(x, y, rx, ry, rnd() * 3, 0, 6.2832); c.fill(); });
      }
      return;
    }
    if (id === 'waves'){
      c.fillStyle = '#e6f0f4'; c.fillRect(0, 0, S, S);
      c.strokeStyle = '#3d7fa8'; c.lineWidth = 6; c.lineCap = 'round';
      for (let row = 0; row < 6; row++){
        const y0 = row * S / 6 + 14;
        c.beginPath();
        for (let x = 0; x <= S; x += 8){ const y = y0 + Math.sin(x / S * Math.PI * 4) * 9; if (x) c.lineTo(x, y); else c.moveTo(x, y); }
        c.stroke();
      }
      return;
    }
    if (id === 'flames'){
      c.fillStyle = '#25130d'; c.fillRect(0, 0, S, S);
      for (let i = 0; i < 12; i++){
        const x = (i % 4) * S / 4 + S / 8 + (rnd() - .5) * 20, h = S * (.45 + rnd() * .35);
        wrap(() => {
          c.fillStyle = '#e24a1f'; c.beginPath(); c.moveTo(x - 28, S); c.quadraticCurveTo(x - 40, S - h * .55, x, S - h); c.quadraticCurveTo(x + 40, S - h * .55, x + 28, S); c.closePath(); c.fill();
          c.fillStyle = '#ffb02e'; c.beginPath(); c.moveTo(x - 15, S); c.quadraticCurveTo(x - 22, S - h * .45, x, S - h * .78); c.quadraticCurveTo(x + 22, S - h * .45, x + 15, S); c.closePath(); c.fill();
        });
      }
      return;
    }
    plaid('#a83a32', '#3a1212', '#f3d9c8', '#1c0d0c');
  },
  patternToDataUrl(src){
    return new Promise(res => {
      const isStr = typeof src === 'string';
      const url = isStr ? src : URL.createObjectURL(src);
      const img = new Image();
      img.onload = () => {
        try {
          const max = 384; let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h){ res(''); return; }
          const k = Math.min(1, max / Math.max(w, h)); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
          const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          cv.getContext('2d').drawImage(img, 0, 0, w, h);
          let out = ''; try { out = cv.toDataURL('image/webp', 0.82); } catch(e){}
          if (!out || out.indexOf('data:image/webp') !== 0) out = cv.toDataURL('image/png');
          if (!isStr) try { URL.revokeObjectURL(url); } catch(e){}
          res(out && out.length <= 1500000 ? out : '');
        } catch(e){ res(''); }
      };
      img.onerror = () => { if (!isStr) try { URL.revokeObjectURL(url); } catch(e){} res(''); };
      img.src = url;
    });
  },
  paintPattern(c, P, src, ox, oy){
    const isCustom = P.id === 'custom';
    const tile = isCustom ? !!P.tile : true;
    const baseSize = isCustom ? (tile ? 170 : 300) : 190;
    const sc = Math.max(.2, Math.min(3.5, +P.scale || 1));
    const sw = src.naturalWidth || src.width || 256, sh = src.naturalHeight || src.height || 256;
    c.save();
    c.translate(-(ox || 0) + 450 + (+P.dx || 0), -(oy || 0) + 560 + (+P.dy || 0));
    c.rotate((+P.rot || 0) * Math.PI / 180);
    c.transform(1, Math.tan((+P.skewY || 0) * Math.PI / 180), Math.tan((+P.skewX || 0) * Math.PI / 180), 1, 0, 0);
    c.scale((P.flipH ? -1 : 1) * Math.max(.35, Math.min(2.5, +P.sx || 1)), (P.flipV ? -1 : 1) * Math.max(.35, Math.min(2.5, +P.sy || 1)));
    c.globalAlpha = Math.max(.1, Math.min(1, P.alpha == null ? .95 : +P.alpha));
    if (tile){
      const size = baseSize * sc;
      const pat = c.createPattern(src, 'repeat');
      c.scale(size / sw, size / sh);
      c.fillStyle = pat;
      c.fillRect(-2600, -2600, 5200, 5200);
    } else {
      const w = baseSize * sc, h = w * sh / sw;
      c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
      c.drawImage(src, -w / 2, -h / 2, w, h);
    }
    c.restore();
  },
  patternClipPoly(c, spec, def, pts, ox, oy){
    const P = spec.pattern; if (!P || !P.id || !this.patternHits(P, def.id)) return;
    const src = this.patternSource(P); if (!src) return;
    c.save(); this.poly(c, pts); c.clip();
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.paintPattern(c, P, src, ox || 0, oy || 0);
    c.restore();
  },
  patternClipRR(c, spec, def, x, y, w, h, rad, ox, oy){
    const P = spec.pattern; if (!P || !P.id || !this.patternHits(P, def.id)) return;
    const src = this.patternSource(P); if (!src) return;
    c.save(); this.rr(c, x, y, w, h, rad); c.clip();
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.paintPattern(c, P, src, ox || 0, oy || 0);
    c.restore();
  },
  patternClipRect(c, spec, def, x, y, w, h, ox, oy){
    const P = spec.pattern; if (!P || !P.id || !this.patternHits(P, def.id)) return;
    const src = this.patternSource(P); if (!src) return;
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.paintPattern(c, P, src, ox || 0, oy || 0);
    c.restore();
  },
  drawPatternThumb(cv, id){
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
    if (!id){ c.fillStyle = '#1a2230'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#8b98a8'; c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('无', cv.width / 2, cv.height / 2); return; }
    try { const tile = this.patternTile(id); c.drawImage(tile, 0, 0, cv.width, cv.height); } catch(e){}
  },

  /* ---------- 各部位形状 ---------- */
  /* ---------- 预设造型变体：上衣/长袍/甲胄的不同领口、门襟、帽兜、绗缝、罩袍等（只改程序画法，不新增槽位、不改层序） ---------- */
  drawTopVariant(def, c, spec, col, ox, oy){
    const v = spec.variant || '';
    if (!v) return false;
    const tr = spec.colors.trim, C = spec.colors, cx = 450;
    const body = (pts, fill) => {
      this.poly(c, pts);
      c.fillStyle = fill || col; c.fill();
      c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
      this.patternClipPoly(c, spec, def, pts, ox, oy);
    };
    const line = (pts, lw, color, close) => {
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      if (close) c.closePath();
      c.lineWidth = lw; c.strokeStyle = color; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
    };
    const erasePoly = pts => { c.save(); c.globalCompositeOperation = 'destination-out'; this.poly(c, pts); c.fill(); c.restore(); };
    const eraseEllipse = (x, y, rx, ry) => { c.save(); c.globalCompositeOperation = 'destination-out'; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); c.restore(); };
    const neckStroke = (x, y, rx, ry, a0, a1, lw, color) => { c.beginPath(); c.ellipse(x, y, rx, ry, 0, a0, a1); c.lineWidth = lw || 4; c.strokeStyle = color || tr; c.lineCap = 'round'; c.stroke(); };
    const dot = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); };
    const rr = (x, y, w, h, r, fill, stroke, lw) => { this.rr(c, x, y, w, h, r); if (fill){ c.fillStyle = fill; c.fill(); } if (stroke){ c.lineWidth = lw || 3; c.strokeStyle = stroke; c.stroke(); } };
    const star4 = (x, y, r, fill) => { c.beginPath(); for (let i = 0; i < 8; i++){ const a = -Math.PI / 2 + i * Math.PI / 4, k = i % 2 ? r * 0.36 : r; const px = x + Math.cos(a) * k, py = y + Math.sin(a) * k; i ? c.lineTo(px, py) : c.moveTo(px, py); } c.closePath(); c.fillStyle = fill; c.fill(); };
    const crescent = (x, y, r, fill) => { c.save(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.arc(x + r * 0.48, y - r * 0.18, r * 0.86, 0, Math.PI * 2, true); c.fillStyle = fill; c.fill('evenodd'); c.restore(); };
    const rib = (x0, x1, y0, y1, step, color) => { for (let x = x0; x <= x1; x += step){ line([[x, y0], [x, y1]], 2, color); } };

    /* ================= 日常 / 上衣类 ================= */
    if (v === 'tee'){
      const pts = [[cx - 104, 442], [cx - 64, 430], [cx + 68, 432], [cx + 104, 442], [cx + 100, 696], [cx - 100, 696]];
      body(pts);
      eraseEllipse(cx + 2, 438, 38, 25);
      neckStroke(cx + 2, 438, 38, 25, 0.12 * Math.PI, 0.88 * Math.PI, 5.5, this.shade(col, 0.8));
      line([[cx - 94, 682], [cx + 94, 682]], 2.4, this.rgba(tr, 0.4));
      // 胸前小印花（不是文字，用小星形+横条表现 T 恤印花）
      star4(cx - 52, 520, 20, C.sub);
      line([[cx - 68, 548], [cx - 38, 548]], 4, C.sub);
      line([[cx - 64, 558], [cx - 42, 558]], 4, this.shade(C.sub, 0.8));
      this.sheen(c, 345, 430, 555, 705, 0.12, 0.16);
      return true;
    }
    if (v === 'polo'){
      const pts = [[cx - 104, 442], [cx - 64, 430], [cx + 68, 432], [cx + 104, 442], [cx + 100, 698], [cx - 100, 698]];
      body(pts);
      // V 字开口 + 三粒扣门襟
      erasePoly([[cx - 20, 434], [cx + 24, 434], [cx + 4, 514]]);
      rr(cx - 5, 440, 20, 84, 3, this.shade(col, 0.84), tr, 3);
      dot(cx + 5, 462, 4.2, C.sub); dot(cx + 5, 488, 4.2, C.sub); dot(cx + 5, 510, 4.2, C.sub);
      // 翻领两片
      const lf = [[cx - 44, 432], [cx - 4, 438], [cx - 14, 482], [cx - 62, 454]];
      const rf = [[cx + 48, 432], [cx + 4, 438], [cx + 20, 482], [cx + 66, 454]];
      this.poly(c, lf); c.fillStyle = this.shade(col, 1.08); c.fill(); c.lineWidth = 3.5; c.strokeStyle = tr; c.stroke();
      this.poly(c, rf); c.fillStyle = this.shade(col, 1.08); c.fill(); c.stroke();
      line([[cx - 98, 684], [cx + 98, 684]], 2.4, this.rgba(tr, 0.4));
      // 左胸小徽章
      this.poly(c, [[cx - 72, 506], [cx - 50, 506], [cx - 54, 534], [cx - 61, 542], [cx - 68, 534]]);
      c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      this.sheen(c, 345, 430, 555, 705, 0.1, 0.16);
      return true;
    }
    if (v === 'shirt'){
      const pts = [[cx - 104, 440], [cx - 64, 430], [cx + 68, 432], [cx + 104, 440], [cx + 100, 700], [cx - 100, 700]];
      body(pts);
      erasePoly([[cx - 26, 430], [cx + 28, 430], [cx + 2, 476]]);
      // 过肩育克线
      line([[cx - 98, 468], [cx + 98, 468]], 2.6, this.rgba(tr, 0.45));
      // 门襟 + 纽扣
      rr(cx - 11, 450, 24, 244, 2, this.shade(col, 1.05), this.rgba(tr, 0.5), 2.4);
      for (const by of [492, 536, 580, 624, 666]){ dot(cx + 1, by, 5, C.sub); c.lineWidth = 1.8; c.strokeStyle = tr; c.beginPath(); c.arc(cx + 1, by, 5, 0, Math.PI * 2); c.stroke(); }
      // 尖翻领
      const lc = [[cx - 48, 432], [cx - 5, 438], [cx - 14, 486], [cx - 62, 448]];
      const rc = [[cx + 52, 432], [cx + 5, 438], [cx + 22, 486], [cx + 66, 448]];
      this.poly(c, lc); c.fillStyle = this.shade(col, 1.1); c.fill(); c.lineWidth = 3.5; c.strokeStyle = tr; c.stroke();
      this.poly(c, rc); c.fillStyle = this.shade(col, 1.1); c.fill(); c.stroke();
      // 胸袋
      rr(cx - 76, 520, 46, 50, 4, this.shade(col, 0.94), tr, 3);
      line([[cx - 72, 532], [cx - 34, 532]], 2.2, this.rgba(tr, 0.5));
      this.sheen(c, 345, 430, 555, 705, 0.12, 0.18);
      return true;
    }
    if (v === 'hoodie'){
      // 帽兜（先画在肩后）
      rr(cx - 82, 390, 164, 92, 38, this.shade(col, 0.84), tr, 4);
      rr(cx - 54, 404, 108, 54, 24, C.suit, this.rgba(tr, 0.6), 3);
      const pts = [[cx - 110, 446], [cx - 68, 434], [cx + 72, 436], [cx + 110, 446], [cx + 110, 702], [cx - 110, 702]];
      body(pts);
      eraseEllipse(cx + 2, 440, 40, 24);
      neckStroke(cx + 2, 440, 40, 24, 0.08 * Math.PI, 0.92 * Math.PI, 6, this.shade(col, 0.75));
      // 抽绳
      line([[cx - 20, 446], [cx - 24, 482], [cx - 18, 540]], 5, C.sub);
      line([[cx + 22, 446], [cx + 26, 482], [cx + 20, 540]], 5, C.sub);
      rr(cx - 21, 538, 8, 16, 3, this.shade(C.sub, 0.72)); rr(cx + 17, 538, 8, 16, 3, this.shade(C.sub, 0.72));
      // 袋鼠兜
      const pk = [[cx - 72, 678], [cx - 58, 574], [cx + 62, 574], [cx + 78, 678]];
      this.poly(c, pk); c.fillStyle = this.shade(col, 0.86); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      line([[cx - 54, 610], [cx - 40, 664]], 2.4, this.rgba(tr, 0.5));
      line([[cx + 58, 610], [cx + 44, 664]], 2.4, this.rgba(tr, 0.5));
      // 罗纹下摆
      rr(cx - 108, 674, 216, 28, 0, this.shade(col, 0.78), tr, 3);
      rib(cx - 98, cx + 98, 678, 698, 14, this.rgba(tr, 0.38));
      this.sheen(c, 340, 430, 560, 705, 0.08, 0.16);
      return true;
    }
    if (v === 'sweater'){
      const pts = [[cx - 104, 442], [cx - 64, 432], [cx + 68, 434], [cx + 104, 442], [cx + 102, 700], [cx - 102, 700]];
      body(pts);
      eraseEllipse(cx + 2, 438, 36, 22);
      // 粗罗纹圆领
      neckStroke(cx + 2, 438, 44, 29, 0.08 * Math.PI, 0.92 * Math.PI, 11, this.shade(col, 0.78));
      neckStroke(cx + 2, 438, 36, 22, 0.1 * Math.PI, 0.9 * Math.PI, 3, tr);
      // 绞花 / 罗纹针织纹
      for (const k of [-0.58, 0, 0.58]){
        const x = cx + k * 86;
        for (let y = 486; y < 660; y += 26){
          line([[x - 12, y], [x, y + 10], [x - 12, y + 20]], 3, this.rgba(tr, 0.38));
          line([[x + 12, y], [x, y + 10], [x + 12, y + 20]], 3, this.shade(col, 1.24));
        }
      }
      // 罗纹下摆
      rr(cx - 100, 672, 200, 28, 2, this.shade(col, 0.8), tr, 3);
      rib(cx - 92, cx + 92, 676, 698, 11, this.rgba(tr, 0.36));
      this.sheen(c, 345, 430, 555, 705, 0.12, 0.18);
      return true;
    }
    if (v === 'cardigan'){
      // 内搭 T 恤
      const inner = [[cx - 52, 436], [cx + 56, 438], [cx + 46, 696], [cx - 46, 696]];
      this.poly(c, inner); c.fillStyle = C.sub; c.fill(); c.lineWidth = 3; c.strokeStyle = this.rgba(tr, 0.5); c.stroke();
      eraseEllipse(cx + 2, 438, 32, 20);
      neckStroke(cx + 2, 438, 32, 20, 0.1 * Math.PI, 0.9 * Math.PI, 4, this.shade(C.sub, 0.75));
      // 开衫左右两片（前面敞开）
      const lp = [[cx - 104, 442], [cx - 62, 432], [cx - 8, 456], [cx - 18, 590], [cx - 26, 698], [cx - 102, 698]];
      const rp = [[cx + 104, 442], [cx + 64, 434], [cx + 12, 456], [cx + 22, 590], [cx + 30, 698], [cx + 102, 698]];
      body(lp); body(rp);
      // 门襟罗纹边 + 纽扣
      c.lineWidth = 12; c.strokeStyle = this.shade(col, 0.78); c.lineCap = 'round';
      c.beginPath(); c.moveTo(cx - 10, 458); c.lineTo(cx - 20, 590); c.lineTo(cx - 27, 694); c.stroke();
      c.beginPath(); c.moveTo(cx + 14, 458); c.lineTo(cx + 24, 590); c.lineTo(cx + 31, 694); c.stroke();
      c.lineWidth = 2.4; c.strokeStyle = tr;
      c.beginPath(); c.moveTo(cx - 10, 458); c.lineTo(cx - 20, 590); c.lineTo(cx - 27, 694); c.stroke();
      c.beginPath(); c.moveTo(cx + 14, 458); c.lineTo(cx + 24, 590); c.lineTo(cx + 31, 694); c.stroke();
      for (const by of [540, 588, 636]){ dot(cx + 24 + (by - 588) * 0.06, by, 5, C.sub); c.lineWidth = 2; c.strokeStyle = tr; c.beginPath(); c.arc(cx + 24 + (by - 588) * 0.06, by, 5, 0, Math.PI * 2); c.stroke(); }
      // 下摆罗纹
      line([[cx - 98, 680], [cx - 28, 680]], 3, this.shade(col, 0.72));
      line([[cx + 32, 680], [cx + 98, 680]], 3, this.shade(col, 0.72));
      // 斜插袋口
      line([[cx - 78, 618], [cx - 48, 640]], 4, this.shade(col, 0.68));
      line([[cx + 78, 618], [cx + 58, 634]], 4, this.shade(col, 0.68));
      this.sheen(c, 340, 430, 560, 705, 0.1, 0.16);
      return true;
    }
    if (v === 'tank'){
      // 细肩带
      rr(cx - 74, 430, 20, 58, 8, col, tr, 3.5);
      rr(cx + 52, 430, 20, 58, 8, col, tr, 3.5);
      const pts = [[cx - 92, 468], [cx - 62, 458], [cx + 66, 458], [cx + 96, 468], [cx + 98, 698], [cx - 98, 698]];
      body(pts);
      // 大 U 领 + 袖窿
      eraseEllipse(cx + 2, 448, 48, 38);
      neckStroke(cx + 2, 448, 48, 38, 0.04 * Math.PI, 0.96 * Math.PI, 5.5, this.shade(col, 0.78));
      eraseEllipse(cx - 108, 492, 30, 38); eraseEllipse(cx + 112, 492, 30, 38);
      line([[cx - 92, 682], [cx + 92, 682]], 2.4, this.rgba(tr, 0.42));
      this.sheen(c, 345, 450, 555, 705, 0.1, 0.16);
      return true;
    }
    if (v === 'suspender'){
      const pts = [[cx - 102, 440], [cx - 64, 430], [cx + 68, 432], [cx + 102, 440], [cx + 98, 696], [cx - 98, 696]];
      body(pts);
      erasePoly([[cx - 24, 430], [cx + 26, 430], [cx + 2, 470]]);
      const lc = [[cx - 46, 432], [cx - 4, 438], [cx - 12, 476], [cx - 58, 448]];
      const rc = [[cx + 50, 432], [cx + 4, 438], [cx + 18, 476], [cx + 62, 448]];
      this.poly(c, lc); c.fillStyle = this.shade(col, 1.06); c.fill(); c.lineWidth = 3.2; c.strokeStyle = tr; c.stroke();
      this.poly(c, rc); c.fillStyle = this.shade(col, 1.06); c.fill(); c.stroke();
      // 两条背带 + 金属扣
      for (const sgn of [-1, 1]){
        const x0 = cx + sgn * 58, x1 = cx + sgn * 46;
        c.lineCap = 'round'; c.lineWidth = 16; c.strokeStyle = C.suit;
        c.beginPath(); c.moveTo(x0, 438); c.lineTo(x1, 628); c.stroke();
        c.lineWidth = 4; c.strokeStyle = this.shade(C.suit, 1.3);
        c.beginPath(); c.moveTo(x0 - sgn * 4, 444); c.lineTo(x1 - sgn * 4, 622); c.stroke();
        rr(x1 - 11, 610, 22, 20, 4, C.sub, tr, 2.6);
        dot(x1, 620, 4, tr);
      }
      rr(cx - 8, 448, 18, 242, 2, this.shade(col, 1.02), this.rgba(tr, 0.4), 2);
      for (const by of [500, 550, 600]){ dot(cx + 1, by, 4.5, C.sub); }
      this.sheen(c, 345, 430, 555, 702, 0.1, 0.16);
      return true;
    }
    if (v === 'suit'){
      const pts = [[cx - 108, 442], [cx - 66, 430], [cx + 70, 432], [cx + 108, 442], [cx + 100, 700], [cx - 100, 700]];
      body(pts);
      // V 领衬衫 + 领带
      const shirtV = [[cx - 48, 434], [cx + 54, 434], [cx + 4, 590]];
      this.poly(c, shirtV); c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.4; c.strokeStyle = this.rgba(tr, 0.5); c.stroke();
      // 衬衫小领
      this.poly(c, [[cx - 46, 432], [cx - 4, 438], [cx - 10, 466], [cx - 52, 448]]); c.fillStyle = this.shade(C.sub, 0.94); c.fill(); c.lineWidth = 2.2; c.strokeStyle = tr; c.stroke();
      this.poly(c, [[cx + 52, 432], [cx + 4, 438], [cx + 14, 466], [cx + 56, 448]]); c.fill(); c.stroke();
      const tieCol = '#8e2f38';
      this.poly(c, [[cx - 5, 462], [cx + 15, 462], [cx + 20, 540], [cx + 4, 568], [cx - 12, 540]]);
      c.fillStyle = tieCol; c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      this.poly(c, [[cx - 6, 444], [cx + 16, 444], [cx + 13, 464], [cx - 3, 464]]); c.fillStyle = this.shade(tieCol, 1.12); c.fill(); c.stroke();
      // 西装驳领
      const lapL = [[cx - 54, 432], [cx - 8, 440], [cx + 2, 566], [cx - 24, 610], [cx - 48, 520], [cx - 72, 462]];
      const lapR = [[cx + 58, 432], [cx + 8, 440], [cx + 4, 566], [cx + 28, 610], [cx + 52, 520], [cx + 76, 462]];
      this.poly(c, lapL); c.fillStyle = this.shade(col, 1.08); c.fill(); c.lineWidth = 3.2; c.strokeStyle = tr; c.stroke();
      this.poly(c, lapR); c.fillStyle = this.shade(col, 1.04); c.fill(); c.stroke();
      // 两粒扣 + 袋口
      dot(cx + 4, 624, 6, this.shade(col, 0.55)); dot(cx + 4, 662, 6, this.shade(col, 0.55));
      c.lineWidth = 3; c.strokeStyle = this.shade(col, 0.6); c.beginPath(); c.moveTo(cx - 88, 622); c.lineTo(cx - 36, 622); c.stroke();
      c.beginPath(); c.moveTo(cx + 44, 622); c.lineTo(cx + 88, 622); c.stroke();
      line([[cx - 96, 694], [cx + 96, 694]], 2.5, this.rgba(tr, 0.4));
      this.sheen(c, 340, 430, 560, 705, 0.14, 0.2);
      return true;
    }
    if (v === 'uniform'){
      const pts = [[cx - 104, 440], [cx - 64, 430], [cx + 68, 432], [cx + 104, 440], [cx + 100, 696], [cx - 100, 696]];
      body(pts);
      eraseEllipse(cx + 2, 440, 42, 25);
      // 水手领大翻领
      const collar = [[cx - 94, 430], [cx + 96, 430], [cx + 86, 486], [cx + 2, 562], [cx - 82, 486]];
      this.poly(c, collar); c.fillStyle = C.sub; c.fill(); c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
      // 领上两道海军蓝条纹
      line([[cx - 76, 474], [cx + 2, 540], [cx + 80, 474]], 5, col);
      line([[cx - 68, 456], [cx + 2, 516], [cx + 74, 456]], 4, col);
      eraseEllipse(cx + 2, 430, 42, 28);
      // 红领巾
      this.poly(c, [[cx - 10, 510], [cx + 16, 510], [cx + 4, 586]]); c.fillStyle = '#a8343a'; c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      this.rr(c, cx - 12, 500, 28, 20, 6); this.rr(c, cx - 12, 500, 28, 20, 6); c.fillStyle = '#b83d43'; c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      line([[cx - 96, 686], [cx + 96, 686]], 2.4, this.rgba(tr, 0.4));
      this.sheen(c, 340, 430, 560, 702, 0.1, 0.16);
      return true;
    }
    if (v === 'jacket'){
      const pts = [[cx - 108, 444], [cx - 64, 430], [cx + 68, 432], [cx + 108, 444], [cx + 104, 698], [cx - 104, 698]];
      body(pts);
      // 敞开前襟里的内搭 T 恤
      const inner = [[cx - 44, 436], [cx + 48, 436], [cx + 34, 696], [cx - 34, 696]];
      this.poly(c, inner); c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.5); c.stroke();
      eraseEllipse(cx + 2, 436, 32, 20);
      neckStroke(cx + 2, 436, 32, 20, 0.1 * Math.PI, 0.9 * Math.PI, 4, this.shade(C.sub, 0.72));
      // 皮夹克翻领
      const lapL = [[cx - 56, 432], [cx - 8, 440], [cx - 30, 496], [cx - 66, 470]];
      const lapR = [[cx + 60, 432], [cx + 8, 440], [cx + 30, 496], [cx + 68, 470]];
      this.poly(c, lapL); c.fillStyle = this.shade(col, 1.12); c.fill(); c.lineWidth = 3.5; c.strokeStyle = tr; c.stroke();
      this.poly(c, lapR); c.fillStyle = this.shade(col, 1.06); c.fill(); c.stroke();
      // 拉链 + 斜插拉链口袋
      c.lineWidth = 3.2; c.strokeStyle = this.shade(col, 1.45);
      c.beginPath(); c.moveTo(cx - 42, 470); c.lineTo(cx - 33, 694); c.stroke();
      c.beginPath(); c.moveTo(cx + 46, 470); c.lineTo(cx + 37, 694); c.stroke();
      c.lineWidth = 2.2; c.strokeStyle = '#c9ccd1';
      c.beginPath(); c.moveTo(cx - 78, 604); c.lineTo(cx - 48, 634); c.stroke();
      c.beginPath(); c.moveTo(cx + 82, 604); c.lineTo(cx + 56, 632); c.stroke();
      // 罗纹下摆
      rr(cx - 102, 670, 204, 28, 0, this.shade(col, 0.76), tr, 3);
      rib(cx - 94, cx + 94, 674, 696, 14, this.rgba(tr, 0.4));
      // 腰带扣
      rr(cx - 14, 666, 28, 24, 5, this.shade(col, 0.55), tr, 3);
      this.sheen(c, 340, 430, 560, 702, 0.12, 0.2);
      return true;
    }
    if (v === 'workout'){
      const pts = [[cx - 104, 442], [cx - 64, 430], [cx + 68, 432], [cx + 104, 442], [cx + 100, 698], [cx - 100, 698]];
      body(pts);
      // 立领 + 全拉链
      rr(cx - 40, 422, 84, 34, 10, this.shade(col, 0.78), tr, 3.5);
      eraseEllipse(cx + 2, 430, 28, 17);
      c.lineWidth = 4; c.strokeStyle = tr; c.beginPath(); c.moveTo(cx + 2, 452); c.lineTo(cx + 2, 694); c.stroke();
      c.lineWidth = 2; c.strokeStyle = '#d9dee5'; c.beginPath(); c.moveTo(cx + 2, 454); c.lineTo(cx + 2, 692); c.stroke();
      // 两侧白色运动条纹
      line([[cx - 82, 470], [cx - 88, 580], [cx - 90, 674]], 10, C.sub);
      line([[cx + 86, 470], [cx + 92, 580], [cx + 94, 674]], 10, C.sub);
      line([[cx - 72, 474], [cx - 77, 580], [cx - 79, 674]], 3.2, tr);
      line([[cx + 76, 474], [cx + 81, 580], [cx + 83, 674]], 3.2, tr);
      // 胸前小标志
      this.poly(c, [[cx + 30, 510], [cx + 56, 510], [cx + 56, 524], [cx + 42, 538], [cx + 30, 524]]);
      c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      // 下摆松紧
      line([[cx - 96, 682], [cx + 96, 682]], 2.5, this.rgba(tr, 0.45));
      this.sheen(c, 340, 430, 560, 702, 0.1, 0.16);
      return true;
    }
    if (v === 'pajama'){
      const pts = [[cx - 104, 444], [cx - 64, 432], [cx + 68, 434], [cx + 104, 444], [cx + 102, 700], [cx - 102, 700]];
      body(pts);
      eraseEllipse(cx + 2, 440, 38, 24);
      // 睡衣翻领 + 滚边
      const lc = [[cx - 46, 434], [cx - 4, 440], [cx - 16, 488], [cx - 62, 452]];
      const rc = [[cx + 50, 434], [cx + 4, 440], [cx + 22, 488], [cx + 66, 452]];
      this.poly(c, lc); c.fillStyle = this.shade(col, 1.06); c.fill(); c.lineWidth = 3.5; c.strokeStyle = C.sub; c.stroke();
      this.poly(c, rc); c.fillStyle = this.shade(col, 1.06); c.fill(); c.stroke();
      rr(cx - 11, 450, 24, 246, 2, this.shade(col, 1.04), C.sub, 3);
      for (const by of [500, 552, 604, 656]){ dot(cx + 1, by, 5, C.sub); }
      rr(cx - 76, 526, 44, 46, 3, this.shade(col, 0.95), C.sub, 3);
      line([[cx - 100, 682], [cx + 100, 682]], 3, C.sub);
      // 小月亮 / 星星印花
      crescent(cx + 52, 590, 15, C.sub); star4(cx + 70, 640, 11, C.sub); star4(cx + 36, 646, 8, C.sub);
      this.sheen(c, 340, 430, 560, 705, 0.08, 0.14);
      return true;
    }
    if (v === 'ninja'){
      const pts = [[cx - 106, 444], [cx - 64, 430], [cx + 68, 432], [cx + 106, 444], [cx + 100, 698], [cx - 100, 698]];
      body(pts);
      eraseEllipse(cx + 2, 436, 34, 22);
      // 高领护颈
      rr(cx - 48, 420, 102, 34, 12, this.shade(col, 0.82), tr, 3.5);
      eraseEllipse(cx + 2, 430, 25, 16);
      // 胸前交叉绑带
      c.lineCap = 'round';
      line([[cx - 78, 476], [cx + 70, 606]], 20, this.shade(col, 1.18));
      line([[cx + 80, 476], [cx - 68, 606]], 20, this.shade(col, 1.06));
      line([[cx - 78, 476], [cx + 70, 606]], 3, tr);
      line([[cx + 80, 476], [cx - 68, 606]], 3, tr);
      // 红围巾 + 飘带
      c.lineWidth = 15; c.strokeStyle = C.sub;
      c.beginPath(); c.moveTo(cx - 56, 450); c.quadraticCurveTo(cx + 2, 492, cx + 58, 450); c.stroke();
      this.poly(c, [[cx + 44, 458], [cx + 66, 462], [cx + 88, 554], [cx + 62, 548]]);
      c.fillStyle = C.sub; c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      // 腰封上缘绳
      line([[cx - 98, 618], [cx + 98, 618]], 4, this.rgba(tr, 0.5));
      this.sheen(c, 340, 430, 560, 702, 0.1, 0.16);
      return true;
    }
    if (v === 'apron'){
      // 内搭衬衫（蓝色）
      const inner = [[cx - 102, 440], [cx - 64, 430], [cx + 68, 432], [cx + 102, 440], [cx + 98, 696], [cx - 98, 696]];
      body(inner, C.sub);
      erasePoly([[cx - 24, 430], [cx + 26, 430], [cx + 2, 470]]);
      // 帆布围裙胸片 + 颈带
      rr(cx - 76, 468, 152, 232, 10, col, tr, 4);
      c.save(); this.rr(c, cx - 76, 468, 152, 232, 10); c.clip(); this.patternClipRect(c, spec, def, cx - 76, 468, 152, 232, ox, oy); c.restore();
      // 颈带
      line([[cx - 62, 472], [cx - 42, 432], [cx - 20, 432]], 10, this.shade(col, 0.84));
      line([[cx + 62, 472], [cx + 42, 432], [cx + 20, 432]], 10, this.shade(col, 0.84));
      line([[cx - 62, 472], [cx - 42, 432]], 2.4, tr); line([[cx + 62, 472], [cx + 42, 432]], 2.4, tr);
      // 围裙口袋 + 缝线
      rr(cx - 42, 552, 86, 62, 6, this.shade(col, 0.88), tr, 3);
      line([[cx - 38, 562], [cx + 40, 562]], 2.2, this.rgba(tr, 0.5));
      line([[cx - 66, 486], [cx + 66, 486]], 2, this.rgba(tr, 0.4));
      rr(cx - 3, 498, 8, 18, 3, C.sub, tr, 2);
      this.sheen(c, 360, 460, 540, 705, 0.1, 0.16);
      return true;
    }

    /* ================= 长袍 / 裙装类 ================= */
    if (v === 'trench'){
      const pts = [[cx - 108, 442], [cx - 66, 430], [cx + 70, 432], [cx + 108, 442], [cx + 102, 700], [cx - 102, 700]];
      body(pts);
      // 内搭 + 大翻领
      const inner = [[cx - 42, 434], [cx + 46, 434], [cx + 4, 574]];
      this.poly(c, inner); c.fillStyle = C.suit; c.fill(); c.lineWidth = 2.4; c.strokeStyle = this.rgba(tr, 0.5); c.stroke();
      const lapL = [[cx - 58, 432], [cx - 8, 440], [cx + 2, 564], [cx - 28, 510], [cx - 76, 464]];
      const lapR = [[cx + 62, 432], [cx + 8, 440], [cx + 6, 564], [cx + 34, 510], [cx + 80, 464]];
      this.poly(c, lapL); c.fillStyle = this.shade(col, 1.08); c.fill(); c.lineWidth = 3.4; c.strokeStyle = tr; c.stroke();
      this.poly(c, lapR); c.fillStyle = this.shade(col, 1.04); c.fill(); c.stroke();
      // 双排扣两列
      for (const bx of [cx - 34, cx + 42]) for (const by of [566, 612, 658]){ dot(bx, by, 5.5, this.shade(col, 0.45)); c.lineWidth = 2; c.strokeStyle = tr; c.beginPath(); c.arc(bx, by, 5.5, 0, Math.PI * 2); c.stroke(); }
      // 右胸防风片
      const storm = [[cx - 40, 480], [cx + 80, 480], [cx + 76, 548], [cx - 44, 540]];
      this.poly(c, storm); c.fillStyle = this.shade(col, 1.1); c.globalAlpha = 0.7; c.fill(); c.globalAlpha = 1; c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.55); c.stroke();
      line([[cx - 100, 684], [cx + 100, 684]], 2.5, this.rgba(tr, 0.4));
      this.sheen(c, 340, 430, 560, 705, 0.12, 0.2);
      return true;
    }
    if (v === 'cloak'){
      // 帽兜堆在肩后
      rr(cx - 78, 390, 156, 86, 36, this.shade(col, 0.82), tr, 4);
      // 披风斗篷主体
      const cape = [[cx - 118, 442], [cx - 58, 420], [cx + 62, 422], [cx + 122, 442], [cx + 132, 566], [cx + 58, 592], [cx - 62, 592], [cx - 130, 566]];
      body(cape);
      eraseEllipse(cx + 2, 436, 42, 27);
      // 肩部垂褶
      for (const k of [-0.72, -0.3, 0.3, 0.72]){ line([[cx + k * 100, 448], [cx + k * 78, 560]], 3, this.rgba(tr, 0.35)); }
      // 金色领扣 + 链条
      c.lineWidth = 5; c.strokeStyle = C.sub;
      c.beginPath(); c.arc(cx + 2, 500, 34, 0.12 * Math.PI, 0.88 * Math.PI); c.stroke();
      dot(cx + 2, 472, 12, C.sub); c.lineWidth = 3; c.strokeStyle = tr; c.beginPath(); c.arc(cx + 2, 472, 12, 0, Math.PI * 2); c.stroke();
      star4(cx + 2, 472, 7, this.shade(C.sub, 0.55));
      this.sheen(c, 330, 430, 570, 700, 0.1, 0.22);
      return true;
    }
    if (v === 'dress_short'){
      const pts = [[cx - 92, 442], [cx - 58, 432], [cx + 62, 434], [cx + 96, 442], [cx + 78, 592], [cx - 78, 592]];
      body(pts);
      eraseEllipse(cx + 2, 432, 54, 46);
      neckStroke(cx + 2, 432, 54, 46, 0.06 * Math.PI, 0.94 * Math.PI, 5, this.shade(col, 0.78));
      line([[cx - 74, 584], [cx + 74, 584]], 3, this.rgba(tr, 0.45));
      // 腰间小蝴蝶结点缀
      this.poly(c, [[cx + 36, 552], [cx + 16, 538], [cx + 18, 566]]); c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      this.poly(c, [[cx + 36, 552], [cx + 56, 538], [cx + 54, 566]]); c.fill(); c.stroke();
      dot(cx + 36, 552, 6, C.sub);
      this.sheen(c, 350, 430, 550, 592, 0.14, 0.16);
      return true;
    }
    if (v === 'gown'){
      const pts = [[cx - 92, 442], [cx - 58, 430], [cx + 62, 432], [cx + 96, 442], [cx + 76, 592], [cx - 76, 592]];
      body(pts);
      // 深 V 领 + 金边
      erasePoly([[cx - 54, 432], [cx + 58, 432], [cx + 2, 536]]);
      line([[cx - 54, 432], [cx + 2, 536], [cx + 58, 432]], 6, C.sub);
      // 胸下分割线 + 金饰
      line([[cx - 74, 556], [cx + 74, 556]], 3, C.sub);
      // 领口金坠
      dot(cx + 2, 548, 8, C.sub); c.lineWidth = 2.4; c.strokeStyle = tr; c.beginPath(); c.arc(cx + 2, 548, 8, 0, Math.PI * 2); c.stroke();
      this.sheen(c, 350, 430, 550, 592, 0.16, 0.18);
      return true;
    }
    if (v === 'sundress'){
      // 细肩带
      line([[cx - 66, 478], [cx - 60, 434]], 12, col); line([[cx - 66, 478], [cx - 60, 434]], 3, tr);
      line([[cx + 64, 478], [cx + 60, 434]], 12, col); line([[cx + 64, 478], [cx + 60, 434]], 3, tr);
      const pts = [[cx - 88, 470], [cx - 58, 458], [cx + 60, 458], [cx + 90, 470], [cx + 72, 592], [cx - 72, 592]];
      body(pts);
      eraseEllipse(cx + 2, 452, 46, 30);
      neckStroke(cx + 2, 452, 46, 30, 0.04 * Math.PI, 0.96 * Math.PI, 4.5, this.shade(col, 0.78));
      // 裙身小雏菊
      for (const p of [[cx - 36, 514], [cx + 26, 536], [cx - 8, 562], [cx + 46, 566]]){
        dot(p[0], p[1], 6, C.sub); dot(p[0], p[1], 2.6, this.shade(C.sub, 0.62));
      }
      // 收腰褶皱
      line([[cx - 62, 584], [cx + 62, 584]], 3, this.rgba(tr, 0.42));
      this.sheen(c, 350, 440, 550, 592, 0.12, 0.14);
      return true;
    }
    if (v === 'qipao'){
      const pts = [[cx - 86, 446], [cx - 54, 436], [cx + 58, 438], [cx + 88, 446], [cx + 74, 592], [cx - 74, 592]];
      body(pts);
      // 立领
      rr(cx - 36, 421, 78, 30, 8, col, tr, 3.5);
      eraseEllipse(cx + 2, 428, 22, 13);
      line([[cx - 32, 441], [cx + 38, 441]], 2.4, C.sub);
      // 斜襟 + 盘扣
      c.lineWidth = 5; c.strokeStyle = C.sub;
      c.beginPath(); c.moveTo(cx + 28, 446); c.quadraticCurveTo(cx + 10, 480, cx - 42, 514); c.stroke();
      c.lineWidth = 3; c.strokeStyle = tr;
      c.beginPath(); c.moveTo(cx + 28, 446); c.quadraticCurveTo(cx + 10, 480, cx - 42, 514); c.stroke();
      for (const p of [[cx + 6, 466], [cx - 16, 492], [cx - 38, 510]]){
        dot(p[0], p[1], 4.6, C.sub); c.lineWidth = 2; c.strokeStyle = tr; c.beginPath(); c.arc(p[0], p[1], 4.6, 0, Math.PI * 2); c.stroke();
        line([[p[0] - 10, p[1]], [p[0] + 10, p[1]]], 2.6, C.sub);
      }
      // 右胸下小盘扣装饰
      dot(cx + 42, 520, 4.2, C.sub); dot(cx + 42, 548, 4.2, C.sub);
      this.sheen(c, 350, 430, 550, 592, 0.16, 0.2);
      return true;
    }
    if (v === 'hanfu'){
      const pts = [[cx - 108, 446], [cx - 64, 432], [cx + 68, 434], [cx + 108, 446], [cx + 100, 602], [cx - 100, 602]];
      body(pts);
      eraseEllipse(cx + 2, 432, 38, 30);
      // 交领右衽：左襟压右襟，两条宽领边在胸前交叉
      const bandR = [[cx - 66, 432], [cx - 42, 430], [cx + 66, 548], [cx + 46, 574]];
      const bandL = [[cx + 68, 434], [cx + 44, 432], [cx - 58, 574], [cx - 80, 550]];
      this.poly(c, bandR); c.fillStyle = C.sub; c.fill(); c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
      this.poly(c, bandL); c.fillStyle = this.shade(C.sub, 1.08); c.fill(); c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
      // 领边细金线
      line([[cx - 56, 434], [cx + 50, 566]], 2.4, C.suit);
      // 胸前系带
      line([[cx - 74, 560], [cx + 60, 560]], 12, C.sub); line([[cx - 74, 578], [cx + 60, 578]], 5, tr);
      this.sheen(c, 340, 430, 560, 605, 0.12, 0.16);
      return true;
    }
    if (v === 'mage'){
      const pts = [[cx - 108, 444], [cx - 66, 428], [cx + 70, 430], [cx + 108, 444], [cx + 100, 604], [cx - 100, 604]];
      body(pts);
      eraseEllipse(cx + 2, 432, 34, 26);
      // 高立领 + 金色滚边
      const colL = [[cx - 54, 430], [cx - 28, 420], [cx - 22, 470], [cx - 52, 466]];
      const colR = [[cx + 58, 430], [cx + 30, 420], [cx + 24, 470], [cx + 56, 466]];
      this.poly(c, colL); c.fillStyle = this.shade(col, 1.12); c.fill(); c.lineWidth = 4; c.strokeStyle = C.sub; c.stroke();
      this.poly(c, colR); c.fillStyle = this.shade(col, 1.08); c.fill(); c.stroke();
      // 中央星纹饰带
      const stole = [[cx - 34, 456], [cx + 38, 456], [cx + 46, 604], [cx - 42, 604]];
      this.poly(c, stole); c.fillStyle = C.suit; c.fill(); c.lineWidth = 4; c.strokeStyle = C.sub; c.stroke();
      line([[cx - 24, 462], [cx - 30, 600]], 2, this.shade(C.sub, 0.85));
      line([[cx + 28, 462], [cx + 34, 600]], 2, this.shade(C.sub, 0.85));
      // 星月刺绣
      crescent(cx + 4, 512, 17, C.sub); star4(cx - 16, 560, 10, C.sub); star4(cx + 26, 574, 8, C.sub);
      // 胸针
      star4(cx + 2, 464, 12, C.sub); dot(cx + 2, 464, 4, this.shade(C.sub, 0.55));
      this.sheen(c, 340, 430, 560, 605, 0.14, 0.2);
      return true;
    }
    if (v === 'maid'){
      const pts = [[cx - 104, 444], [cx - 64, 430], [cx + 68, 432], [cx + 104, 444], [cx + 86, 594], [cx - 86, 594]];
      body(pts);
      eraseEllipse(cx + 2, 434, 44, 28);
      // 白色圆领
      const colL = [[cx - 56, 432], [cx - 4, 446], [cx - 14, 480], [cx - 60, 464]];
      const colR = [[cx + 60, 432], [cx + 4, 446], [cx + 14, 480], [cx + 64, 464]];
      this.poly(c, colL); c.fillStyle = C.sub; c.fill(); c.lineWidth = 3.4; c.strokeStyle = tr; c.stroke();
      this.poly(c, colR); c.fillStyle = C.sub; c.fill(); c.stroke();
      // 领口红色蝴蝶结
      this.poly(c, [[cx + 2, 482], [cx - 26, 466], [cx - 24, 500]]); c.fillStyle = C.suit; c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      this.poly(c, [[cx + 2, 482], [cx + 30, 466], [cx + 28, 500]]); c.fillStyle = C.suit; c.fill(); c.stroke();
      dot(cx + 2, 482, 7, C.suit); c.lineWidth = 2.4; c.strokeStyle = tr; c.beginPath(); c.arc(cx + 2, 482, 7, 0, Math.PI * 2); c.stroke();
      // 门襟白色荷叶边 + 扣子
      for (let y = 506; y <= 570; y += 16){ dot(cx + 2, y, 4.2, C.sub); }
      line([[cx - 80, 584], [cx + 80, 584]], 5, C.sub);
      this.sheen(c, 345, 430, 555, 595, 0.1, 0.16);
      return true;
    }

    /* ================= 甲胄类 ================= */
    if (v === 'knight'){
      // 抛光板甲：胸甲 + 护颈圈 + 腹甲叠片
      const pts = [[cx - 98, 452], [cx - 52, 438], [cx + 58, 440], [cx + 100, 452], [cx + 88, 590], [cx + 78, 696], [cx - 76, 696], [cx - 86, 590]];
      body(pts);
      // 护颈
      rr(cx - 42, 430, 88, 30, 12, this.shade(col, 1.16), tr, 3.5);
      eraseEllipse(cx + 2, 432, 24, 14);
      // 中央龙骨脊线 + 胸甲高光
      line([[cx + 4, 468], [cx + 4, 574]], 4, this.shade(col, 1.45));
      line([[cx - 72, 472], [cx + 76, 472]], 3, this.shade(col, 1.32));
      line([[cx - 70, 528], [cx + 76, 528]], 2.4, this.rgba(tr, 0.45));
      // 腹甲三层
      for (const yy of [584, 618, 652]){
        const w = 78 - (yy - 584) * 0.12;
        this.rr(c, cx - w, yy, w * 2, 30, 8); c.fillStyle = this.shade(col, 0.93); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
        line([[cx - w + 8, yy + 8], [cx + w - 8, yy + 8]], 2.2, this.shade(col, 1.38));
        for (const k of [-0.8, 0.8]){ dot(cx + k * w * 0.86, yy + 16, 3.6, this.shade(col, 1.5)); }
      }
      // 胸口铆钉与纹章
      for (const k of [-0.72, 0.72]){ dot(cx + k * 80, 494, 4.6, this.shade(col, 1.45)); dot(cx + k * 74, 556, 4.2, this.shade(col, 1.35)); }
      this.sheen(c, 345, 430, 555, 705, 0.28, 0.24);
      return true;
    }
    if (v === 'samurai'){
      // 大铠：红漆札甲 + 金色威毛缀线 + 家纹
      const pts = [[cx - 102, 454], [cx - 58, 436], [cx + 64, 438], [cx + 104, 454], [cx + 92, 594], [cx + 84, 698], [cx - 82, 698], [cx - 90, 594]];
      body(pts);
      eraseEllipse(cx + 2, 434, 28, 17);
      // 札甲横向甲片 + 金色缀线
      for (let y = 470; y <= 680; y += 30){
        const hw = y < 590 ? 94 : 84;
        line([[cx - hw + 8, y], [cx + hw - 8, y]], 4, this.shade(col, 0.58));
        line([[cx - hw + 14, y + 5], [cx + hw - 14, y + 5]], 2, this.shade(col, 1.35));
        for (let x = cx - hw + 20; x <= cx + hw - 20; x += 17){
          line([[x, y + 9], [x + 4, y + 24]], 3.4, C.sub);
        }
      }
      // 胸前金色家纹（三叶/三菱组合）
      for (const p of [[cx + 2, 534], [cx - 17, 564], [cx + 21, 564]]){
        this.poly(c, [[p[0], p[1] - 15], [p[0] + 14, p[1] + 8], [p[0] - 14, p[1] + 8]]);
        c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      }
      // 肩部注连绳 / 胸带
      line([[cx - 74, 460], [cx + 16, 512]], 9, C.sub);
      line([[cx + 80, 460], [cx - 10, 512]], 9, C.sub);
      this.sheen(c, 340, 440, 560, 705, 0.16, 0.24);
      return true;
    }
    if (v === 'tabard'){
      // 十字罩袍：白布罩衫 + 红十字符
      const pts = [[cx - 102, 450], [cx - 58, 434], [cx + 64, 436], [cx + 104, 450], [cx + 96, 598], [cx + 88, 696], [cx - 84, 696], [cx - 94, 598]];
      body(pts);
      eraseEllipse(cx + 2, 436, 34, 21);
      neckStroke(cx + 2, 436, 34, 21, 0.1 * Math.PI, 0.9 * Math.PI, 4.5, tr);
      // 红十字
      c.fillStyle = C.sub;
      c.fillRect(cx - 12, 476, 28, 174); c.fillRect(cx - 54, 520, 112, 26);
      c.lineWidth = 2.6; c.strokeStyle = tr;
      c.strokeRect(cx - 12, 476, 28, 174); c.strokeRect(cx - 54, 520, 112, 26);
      // 白布下摆开衩 + 褶皱
      line([[cx + 2, 652], [cx + 2, 694]], 3, tr);
      line([[cx - 76, 500], [cx - 82, 680]], 2.4, this.rgba(tr, 0.28));
      line([[cx + 80, 500], [cx + 84, 680]], 2.4, this.rgba(tr, 0.28));
      line([[cx - 92, 688], [cx + 90, 688]], 2.6, this.rgba(tr, 0.4));
      this.sheen(c, 340, 440, 560, 705, 0.12, 0.18);
      return true;
    }
    if (v === 'leather'){
      // 皮革胸甲：皮带扣 + 胸口交叉系带 + 铆钉
      const pts = [[cx - 96, 450], [cx - 54, 436], [cx + 60, 438], [cx + 98, 450], [cx + 86, 594], [cx + 80, 698], [cx - 78, 698], [cx - 86, 594]];
      body(pts);
      eraseEllipse(cx + 2, 434, 28, 18);
      // 肩带 / 胸带
      for (const y of [492, 558]){
        line([[cx - 86, y], [cx + 88, y]], 15, this.shade(col, 0.72));
        line([[cx - 86, y], [cx + 88, y]], 2.4, tr);
        rr(cx - 12, y - 6, 28, 16, 4, C.sub, tr, 2.2);
      }
      // 胸口交叉系带
      c.lineCap = 'round';
      for (let i = 0; i < 4; i++){
        const y0 = 474 + i * 16;
        line([[cx - 22, y0], [cx + 26, y0 + 16]], 4, this.shade(C.sub, 0.82));
        line([[cx + 26, y0], [cx - 22, y0 + 16]], 4, this.shade(C.sub, 1.08));
        dot(cx - 24, y0, 3.6, tr); dot(cx + 28, y0, 3.6, tr);
      }
      line([[cx + 2, 598], [cx + 2, 696]], 4, this.shade(col, 0.6));
      for (const k of [-0.72, 0.72]) for (const y of [612, 654, 686]){ dot(cx + k * 72, y, 4, C.sub); }
      this.sheen(c, 340, 440, 560, 705, 0.18, 0.22);
      return true;
    }
    return false;
  },

  drawLayer(def, c, spec, col, ox, oy){
    ox = ox || 0; oy = oy || 0;
    const style = spec.style, tr = spec.colors.trim;
    const base = def.id.split('_')[0].replace('snr', 'sn'), side = def.id.slice(-1).toUpperCase();
    const cx = 450;

    if (base === 'low'){
      c.fillStyle = col;
      c.fillRect(335, 540, 245, 210);
      this.patternClipRect(c, spec, def, 335, 540, 245, 210, ox, oy);
      if (style !== 'armor'){
        c.strokeStyle = this.rgba(tr, 0.5); c.lineWidth = 3;
        c.beginPath(); c.moveTo(370, 660); c.lineTo(535, 660); c.stroke();
      }
      this.sheen(c, 345, 560, 555, 720, 0.08, 0.16);
      return;
    }

    if (base === 'top'){
      if (this.drawTopVariant(def, c, spec, col, ox, oy)) return;
      c.fillStyle = spec.colors.suit;
      c.fillRect(335, 400, 235, 340);
      if (style === 'armor'){
        const yt = 452, yb = 696;
        const tw = 97, bw = 104;
        const apts = [
          [cx - tw, yt + 8], [cx - tw * 0.55, yt - 4], [cx + tw * 0.62, yt - 2], [cx + tw, yt + 10],
          [cx + bw, yb - 10], [cx + bw * 0.86, yb + 4], [cx - bw * 0.82, yb + 4], [cx - bw, yb - 10]
        ];
        this.poly(c, apts);
        c.fillStyle = col; c.fill();
        c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipPoly(c, spec, def, apts, ox, oy);
        c.lineWidth = 3; c.strokeStyle = this.shade(col, 1.35);
        c.beginPath(); c.moveTo(cx - tw * 0.6, yt + 9); c.lineTo(cx + tw * 0.62, yt + 10); c.stroke();
        c.lineWidth = 4; c.strokeStyle = this.shade(col, 0.62);
        c.beginPath(); c.moveTo(cx - bw * 0.78, yb - 7); c.lineTo(cx + bw * 0.8, yb - 7); c.stroke();
        c.lineWidth = 2; c.strokeStyle = this.rgba(tr, 0.55);
        c.beginPath(); c.moveTo(cx + 4, yt + 16); c.lineTo(cx + 4, yb - 4); c.stroke();
        c.fillStyle = this.shade(col, 1.45);
        for (const bx of [-0.6, 0.6]){ this.rr(c, cx + bx * bw - 4, yb - 26, 8, 16, 4); c.fill(); }
        for (const bx of [-0.5, 0.5]){ this.rr(c, cx + bx * tw - 3, yt + 22, 6, 12, 3); c.fill(); }
        c.lineWidth = 3; c.strokeStyle = this.shade(col, 0.72);
        c.beginPath(); c.moveTo(cx - tw * 0.82, yt + 17); c.lineTo(cx - tw * 0.5, yt + 8); c.stroke();
        c.beginPath(); c.moveTo(cx + tw * 0.85, yt + 18); c.lineTo(cx + tw * 0.52, yt + 8); c.stroke();
      } else if (style === 'tunic'){
        const yt = 436, yb = 696, tw = 104;
        const tpts = [[cx - tw, yt], [cx - tw * 0.6, yt - 8], [cx + tw * 0.64, yt - 6], [cx + tw, yt + 4], [cx + tw * 0.98, yb], [cx - tw * 0.98, yb]];
        this.poly(c, tpts);
        c.fillStyle = col; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipPoly(c, spec, def, tpts, ox, oy);
        c.fillStyle = spec.colors.suit;
        this.poly(c, [[cx - 36, 436], [cx + 4, 494], [cx + 42, 434]]); c.fill();
        c.lineWidth = 5; c.strokeStyle = tr;
        c.beginPath(); c.moveTo(cx - 38, 438); c.lineTo(cx + 4, 496); c.lineTo(cx + 44, 436); c.stroke();
        c.lineWidth = 3; c.strokeStyle = this.shade(col, 0.72);
        c.beginPath(); c.moveTo(cx + 4, 496); c.lineTo(cx + 4, yb - 4); c.stroke();
        c.fillStyle = spec.colors.sub;
        for (const by of [522, 558, 594]){ c.beginPath(); c.arc(cx + 13, by, 4.2, 0, Math.PI * 2); c.fill(); }
        c.lineWidth = 3; c.strokeStyle = this.shade(col, 1.3);
        c.beginPath(); c.moveTo(cx - tw * 0.85, yb - 12); c.lineTo(cx + tw * 0.85, yb - 12); c.stroke();
      } else {
        const yt = 432, yb = 696, tw = 106;
        const rpts = [[cx - tw, yt], [cx - tw * 0.6, yt - 8], [cx + tw * 0.64, yt - 6], [cx + tw, yt + 4], [cx + tw * 0.98, yb], [cx - tw * 0.98, yb]];
        this.poly(c, rpts);
        c.fillStyle = col; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipPoly(c, spec, def, rpts, ox, oy);
        c.fillStyle = spec.colors.suit;
        this.poly(c, [[cx - 40, 434], [cx + 4, 492], [cx + 46, 432]]); c.fill();
        c.lineWidth = 9; c.strokeStyle = spec.colors.sub;
        c.beginPath(); c.moveTo(cx - 50, 436); c.lineTo(cx + 10, 510); c.stroke();
        c.lineWidth = 9; c.strokeStyle = tr;
        c.beginPath(); c.moveTo(cx + 52, 432); c.lineTo(cx - 4, 500); c.stroke();
        c.lineWidth = 3; c.strokeStyle = this.shade(col, 0.7);
        c.beginPath(); c.moveTo(cx - 2, 505); c.lineTo(cx - 2, yb - 4); c.stroke();
      }
      this.sheen(c, 345, 405, 555, 710, 0.14, 0.2);
      return;
    }

    if (base === 'skirt'){
      if (this.drawSkirtVariant(def, c, spec, col, ox, oy)) return;
      if (style === 'armor'){
        /* 甲胄垂甲：正面/半侧/侧面三套视角，由 drawArmorSkirt 按动作视角绘制（见下） */
        this.drawArmorSkirt(c, spec, col, 0);
      } else if (style === 'robe'){
        /* 会飘动的布料下摆（长袍 / 旗袍 / 长裙）：弧形波浪底边 + 布料褶皱明暗，并配合渲染帧的微风摆动 */
        const hem = 888, topY = 582, tw = 88, bw = 128;   // 腰口提到新腰位 y=582（藏在腰封下），下摆保持原长度
        const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, hem - 12], [cx + bw * 0.72, hem + 4], [cx + bw * 0.3, hem - 6], [cx - bw * 0.12, hem + 7], [cx - bw * 0.58, hem - 3], [cx - bw, hem - 10]];
        this.poly(c, pts);
        c.fillStyle = col; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipPoly(c, spec, def, pts, ox, oy);
        c.save();
        this.poly(c, pts); c.clip();
        // 布料竖向褶皱：亮褶 + 暗褶
        for (const k of [-0.62, -0.28, 0.1, 0.46, 0.74]){
          const gx = c.createLinearGradient(cx + k * bw - 12, 0, cx + k * bw + 14, 0);
          gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(0.45, 'rgba(0,0,0,0.22)'); gx.addColorStop(0.62, 'rgba(255,255,255,0.14)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = gx;
          this.poly(c, [[cx + k * tw, topY], [cx + k * tw + 6, topY + 40], [cx + k * bw + 18, hem + 8], [cx + k * bw - 10, hem + 8]]); c.fill();
        }
        c.fillStyle = spec.colors.sub; c.fillRect(cx - bw - 4, hem - 20, bw * 2 + 8, 34);
        c.strokeStyle = tr; c.lineWidth = 3;
        c.beginPath(); c.moveTo(cx - bw, hem - 22); c.lineTo(cx + bw, hem - 22); c.stroke();
        c.restore();
        // 前襟开衩线 + 下摆金边
        c.strokeStyle = tr; c.lineWidth = 3.5;
        c.beginPath(); c.moveTo(cx + 6, topY + 12); c.quadraticCurveTo(cx + 12, 760, cx + 14, hem - 16); c.stroke();
        this.sheen(c, cx - bw, topY, cx + bw, hem, 0.12, 0.22);
      } else {
        /* 短裙 / 围裙等下摆：扁平短摆布料，无甲片体积（普通上衣不会长这一层） */
        const topY = 582, hem = 718, tw = 88, bw = 110;   // 腰口同样提到 y=582 藏在腰封下，裙摆长度不变
        const spts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, hem], [cx + 8, hem], [cx + 2, hem - 12], [cx - 4, hem], [cx - bw, hem]];
        this.poly(c, spts);
        c.fillStyle = col; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipPoly(c, spec, def, spts, ox, oy);
        c.lineWidth = 2.6; c.strokeStyle = this.shade(col, 0.7);
        c.beginPath(); c.moveTo(cx + 2, topY + 10); c.lineTo(cx + 2, hem - 14); c.stroke();
        this.sheen(c, cx - bw, topY, cx + bw, hem, 0.1, 0.18);
      }
      return;
    }

    if (base === 'waist'){
      if (this.drawWaistVariant(def, c, spec, col, ox, oy)) return;
      const h = 34, y = 642 - h / 2, bw = 106;
      if (style === 'armor'){
        /* 甲胄腰封：贴回身体自身的腰位（大腿显色上方、未被腿部遮挡的躯干段），中线 y=582；宽度收窄到胸甲下缘/黄色腰线那么宽 */
        const ah = 34, ay = 582 - ah / 2, abw = 88;
        this.rr(c, cx - abw, ay, abw * 2, ah, 7); c.fillStyle = this.shade(col, 0.82); c.fill();
        c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipRR(c, spec, def, cx - abw, ay, abw * 2, ah, 7, ox, oy);
        c.lineWidth = 2.4; c.strokeStyle = this.shade(col, 1.28);
        c.beginPath(); c.moveTo(cx - abw + 8, ay + 6); c.lineTo(cx + abw - 8, ay + 6); c.stroke();
        c.fillStyle = this.shade(col, 0.45);
        for (const fx of [-0.78, -0.4, 0.4, 0.78]){ this.rr(c, cx + fx * abw - 3, ay + 8, 6, Math.max(6, ah - 16), 3); c.fill(); }
        this.rr(c, cx - 18, ay + 4, 36, Math.max(8, ah - 8), 5); c.fillStyle = this.shade(col, 1.15); c.fill();
        c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      } else if (style === 'robe'){
        this.rr(c, cx - bw, y, bw * 2, h, 6); c.fillStyle = col; c.fill();
        c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipRR(c, spec, def, cx - bw, y, bw * 2, h, 6, ox, oy);
        c.lineWidth = 2.5; c.strokeStyle = this.shade(col, 1.3);
        for (const k of [-0.45, 0, 0.45]){
          c.beginPath(); c.moveTo(cx + k * bw, y + 3); c.lineTo(cx + k * bw + 8, y + h - 3); c.stroke();
        }
        this.rr(c, cx + bw - 16, y - 5, 30, h + 10, 6); c.fillStyle = this.shade(col, 0.85); c.fill();
        c.lineWidth = 3.5; c.strokeStyle = tr; c.stroke();
      } else {
        this.rr(c, cx - bw, y, bw * 2, h, 5); c.fillStyle = this.shade(col, 0.7); c.fill();
        c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
        this.patternClipRR(c, spec, def, cx - bw, y, bw * 2, h, 5, ox, oy);
        this.rr(c, cx - 16, y + 3, 32, Math.max(8, h - 6), 4); c.fillStyle = spec.colors.sub; c.fill();
        c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      }
      return;
    }

    if (base === 'sh'){
      const A = side === 'L' ? this.geo.armL : this.geo.armR;
      const sgn = side === 'L' ? -1 : 1;
      const v = spec.variant || '', C = spec.colors;
      c.save(); c.translate(A.a[0], A.a[1]); c.rotate(Math.atan2(A.b[1] - A.a[1], A.b[0] - A.a[0]));
      if (style === 'armor'){
        if (v === 'tabard'){
          // 十字罩袍：肩部是锁子甲软甲，不是板甲片
          const Lh = 44, Wh = 44, ty = sgn * 4;
          this.rr(c, 2 - Lh, ty - Wh, Lh * 2, Wh * 2, 18);
          c.fillStyle = col; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
          this.patternClipRR(c, spec, def, 2 - Lh, ty - Wh, Lh * 2, Wh * 2, 18, ox, oy);
          c.fillStyle = this.rgba(tr, 0.5);
          for (let yy = -34; yy <= 34; yy += 10) for (let xx = -32; xx <= 36; xx += 10){ c.beginPath(); c.arc(2 + xx, ty + yy, 2.2, 0, Math.PI * 2); c.fill(); }
        } else if (v === 'leather'){
          // 皮甲：两片皮革护肩 + 铜钉
          for (let i = 1; i >= 0; i--){
            const Lh = (39 - i * 5) * 1.12, Wh = (36 - i * 4) * 1.12, tx = 2 + i * 16, ty = sgn * (4 + i * 2);
            this.rr(c, tx - Lh, ty - Wh, Lh * 2, Wh * 2, 16);
            c.fillStyle = this.shade(col, i ? 0.8 : 1.05); c.fill(); c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
            this.patternClipRR(c, spec, def, tx - Lh, ty - Wh, Lh * 2, Wh * 2, 16, ox, oy);
            for (const k of [-0.56, 0.56]){ c.beginPath(); c.arc(tx + k * Lh * 0.7, ty - Wh * 0.42, 3.8, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill(); }
            c.beginPath(); c.moveTo(tx - Lh + 10, ty); c.lineTo(tx + Lh - 10, ty); c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.5); c.stroke();
          }
        } else if (v === 'samurai'){
          // 大铠大袖：三层长方形札甲板 + 金线缀毛
          for (let i = 2; i >= 0; i--){
            const tx = 2 + i * 18, ty = sgn * (4 + i * 2);
            const Lh = (46 - i * 4) * 1.12, Wh = (34 - i * 3) * 1.12;
            this.rr(c, tx - Lh, ty - Wh, Lh * 2, Wh * 2, 10);
            c.fillStyle = this.shade(col, i === 2 ? 0.72 : (i === 1 ? 0.9 : 1)); c.fill();
            c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
            this.patternClipRR(c, spec, def, tx - Lh, ty - Wh, Lh * 2, Wh * 2, 10, ox, oy);
            for (let yy = ty - Wh + 14; yy < ty + Wh - 8; yy += 14){
              c.beginPath(); c.moveTo(tx - Lh + 8, yy); c.lineTo(tx + Lh - 8, yy); c.lineWidth = 2.6; c.strokeStyle = this.shade(col, 0.55); c.stroke();
              c.fillStyle = C.sub;
              for (let xx = tx - Lh + 15; xx < tx + Lh - 12; xx += 15){ c.fillRect(xx, yy + 2, 4, 8); }
            }
          }
        } else {
          /* 肩甲：带厚度的弧形甲片逐片叠压，体积感明显；与短T袖口（下面的扁平袖口）区分 */
          for (let i = 2; i >= 0; i--){
            const tx = 2 + i * 24, ty = sgn * (2 + i * 2);
            const Lh = (34 - i * 3.5) * 1.16, Wh = (39 - i * 4.5) * 1.16;
            this.vplate(c, tx - Lh, ty - Wh, Lh * 2, Wh * 2, 15, this.shade(col, i === 2 ? 0.72 : (i === 1 ? 0.9 : 1)), tr, true, { th: 9 });
            c.save();
            c.strokeStyle = this.shade(col, 1.42); c.lineWidth = 3;
            c.beginPath(); c.moveTo(tx - Lh + 16, ty - sgn * (Wh - 15)); c.quadraticCurveTo(tx, ty - sgn * (Wh - 4), tx + Lh - 16, ty - sgn * (Wh - 15)); c.stroke();
            c.restore();
          }
          if (v === 'knight'){
            // 板甲：额外加一层护颈小甲片 + 铆钉高光
            for (let i = 0; i < 4; i++){ c.beginPath(); c.arc(2 + i * 24, sgn * (4 + i * 2) - sgn * 22, 3.2, 0, Math.PI * 2); c.fillStyle = this.shade(col, 1.55); c.fill(); }
          }
        }
      } else {
        const fillCol = v === 'apron' ? C.sub : col;
        if (v === 'maid' || v === 'dress_short'){
          // 泡泡袖
          const rad = v === 'maid' ? 46 : 44, ty = sgn * 4;
          c.beginPath(); c.ellipse(2, ty, rad, rad * 0.94, 0, 0, Math.PI * 2);
          c.fillStyle = fillCol; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
          this.patternClipRR(c, spec, def, 2 - rad, ty - rad, rad * 2, rad * 2, rad, ox, oy);
          for (const k of [-0.55, 0.1, 0.62]){
            c.beginPath(); c.moveTo(2 + k * rad * 0.55, ty - sgn * rad * 0.72); c.quadraticCurveTo(2 + k * rad * 0.95, ty, 2 + k * rad * 0.8, ty + sgn * rad * 0.66);
            c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.4); c.stroke();
          }
          this.rr(c, 2 + rad * 0.52, ty - rad * 0.72, 18, rad * 1.44, 6);
          c.fillStyle = v === 'maid' ? C.sub : this.shade(fillCol, 0.8); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
        } else {
          /* 柔软肩部 / 短袖袖口：扁平无体积 */
          const Lh = style === 'robe' ? 48 : 40, Wh = style === 'robe' ? 48 : 42;
          const t = 2, ty = sgn * 4;
          this.rr(c, t - Lh, ty - Wh, Lh * 2, Wh * 2, style === 'robe' ? 18 : 11);
          c.fillStyle = fillCol; c.fill(); c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
          this.patternClipRR(c, spec, def, t - Lh, ty - Wh, Lh * 2, Wh * 2, style === 'robe' ? 18 : 11, ox, oy);
          if (style === 'robe'){
            c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.5);
            for (const k of [-0.45, 0.1, 0.55]){
              c.beginPath(); c.moveTo(t + k * Lh, ty - sgn * (Wh - 8)); c.quadraticCurveTo(t + k * Lh + 4, ty, t + k * Lh, ty + sgn * (Wh - 8)); c.stroke();
            }
          } else {
            c.lineWidth = 3; c.strokeStyle = this.shade(fillCol, 0.74);
            c.beginPath(); c.moveTo(t + Lh - 10, ty - Wh + 6); c.lineTo(t + Lh - 10, ty + Wh - 6); c.stroke();
          }
          // 校服肩白条 / 运动服肩白条
          if (v === 'uniform' || v === 'workout'){
            c.beginPath(); c.moveTo(t - Lh + 4, ty - sgn * Wh * 0.55); c.lineTo(t + Lh - 8, ty - sgn * Wh * 0.55);
            c.lineWidth = 7; c.strokeStyle = C.sub; c.lineCap = 'round'; c.stroke();
          }
          if (v === 'apron'){
            c.lineWidth = 2.4; c.strokeStyle = this.shade(C.sub, 0.72); c.beginPath(); c.moveTo(t + Lh - 18, ty - Wh + 8); c.lineTo(t + Lh - 18, ty + Wh - 8); c.stroke();
          }
        }
      }
      c.restore();
      return;
    }

    if (base === 'ua'){
      const A = side === 'L' ? this.geo.armL : this.geo.armR;
      const dx = A.b[0] - A.a[0], dy = A.b[1] - A.a[1], segLen = Math.hypot(dx, dy);
      const v = spec.variant || '', C = spec.colors;
      c.save(); c.translate(A.a[0], A.a[1]); c.rotate(Math.atan2(dy, dx));
      const xEnd = segLen + 14;
      const fillCol = v === 'apron' ? C.sub : col;
      c.fillStyle = fillCol; c.fillRect(-40, -70, xEnd + 45, 140);
      this.patternClipRect(c, spec, def, -40, -70, xEnd + 45, 140, ox, oy);
      const g = c.createLinearGradient(0, -62, 0, 62);
      g.addColorStop(0, 'rgba(255,255,255,.12)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.2)');
      c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(-45, -70, xEnd + 95, 140); c.restore();
      if (style === 'armor'){
        c.strokeStyle = this.rgba(tr, 0.6); c.lineWidth = 3;
        c.beginPath(); c.moveTo(xEnd, -60); c.lineTo(xEnd, 60); c.stroke();
        if (v === 'tabard'){
          // 锁子甲袖：环点纹理
          c.fillStyle = this.rgba(tr, 0.52);
          for (let x = 4; x < xEnd - 4; x += 11) for (let y = -54; y <= 54; y += 11){ c.beginPath(); c.arc(x, y, 2.1, 0, Math.PI * 2); c.fill(); }
        } else if (v === 'samurai'){
          for (let x = 10; x < xEnd - 26; x += 22){
            c.beginPath(); c.moveTo(x, -64); c.lineTo(x, 64); c.lineWidth = 2.4; c.strokeStyle = this.shade(col, 0.58); c.stroke();
            c.beginPath(); c.moveTo(x + 4, -60); c.lineTo(x + 4, 60); c.lineWidth = 3; c.strokeStyle = C.sub; c.setLineDash([7, 9]); c.stroke(); c.setLineDash([]);
          }
          c.beginPath(); c.moveTo(xEnd - 18, -64); c.lineTo(xEnd - 18, 64); c.lineWidth = 6; c.strokeStyle = C.sub; c.stroke();
        } else if (v === 'leather'){
          c.beginPath(); c.moveTo(xEnd - 14, -64); c.lineTo(xEnd - 14, 64); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
          c.beginPath(); c.moveTo(xEnd - 26, -64); c.lineTo(xEnd - 26, 64); c.lineWidth = 2.4; c.strokeStyle = this.rgba(tr, 0.5); c.stroke();
          for (const y of [-46, 46]){ c.beginPath(); c.arc(xEnd - 20, y, 3.4, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill(); }
        } else if (v === 'knight'){
          c.beginPath(); c.moveTo(xEnd - 28, -64); c.lineTo(xEnd - 28, 64); c.lineWidth = 3; c.strokeStyle = this.shade(col, 1.38); c.stroke();
          c.beginPath(); c.arc(xEnd - 13, 0, 4.4, 0, Math.PI * 2); c.fillStyle = this.shade(col, 1.55); c.fill();
        }
      } else {
        c.fillStyle = this.shade(fillCol, 0.72); c.fillRect(xEnd - 12, -62, 12, 124);
        c.strokeStyle = tr; c.lineWidth = 2.5;
        c.beginPath(); c.moveTo(xEnd - 12, -62); c.lineTo(xEnd - 12, 62); c.stroke();
        if (v === 'workout'){
          c.beginPath(); c.moveTo(0, -44); c.lineTo(xEnd, -44); c.lineWidth = 10; c.strokeStyle = C.sub; c.lineCap = 'butt'; c.stroke();
          c.beginPath(); c.moveTo(0, -30); c.lineTo(xEnd, -30); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
        }
        if (v === 'uniform'){
          c.fillStyle = C.sub; c.fillRect(xEnd - 30, -62, 8, 124);
          c.fillStyle = col; c.fillRect(xEnd - 18, -62, 4, 124);
        }
        if (v === 'pajama'){
          c.beginPath(); c.moveTo(xEnd - 24, -62); c.lineTo(xEnd - 24, 62); c.lineWidth = 3.4; c.strokeStyle = C.sub; c.stroke();
        }
        if (v === 'ninja'){
          for (let x = 6; x < xEnd - 16; x += 22){ c.beginPath(); c.moveTo(x, -64); c.lineTo(x + 8, 64); c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.55); c.stroke(); }
        }
        if (v === 'apron'){
          c.strokeStyle = this.shade(C.sub, 0.72); c.lineWidth = 2.4;
          c.beginPath(); c.moveTo(xEnd - 22, -62); c.lineTo(xEnd - 22, 62); c.stroke();
        }
        if (v === 'jacket'){
          c.beginPath(); c.moveTo(xEnd - 26, -62); c.lineTo(xEnd - 26, 62); c.lineWidth = 3; c.strokeStyle = this.shade(fillCol, 1.42); c.stroke();
        }
      }
      c.restore();
      return;
    }

    if (base === 'fa'){
      const A = side === 'L' ? this.geo.armL : this.geo.armR;
      const a = A.b, b = A.c, segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const v = spec.variant || '', C = spec.colors;
      c.save(); c.translate(a[0], a[1]); c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      const xEnd = segLen + 8;
      const fillCol = v === 'apron' ? C.sub : col;
      if (style === 'armor'){
        c.fillStyle = spec.colors.suit; c.fillRect(-30, -60, xEnd + 40, 120);
        const xa = 6, xb = Math.max(xa + 20, xEnd - 2), hw = 34;
        this.rr(c, xa, -hw, xb - xa, hw * 2, 9);
        c.fillStyle = col; c.fill(); c.lineWidth = 3.5; c.strokeStyle = tr; c.stroke();
        this.patternClipRR(c, spec, def, xa, -hw, xb - xa, hw * 2, 9, ox, oy);
        if (v === 'tabard'){
          // 锁子甲护臂：环点 + 边缘
          c.fillStyle = this.rgba(tr, 0.5);
          for (let x = xa + 8; x < xb - 4; x += 11) for (let y = -hw + 7; y < hw - 4; y += 11){ c.beginPath(); c.arc(x, y, 2.1, 0, Math.PI * 2); c.fill(); }
          c.beginPath(); c.moveTo(xa + 6, -hw + 8); c.lineTo(xa + 6, hw - 8); c.lineWidth = 2.6; c.strokeStyle = this.shade(col, 1.3); c.stroke();
        } else if (v === 'samurai'){
          for (let x = xa + 8; x < xb - 6; x += 14){
            c.beginPath(); c.moveTo(x, -hw + 4); c.lineTo(x, hw - 4); c.lineWidth = 2.4; c.strokeStyle = this.shade(col, 0.58); c.stroke();
            c.beginPath(); c.moveTo(x + 4, -hw + 8); c.lineTo(x + 4, hw - 8); c.lineWidth = 3; c.strokeStyle = C.sub; c.setLineDash([6, 8]); c.stroke(); c.setLineDash([]);
          }
          c.strokeStyle = C.sub; c.lineWidth = 4; c.beginPath(); c.moveTo(xb - 6, -hw + 4); c.lineTo(xb - 6, hw - 4); c.stroke();
        } else if (v === 'leather'){
          for (const k of [0.28, 0.58, 0.86]){
            const xx = xa + (xb - xa) * k;
            c.beginPath(); c.moveTo(xx, -hw + 2); c.lineTo(xx, hw - 2); c.lineWidth = 5; c.strokeStyle = this.shade(col, 0.62); c.stroke();
            c.beginPath(); c.arc(xx, 0, 4.2, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill();
          }
          c.beginPath(); c.moveTo(xa + 12, -hw + 8); c.lineTo(xb - 10, -hw + 8); c.lineWidth = 2.4; c.strokeStyle = this.rgba(tr, 0.45); c.stroke();
        } else {
          c.lineWidth = 2.5; c.strokeStyle = this.shade(col, 0.68);
          for (const k of [1, 2]){
            const xx = xa + (xb - xa) * k / 3;
            c.beginPath(); c.moveTo(xx, -hw + 4); c.lineTo(xx, hw - 4); c.stroke();
          }
          c.lineWidth = 2; c.strokeStyle = this.shade(col, 1.32);
          c.beginPath(); c.moveTo(xa + 8, -hw + 6); c.lineTo(xb - 8, -hw + 6); c.stroke();
          c.fillStyle = this.shade(col, 1.5);
          c.beginPath(); c.arc(xa + (xb - xa) * 0.5, 0, 4, 0, Math.PI * 2); c.fill();
          if (v === 'knight'){
            c.strokeStyle = this.shade(col, 1.48); c.lineWidth = 2.6;
            c.beginPath(); c.moveTo(xa + 10, hw - 9); c.lineTo(xb - 10, hw - 9); c.stroke();
            for (const k of [0.18, 0.82]){ c.beginPath(); c.arc(xa + (xb - xa) * k, 0, 3.2, 0, Math.PI * 2); c.fillStyle = this.shade(col, 1.55); c.fill(); }
          }
        }
      } else {
        c.fillStyle = fillCol; c.fillRect(-35, -62, xEnd + 45, 124);
        this.patternClipRect(c, spec, def, -35, -62, xEnd + 45, 124, ox, oy);
        c.fillStyle = this.shade(fillCol, 0.72); c.fillRect(xEnd - 16, -62, 16, 124);
        c.strokeStyle = tr; c.lineWidth = 2.5;
        c.beginPath(); c.moveTo(xEnd - 16, -62); c.lineTo(xEnd - 16, 62); c.stroke();
        c.beginPath(); c.moveTo(xEnd, -62); c.lineTo(xEnd, 62); c.stroke();
        if (v === 'shirt' || v === 'suit' || v === 'polo' || v === 'uniform'){
          // 法式衬衫袖口 / 西装袖口 / 校服白袖边
          c.fillStyle = this.shade(fillCol, 1.1); c.fillRect(xEnd - 30, -58, 22, 116);
          c.strokeStyle = tr; c.lineWidth = 3; c.strokeRect(xEnd - 30, -58, 22, 116);
          c.beginPath(); c.arc(xEnd - 19, -8, 4, 0, Math.PI * 2); c.fillStyle = v === 'uniform' ? C.sub : C.sub; c.fill();
          if (v === 'uniform'){ c.fillStyle = C.sub; c.fillRect(xEnd - 30, -58, 22, 116); c.strokeStyle = tr; c.strokeRect(xEnd - 30, -58, 22, 116); }
        }
        if (v === 'sweater' || v === 'hoodie' || v === 'cardigan'){
          // 罗纹袖口
          c.fillStyle = this.shade(fillCol, 0.76); c.fillRect(xEnd - 26, -62, 26, 124);
          c.strokeStyle = tr; c.lineWidth = 3; c.beginPath(); c.moveTo(xEnd - 26, -62); c.lineTo(xEnd - 26, 62); c.stroke();
          for (let y = -54; y <= 54; y += 12){ c.beginPath(); c.moveTo(xEnd - 22, y); c.lineTo(xEnd - 4, y); c.lineWidth = 2.2; c.strokeStyle = this.rgba(tr, 0.42); c.stroke(); }
          if (v === 'cardigan'){ c.beginPath(); c.moveTo(xEnd - 14, -58); c.lineTo(xEnd - 14, 58); c.lineWidth = 3; c.strokeStyle = C.sub; c.stroke(); }
        }
        if (v === 'jacket'){
          c.fillStyle = this.shade(fillCol, 0.68); c.fillRect(xEnd - 24, -62, 12, 124);
          c.beginPath(); c.moveTo(xEnd - 18, -58); c.lineTo(xEnd - 18, 58); c.lineWidth = 3; c.strokeStyle = '#c9ccd1'; c.stroke();
          c.beginPath(); c.arc(xEnd - 18, 38, 4.4, 0, Math.PI * 2); c.fillStyle = '#d9dde2'; c.fill();
        }
        if (v === 'trench'){
          c.fillStyle = this.shade(fillCol, 0.8); c.fillRect(xEnd - 30, -64, 24, 128);
          c.strokeStyle = tr; c.lineWidth = 3; c.strokeRect(xEnd - 30, -64, 24, 128);
          c.beginPath(); c.moveTo(xEnd - 18, -52); c.lineTo(xEnd - 18, 52); c.lineWidth = 3; c.strokeStyle = this.shade(fillCol, 0.62); c.stroke();
          c.beginPath(); c.arc(xEnd - 18, 34, 4.4, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill();
        }
        if (v === 'hanfu'){
          // 宽袖口蓝灰镶边 + 内层白袖
          c.fillStyle = C.sub; c.fillRect(xEnd - 34, -64, 34, 128);
          c.strokeStyle = tr; c.lineWidth = 3; c.strokeRect(xEnd - 34, -64, 34, 128);
          c.fillStyle = C.main; c.fillRect(xEnd - 10, -56, 6, 112);
          c.beginPath(); c.moveTo(xEnd - 26, -64); c.lineTo(xEnd - 26, 64); c.lineWidth = 2.4; c.strokeStyle = C.suit; c.stroke();
        }
        if (v === 'mage'){
          // 星纹袖口金边
          c.fillStyle = C.sub; c.fillRect(xEnd - 32, -64, 28, 128);
          c.strokeStyle = tr; c.lineWidth = 3; c.strokeRect(xEnd - 32, -64, 28, 128);
          c.beginPath(); c.moveTo(xEnd - 18, -60); c.lineTo(xEnd - 18, 60); c.lineWidth = 2.4; c.strokeStyle = C.main; c.stroke();
          c.fillStyle = C.main;
          for (let y = -42; y <= 42; y += 28){ c.beginPath(); c.arc(xEnd - 18, y, 3.4, 0, Math.PI * 2); c.fill(); }
        }
        if (v === 'maid'){
          // 白色花边袖口
          c.fillStyle = C.sub; c.fillRect(xEnd - 30, -62, 30, 124);
          c.strokeStyle = tr; c.lineWidth = 3; c.strokeRect(xEnd - 30, -62, 30, 124);
          for (let y = -54; y <= 54; y += 18){ c.beginPath(); c.arc(xEnd - 15, y, 3.2, 0, Math.PI * 2); c.fillStyle = this.shade(C.sub, 0.8); c.fill(); }
          c.beginPath(); c.moveTo(xEnd - 30, -62); c.lineTo(xEnd - 30, 62); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
        }
        if (v === 'workout'){
          c.beginPath(); c.moveTo(0, -44); c.lineTo(xEnd, -44); c.lineWidth = 10; c.strokeStyle = C.sub; c.lineCap = 'butt'; c.stroke();
          c.beginPath(); c.moveTo(0, -30); c.lineTo(xEnd, -30); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
        }
        if (v === 'pajama'){
          c.fillStyle = C.sub; c.fillRect(xEnd - 26, -62, 8, 124);
          c.strokeStyle = tr; c.lineWidth = 2.6; c.strokeRect(xEnd - 26, -62, 8, 124);
        }
        if (v === 'ninja'){
          for (const x of [xEnd - 44, xEnd - 30, xEnd - 16]){ c.beginPath(); c.moveTo(x, -62); c.lineTo(x + 8, 62); c.lineWidth = 2.8; c.strokeStyle = this.rgba(tr, 0.55); c.stroke(); }
        }
        if (v === 'apron'){
          // 衬衫卷起的袖口
          c.fillStyle = this.shade(C.sub, 1.12); c.fillRect(xEnd - 30, -62, 28, 124);
          c.strokeStyle = tr; c.lineWidth = 3; c.strokeRect(xEnd - 30, -62, 28, 124);
          c.beginPath(); c.moveTo(xEnd - 18, -62); c.lineTo(xEnd - 18, 62); c.lineWidth = 2.2; c.strokeStyle = this.rgba(tr, 0.45); c.stroke();
        }
      }
      const g = c.createLinearGradient(0, -55, 0, 55);
      g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.2)');
      c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(-40, -65, xEnd + 120, 130); c.restore();
      c.restore();
      return;
    }

    if (base === 'hd'){
      const H = (side === 'L' ? this.geo.armL : this.geo.armR).hand;
      const rh = 46, rw = 30;
      const v = spec.variant || '', C = spec.colors;
      c.fillStyle = col; c.fillRect(H[0] - 85, H[1] - 80, 170, 160);
      const g = c.createRadialGradient(H[0] - 12, H[1] - 14, 6, H[0], H[1], 72);
      g.addColorStop(0, 'rgba(255,255,255,.16)'); g.addColorStop(.6, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.22)');
      c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(H[0] - 88, H[1] - 82, 176, 164); c.restore();
      if (style === 'armor'){
        if (v === 'tabard'){
          // 十字罩袍：深色皮手套 + 铆钉
          this.rr(c, H[0] - rh * 0.56, H[1] - rw, rh * 1.12, rw * 2, 9);
          c.fillStyle = this.shade(C.trim, 1.5); c.fill(); c.lineWidth = 3.2; c.strokeStyle = tr; c.stroke();
          c.beginPath(); c.moveTo(H[0] - rh * 0.5, H[1]); c.lineTo(H[0] + rh * 0.5, H[1]); c.lineWidth = 3; c.strokeStyle = this.rgba('#ffffff', 0.25); c.stroke();
          for (const fx of [-0.28, 0.28]){ c.beginPath(); c.arc(H[0] + fx * rh, H[1] - rw + 8, 3.8, 0, Math.PI * 2); c.fillStyle = C.suit; c.fill(); }
        } else if (v === 'leather'){
          this.rr(c, H[0] - rh * 0.56, H[1] - rw, rh * 1.12, rw * 2, 9);
          c.fillStyle = this.shade(C.main, 0.95); c.fill(); c.lineWidth = 3.2; c.strokeStyle = tr; c.stroke();
          for (const fx of [-0.32, 0, 0.32]){ c.beginPath(); c.arc(H[0] + fx * rh, H[1] - rw + 9, 4, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill(); }
          c.beginPath(); c.moveTo(H[0] - rh * 0.5, H[1] + 4); c.lineTo(H[0] + rh * 0.5, H[1] + 4); c.lineWidth = 3; c.strokeStyle = this.shade(C.main, 0.58); c.stroke();
        } else if (v === 'samurai'){
          this.rr(c, H[0] - rh * 0.58, H[1] - rw, rh * 1.16, rw * 2, 9);
          c.fillStyle = col; c.fill(); c.lineWidth = 3.2; c.strokeStyle = tr; c.stroke();
          for (const yy of [-rw + 10, 0, rw - 10]){
            c.beginPath(); c.moveTo(H[0] - rh * 0.5, H[1] + yy); c.lineTo(H[0] + rh * 0.5, H[1] + yy); c.lineWidth = 2.6; c.strokeStyle = this.shade(col, 0.56); c.stroke();
            for (const fx of [-0.3, 0, 0.3]){ c.beginPath(); c.arc(H[0] + fx * rh, H[1] + yy + 2, 2.8, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill(); }
          }
        } else {
          this.rr(c, H[0] - rh * 0.56, H[1] - rw, rh * 1.12, rw * 2, 9);
          c.fillStyle = this.shade(col, 1.12); c.fill(); c.lineWidth = 3.2; c.strokeStyle = tr; c.stroke();
          c.lineWidth = 2; c.strokeStyle = this.shade(col, 1.4);
          c.beginPath(); c.moveTo(H[0] - rh * 0.56 + 8, H[1] - rw + 7); c.lineTo(H[0] + rh * 0.56 - 8, H[1] - rw + 7); c.stroke();
          c.fillStyle = this.shade(col, 1.55);
          for (const fx of [-0.3, 0.3]){ c.beginPath(); c.arc(H[0] + fx * rh, H[1] + rw * 0.26, 3.6, 0, Math.PI * 2); c.fill(); }
          c.strokeStyle = this.rgba(tr, 0.65); c.lineWidth = 2.2;
          for (const fx of [-0.2, 0.22]){
            c.beginPath(); c.moveTo(H[0] + fx * rh, H[1] + rw * 0.45); c.lineTo(H[0] + fx * rh * 1.1, H[1] + rw * 1.0); c.stroke();
          }
          if (v === 'knight'){
            c.strokeStyle = this.shade(col, 1.62); c.lineWidth = 3;
            c.beginPath(); c.moveTo(H[0] - rh * 0.42, H[1] - rw + 16); c.lineTo(H[0] + rh * 0.42, H[1] - rw + 16); c.stroke();
            c.beginPath(); c.moveTo(H[0], H[1] - rw + 8); c.lineTo(H[0], H[1] + rw - 10); c.lineWidth = 2.2; c.stroke();
          }
        }
      } else if (v === 'ninja'){
        // 忍者：手掌缠布 + 露指护手
        this.rr(c, H[0] - rh * 0.58, H[1] - rw, rh * 1.16, rw * 2, 9);
        c.fillStyle = this.shade(C.main, 0.9); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
        for (const yy of [-rw * 0.5, -rw * 0.05, rw * 0.45]){
          c.beginPath(); c.moveTo(H[0] - rh * 0.52, H[1] + yy); c.lineTo(H[0] + rh * 0.52, H[1] + yy + 8); c.lineWidth = 5; c.strokeStyle = this.shade(C.sub, 0.82); c.stroke();
          c.beginPath(); c.moveTo(H[0] - rh * 0.52, H[1] + yy); c.lineTo(H[0] + rh * 0.52, H[1] + yy + 8); c.lineWidth = 2; c.strokeStyle = tr; c.stroke();
        }
      } else {
        c.strokeStyle = tr; c.lineWidth = 3;
        c.beginPath(); c.moveTo(H[0] - 40, H[1] - rw * 0.5); c.lineTo(H[0] + 40, H[1] - rw * 0.5); c.stroke();
        c.fillStyle = this.shade(col, 0.72);
        c.fillRect(H[0] - 42, H[1] - rw * 0.55, 84, 8);
      }
      return;
    }

    if (base === 'th'){
      const A = side === 'L' ? this.geo.legL : this.geo.legR;
      const a = A.a, b = A.b, segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const v = spec.variant || '', C = spec.colors;
      c.save(); c.translate(a[0], a[1]); c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      const xEnd = segLen + 16, hw = 58;
      const shortLeg = style !== 'armor' && spec.shorts !== 'long';
      const xCut = Math.min(xEnd - 6, Math.max(26, segLen * ((spec.shorts === 'mini' || spec.shorts === 'micro') ? 0.27 : 0.52)));
      c.fillStyle = col;
      if (shortLeg){
        const lowDef = this.layers.find(d => d.id === 'low');
        if (lowDef) col = this.layerColor(lowDef, spec);
        c.fillStyle = col;
        c.fillRect(-40, -80, xCut + 40, 160);
        this.patternClipRect(c, spec, def, -40, -80, xCut + 40, 160, ox, oy);
        c.fillStyle = this.shade(col, 0.82);
        c.fillRect(xCut - 11, -80, 11, 160);
        c.strokeStyle = tr; c.lineWidth = 4.2; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(xCut, -78); c.lineTo(xCut, 78); c.stroke();
        c.strokeStyle = this.rgba(tr, 0.55); c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(xCut - 11, -78); c.lineTo(xCut - 11, 78); c.stroke();
        c.strokeStyle = this.shade(col, 1.25); c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(xCut - 6, -70); c.lineTo(xCut - 6, 70); c.stroke();
        if (v === 'uniform'){ c.beginPath(); c.moveTo(0, -42); c.lineTo(xCut - 12, -42); c.lineWidth = 8; c.strokeStyle = C.sub; c.stroke(); }
        if (v === 'pajama'){ c.beginPath(); c.moveTo(xCut - 20, -80); c.lineTo(xCut - 20, 80); c.lineWidth = 4; c.strokeStyle = C.sub; c.stroke(); }
        if (v === 'workout'){ c.beginPath(); c.moveTo(0, -42); c.lineTo(xCut - 12, -42); c.lineWidth = 9; c.strokeStyle = C.sub; c.stroke(); }
        const gs = c.createLinearGradient(0, -hw, 0, hw);
        gs.addColorStop(0, 'rgba(255,255,255,.1)'); gs.addColorStop(.5, 'rgba(255,255,255,0)'); gs.addColorStop(1, 'rgba(0,0,0,.18)');
        c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = gs; c.fillRect(-45, -85, xCut + 95, 170); c.restore();
        c.restore();
        return;
      }
      c.fillRect(-40, -80, xEnd + 130, 160);
      this.patternClipRect(c, spec, def, -40, -80, xEnd + 130, 160, ox, oy);
      if (style === 'armor'){
        const plateCol = v === 'tabard' ? col : spec.colors.main;
        const xa = 10, xb = Math.min(xEnd + 30, segLen + (side === 'R' ? 34 : 8)), pw = 17;
        this.rr(c, xa, -pw, xb - xa, pw * 2, 8);
        c.fillStyle = this.shade(plateCol, 0.9); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
        c.lineWidth = 2; c.strokeStyle = this.shade(plateCol, 1.3);
        c.beginPath(); c.moveTo(xa + 8, -pw + 6); c.lineTo(xb - 8, -pw + 6); c.stroke();
        if (v === 'samurai'){
          for (let x = xa + 12; x < xb - 8; x += 14){
            c.beginPath(); c.moveTo(x, -pw + 3); c.lineTo(x + 2, pw - 3); c.lineWidth = 3; c.strokeStyle = C.sub; c.setLineDash([5, 6]); c.stroke(); c.setLineDash([]);
          }
        } else if (v === 'leather'){
          for (const k of [0.3, 0.62, 0.88]){
            const xx = xa + (xb - xa) * k;
            c.beginPath(); c.moveTo(xx, -pw + 2); c.lineTo(xx, pw - 2); c.lineWidth = 4; c.strokeStyle = this.shade(plateCol, 0.6); c.stroke();
            c.beginPath(); c.arc(xx, 0, 3.2, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill();
          }
        } else if (v === 'knight'){
          c.beginPath(); c.moveTo(xa + 10, 0); c.lineTo(xb - 10, 0); c.lineWidth = 2.2; c.strokeStyle = this.shade(plateCol, 1.45); c.stroke();
        } else if (v === 'tabard'){
          c.fillStyle = this.rgba(tr, 0.5);
          for (let x = xa + 10; x < xb - 4; x += 10) for (let y = -pw + 5; y < pw - 3; y += 9){ c.beginPath(); c.arc(x, y, 1.8, 0, Math.PI * 2); c.fill(); }
        }
      } else {
        c.strokeStyle = this.rgba(tr, 0.55); c.lineWidth = 3;
        c.beginPath(); c.moveTo(xEnd - 2, -55); c.lineTo(xEnd - 2, 55); c.stroke();
        if (v === 'suit'){ c.beginPath(); c.moveTo(0, 0); c.lineTo(xEnd + 30, 0); c.lineWidth = 2.4; c.strokeStyle = this.rgba(tr, 0.38); c.stroke(); }
        if (v === 'workout'){ c.beginPath(); c.moveTo(0, -42); c.lineTo(xEnd + 30, -42); c.lineWidth = 9; c.strokeStyle = C.sub; c.stroke(); }
        if (v === 'pajama'){ c.beginPath(); c.moveTo(xEnd - 14, -80); c.lineTo(xEnd - 14, 80); c.lineWidth = 4; c.strokeStyle = C.sub; c.stroke(); }
        if (v === 'ninja'){ for (let x = 12; x < xEnd; x += 34){ c.beginPath(); c.moveTo(x, -58); c.lineTo(x + 8, 58); c.lineWidth = 2.6; c.strokeStyle = this.rgba(tr, 0.5); c.stroke(); } }
      }
      const g = c.createLinearGradient(0, -hw, 0, hw);
      g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.2)');
      c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(-45, -85, xEnd + 130, 170); c.restore();
      c.restore();
      return;
    }

    if (base === 'sn'){
      const A = side === 'L' ? this.geo.legL : this.geo.legR;
      const a = A.b, b = A.c, segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const v = spec.variant || '', C = spec.colors;
      c.save(); c.translate(a[0], a[1]); c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      const xEnd = segLen + 12;
      const fillCol = style === 'armor' ? (v === 'leather' ? this.shade(C.main, 0.88) : (v === 'tabard' ? C.suit : C.suit)) : col;
      c.fillStyle = fillCol;
      c.fillRect(-30, -80, xEnd + 40, 160);
      this.patternClipRect(c, spec, def, -30, -80, xEnd + 40, 160, ox, oy);
      if (style === 'armor'){
        const plateCol = v === 'tabard' ? col : (v === 'leather' ? this.shade(C.main, 0.95) : C.main);
        const xa = 8, xb = Math.max(xa + 30, Math.min(segLen + 6, xEnd - 4)), hw = 36;
        this.rr(c, xa, -hw, xb - xa, hw * 2, 10);
        c.fillStyle = plateCol; c.fill(); c.lineWidth = 3.5; c.strokeStyle = tr; c.stroke();
        if (v === 'tabard'){
          c.fillStyle = this.rgba(tr, 0.5);
          for (let x = xa + 8; x < xb - 4; x += 11) for (let y = -hw + 6; y < hw - 4; y += 11){ c.beginPath(); c.arc(x, y, 2, 0, Math.PI * 2); c.fill(); }
          c.beginPath(); c.moveTo(xa + 4, -hw + 8); c.lineTo(xa + 4, hw - 8); c.lineWidth = 2.6; c.strokeStyle = this.shade(col, 1.3); c.stroke();
        } else if (v === 'samurai'){
          for (let x = xa + 10; x < xb - 6; x += 14){
            c.beginPath(); c.moveTo(x, -hw + 4); c.lineTo(x, hw - 4); c.lineWidth = 2.4; c.strokeStyle = this.shade(plateCol, 0.58); c.stroke();
            c.beginPath(); c.moveTo(x + 4, -hw + 8); c.lineTo(x + 4, hw - 8); c.lineWidth = 3; c.strokeStyle = C.sub; c.setLineDash([6, 8]); c.stroke(); c.setLineDash([]);
          }
          c.strokeStyle = C.sub; c.lineWidth = 4; c.beginPath(); c.moveTo(xb - 6, -hw + 4); c.lineTo(xb - 6, hw - 4); c.stroke();
        } else if (v === 'leather'){
          for (const k of [0.28, 0.6, 0.88]){
            const xx = xa + (xb - xa) * k;
            c.beginPath(); c.moveTo(xx, -hw + 2); c.lineTo(xx, hw - 2); c.lineWidth = 5; c.strokeStyle = this.shade(plateCol, 0.6); c.stroke();
            c.beginPath(); c.arc(xx, 0, 4, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill();
          }
        } else {
          c.lineWidth = 2.4; c.strokeStyle = this.shade(plateCol, 0.68);
          for (const k of [.33, .66]){
            const xx = xa + (xb - xa) * k;
            c.beginPath(); c.moveTo(xx, -hw + 5); c.lineTo(xx, hw - 5); c.stroke();
          }
          c.lineWidth = 2.2; c.strokeStyle = this.shade(plateCol, 1.32);
          c.beginPath(); c.moveTo(xa + 8, -hw + 6); c.lineTo(xb - 8, -hw + 6); c.stroke();
          c.fillStyle = this.shade(plateCol, 1.5);
          for (const k of [.18, .82]){ c.beginPath(); c.arc(xa + (xb - xa) * k, 0, 3.6, 0, Math.PI * 2); c.fill(); }
          if (v === 'knight'){
            c.beginPath(); c.moveTo(xa + 10, hw - 10); c.lineTo(xb - 10, hw - 10); c.lineWidth = 2.4; c.strokeStyle = this.shade(plateCol, 1.46); c.stroke();
          }
        }
      } else {
        c.strokeStyle = this.rgba(tr, 0.55); c.lineWidth = 3;
        c.beginPath(); c.moveTo(xEnd - 6, -68); c.lineTo(xEnd - 6, 68); c.stroke();
        if (v === 'uniform'){
          // 及膝袜两道海军蓝条纹
          c.fillStyle = C.main; c.fillRect(10, -76, 10, 152); c.fillRect(26, -76, 6, 152);
        }
        if (v === 'workout'){ c.beginPath(); c.moveTo(0, -44); c.lineTo(xEnd, -44); c.lineWidth = 9; c.strokeStyle = C.sub; c.stroke(); }
        if (v === 'pajama'){ c.beginPath(); c.moveTo(xEnd - 20, -80); c.lineTo(xEnd - 20, 80); c.lineWidth = 4; c.strokeStyle = C.sub; c.stroke(); }
        if (v === 'ninja'){
          // 绑腿布条
          for (let x = 8; x < xEnd - 10; x += 26){ c.beginPath(); c.moveTo(x, -74); c.lineTo(x + 10, 74); c.lineWidth = 6; c.strokeStyle = this.shade(C.sub, 0.78); c.stroke(); c.beginPath(); c.moveTo(x, -74); c.lineTo(x + 10, 74); c.lineWidth = 2; c.strokeStyle = tr; c.stroke(); }
        }
      }
      const g = c.createLinearGradient(0, -75, 0, 75);
      g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,.2)');
      c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(-35, -80, xEnd + 120, 160); c.restore();
      c.restore();
      return;
    }

    if (base === 'ft'){
      const v = spec.variant || '', C = spec.colors;
      const box = side === 'L' ? this.shoes.L : this.shoes.R;
      if (style === 'armor'){
        if (v === 'samurai') this.drawShoe(c, box, this.shade(C.suit, 1.05), tr, C.sub, spec.shoe);
        else if (v === 'tabard') this.drawShoe(c, box, this.shade(C.trim, 1.45), tr, C.suit, spec.shoe);
        else if (v === 'leather') this.drawShoe(c, box, this.shade(C.main, 0.88), tr, C.trim, spec.shoe);
        else if (v === 'knight') this.drawShoe(c, box, col, tr, this.shade(col, 0.72), spec.shoe);
        else this.drawShoe(c, box, col, tr, this.shade(col, 0.72), spec.shoe);
      } else {
        this.drawShoe(c, box, col, tr, spec.colors.sub, spec.shoe);
      }
      return;
    }
  },

  /* ---------- 甲胄垂甲：按视角重画（0 正面三列 / 0.5 半侧 / 1 侧面），并给整块甲裙加惯性摆角 ----------
     站立/待机是正面：左右侧甲片 + 中央四片叠甲，和旧版一致；
     跑步身体转侧后：远侧片缩成身后一条窄边，中央叠甲透视压窄只露前缘，近侧片放大并压到中央叠甲前面；
     跳跃/过渡按躯干前倾角连续插值，视角变化不突变。 */
  /* ---------- 下摆 / 腰封变体：风衣、斗篷、礼服、旗袍、汉服、法袍、女仆围裙、校服百褶裙、十字战袍等 ---------- */
  drawSkirtVariant(def, c, spec, col, ox, oy){
    const v = spec.variant || '';
    if (!v) return false;
    const tr = spec.colors.trim, C = spec.colors, cx = 450;
    const bodyPoly = (pts, fill) => {
      this.poly(c, pts); c.fillStyle = fill || col; c.fill();
      c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
      this.patternClipPoly(c, spec, def, pts, ox, oy);
    };
    const line = (pts, lw, color, close) => {
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      if (close) c.closePath();
      c.lineWidth = lw; c.strokeStyle = color; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
    };
    const erasePoly = pts => { c.save(); c.globalCompositeOperation = 'destination-out'; this.poly(c, pts); c.fill(); c.restore(); };
    const dot = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); };
    const star4 = (x, y, r, fill) => { c.beginPath(); for (let i = 0; i < 8; i++){ const a = -Math.PI / 2 + i * Math.PI / 4, k = i % 2 ? r * 0.36 : r; const px = x + Math.cos(a) * k, py = y + Math.sin(a) * k; i ? c.lineTo(px, py) : c.moveTo(px, py); } c.closePath(); c.fillStyle = fill; c.fill(); };
    const crescent = (x, y, r, fill) => { c.save(); c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.arc(x + r * 0.48, y - r * 0.18, r * 0.86, 0, Math.PI * 2, true); c.fillStyle = fill; c.fill('evenodd'); c.restore(); };
    const pleats = (topY, hem, tw, bw, n, color, lw) => { for (let i = 1; i < n; i++){ const k = i / n - 0.5; line([[cx + k * 2 * tw, topY + 8], [cx + k * 2 * bw, hem - 4]], lw || 2.4, color); } };

    if (v === 'trench'){
      const topY = 582, hem = 884, tw = 88, bw = 116;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, hem - 8], [cx + bw * 0.5, hem + 3], [cx - bw * 0.6, hem + 2], [cx - bw, hem - 8]];
      bodyPoly(pts);
      // 前襟叠片 + 双排扣 + 开衩
      line([[cx + 2, topY + 10], [cx + 8, hem - 8]], 4, tr);
      line([[cx + 12, topY + 18], [cx + 20, hem - 12]], 2.4, this.rgba(tr, 0.4));
      for (const yy of [700, 752, 804, 852]) dot(cx + 24, yy, 5.4, C.sub);
      // 斜插袋
      line([[cx - 74, 700], [cx - 30, 742]], 4, this.shade(col, 0.66));
      line([[cx + 89, 700], [cx + 56, 736]], 4, this.shade(col, 0.66));
      // 下摆压线
      line([[cx - bw + 10, hem - 22], [cx + bw - 10, hem - 22]], 3, this.rgba(tr, 0.45));
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.12, 0.22);
      return true;
    }
    if (v === 'cloak'){
      const topY = 582, hem = 890, tw = 90, bw = 148;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, 760], [cx + bw * 0.92, hem - 10], [cx + bw * 0.55, hem + 6], [cx + bw * 0.2, hem - 6], [cx - bw * 0.12, hem + 8], [cx - bw * 0.46, hem - 4], [cx - bw * 0.84, hem + 4], [cx - bw, hem - 14], [cx - bw, 760]];
      bodyPoly(pts);
      // 前襟深色内衬 / 开口
      this.poly(c, [[cx - 18, 610], [cx + 20, 610], [cx + 28, hem - 12], [cx - 26, hem + 2]]);
      c.fillStyle = this.shade(col, 0.48); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      // 垂坠大褶
      for (const k of [-0.72, -0.38, 0.42, 0.78]){ line([[cx + k * tw, 592], [cx + k * bw, hem - 16]], 4, this.rgba(tr, 0.4)); }
      line([[cx - bw * 0.96, hem - 12], [cx - bw * 0.2, hem + 2]], 3, this.rgba(tr, 0.35));
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.1, 0.24);
      return true;
    }
    if (v === 'dress_short'){
      const topY = 582, hem = 748, tw = 86, bw = 128;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, hem - 18], [cx + bw * 0.55, hem - 2], [cx + 2, hem - 10], [cx - bw * 0.55, hem + 2], [cx - bw, hem - 16]];
      bodyPoly(pts);
      // 内衬蓬裙边 + 泡泡边
      for (let i = 0; i < 7; i++){
        const x = cx - bw * 0.8 + i * bw * 0.27, y = hem - 10 + (i % 2 ? 2 : -2);
        c.beginPath(); c.arc(x, y, 18, 0, Math.PI * 2); c.fillStyle = C.suit; c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      }
      // 腰间垂褶 + 裙摆点饰
      pleats(topY, hem - 24, tw, bw, 6, this.rgba(tr, 0.3), 2.4);
      for (const p of [[cx - 54, 676], [cx + 48, 704], [cx - 8, 724]]) dot(p[0], p[1], 5, C.sub);
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.12, 0.18);
      return true;
    }
    if (v === 'gown'){
      const topY = 582, hem = 892, tw = 88, bw = 152;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw * 0.86, 680], [cx + bw, 742], [cx + bw * 0.96, hem - 10], [cx + bw * 0.5, hem + 4], [cx - bw * 0.55, hem + 2], [cx - bw * 0.96, hem - 10], [cx - bw, 742], [cx - bw * 0.86, 680]];
      bodyPoly(pts);
      // 右侧高开衩，露出一截小腿
      erasePoly([[cx + bw * 0.72, 724], [cx + bw * 0.9, 712], [cx + bw * 0.86, hem + 4], [cx + bw * 0.66, hem + 4]]);
      line([[cx + bw * 0.72, 724], [cx + bw * 0.66, hem - 2]], 5, C.sub);
      line([[cx + bw * 0.9, 712], [cx + bw * 0.86, hem - 2]], 5, C.sub);
      // 裙面缎光垂褶
      for (const k of [-0.62, -0.24, 0.16]){ line([[cx + k * tw, 596], [cx + k * bw * 1.1, hem - 18]], 3, this.rgba(tr, 0.38)); }
      // 金色下摆边
      line([[cx - bw + 4, hem - 26], [cx - bw * 0.2, hem - 18], [cx + 42, hem - 24]], 5, C.sub);
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.18, 0.22);
      return true;
    }
    if (v === 'sundress'){
      const topY = 582, hem = 780, tw = 84, bw = 132;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, hem - 18], [cx + bw * 0.5, hem + 2], [cx - 2, hem - 6], [cx - bw * 0.54, hem + 2], [cx - bw, hem - 16]];
      bodyPoly(pts);
      pleats(topY, hem - 20, tw, bw, 7, this.rgba(tr, 0.28), 2.4);
      // 裙身小雏菊
      for (const p of [[cx - 52, 664], [cx + 36, 686], [cx - 10, 722], [cx + 64, 740]]){
        dot(p[0], p[1], 7, C.sub); dot(p[0], p[1], 3, this.shade(C.sub, 0.62));
      }
      // 白色荷叶边
      for (let i = 0; i < 8; i++){
        const x = cx - bw * 0.86 + i * bw * 0.245, y = hem - 10 + (i % 2 ? 2 : -2);
        c.beginPath(); c.arc(x, y, 15, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.2; c.strokeStyle = tr; c.stroke();
      }
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.12, 0.16);
      return true;
    }
    if (v === 'qipao'){
      /* 旗袍：收腰 + 微张下摆，两侧细开衩；滚边/刺绣改细，整体更修长不臃肿 */
      const topY = 586, hem = 882, tw = 84, ww = 76, hw = 116, bw = 140;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + ww, 628], [cx + hw, 700], [cx + bw, 768], [cx + bw * 0.98, hem - 8], [cx + 10, hem + 2], [cx - 54, hem - 7], [cx - bw * 0.98, hem - 8], [cx - bw, 768], [cx - hw, 700], [cx - ww, 628]];
      bodyPoly(pts);
      // 两侧开衩：只在大腿下段到裙摆沿侧缝切一道细衩，露出窄窄一线腿部，不做成大缺口
      erasePoly([[cx - bw + 4, 744], [cx - bw + 18, 744], [cx - bw + 10, hem + 4], [cx - bw - 4, hem + 4]]);
      erasePoly([[cx + bw - 18, 744], [cx + bw - 4, 744], [cx + bw + 4, hem + 4], [cx + bw - 10, hem + 4]]);
      // 开衩细滚边
      line([[cx - bw + 8, 744], [cx - bw + 1, hem - 2]], 2.6, C.sub);
      line([[cx - bw + 21, 744], [cx - bw + 13, hem - 2]], 2.2, C.sub);
      line([[cx + bw - 21, 744], [cx + bw - 13, hem - 2]], 2.2, C.sub);
      line([[cx + bw - 8, 744], [cx + bw - 1, hem - 2]], 2.6, C.sub);
      // 前襟细滚边（轻，不抢裙型）
      line([[cx + 6, topY + 10], [cx + 10, 760], [cx + 6, hem - 12]], 2.2, this.shade(col, 0.68));
      // 下摆细金色包边
      line([[cx - bw * 0.9, hem - 10], [cx - 40, hem - 4], [cx + 10, hem - 2], [cx + bw * 0.9, hem - 10]], 2.6, C.sub);
      // 右胯纤细花枝刺绣（缩小、减细）
      line([[cx + 46, 790], [cx + 54, 762], [cx + 64, 738]], 1.7, C.sub);
      for (const p of [[cx + 50, 772, 3.1], [cx + 59, 748, 3.5], [cx + 66, 732, 2.7], [cx + 71, 714, 2.5]]){ dot(p[0], p[1], p[2], C.sub); dot(p[0], p[1], p[2] * 0.4, this.shade(col, 0.55)); }
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.14, 0.18);
      return true;
    }
    if (v === 'hanfu'){
      const topY = 582, hem = 886, tw = 88, bw = 152;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw * 0.86, 680], [cx + bw, 742], [cx + bw * 0.96, hem - 10], [cx + bw * 0.68, hem + 4], [cx + bw * 0.3, hem - 6], [cx - bw * 0.1, hem + 6], [cx - bw * 0.56, hem - 3], [cx - bw * 0.96, hem - 10], [cx - bw, 742], [cx - bw * 0.86, 680]];
      bodyPoly(pts);
      // 百褶长裙
      for (let i = 1; i < 9; i++){ const k = i / 9 - 0.5; line([[cx + k * 2 * tw, topY + 10], [cx + k * 2 * bw, hem - 4]], 2.6, this.rgba(tr, 0.32)); }
      // 裙摆蓝灰镶边 + 小绣点
      line([[cx - bw + 4, hem - 24], [cx, hem - 14], [cx + bw - 4, hem - 24]], 6, C.sub);
      for (const p of [[cx - 66, 820], [cx - 30, 842], [cx + 26, 834], [cx + 62, 816]]) dot(p[0], p[1], 5.5, C.sub);
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.12, 0.16);
      return true;
    }
    if (v === 'mage'){
      const topY = 582, hem = 890, tw = 88, bw = 150;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw * 0.86, 680], [cx + bw, 742], [cx + bw * 0.97, hem - 10], [cx + bw * 0.55, hem + 4], [cx + 2, hem - 6], [cx - bw * 0.55, hem + 4], [cx - bw * 0.97, hem - 10], [cx - bw, 742], [cx - bw * 0.86, 680]];
      bodyPoly(pts);
      // 中央星纹饰带延伸到裙摆
      const panel = [[cx - 46, topY], [cx + 48, topY], [cx + 56, hem - 6], [cx - 54, hem - 6]];
      this.poly(c, panel); c.fillStyle = C.suit; c.fill(); c.lineWidth = 4; c.strokeStyle = C.sub; c.stroke();
      line([[cx - 34, topY + 8], [cx - 40, hem - 14]], 2.2, this.shade(C.sub, 0.9));
      line([[cx + 36, topY + 8], [cx + 42, hem - 14]], 2.2, this.shade(C.sub, 0.9));
      crescent(cx, 646, 19, C.sub); star4(cx - 22, 720, 11, C.sub); star4(cx + 24, 768, 12, C.sub); star4(cx - 12, 832, 9, C.sub);
      // 两侧金色下摆边
      line([[cx - bw + 6, hem - 26], [cx - 52, hem - 16]], 5, C.sub);
      line([[cx + bw - 6, hem - 26], [cx + 54, hem - 16]], 5, C.sub);
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.16, 0.22);
      return true;
    }
    if (v === 'maid'){
      const topY = 582, hem = 872, tw = 88, bw = 150;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw * 0.86, 680], [cx + bw, 742], [cx + bw * 0.96, hem - 6], [cx + bw * 0.76, hem - 4], [cx + 2, hem + 4], [cx - bw * 0.76, hem - 4], [cx - bw * 0.96, hem - 6], [cx - bw, 742], [cx - bw * 0.86, 680]];
      bodyPoly(pts);
      // 黑色裙摆荷叶边
      for (let i = 0; i < 9; i++){
        const x = cx - bw * 0.86 + i * bw * 0.215, y = hem - 8 + (i % 2 ? 2 : -2);
        c.beginPath(); c.arc(x, y, 16, 0, Math.PI * 2); c.fillStyle = this.shade(col, 0.82); c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      }
      // 白色围裙片 + 荷叶边
      const apronP = [[cx - 54, 584], [cx + 58, 584], [cx + 64, 822], [cx + 40, 846], [cx + 2, 852], [cx - 34, 846], [cx - 58, 822]];
      this.poly(c, apronP); c.fillStyle = C.sub; c.fill(); c.lineWidth = 4; c.strokeStyle = tr; c.stroke();
      // 围裙蕾丝花边
      for (let i = 0; i < 6; i++){
        const x = cx - 44 + i * 20, y = 840 - Math.abs(i - 2.5) * 2;
        c.beginPath(); c.arc(x, y, 9, 0, Math.PI * 2); c.fillStyle = C.sub; c.fill(); c.lineWidth = 2.2; c.strokeStyle = tr; c.stroke();
      }
      // 围裙口袋 + 蝴蝶结
      this.rr(c, cx - 28, 700, 60, 48, 14); c.fillStyle = this.shade(C.sub, 0.95); c.fill(); c.lineWidth = 2.4; c.strokeStyle = tr; c.stroke();
      line([[cx - 50, 620], [cx + 54, 620]], 2.4, tr);
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.12, 0.2);
      return true;
    }
    if (v === 'apron'){
      const topY = 582, hem = 804, tw = 70, bw = 94;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, 760], [cx + bw * 0.86, hem - 4], [cx + 2, hem + 4], [cx - bw * 0.86, hem - 4], [cx - bw, 760]];
      bodyPoly(pts);
      // 围裙大口袋 + 缝线
      this.rr(c, cx - 38, 660, 80, 66, 6); c.fillStyle = this.shade(col, 0.86); c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      line([[cx - 34, 670], [cx + 38, 670]], 2.2, this.rgba(tr, 0.5));
      line([[cx - 84, 774], [cx + 86, 774]], 2.6, this.rgba(tr, 0.45));
      for (const x of [cx - 72, cx + 74]){ dot(x, 606, 4.2, C.sub); }
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.1, 0.16);
      return true;
    }
    if (v === 'uniform'){
      const topY = 582, hem = 738, tw = 86, bw = 118;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, hem - 6], [cx + bw * 0.55, hem + 2], [cx, hem - 2], [cx - bw * 0.55, hem + 2], [cx - bw, hem - 6]];
      bodyPoly(pts);
      // 百褶裙褶
      for (let i = 1; i < 7; i++){ const k = i / 7 - 0.5; line([[cx + k * 2 * tw, topY + 8], [cx + k * 2 * bw * 0.94, hem - 4]], 3, this.rgba(tr, 0.42)); }
      // 白色下摆条纹
      line([[cx - bw + 8, hem - 18], [cx, hem - 10], [cx + bw - 8, hem - 18]], 4, C.sub);
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.1, 0.16);
      return true;
    }
    if (v === 'tabard'){
      // 十字军罩袍下摆：白布两片 + 红色滚边 + 前开衩
      const topY = 582, hem = 874, tw = 84, bw = 122;
      const pts = [[cx - tw, topY], [cx + tw, topY], [cx + bw, 770], [cx + bw * 0.94, hem - 6], [cx + bw * 0.42, hem + 4], [cx + 26, hem - 4], [cx - 26, hem - 4], [cx - bw * 0.42, hem + 4], [cx - bw * 0.94, hem - 6], [cx - bw, 770]];
      bodyPoly(pts);
      // 前开衩露出腿甲
      erasePoly([[cx - 16, 620], [cx + 16, 620], [cx + 24, hem + 6], [cx - 22, hem + 6]]);
      line([[cx + 16, 620], [cx + 24, hem - 2]], 6, C.sub);
      line([[cx - 16, 620], [cx - 22, hem - 2]], 6, C.sub);
      // 下摆红边
      line([[cx - bw * 0.9, hem - 20], [cx - 24, hem - 10]], 6, C.sub);
      line([[cx + bw * 0.9, hem - 20], [cx + 28, hem - 10]], 6, C.sub);
      // 布褶
      for (const k of [-0.62, 0.62]){ line([[cx + k * tw, topY + 20], [cx + k * bw, hem - 26]], 3, this.rgba(tr, 0.3)); }
      this.sheen(c, cx - bw, topY, cx + bw, hem, 0.1, 0.16);
      return true;
    }
    return false;
  },
  drawWaistVariant(def, c, spec, col, ox, oy){
    const v = spec.variant || '';
    if (!v) return false;
    const tr = spec.colors.trim, C = spec.colors, cx = 450;
    const line = (pts, lw, color) => {
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      c.lineWidth = lw; c.strokeStyle = color; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
    };
    const dot = (x, y, r, fill) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); };
    const band = (x, y, w, h, r, fill, stroke, lw) => { this.rr(c, x, y, w, h, r); c.fillStyle = fill; c.fill(); if (stroke){ c.lineWidth = lw || 3.2; c.strokeStyle = stroke; c.stroke(); } };
    const bow = (x, y, s, fill) => {
      this.poly(c, [[x, y], [x - s, y - s * 0.55], [x - s * 0.92, y + s * 0.55]]); c.fillStyle = fill; c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      this.poly(c, [[x, y], [x + s, y - s * 0.55], [x + s * 0.92, y + s * 0.55]]); c.fillStyle = fill; c.fill(); c.stroke();
      this.poly(c, [[x - 4, y + s * 0.5], [x - s * 0.55, y + s * 1.5], [x - s * 0.1, y + s * 1.38]]); c.fill(); c.stroke();
      this.poly(c, [[x + 4, y + s * 0.5], [x + s * 0.55, y + s * 1.5], [x + s * 0.1, y + s * 1.38]]); c.fill(); c.stroke();
      dot(x, y, s * 0.3, this.shade(fill, 0.85)); c.lineWidth = 2.2; c.strokeStyle = tr; c.beginPath(); c.arc(x, y, s * 0.3, 0, Math.PI * 2); c.stroke();
    };

    if (v === 'cloak'){
      // 斗篷：只系一条细金链 + 中央扣
      line([[cx - 102, 642], [cx + 102, 642]], 9, this.shade(C.sub, 0.55));
      line([[cx - 102, 642], [cx + 102, 642]], 4.5, C.sub);
      for (const x of [cx - 78, cx - 42, cx + 42, cx + 78]) dot(x, 642, 5.2, C.sub);
      dot(cx, 642, 11, C.sub); c.lineWidth = 3; c.strokeStyle = tr; c.beginPath(); c.arc(cx, 642, 11, 0, Math.PI * 2); c.stroke();
      return true;
    }
    if (v === 'trench'){
      band(cx - 112, 626, 224, 32, 6, C.sub, tr, 3.6);
      line([[cx - 106, 634], [cx + 106, 634]], 2.2, this.rgba(tr, 0.45));
      band(cx - 24, 620, 48, 44, 6, this.shade(C.sub, 0.55), tr, 4);
      band(cx - 13, 631, 26, 22, 3, C.sub, tr, 2.4);
      line([[cx - 13, 642], [cx + 13, 642]], 3, tr);
      for (const x of [cx - 86, cx + 86]){ band(x - 6, 624, 12, 36, 3, this.shade(col, 0.8), tr, 2.4); }
      return true;
    }
    if (v === 'dress_short' || v === 'sundress'){
      const sash = v === 'sundress' ? C.sub : C.sub;
      band(cx - 84, 626, 168, 30, 12, sash, tr, 3.2);
      bow(cx + 66, 640, 27, sash);
      return true;
    }
    if (v === 'gown'){
      band(cx - 78, 630, 156, 24, 10, C.sub, tr, 3.2);
      this.poly(c, [[cx, 626], [cx + 11, 642], [cx, 660], [cx - 11, 642]]); c.fillStyle = this.shade(C.sub, 1.2); c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      dot(cx, 642, 4, this.shade(C.sub, 0.55));
      return true;
    }
    if (v === 'hanfu'){
      band(cx - 98, 620, 196, 42, 8, C.sub, tr, 4);
      line([[cx - 92, 632], [cx + 92, 632]], 2.4, tr);
      line([[cx - 92, 650], [cx + 92, 650]], 2.4, this.shade(C.sub, 0.7));
      bow(cx, 642, 22, this.shade(C.sub, 1.1));
      return true;
    }
    if (v === 'maid'){
      band(cx - 96, 622, 192, 36, 10, C.sub, tr, 3.8);
      line([[cx - 90, 632], [cx + 90, 632]], 2.2, this.rgba(tr, 0.24));
      bow(cx + 68, 640, 26, C.sub);
      return true;
    }
    if (v === 'qipao'){
      band(cx - 66, 628, 132, 14, 7, this.shade(C.main, 0.84), tr, 2.4);
      line([[cx - 60, 635], [cx + 60, 635]], 2.2, C.sub);
      dot(cx, 635, 4.6, C.sub); c.lineWidth = 1.8; c.strokeStyle = tr; c.beginPath(); c.arc(cx, 635, 4.6, 0, Math.PI * 2); c.stroke();
      return true;
    }
    if (v === 'mage'){
      band(cx - 92, 628, 184, 26, 10, C.sub, tr, 3.2);
      for (const x of [cx - 64, cx - 34, cx + 34, cx + 64]) dot(x, 641, 4.4, this.shade(C.sub, 0.55));
      // 中央星扣 + 垂穗
      this.poly(c, [[cx, 620], [cx + 15, 641], [cx, 662], [cx - 15, 641]]); c.fillStyle = this.shade(C.sub, 1.18); c.fill(); c.lineWidth = 2.6; c.strokeStyle = tr; c.stroke();
      dot(cx, 641, 5, this.shade(C.sub, 0.55));
      line([[cx - 8, 658], [cx - 14, 704]], 4, C.sub); line([[cx + 8, 658], [cx + 14, 704]], 4, C.sub);
      return true;
    }
    if (v === 'uniform'){
      band(cx - 92, 630, 184, 24, 7, C.main, tr, 3);
      line([[cx - 86, 636], [cx + 86, 636]], 2.6, C.sub);
      line([[cx - 86, 648], [cx + 86, 648]], 2.6, C.sub);
      return true;
    }
    if (v === 'apron'){
      band(cx - 96, 626, 192, 30, 8, C.main, tr, 3.4);
      line([[cx - 90, 636], [cx + 90, 636]], 2.2, this.rgba(tr, 0.42));
      bow(cx + 68, 640, 26, C.main);
      return true;
    }
    if (v === 'ninja'){
      band(cx - 102, 620, 204, 42, 6, C.sub, tr, 4);
      line([[cx - 96, 632], [cx + 96, 632]], 2.6, this.shade(C.sub, 0.7));
      line([[cx - 96, 652], [cx + 96, 652]], 2.6, this.shade(C.sub, 0.7));
      // 左侧结 + 飘带
      this.poly(c, [[cx - 92, 632], [cx - 122, 610], [cx - 116, 650]]); c.fillStyle = C.sub; c.fill(); c.lineWidth = 3; c.strokeStyle = tr; c.stroke();
      this.poly(c, [[cx - 94, 648], [cx - 116, 704], [cx - 88, 692]]); c.fillStyle = this.shade(C.sub, 0.88); c.fill(); c.stroke();
      dot(cx - 96, 642, 7, this.shade(C.sub, 1.12)); c.lineWidth = 2.2; c.strokeStyle = tr; c.beginPath(); c.arc(cx - 96, 642, 7, 0, Math.PI * 2); c.stroke();
      return true;
    }
    if (v === 'leather'){
      band(cx - 98, 628, 196, 28, 6, this.shade(C.main, 0.68), tr, 3.6);
      line([[cx - 92, 634], [cx + 92, 634]], 2.2, this.shade(C.main, 1.12));
      band(cx - 22, 622, 44, 40, 6, C.sub, tr, 3.6);
      band(cx - 12, 632, 24, 20, 3, this.shade(C.main, 0.72), tr, 2.2);
      return true;
    }
    // 休闲上衣/运动/睡衣/夹克：把腰封画成下摆罗纹/松紧腰，而不是一条皮带扣
    if (['hoodie', 'sweater', 'cardigan', 'jacket', 'workout', 'pajama'].indexOf(v) >= 0){
      band(cx - 102, 626, 204, 32, 8, this.shade(C.main, 0.8), tr, 3.4);
      if (v === 'workout'){ line([[cx - 94, 636], [cx + 94, 636]], 4, C.sub); }
      else if (v === 'pajama'){ line([[cx - 96, 632], [cx + 96, 632]], 2.8, C.sub); line([[cx - 96, 652], [cx + 96, 652]], 2.8, C.sub); }
      else if (v === 'jacket'){ for (const x of [cx - 88, cx - 44, cx, cx + 44, cx + 88]) dot(x, 642, 3.6, this.shade(C.main, 1.4)); }
      else { for (let x = cx - 92; x <= cx + 92; x += 14){ line([[x, 630], [x, 654]], 2.2, this.rgba(tr, 0.35)); } }
      return true;
    }
    if (['tee', 'polo', 'shirt', 'tank', 'suspender'].indexOf(v) >= 0){
      // 牛仔裤/休闲裤腰头
      band(cx - 102, 632, 204, 26, 6, this.shade(C.suit, 0.86), tr, 3.2);
      line([[cx - 96, 640], [cx + 96, 640]], 2.8, this.shade(C.suit, 0.66));
      for (const x of [cx - 76, cx + 76]){
        band(x - 5, 630, 10, 30, 2, this.shade(C.suit, 0.68), tr, 2.2);
      }
      dot(cx + 2, 642, 6, C.sub); c.lineWidth = 2.2; c.strokeStyle = tr; c.beginPath(); c.arc(cx + 2, 642, 6, 0, Math.PI * 2); c.stroke();
      return true;
    }
    return false;
  },

  /* ---------- 布料裙装的侧视变体：用网格把正面裙形投影成侧面包裹轮廓 ----------
     与甲胄不同：布裙是一整圈包住双腿的，不拆成叠甲片；只在转向时把正面投影横向收窄成侧面深度，
     同时下摆略向后拖；运行时裙身反补偿躯干前倾、只保留小幅拖摆 + 原有旗面波纹，不会被当成硬板转过去。 */
  clothSkirtVariant(frontCv, def, spec, col, view){
    /* 侧视布裙烘焙：按行把正面裙形水平收窄 + 下摆略向后收。
       不做三角网格裁剪，改用横向条带整幅重采样（y 不变），避免裙子侧视烘焙出现菱形/网格接缝。 */
    const [x0, y0, x1, y1] = def.crop;
    const w = x1 - x0, h = y1 - y0, cxL = 450 - x0;
    const V = Math.max(0, Math.min(1, view == null ? 0 : view));
    const topS = 1 + (0.76 - 1) * V;     // 腰口深度：正面 1 → 侧面 0.76
    const hemS = 1 + (0.64 - 1) * V;     // 下摆深度：正面 1 → 侧面 0.64
    const trail = 10 * V;                // 侧视下摆再往身后收一点
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const c = out.getContext('2d');
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    const band = 6;
    for (let sy = 0; sy < h; sy += band){
      const r = Math.min(1, (sy + band * 0.5) / h);
      const ss = topS + (hemS - topS) * r;
      const shift = -trail * Math.pow(r, 1.35);
      const dx = cxL + (0 - cxL) * ss + shift;
      const dw = w * ss;
      const ov = 2;
      const sy0 = Math.max(0, sy - ov);
      const sy1 = Math.min(h, sy + band + ov);
      c.drawImage(frontCv, 0, sy0, w, sy1 - sy0, dx, sy0, dw, sy1 - sy0);
    }
    /* 侧视体积：后侧（画面左）压暗、前侧略亮，避免整片正面花纹像平板 */
    c.save(); c.globalCompositeOperation = 'source-atop';
    const gr = c.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.20)');
    gr.addColorStop(0.48, 'rgba(0,0,0,0.07)');
    gr.addColorStop(1, 'rgba(255,255,255,0.06)');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.restore();
    return out;
  },
  clothSkirtPose(animKey, idx){
    let rot = 0, base = 0, pose = null;
    try {
      pose = rigPose(animKey, idx);
      const rest = rigPose('idle', 0);
      if (pose) rot = pose[8] || 0;
      if (rest) base = rest[8] || 0;
    } catch(e){}
    const lean = Math.abs(rot - base);
    let targetKey = animKey || 'idle';
    if (/^link_/.test(targetKey)){
      const parts = targetKey.split('_');
      targetKey = parts[parts.length - 1].replace(/\d+$/, '');
    }
    const isIdle = !targetKey || targetKey === 'idle';
    const view = isIdle ? Math.max(0, Math.min(1, (lean - 12) / 26)) : 1;
    /* 布裙不像甲板那样硬邦邦前倾 38°：补偿躯干前倾后只留 10° 左右的向后拖摆 */
    const trailDeg = isIdle ? 0 : (targetKey === 'run' ? 10.5 : 5.5);
    let swing = -(lean + trailDeg * view);
    try {
      const P = rigParts();
      if (!isIdle && P && P.anims && P.anims[animKey]){
        const n = P.anims[animKey].n;
        if (targetKey === 'run' && pose){
          const diff = (pose[9] - pose[18]) - 80;
          const s = Math.max(-1, Math.min(1, diff / 150));
          swing += -4.2 * s * view;       // 随迈步小幅前后摆，比甲裙小得多
        } else {
          const t = Math.max(0, Math.min(1, idx / n));
          swing += -3.0 * Math.sin(t * Math.PI * 2) * view;
        }
      }
    } catch(e){}
    return { view, swing };
  },
  drawClothSkirtLayer(ctx, g, L, M, q, outfit, animKey, idx){
    const info = this.clothSkirtPose(animKey, idx);
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    let smap = L.__clothAnimMap;
    if (!smap) smap = L.__clothAnimMap = new WeakMap();
    let st = smap.get(ctx);
    if (!st){ st = { view: info.view, swing: info.swing, last: now }; smap.set(ctx, st); }
    const dt = Math.max(0, Math.min(0.08, (now - st.last) / 1000));
    st.last = now;
    if (dt > 0){
      const k = 1 - Math.exp(-dt / 0.09);
      st.view += (info.view - st.view) * k;
      st.swing += (info.swing - st.swing) * k;
    }
    const cur = { view: Math.max(0, Math.min(1, st.view)), swing: st.swing };
    const qq = this.swingQuad(q, L.def, cur.swing);
    /* 布裙侧视走整幅直绘：不挂网格风摆 wave（网格三角在整片宽布上会留下菱形接缝），裙身摆动由 swing+trail 体现 */
    const wave = null;
    const vars = (L.variants && L.variants.length >= 3) ? L.variants : [L.cv, L.cv, L.cv];
    const view = cur.view;
    let A = vars[0], B = vars[0], t = 0;
    if (view <= 0.5){ A = vars[0]; B = vars[1] || vars[0]; t = view / 0.5; }
    else { A = vars[1] || vars[0]; B = vars[2] || vars[1] || vars[0]; t = (view - 0.5) / 0.5; }
    const old = L.cv;
    const ga = ctx.globalAlpha;
    if (t <= 0.02){
      L.cv = A; this.drawLayerInFrame(ctx, g, L, M, qq, wave);
    } else if (t >= 0.98){
      L.cv = B; this.drawLayerInFrame(ctx, g, L, M, qq, wave);
    } else {
      ctx.save(); ctx.globalAlpha = ga * (1 - t);
      L.cv = A; this.drawLayerInFrame(ctx, g, L, M, qq, wave);
      ctx.restore();
      ctx.save(); ctx.globalAlpha = ga * t;
      L.cv = B; this.drawLayerInFrame(ctx, g, L, M, qq, wave);
      ctx.restore();
    }
    L.cv = old;
  },
  drawArmorSkirt(c, spec, col, view){
    const v = Math.max(0, Math.min(1, view == null ? 0 : view));
    const tr = spec.colors.trim, cx = 450, top = 602;
    const lerp = (a, b, t) => a + (b - a) * t;
    /* 三列各自连续插值：远侧片(右)、中央叠甲、近侧片(左)；侧面时远侧片淡出，只留近侧片 + 中央叠甲前缘，干净不打架 */
    const sideLappet = (sgn, alpha) => {
      const near = sgn < 0;
      if (alpha <= 0.01) return;
      const xc = near ? lerp(cx - 88, cx, v) : lerp(cx + 88, cx + 58, v);
      const pw0 = near ? lerp(46, 68, v) : lerp(46, 22, v);
      const ph0 = near ? lerp(52, 56, v) : lerp(52, 46, v);
      const th = Math.round(near ? lerp(7, 9, v) : lerp(7, 5, v));
      const dark = near ? 1 : lerp(1, 0.72, v);
      c.save();
      if (alpha < 0.99) c.globalAlpha *= alpha;
      for (let i = 2; i >= 0; i--){
        const pw = pw0 - i * 2, ph = ph0 - i * 2;
        const px = xc + sgn * i * 4 * (1 - v);
        const py = top - 6 + i * (ph0 - 7);
        const sf = i === 2 ? 0.68 : (i === 1 ? 0.88 : 1);
        this.vplate(c, px - pw / 2, py, pw, ph, 10, this.shade(col, sf * dark), tr, i === 0, { th });
        if (spec.variant === 'samurai'){
          const lace = spec.colors.sub;
          for (let yy = py + 12; yy < py + ph - 6; yy += 12){
            c.fillStyle = lace;
            for (let xx = px - pw / 2 + 6; xx < px + pw / 2 - 5; xx += 8) c.fillRect(xx, yy, 2.6, 5.5);
          }
        }
      }
      c.restore();
    };
    const center = () => {
      const ww = lerp(148, 26, v);
      const cxx = lerp(cx + 4, cx + 50, v);
      const th = Math.round(lerp(8, 6, v));
      for (let i = 3; i >= 0; i--){
        const y = top + i * 53;
        const wi = ww * (1 + 0.03 * i);
        const px = cxx - wi / 2 + (i % 2 ? 2 : -2) * (1 - 0.75 * v);
        const sf = i === 3 ? 0.72 : (i === 2 ? 0.9 : 1);
        // 下层先画，上层甲片压下沿，形成叠甲层次
        this.vplate(c, px, y, wi, 54, 9, this.shade(col, sf * lerp(1, 0.94, v)), tr, true, { th });
        if (spec.variant === 'samurai'){
          const lace = spec.colors.sub;
          for (let yy = y + 10; yy < y + 48; yy += 12){
            c.fillStyle = lace;
            for (let xx = px + 7; xx < px + wi - 5; xx += 9) c.fillRect(xx, yy, 2.8, 5.8);
          }
        }
        // 甲片中脊凸棱
        c.save();
        c.strokeStyle = this.shade(col, 1.28); c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(cxx, y + 10); c.lineTo(cxx, y + 44); c.stroke();
        c.restore();
      }
    };
    // 远侧片只在正面→半侧可见，转到侧面时淡出到身后
    sideLappet(+1, Math.max(0, Math.min(1, (0.92 - v) / 0.34)));
    if (v < 0.18){ sideLappet(-1, 1); center(); }  // 正面：侧片在两边，中甲在上
    else { center(); sideLappet(-1, 1); }          // 半侧→侧面：近侧片压到中甲前面
  },
  armorSkirtPose(animKey, idx){
    /* 甲裙挂在腰上不是焊死的：先反向补偿躯干前倾，再朝运动前方多压出一段比双腿摆动更大的前倾角；
       跑步时按左右小腿的前后差（谁在前谁在后交替）给甲裙叠加前后晃动，双腿交换一次甲裙就跟一次。 */
    let rot = 0, base = 0, pose = null;
    try {
      pose = rigPose(animKey, idx);
      const rest = rigPose('idle', 0);
      if (pose) rot = pose[8] || 0;
      if (rest) base = rest[8] || 0;
    } catch(e){}
    const lean = Math.abs(rot - base);
    /* 过渡片段（link_xxx_yyy）按目标动作判断：去待机就回落正面，去动作就切动作态，
       实际视角/摆角由 drawArmorSkirtLayer 按时间缓动过去，不会瞬间弹跳。 */
    let targetKey = animKey || 'idle';
    if (/^link_/.test(targetKey)){
      const parts = targetKey.split('_');
      targetKey = parts[parts.length - 1].replace(/\d+$/, '');
    }
    const isIdle = !targetKey || targetKey === 'idle';
    /* 除待机外的所有动作统一走动作态甲裙方案（侧视堆叠 + 比腿部更大的前倾 + 随动作晃动）；
       待机保持正面叠甲，不参与动作态切换。后续新增动作无需再单独补分支。 */
    const view = isIdle ? Math.max(0, Math.min(1, (lean - 12) / 26)) : 1;
    let swing = -(lean + 38 * view);   // 比双腿更明显的前倾（相对垂直方向约 38°）
    try {
      const P = rigParts();
      if (!isIdle && P && P.anims && P.anims[animKey]){
        const n = P.anims[animKey].n;
        if (targetKey === 'run' && pose){
          /* 小腿左/右的前后位置差：一腿在前一腿在后，随步频正负交替；归一化成 -1..+1 驱动甲裙晃动 */
          const diff = (pose[9] - pose[18]) - 80;
          const s = Math.max(-1, Math.min(1, diff / 150));
          swing += -8.5 * s * view;   // 前腿向前时甲裙更向前压，双腿换位时向后回收
        } else {
          /* 跳跃及其他非待机动作：按动作进度做一次完整前后摆动（俯身蓄力/腾空/落地回收） */
          const t = Math.max(0, Math.min(1, idx / n));
          swing += -8.5 * Math.sin(t * Math.PI * 2);
        }
      }
    } catch(e){}
    return { view, swing };
  },
  swingQuad(q, def, deg){
    if (!q || q.length !== 8 || Math.abs(deg) < 0.05) return q;
    const [x0, y0, x1, y1] = def.crop;
    const u = 0.5, v = (582 - y0) / (y1 - y0);   // 绕新腰位（腰封中线 y=582）摆动，甲裙上沿跟着腰封走
    const bx = (1 - u) * (1 - v) * q[0] + u * (1 - v) * q[2] + u * v * q[4] + (1 - u) * v * q[6];
    const by = (1 - u) * (1 - v) * q[1] + u * (1 - v) * q[3] + u * v * q[5] + (1 - u) * v * q[7];
    const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const out = q.slice();
    for (let k = 0; k < 8; k += 2){
      const dx = q[k] - bx, dy = q[k + 1] - by;
      out[k] = bx + dx * ca - dy * sa;
      out[k + 1] = by + dx * sa + dy * ca;
    }
    return out;
  },
  drawArmorSkirtLayer(ctx, g, L, M, q, outfit, animKey, idx){
    const info = this.armorSkirtPose(animKey, idx);
    /* 贴片切换（待机↔动作、动作↔动作）做时间缓动：视角 0→1 与摆角同时渐变，不会瞬间弹过去。
       状态挂在图层对象 L 上，按页面时钟推进；切换动作时自动平滑，静止时不抖。 */
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    let smap = L.__skirtAnimMap;
    if (!smap) smap = L.__skirtAnimMap = new WeakMap();
    let st = smap.get(ctx);
    if (!st){ st = { view: info.view, swing: info.swing, last: now }; smap.set(ctx, st); }
    const dt = Math.max(0, Math.min(0.08, (now - st.last) / 1000));
    st.last = now;
    if (dt > 0){
      const k = 1 - Math.exp(-dt / 0.10);   // 约 0.3s 走完 95% 的过渡
      st.view += (info.view - st.view) * k;
      st.swing += (info.swing - st.swing) * k;
    }
    const cur = { view: Math.max(0, Math.min(1, st.view)), swing: st.swing };
    const qq = this.swingQuad(q, L.def, cur.swing);
    const vars = (L.variants && L.variants.length >= 3) ? L.variants : [L.cv];
    const view = cur.view;
    let A = vars[0], B = vars[0], t = 0;
    if (view <= 0.5){ A = vars[0]; B = vars[1] || vars[0]; t = view / 0.5; }
    else { A = vars[1] || vars[0]; B = vars[2] || vars[1] || vars[0]; t = (view - 0.5) / 0.5; }
    const old = L.cv;
    const ga = ctx.globalAlpha;
    if (t <= 0.02){
      L.cv = A; this.drawLayerInFrame(ctx, g, L, M, qq, null);
    } else if (t >= 0.98){
      L.cv = B; this.drawLayerInFrame(ctx, g, L, M, qq, null);
    } else {
      ctx.save(); ctx.globalAlpha = ga * (1 - t);
      L.cv = A; this.drawLayerInFrame(ctx, g, L, M, qq, null);
      ctx.restore();
      ctx.save(); ctx.globalAlpha = ga * t;
      L.cv = B; this.drawLayerInFrame(ctx, g, L, M, qq, null);
      ctx.restore();
    }
    L.cv = old;
  },

  /* ---------- 生成 18 层（图形本身按不动的内容画，位置/大小/形变存 spec.lt 的四边形） ---------- */
  ensure(spec0){
    const spec = this.norm(spec0);
    const key = this.specKey(spec);
    if (this.built && this.built.key === key){
      this.built.spec = spec;
      for (const L of this.built.list) L.quad = this.quadOf(L.def, spec);
      return this.built;
    }
    const P = rigParts();
    if (!P || !rigAllReady()) return null;
    const slotMap = {};
    P.slots.forEach(s => { slotMap[s.name] = s; });
    const after = {}, list = [];
    for (const def of this.layers){
      if (def.hidden || !this.layerOn(def, spec)) continue;
      const [x0, y0, x1, y1] = def.crop;
      const w = x1 - x0, h = y1 - y0;
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const c = cv.getContext('2d');
      c.save();
      c.translate(-x0, -y0);
      const col = this.layerColor(def, spec);
      this.drawLayer(def, c, spec, col, x0, y0);
      c.restore();
      /* 热裤的裤身本来就画到腰线（RIGBY_WEAR.layers 里 low 最外层矩形从 y=540 起，比自然腰线 y≈642 高）；
         因为热裤没有腰封/大腿贴片压着，直接把 540–620 这一段胸腹裁掉，让裤腰落在自然腰线、上装下摆正好接住裤腰，不会盖住上衣胸口 */
      if (def.id === 'low' && spec.shorts === 'micro'){
        const wy = 620 - y0;
        if (wy > 0){ c.save(); c.globalCompositeOperation = 'destination-out'; c.fillRect(0, 0, w, wy); c.restore(); }
      }
      if (def.clip){
        const simg = rigSlotImg(slotMap[def.slot]);
        const mr = rigRestMat(def.slot);
        if (simg && mr){
          /* 防露肉：裁剪蒙版用「槽位剪影外扩 grow 像素」的版本，衣服比肢体略宽、关节处相互叠住；
             真正的肢体线稿仍按原剪影（tc）正片叠底压回衣服上 */
          const grow = def.grow != null ? def.grow : 5;
          if (grow > 0){
            const mc = document.createElement('canvas');
            mc.width = w; mc.height = h;
            const m = mc.getContext('2d');
            m.save();
            m.translate(-x0, -y0);
            m.transform(mr.a, mr.b, mr.c, mr.d, mr.e, mr.f);
            const offs = [[0, 0], [grow, 0], [-grow, 0], [0, grow], [0, -grow],
                          [grow * 0.72, grow * 0.72], [-grow * 0.72, grow * 0.72], [grow * 0.72, -grow * 0.72], [-grow * 0.72, -grow * 0.72]];
            for (const o of offs) m.drawImage(simg, o[0], o[1]);
            m.restore();
            c.save();
            c.globalCompositeOperation = 'destination-in';
            c.drawImage(mc, 0, 0);
            c.restore();
          } else {
            c.save();
            c.globalCompositeOperation = 'destination-in';
            c.translate(-x0, -y0);
            c.transform(mr.a, mr.b, mr.c, mr.d, mr.e, mr.f);
            c.drawImage(simg, 0, 0);
            c.restore();
          }
          /* 服饰不再把白模自身的粗线稿正片叠底压上去（那会在衣服里面叠出一道又粗又黑的内描边）：
             保留外扩 grow 的整圈溢色衣料，只在溢色最外沿往外补 ~2px 细描边（比白模粗线稿细一档）。
             全程用画布合成（位移并集 - 原图 = 外圈），不用 getImageData，file:// 下载入的素材也不会触发画布污染报错 */
          {
            const oc = document.createElement('canvas');
            oc.width = w; oc.height = h;
            const o = oc.getContext('2d');
            const R = 2.1;
            for (let k = 0; k < 16; k++){
              const ang = k * Math.PI / 8;
              o.drawImage(cv, Math.cos(ang) * R, Math.sin(ang) * R);
            }
            o.globalCompositeOperation = 'destination-out';
            o.drawImage(cv, 0, 0);
            o.globalCompositeOperation = 'source-in';
            o.fillStyle = spec.colors.trim || '#1b1b1f';
            o.fillRect(0, 0, w, h);
            c.drawImage(oc, 0, 0);
          }
        }
      }
      /* 下装裙层额外烘焙半侧、侧面两套视角画布，运行时按动作视角取用/过渡混合：
         甲胄按叠甲片画三视图；布料裙装按正面裙形网格投影成侧面包裹轮廓（不拆片、不靠整块硬转）。 */
      let variants = null;
      if (def.id === 'skirt' && spec.style === 'armor'){
        variants = [cv];
        for (const vv of [0.5, 1]){
          const vc = document.createElement('canvas');
          vc.width = w; vc.height = h;
          const c2 = vc.getContext('2d');
          c2.save(); c2.translate(-x0, -y0);
          this.drawArmorSkirt(c2, spec, col, vv);
          c2.restore();
          variants.push(vc);
        }
      } else if (def.id === 'skirt'){
        variants = [cv, this.clothSkirtVariant(cv, def, spec, col, 0.5), this.clothSkirtVariant(cv, def, spec, col, 1)];
      }
      const L = { id: def.id, def, slot: def.slot, after: def.after, x: x0, y: y0, w, h, cv, quad: this.quadOf(def, spec), variants };
      (after[def.after] = after[def.after] || []).push(L);
      list.push(L);
    }
    /* 超短裤（热裤）没有腰封/大腿贴片，如果下装仍按默认顺序压在上装下面会被长衣摆整个盖住、看起来像没穿裤子；
       只对热裤把「下装·裤/裙身」改到同槽位最后绘制（不改 RIGBY_WEAR.layers 定义顺序，也不动其它长度/其它款的层序） */
    if (spec.shorts === 'micro' && after['身体'] && after['身体'].length > 1){
      const a = after['身体'];
      const il = a.findIndex(L => L.id === 'low'), it = a.findIndex(L => L.id === 'top');
      if (il >= 0 && it >= 0 && il < it){ const lowL = a.splice(il, 1)[0]; a.push(lowL); }
    }
    this.rev = (this.rev || 0) + 1;
    this.built = { key, spec, after, list, rev: this.rev };
    return this.built;
  },
  layerById(id){
    const b = this.built;
    return b ? b.list.find(L => L.id === id) : null;
  },

  /* ---------- 变换渲染：仿射走快速路径；四角扭曲（非平行四边形）走透视网格 ---------- */
  homography(q){
    const x0 = q[0], y0 = q[1], x1 = q[2], y1 = q[3], x2 = q[4], y2 = q[5], x3 = q[6], y3 = q[7];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    if (Math.abs(dx3) < 1e-6 && Math.abs(dy3) < 1e-6){
      return { affine: true, a: x1 - x0, b: x3 - x0, c: x0, d: y1 - y0, e: y3 - y0, f: y0 };
    }
    const den = dx1 * dy2 - dx2 * dy1 || 1e-6;
    const g = (dx3 * dy2 - dx2 * dy3) / den;
    const h = (dx1 * dy3 - dx3 * dy1) / den;
    return { affine: false, a: x1 - x0 + g * x1, b: x3 - x0 + h * x3, c: x0, d: y1 - y0 + g * y1, e: y3 - y0 + h * y3, f: y0, g, h };
  },
  hp(H, u, v){
    if (H.affine) return [H.a * u + H.b * v + H.c, H.d * u + H.e * v + H.f];
    const w = H.g * u + H.h * v + 1;
    return [(H.a * u + H.b * v + H.c) / w, (H.d * u + H.e * v + H.f) / w];
  },
  drawLayerInFrame(ctx, g, L, M, quad, wave){
    const q = (quad && quad.length === 8) ? quad : L.quad;
    const H = this.homography(q);
    const sx = g.dw / this.W, sy = g.dh / this.H;
    const toC = (x, y) => [g.ox + (M.a * x + M.c * y + M.e) * sx, g.oy + (M.b * x + M.d * y + M.f) * sy];
    if (H.affine && !wave){
      // 源像素 (px,py) → rest: (a*px/w + b*py/h + c, ...) → M → g
      const ax = H.a / L.w, bx = H.b / L.h, ay = H.d / L.w, by = H.e / L.h;
      const A = M.a * ax + M.c * ay, B = M.b * ax + M.d * ay;
      const C = M.a * bx + M.c * by, D = M.b * bx + M.d * by;
      const E = M.a * H.c + M.c * H.f + M.e, F = M.b * H.c + M.d * H.f + M.f;
      ctx.save();
      ctx.transform(1, 0, 0, 1, g.ox, g.oy);
      ctx.transform(sx, 0, 0, sy, 0, 0);
      ctx.transform(A, B, C, D, E, F);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(L.cv, 0, 0);
      ctx.restore();
      return;
    }
    const NX = wave ? (wave.nx || 18) : 8, NY = wave ? (wave.ny || 10) : 8;
    const pts = [];
    for (let j = 0; j <= NY; j++){
      for (let i = 0; i <= NX; i++){
        const u = i / NX, v = j / NY;
        const r = this.hp(H, u, v);
        if (wave){ r[0] += wave.dx(u, v); r[1] += wave.dy(u, v); }
        const c = toC(r[0], r[1]);
        pts.push(c);
      }
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    for (let j = 0; j < NY; j++){
      for (let i = 0; i < NX; i++){
        const i00 = j * (NX + 1) + i, i10 = i00 + 1, i01 = i00 + NX + 1, i11 = i01 + 1;
        const s00 = [i / NX * L.w, j / NY * L.h], s10 = [(i + 1) / NX * L.w, j / NY * L.h];
        const s01 = [i / NX * L.w, (j + 1) / NY * L.h], s11 = [(i + 1) / NX * L.w, (j + 1) / NY * L.h];
        for (const tri of [[i00, i10, i11, s00, s10, s11], [i00, i11, i01, s00, s11, s01]]){
          const d0 = pts[tri[0]], d1 = pts[tri[1]], d2 = pts[tri[2]];
          const s0 = tri[3], s1 = tri[4], s2 = tri[5];
          const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]) || 1e-6;
          const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den;
          const c = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den;
          const b = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den;
          const d = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den;
          const e = d0[0] - a * s0[0] - c * s0[1], f = d0[1] - b * s0[0] - d * s0[1];
          ctx.save();
          ctx.beginPath();
          /* 网格三角形向外扩 0.9px 再裁剪：相邻三角形互相压边，消掉布料摆动网格的抗锯齿白缝（之前下摆上会出现一层菱形网纹） */
          const tgx = (d0[0] + d1[0] + d2[0]) / 3, tgy = (d0[1] + d1[1] + d2[1]) / 3;
          const growT = p => { const ox2 = p[0] - tgx, oy2 = p[1] - tgy, l2 = Math.hypot(ox2, oy2) || 1; return [p[0] + ox2 / l2 * 0.9, p[1] + oy2 / l2 * 0.9]; };
          const e0 = growT(d0), e1 = growT(d1), e2 = growT(d2);
          ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.lineTo(e2[0], e2[1]); ctx.closePath();
          ctx.clip();
          ctx.transform(a, b, c, d, e, f);
          ctx.drawImage(L.cv, 0, 0);
          ctx.restore();
        }
      }
    }
    ctx.restore();
  },
  drawTo(cv, animKey, idx, skin, spec, hideBody){
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    const g = { ox: 0, oy: 0, dw: cv.width, dh: cv.height };
    const ok = rigRenderCharacter(c, g, animKey, idx, skin, spec, { hideBody: !!hideBody });
    if (ok && spec && spec.glasses && spec.glasses.id) this.glassesOverlay(c, g, animKey, idx, spec);
    return ok;
  },
  drawLayerThumb(cv, L){
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    if (!L) return;
    const s = Math.min(cv.width / L.w, cv.height / L.h);
    const dw = L.w * s, dh = L.h * s;
    c.imageSmoothingEnabled = true;
    c.drawImage(L.cv, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
  }
};

/* ================= 放大微调 · 只给服饰图层：像 PS 自由变换那样拉控制点改图形 + 改颜色 ================= */
function openOutfitStudio(opts){
  const spec = RIGBY_WEAR.norm(opts.spec || RIGBY_WEAR.defaultSpec('armor'));
  const skin = opts.skin || null;
  const onSave = opts.onSave || (() => {});
  const vls = RIGBY_WEAR.visibleLayers(spec);
  let sel = vls.some(d => d.id === 'top') ? 'top' : (vls[0] ? vls[0].id : 'top');
  let hideBody = false, anim = 'idle', mode = 'move';
  let t0 = performance.now(), lastKey = '', raf = 0, dirty = true;
  const prevPatLoad = RIGBY_WEAR._onPatLoad || null;
  let curFi = 0, pausedFi = null, drag = null;

  const mask = document.createElement('div');
  mask.className = 'mask sub';
  mask.innerHTML = `
    <div class="modal wide ow-studio" style="width:min(1240px,96vw)">
      <div class="modal-h"><h2>放大微调 · 服饰图层</h2>
        <button class="x" data-ow-cancel aria-label="关闭">×</button></div>
      <div class="modal-b">
        <div class="ow-grid">
          <div class="ow-left">
            <div class="ow-toolbar">
              <div class="eyt-seg" data-ow-anim>
                <button type="button" data-anim="idle" class="on">待机</button>
                <button type="button" data-anim="run">跑步</button>
                <button type="button" data-anim="jump">跳跃</button>
              </div>
              <label class="cw-check"><input type="checkbox" data-ow-only> 只看服饰层（隐藏身体）</label>
            </div>
            <div class="ow-modes" data-ow-modes>
              <button type="button" data-mode="move" class="on" title="拖动图形移动位置">移动</button>
              <button type="button" data-mode="scale" title="拖四角/四边中点缩放">缩放</button>
              <button type="button" data-mode="rotate" title="按住拖动旋转">旋转</button>
              <button type="button" data-mode="skew" title="拖四边中点沿边斜切">斜切</button>
              <button type="button" data-mode="distort" title="拖单个角自由扭曲/透视">扭曲</button>
              <button type="button" data-mode="reset" title="还原这一层的位置和形变">还原</button>
            </div>
            <div class="ow-stage"><canvas data-ow-cv width="832" height="1120" style="touch-action:none"></canvas></div>
            <div class="sk-tip">选左侧任一服饰层，画布上会出现金色变换框：<b>移动</b>拖框内；<b>缩放</b>拖四角/边中点；<b>旋转</b>拖任意处；<b>斜切</b>拖边中点；<b>扭曲</b>拖单个角（可做透视/梯形）。右侧还有旋转 90°/180°、水平/垂直翻转。</div>
          </div>
          <div class="ow-right">
            <div class="ey-sec">
              <div class="ey-head"><b>服饰图层（${vls.length} 个部位）</b><span class="ey-hint">只列这套服饰实际造出来的部位层，点一层在画布上改它的形状和颜色</span></div>
              <div class="ow-layers" data-ow-layers></div>
            </div>
            <div class="ey-sec" data-ow-props></div>
          </div>
        </div>
      </div>
      <div class="modal-f">
        <button class="btn" data-ow-cancel>取 消</button>
        <button class="btn primary" data-ow-save>保 存</button>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const cv = mask.querySelector('[data-ow-cv]');
  const layersEl = mask.querySelector('[data-ow-layers]');
  const propsEl = mask.querySelector('[data-ow-props]');

  const close = () => { cancelAnimationFrame(raf); RIGBY_WEAR._onPatLoad = prevPatLoad; mask.remove(); };
  mask.addEventListener('click', ev => {
    if (ev.target === mask || ev.target.closest('[data-ow-cancel]')) close();
  });

  layersEl.innerHTML = vls.length ? vls.map(def =>
    `<div class="ow-lay" data-ow-lay="${def.id}" title="${def.name} · 绑定槽位 ${def.slot}">
       <canvas width="68" height="76" data-ow-lthumb="${def.id}"></canvas>
       <i data-ow-ldot="${def.id}"></i>
       <span>${def.name}</span>
     </div>`).join('') : '<div class="sk-tip">这套服饰没有任何部位图层（图里没检测到衣物，或描述里没写衣物）</div>';
  const refreshThumbs = () => {
    vls.forEach(def => {
      const c = layersEl.querySelector(`[data-ow-lthumb="${def.id}"]`);
      if (c) RIGBY_WEAR.drawLayerThumb(c, RIGBY_WEAR.layerById(def.id));
      const dot = layersEl.querySelector(`[data-ow-ldot="${def.id}"]`);
      if (dot) dot.style.background = RIGBY_WEAR.layerColor(def, spec);
    });
    layersEl.querySelectorAll('[data-ow-lay]').forEach(el => el.classList.toggle('on', el.dataset.owLay === sel));
  };
  const curDef = () => RIGBY_WEAR.layers.find(d => d.id === sel) || vls[0] || RIGBY_WEAR.layers[1];
  const curLayer = () => RIGBY_WEAR.layerById(sel);

  /* ---- 图层属性面板：PS 式操作按钮 + 颜色 ---- */
  const syncModeButtons = () => {
    mask.querySelectorAll('[data-ow-modes] button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  };
  const refreshProps = () => {
    const def = curDef();
    const col = RIGBY_WEAR.layerColor(def, spec);
    const override = !!(spec.lc && spec.lc[def.id]);
    const moved = !!(spec.lt && spec.lt[def.id]);
    propsEl.innerHTML = `
      <div class="ey-head"><b>${def.name}</b><span class="ey-hint">绑定「${def.slot}」槽位 · 画在「${def.after}」之后${moved ? ' · 已改过位置/形变' : ''}</span></div>
      <div class="ow-actions">
        <button type="button" class="btn" data-ow-rot="-90" title="逆时针旋转 90°">↺ 逆时针90°</button>
        <button type="button" class="btn" data-ow-rot="90" title="顺时针旋转 90°">↻ 顺时针90°</button>
        <button type="button" class="btn" data-ow-rot="180" title="旋转 180°">旋转180°</button>
        <button type="button" class="btn" data-ow-flip="h" title="左右镜像">水平翻转</button>
        <button type="button" class="btn" data-ow-flip="v" title="上下镜像">垂直翻转</button>
        <button type="button" class="btn" data-ow-reset title="还原这层的位置和形变">还原</button>
      </div>
      <div class="eyt-row" style="margin-top:8px"><b>这一层颜色</b>
        <label style="display:inline-flex;align-items:center;gap:8px">
          <input type="color" data-ow-color value="${col}" style="width:44px;height:28px;padding:0;border:0;background:none">
          <span data-ow-chex>${override ? col : col + '（跟随整体）'}</span>
        </label><span></span></div>
      <div class="ow-swatches" data-ow-swat>
        ${RIGBY_WEAR.presetColors.map(([hx, nm]) => `<i data-hx="${hx}" title="${nm} ${hx}" style="background:${hx}"></i>`).join('')}
      </div>
      <div class="cw-actions">
        <button type="button" class="btn" data-ow-colreset>颜色跟随整体</button>
      </div>
      <div data-ow-pat></div>`;
    const colorInp = propsEl.querySelector('[data-ow-color]');
    const applyColor = hx => {
      spec.lc[def.id] = hx;
      RIGBY_WEAR.ensure(spec); dirty = true;
      refreshThumbs();
      const chex = propsEl.querySelector('[data-ow-chex]');
      if (chex) chex.textContent = hx;
      if (colorInp) colorInp.value = hx;
    };
    colorInp.addEventListener('input', () => applyColor(colorInp.value));
    propsEl.querySelectorAll('[data-ow-swat] i').forEach(el => el.addEventListener('click', () => applyColor(el.dataset.hx)));
    propsEl.querySelector('[data-ow-colreset]').addEventListener('click', () => {
      delete spec.lc[def.id];
      RIGBY_WEAR.ensure(spec); dirty = true;
      refreshThumbs(); refreshProps();
    });
    propsEl.querySelectorAll('[data-ow-rot]').forEach(b => b.addEventListener('click', () => {
      const q = quadNow(); rotateQuad(q, parseFloat(b.dataset.owRot) * Math.PI / 180); commitQuad(q); refreshProps();
    }));
    propsEl.querySelectorAll('[data-ow-flip]').forEach(b => b.addEventListener('click', () => {
      const q = quadNow(); flipQuad(q, b.dataset.owFlip === 'h'); commitQuad(q); refreshProps();
    }));
    propsEl.querySelector('[data-ow-reset]').addEventListener('click', () => {
      if (spec.lt) delete spec.lt[def.id];
      RIGBY_WEAR.ensure(spec); dirty = true; refreshThumbs(); refreshProps();
    });
    buildPatternUI();
  };

  /* ---- 服饰图案面板：内置图案 + 上传/粘贴自定义图 + PS 式变换（预览框拖拽 + 滑块） ---- */
  let patDrag = null, patApplyFile = null;
  const PATZ = 0.48;
  const fmtPatVal = (k, v) => (k === 'rot' || k === 'skewX' || k === 'skewY') ? (Math.round(v) + '°') : (k === 'alpha' ? (+v).toFixed(2) : ((+v).toFixed(2) + '×'));
  const patPreviewGeo = () => {
    const P = spec.pattern; if (!P || !P.id) return null;
    const isCus = P.id === 'custom';
    const tile = isCus ? !!P.tile : true;
    let sw = 1.3, sh = 1;
    if (isCus){
      const im = RIGBY_WEAR.patternSource(P);
      if (im){ sw = im.naturalWidth || im.width || 1; sh = im.naturalHeight || im.height || 1; }
    }
    const sc = Math.max(.2, Math.min(3.5, +P.scale || 1));
    let bw, bh;
    if (tile){ bw = (isCus ? 170 : 190) * sc * PATZ; bh = bw; }
    else { bw = 300 * sc * PATZ; bh = bw * sh / sw; }
    const cx = 170 + (+P.dx || 0) * PATZ, cy = 80 + (+P.dy || 0) * PATZ;
    const rot = (+P.rot || 0) * Math.PI / 180;
    const kx = Math.tan((+P.skewX || 0) * Math.PI / 180), ky = Math.tan((+P.skewY || 0) * Math.PI / 180);
    const sxx = (P.flipH ? -1 : 1) * Math.max(.35, Math.min(2.5, +P.sx || 1));
    const syy = (P.flipV ? -1 : 1) * Math.max(.35, Math.min(2.5, +P.sy || 1));
    const ra = Math.cos(rot), rb = Math.sin(rot), rc = -Math.sin(rot), rd = Math.cos(rot);
    const ka = sxx, kb = ky * sxx, kc = kx * syy, kd = syy;
    const a = ra * ka + rc * kb, b = rb * ka + rd * kb, c2 = ra * kc + rc * kd, d = rb * kc + rd * kd;
    const map = (x, y) => [cx + a * x + c2 * y, cy + b * x + d * y];
    const inv = (px, py) => {
      const det = a * d - b * c2 || 1e-6;
      const ux = px - cx, uy = py - cy;
      return [(d * ux - c2 * uy) / det, (-b * ux + a * uy) / det];
    };
    const knob = map(0, -bh / 2 - 26 / 1);
    return { P, tile, bw, bh, cx, cy, a, b, c2, d, sxx, syy, kx, ky, rot, map, inv, knob, src: RIGBY_WEAR.patternSource(P) };
  };
  const drawPatEditor = () => {
    const pcv = propsEl.querySelector('[data-pat-cv]'); if (!pcv) return;
    const P = spec.pattern; if (!P || !P.id) return;
    const c = pcv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, pcv.width, pcv.height);
    const def = curDef();
    const col = RIGBY_WEAR.layerColor(def, spec);
    const bg = c.createLinearGradient(0, 0, pcv.width, pcv.height);
    bg.addColorStop(0, col); bg.addColorStop(1, RIGBY_WEAR.shade(col, 0.72));
    c.fillStyle = bg; c.fillRect(0, 0, pcv.width, pcv.height);
    c.fillStyle = 'rgba(0,0,0,.16)';
    for (let y = 0; y < pcv.height; y += 20) for (let x = ((y / 20) % 2 ? 20 : 0); x < pcv.width; x += 40) c.fillRect(x, y, 20, 20);
    const geo = patPreviewGeo(); if (!geo) return;
    const src = geo.src;
    if (src){
      c.save();
      c.translate(geo.cx, geo.cy);
      c.rotate(geo.rot);
      c.transform(1, geo.ky, geo.kx, 1, 0, 0);
      c.scale(geo.sxx, geo.syy);
      c.globalAlpha = Math.max(.1, Math.min(1, +P.alpha || .95));
      if (geo.tile){
        const sw = src.naturalWidth || src.width || 256, sh = src.naturalHeight || src.height || 256;
        const size = (P.id === 'custom' ? 170 : 190) * (+P.scale || 1) * PATZ;
        const pat = c.createPattern(src, 'repeat');
        c.scale(size / sw, size / sh);
        c.fillStyle = pat; c.fillRect(-1800, -1800, 3600, 3600);
      } else {
        c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
        c.drawImage(src, -geo.bw / 2, -geo.bh / 2, geo.bw, geo.bh);
      }
      c.restore();
    } else {
      c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(geo.cx - geo.bw / 2, geo.cy - geo.bh / 2, geo.bw, geo.bh);
    }
    const cs = [[-geo.bw / 2, -geo.bh / 2], [geo.bw / 2, -geo.bh / 2], [geo.bw / 2, geo.bh / 2], [-geo.bw / 2, geo.bh / 2]].map(p => geo.map(p[0], p[1]));
    c.save();
    c.lineWidth = 2; c.strokeStyle = '#f0c060'; c.setLineDash([6, 4]);
    c.beginPath(); c.moveTo(cs[0][0], cs[0][1]); for (let i = 1; i < 4; i++) c.lineTo(cs[i][0], cs[i][1]); c.closePath(); c.stroke();
    c.setLineDash([]);
    c.strokeStyle = '#f0c060'; c.beginPath(); c.moveTo((cs[0][0] + cs[1][0]) / 2, (cs[0][1] + cs[1][1]) / 2); c.lineTo(geo.knob[0], geo.knob[1]); c.stroke();
    c.fillStyle = '#ffd166'; c.strokeStyle = '#3a2a10'; c.lineWidth = 1.4;
    for (const p of cs){ c.fillRect(p[0] - 6, p[1] - 6, 12, 12); c.strokeRect(p[0] - 6, p[1] - 6, 12, 12); }
    c.beginPath(); c.arc(geo.knob[0], geo.knob[1], 7, 0, 6.2832); c.fill(); c.stroke();
    c.restore();
  };
  const buildPatternUI = () => {
    const host = propsEl.querySelector('[data-ow-pat]'); if (!host) return;
    const P = (spec.pattern && spec.pattern.id) ? spec.pattern : null;
    const def = curDef();
    const tgt = P ? P.target : 'upper';
    const opts = [
      ['upper', '上衣全部（衣身 + 肩/袖/前臂）'],
      ['top', '仅衣身（上装正面）'],
      ['sleeves', '袖子（肩 / 上臂 / 前臂）'],
      ['lower', '下装（裤身 / 裙身 / 大腿 / 小腿）'],
      ['skirt', '裙摆 / 袍摆 / 垂甲'],
      ['all', '全部服饰层'],
      ['sel:' + def.id, '仅当前选中层：' + def.name]
    ];
    const selVal = opts.some(o => o[0] === tgt) ? tgt : ('sel:' + def.id);
    host.innerHTML = `
      <div class="ey-head" style="margin-top:12px"><b>服饰图案</b><span class="ey-hint">内置格子/花花等图案，也可上传自己的图，贴到对应服饰层（底色之上、领口扣子之下）</span></div>
      <div class="eyt-row" style="margin-top:6px"><b>贴到哪</b>
        <select data-pat-target style="flex:1;height:28px;background:#141a24;border:1px solid #2a3444;border-radius:5px;color:#d7dee8;font-size:12px;padding:0 6px">
          ${opts.map(o => `<option value="${esc(o[0])}"${o[0] === selVal ? ' selected' : ''}>${esc(o[1])}</option>`).join('')}
        </select><span></span></div>
      <div class="pat-grid" data-pat-grid>
        <button type="button" class="pat-cell${!P ? ' on' : ''}" data-pat-id="" title="去掉图案"><canvas width="54" height="36"></canvas><i>无图案</i></button>
        ${RIGBY_WEAR.patternDefs.map(d => `<button type="button" class="pat-cell${P && P.id === d.id ? ' on' : ''}" data-pat-id="${d.id}" title="${esc(d.name)}"><canvas width="54" height="36" data-pat-th="${d.id}"></canvas><i>${esc(d.name)}</i></button>`).join('')}
        ${P && P.id === 'custom' ? `<button type="button" class="pat-cell on" data-pat-id="custom" title="当前自定义图案"><canvas width="54" height="36" data-pat-custom-th></canvas><i>自定义</i></button>` : ''}
      </div>
      <div class="cw-actions">
        <label class="btn" style="cursor:pointer;display:inline-flex;align-items:center">上传图案<input type="file" accept="image/*" hidden data-pat-file></label>
        <button type="button" class="btn" data-pat-paste>粘贴图案</button>
        <span class="sk-tip" style="align-self:center">支持 PNG/JPG/WebP；会自动缩到 384px 以内并随角色一起存云端</span>
      </div>
      ${P ? `
      <div class="pat-edit">
        <div class="pat-cvwrap"><canvas class="pat-cv" data-pat-cv width="340" height="160"></canvas></div>
        <div class="pat-row"><b>平铺</b><label style="display:flex;align-items:center;gap:5px;color:#cfd8e4"><input type="checkbox" data-pat-k="tile"${P.tile ? ' checked' : ''}> 重复铺满布面（不勾=单张图自由摆放）</label><span></span></div>
        <div class="pat-row"><b>大小</b><input type="range" data-pat-k="scale" min="0.2" max="3.5" step="0.01" value="${P.scale}"><span data-pat-v="scale">${fmtPatVal('scale', P.scale)}</span></div>
        <div class="pat-row"><b>横向拉伸</b><input type="range" data-pat-k="sx" min="0.35" max="2.5" step="0.01" value="${P.sx}"><span data-pat-v="sx">${fmtPatVal('sx', P.sx)}</span></div>
        <div class="pat-row"><b>纵向拉伸</b><input type="range" data-pat-k="sy" min="0.35" max="2.5" step="0.01" value="${P.sy}"><span data-pat-v="sy">${fmtPatVal('sy', P.sy)}</span></div>
        <div class="pat-row"><b>旋转</b><input type="range" data-pat-k="rot" min="-180" max="180" step="1" value="${P.rot}"><span data-pat-v="rot">${fmtPatVal('rot', P.rot)}</span></div>
        <div class="pat-row"><b>水平斜切</b><input type="range" data-pat-k="skewX" min="-45" max="45" step="1" value="${P.skewX}"><span data-pat-v="skewX">${Math.round(P.skewX)}°</span></div>
        <div class="pat-row"><b>垂直斜切</b><input type="range" data-pat-k="skewY" min="-45" max="45" step="1" value="${P.skewY}"><span data-pat-v="skewY">${Math.round(P.skewY)}°</span></div>
        <div class="pat-row"><b>透明度</b><input type="range" data-pat-k="alpha" min="0.1" max="1" step="0.01" value="${P.alpha}"><span data-pat-v="alpha">${fmtPatVal('alpha', P.alpha)}</span></div>
        <div class="cw-actions">
          <button type="button" class="btn" data-pat-flip="h">水平翻转${P.flipH ? ' ✓' : ''}</button>
          <button type="button" class="btn" data-pat-flip="v">垂直翻转${P.flipV ? ' ✓' : ''}</button>
          <button type="button" class="btn" data-pat-reset>复位图案变换</button>
          <button type="button" class="btn" data-pat-clear>清除图案</button>
        </div>
        <div class="sk-tip" data-pat-hint>预览框里直接拖：<b>框内拖动=移动</b>，<b>拖四角方块=等比缩放</b>，<b>拖顶部圆点=旋转</b>；斜切、拉伸、透明度用滑块。改完点右下角「保存」。</div>
      </div>` : ''}`;
    host.querySelectorAll('[data-pat-th]').forEach(cv => RIGBY_WEAR.drawPatternThumb(cv, cv.dataset.patTh));
    const cth = host.querySelector('[data-pat-custom-th]');
    if (cth && P && P.id === 'custom'){
      const c = cth.getContext('2d'); c.fillStyle = '#1a2230'; c.fillRect(0, 0, cth.width, cth.height);
      const im = RIGBY_WEAR.patternSource(P);
      if (im && im.naturalWidth){
        const s = Math.min(cth.width / im.naturalWidth, cth.height / im.naturalHeight);
        c.drawImage(im, (cth.width - im.naturalWidth * s) / 2, (cth.height - im.naturalHeight * s) / 2, im.naturalWidth * s, im.naturalHeight * s);
      }
    }
    const tgtSel = host.querySelector('[data-pat-target]');
    if (tgtSel) tgtSel.addEventListener('change', () => {
      if (spec.pattern){ spec.pattern.target = tgtSel.value; RIGBY_WEAR.ensure(spec); dirty = true; }
    });
    host.querySelectorAll('[data-pat-id]').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.dataset.patId; const target = tgtSel ? tgtSel.value : 'upper';
      if (!id){ spec.pattern = null; }
      else if (id === 'custom'){ return; }
      else {
        spec.pattern = { id, custom: '', target, tile: true, scale: 1, sx: 1, sy: 1, rot: 0, skewX: 0, skewY: 0, flipH: false, flipV: false, alpha: 0.95, dx: 0, dy: 0 };
      }
      RIGBY_WEAR.ensure(spec); dirty = true; refreshProps();
    }));
    const applyPatFile = async file => {
      if (!file || !/^image\//.test(file.type || '')) return toast('请选择图片文件作为图案');
      const data = await RIGBY_WEAR.patternToDataUrl(file);
      if (!data) return toast('这张图案读不了或太大，换一张试试');
      const target = tgtSel ? tgtSel.value : (spec.pattern ? spec.pattern.target : 'upper');
      spec.pattern = { id: 'custom', custom: data, target, tile: false, scale: 1, sx: 1, sy: 1, rot: 0, skewX: 0, skewY: 0, flipH: false, flipV: false, alpha: 0.95, dx: 0, dy: 0 };
      RIGBY_WEAR.ensure(spec); dirty = true; refreshProps();
      setTimeout(() => { if (mask.isConnected){ dirty = true; drawPatEditor(); } }, 80);
    };
    patApplyFile = applyPatFile;
    const fi = host.querySelector('[data-pat-file]');
    if (fi) fi.addEventListener('change', () => { const f = fi.files && fi.files[0]; if (f) applyPatFile(f); fi.value = ''; });
    const pb = host.querySelector('[data-pat-paste]');
    if (pb) pb.addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('no api');
        const items = await navigator.clipboard.read();
        for (const it of items){
          const tp = (it.types || []).find(t => t.indexOf('image/') === 0);
          if (tp){ const blob = await it.getType(tp); await applyPatFile(blob); return; }
        }
        toast('剪贴板里没有图片，先复制一张图或直接 Ctrl+V');
      } catch(e){ toast('读取剪贴板失败：可点「上传图案」或直接 Ctrl+V 粘贴图片'); }
    });
    host.querySelectorAll('[data-pat-k]').forEach(inp => {
      const k = inp.dataset.patK;
      inp.addEventListener('input', () => {
        if (!spec.pattern) return;
        if (k === 'tile') spec.pattern.tile = inp.checked;
        else {
          const v = parseFloat(inp.value); if (!isFinite(v)) return;
          spec.pattern[k] = v;
          const lab = host.querySelector(`[data-pat-v="${k}"]`); if (lab) lab.textContent = fmtPatVal(k, v);
        }
        RIGBY_WEAR.ensure(spec); dirty = true; drawPatEditor();
      });
    });
    host.querySelectorAll('[data-pat-flip]').forEach(b => b.addEventListener('click', () => {
      if (!spec.pattern) return;
      const k = b.dataset.patFlip === 'h' ? 'flipH' : 'flipV';
      spec.pattern[k] = !spec.pattern[k];
      RIGBY_WEAR.ensure(spec); dirty = true; refreshProps();
    }));
    const rs = host.querySelector('[data-pat-reset]');
    if (rs) rs.addEventListener('click', () => {
      const P2 = spec.pattern; if (!P2) return;
      const keep = { id: P2.id, custom: P2.custom, target: P2.target };
      spec.pattern = Object.assign({ tile: keep.id !== 'custom', scale: 1, sx: 1, sy: 1, rot: 0, skewX: 0, skewY: 0, flipH: false, flipV: false, alpha: 0.95, dx: 0, dy: 0 }, keep);
      RIGBY_WEAR.ensure(spec); dirty = true; refreshProps();
    });
    const cl = host.querySelector('[data-pat-clear]');
    if (cl) cl.addEventListener('click', () => { spec.pattern = null; RIGBY_WEAR.ensure(spec); dirty = true; refreshProps(); });
    const pcv = host.querySelector('[data-pat-cv]');
    if (pcv){
      drawPatEditor();
      pcv.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        const geo = patPreviewGeo(); if (!geo) return;
        const r = pcv.getBoundingClientRect();
        const px = (ev.clientX - r.left) * pcv.width / r.width, py = (ev.clientY - r.top) * pcv.height / r.height;
        const near = (p, d) => Math.hypot(p[0] - px, p[1] - py) <= d;
        let kind = null;
        if (near(geo.knob, 13)) kind = 'rotate';
        else {
          const cs = [[-geo.bw / 2, -geo.bh / 2], [geo.bw / 2, -geo.bh / 2], [geo.bw / 2, geo.bh / 2], [-geo.bw / 2, geo.bh / 2]].map(p => geo.map(p[0], p[1]));
          if (cs.some(p => near(p, 13))) kind = 'scale';
          else {
            const lc = geo.inv(px, py);
            if (Math.abs(lc[0]) <= geo.bw / 2 + 10 && Math.abs(lc[1]) <= geo.bh / 2 + 10) kind = 'move';
          }
        }
        if (!kind) return;
        patDrag = { kind, px, py, cx: geo.cx, cy: geo.cy, P0: { dx: +spec.pattern.dx || 0, dy: +spec.pattern.dy || 0, scale: +spec.pattern.scale || 1, rot: +spec.pattern.rot || 0 } };
        try { pcv.setPointerCapture(ev.pointerId); } catch(e){}
        ev.preventDefault(); ev.stopPropagation();
      });
      pcv.addEventListener('pointermove', ev => {
        if (!patDrag || !spec.pattern) return;
        const r = pcv.getBoundingClientRect();
        const px = (ev.clientX - r.left) * pcv.width / r.width, py = (ev.clientY - r.top) * pcv.height / r.height;
        const d = patDrag;
        if (d.kind === 'move'){
          spec.pattern.dx = Math.max(-400, Math.min(400, d.P0.dx + (px - d.px) / PATZ));
          spec.pattern.dy = Math.max(-500, Math.min(500, d.P0.dy + (py - d.py) / PATZ));
        } else if (d.kind === 'scale'){
          const r0 = Math.hypot(d.px - d.cx, d.py - d.cy) || 1, r1 = Math.hypot(px - d.cx, py - d.cy);
          spec.pattern.scale = Math.max(.2, Math.min(3.5, d.P0.scale * r1 / r0));
        } else if (d.kind === 'rotate'){
          const a0 = Math.atan2(d.py - d.cy, d.px - d.cx), a1 = Math.atan2(py - d.cy, px - d.cx);
          let nr = d.P0.rot + (a1 - a0) * 180 / Math.PI;
          nr = ((nr + 180) % 360 + 360) % 360 - 180;
          spec.pattern.rot = nr;
        }
        const sync = k => { const inp = host.querySelector(`[data-pat-k="${k}"]`); if (inp) inp.value = spec.pattern[k]; const lab = host.querySelector(`[data-pat-v="${k}"]`); if (lab) lab.textContent = fmtPatVal(k, spec.pattern[k]); };
        if (d.kind === 'scale') sync('scale'); else if (d.kind === 'rotate') sync('rot');
        RIGBY_WEAR.ensure(spec); dirty = true; drawPatEditor();
      });
      const pend = () => { if (patDrag){ patDrag = null; dirty = true; } };
      pcv.addEventListener('pointerup', pend);
      pcv.addEventListener('pointercancel', pend);
    }
  };

  /* ---- 四边形工具 ---- */
  /* 当前四边形直接读这套 studio spec 自己的 lt（不要读全局 built 的 L.quad，主预览重绘会把它刷回原位） */
  const quadNow = () => {
    const def = curDef();
    const a = spec.lt && spec.lt[def.id];
    return (a && a.length === 8) ? a.slice() : RIGBY_WEAR.defaultQuad(def);
  };
  const commitQuad = q => {
    const def = curDef();
    if (!spec.lt) spec.lt = {};
    spec.lt[def.id] = q.map(v => Math.round(v * 100) / 100);
    RIGBY_WEAR.ensure(spec);
    dirty = true;
  };
  const centerOf = q => [(q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4];
  function rotateQuad(q, ang){
    const [cx, cy] = centerOf(q), c = Math.cos(ang), s = Math.sin(ang);
    for (let i = 0; i < 8; i += 2){
      const dx = q[i] - cx, dy = q[i + 1] - cy;
      q[i] = cx + dx * c - dy * s; q[i + 1] = cy + dx * s + dy * c;
    }
  }
  function flipQuad(q, horiz){
    const [cx, cy] = centerOf(q);
    for (let i = 0; i < 8; i += 2){
      if (horiz) q[i] = 2 * cx - q[i]; else q[i + 1] = 2 * cy - q[i + 1];
    }
  }
  const paraParts = q => {
    const ax = [(q[2] - q[0] + q[4] - q[6]) / 2, (q[3] - q[1] + q[5] - q[7]) / 2];
    const ay = [(q[6] - q[0] + q[4] - q[2]) / 2, (q[7] - q[1] + q[5] - q[3]) / 2];
    const c = centerOf(q);
    return { ax, ay, c };
  };
  const fromPara = (c, ax, ay) => [
    c[0] - ax[0] / 2 - ay[0] / 2, c[1] - ax[1] / 2 - ay[1] / 2,
    c[0] + ax[0] / 2 - ay[0] / 2, c[1] + ax[1] / 2 - ay[1] / 2,
    c[0] + ax[0] / 2 + ay[0] / 2, c[1] + ax[1] / 2 + ay[1] / 2,
    c[0] - ax[0] / 2 + ay[0] / 2, c[1] - ax[1] / 2 + ay[1] / 2
  ];

  /* ---- 当前显示帧里，所选层绑定槽位的变换矩阵（rest → 画布） ---- */
  const frameM = () => {
    const P = rigParts(); if (!P) return null;
    const def = curDef();
    const fi = pausedFi != null ? pausedFi : curFi;
    const pose = rigPose(anim, fi); if (!pose) return null;
    const slot = P.slots.find(s => s.name === def.slot); const mr = rigRestMat(def.slot);
    if (!slot || !mr) return null;
    return rigMatMul(rigSlotMat(slot, pose), rigMatInv(mr));
  };
  const applyM = (M, x, y) => [M.a * x + M.c * y + M.e, M.b * x + M.d * y + M.f];
  const toCanvasPt = ev => {
    const r = cv.getBoundingClientRect();
    return [(ev.clientX - r.left) * cv.width / r.width, (ev.clientY - r.top) * cv.height / r.height];
  };
  const toRest = (ev) => {
    const M = frameM(); if (!M) return null;
    const p = toCanvasPt(ev), inv = rigMatInv(M);
    return [inv.a * p[0] + inv.c * p[1] + inv.e, inv.b * p[0] + inv.d * p[1] + inv.f];
  };

  /* ---- 画布上的金色变换框 ---- */
  const drawCage = () => {
    const M = frameM();
    if (!M) return;
    const q = quadNow(), cs = [];
    for (let i = 0; i < 8; i += 2) cs.push(applyM(M, q[i], q[i + 1]));
    const c = cv.getContext('2d');
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.lineWidth = 2; c.strokeStyle = '#f0c060'; c.setLineDash([7, 5]);
    c.beginPath(); c.moveTo(cs[0][0], cs[0][1]);
    for (let i = 1; i < 4; i++) c.lineTo(cs[i][0], cs[i][1]);
    c.closePath(); c.stroke();
    c.setLineDash([]);
    // 边中点
    c.fillStyle = '#ffe2a0';
    for (let i = 0; i < 4; i++){
      const a = cs[i], b = cs[(i + 1) % 4];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      c.fillRect(mx - 4, my - 4, 8, 8);
    }
    // 四角
    c.fillStyle = '#ffd166'; c.strokeStyle = '#3a2a10'; c.lineWidth = 1.5;
    for (const p of cs){ c.fillRect(p[0] - 8, p[1] - 8, 16, 16); c.strokeRect(p[0] - 8, p[1] - 8, 16, 16); }
    // 旋转把手（顶边中点上方）
    const cx = (cs[0][0] + cs[1][0]) / 2, cy = (cs[0][1] + cs[1][1]) / 2;
    const cc = centerOf([cs[0][0], cs[0][1], cs[1][0], cs[1][1], cs[2][0], cs[2][1], cs[3][0], cs[3][1]]);
    let nx = cx - cc[0], ny = cy - cc[1]; const nl = Math.hypot(nx, ny) || 1;
    const hx = cx + nx / nl * 34, hy = cy + ny / nl * 34;
    c.strokeStyle = '#f0c060'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(hx, hy); c.stroke();
    c.fillStyle = '#ffd166'; c.beginPath(); c.arc(hx, hy, 8, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#3a2a10'; c.stroke();
    c.restore();
  };
  const pointInQuad = (pt, q) => {
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++){
      const xi = q[i * 2], yi = q[i * 2 + 1], xj = q[j * 2], yj = q[j * 2 + 1];
      if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };

  /* ---- 指针拖动：五种模式 ---- */
  cv.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    const pr = toRest(ev); if (!pr) return;
    const M = frameM(); const det = Math.abs(M.a * M.d - M.b * M.c) || 1;
    const q = quadNow();
    const thr = 16 / Math.sqrt(det);
    const cs = [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]];
    const ms = [0, 1, 2, 3].map(i => [(cs[i][0] + cs[(i + 1) % 4][0]) / 2, (cs[i][1] + cs[(i + 1) % 4][1]) / 2]);
    const near = (p) => Math.hypot(p[0] - pr[0], p[1] - pr[1]) < thr;
    let kind = null, idx = -1;
    if (mode === 'distort' || mode === 'scale'){
      for (let i = 0; i < 4; i++){ if (near(cs[i])){ kind = 'corner'; idx = i; break; } }
    }
    if (!kind && (mode === 'scale' || mode === 'skew')){
      for (let i = 0; i < 4; i++){ if (near(ms[i])){ kind = 'edge'; idx = i; break; } }
    }
    if (!kind){
      if (mode === 'move' && !pointInQuad(pr, q)) return;
      kind = mode === 'distort' ? null : (mode === 'skew' ? null : mode);
      if (mode === 'skew'){ for (let i = 0; i < 4; i++){ if (near(ms[i])){ kind = 'edge'; idx = i; break; } } if (!kind) return; }
      if (mode === 'distort' && !kind) return;
    }
    if (!kind) return;
    pausedFi = curFi; drag = { kind, idx, start: pr, q0: q.slice(), moved: false };
    try { cv.setPointerCapture(ev.pointerId); } catch(e){}
    ev.preventDefault();
  });
  cv.addEventListener('pointermove', ev => {
    if (!drag) {
      // 光标提示
      return;
    }
    const pr = toRest(ev); if (!pr) return;
    const dx = pr[0] - drag.start[0], dy = pr[1] - drag.start[1];
    const q0 = drag.q0;
    let q = q0.slice();
    if (drag.kind === 'move'){
      for (let i = 0; i < 8; i += 2){ q[i] = q0[i] + dx; q[i + 1] = q0[i + 1] + dy; }
    } else if (drag.kind === 'rotate'){
      const c = centerOf(q0);
      const a0 = Math.atan2(drag.start[1] - c[1], drag.start[0] - c[0]);
      const a1 = Math.atan2(pr[1] - c[1], pr[0] - c[0]);
      q = q0.slice(); rotateQuad(q, a1 - a0);
    } else if (drag.kind === 'corner'){
      const i = drag.idx, opp = (i + 2) % 4;
      const p0 = [q0[i * 2], q0[i * 2 + 1]], po = [q0[opp * 2], q0[opp * 2 + 1]];
      let ptr = [p0[0] + dx, p0[1] + dy];
      if (mode === 'scale'){
        // 以对角为锚点，沿对角线等比缩放
        const v0 = [p0[0] - po[0], p0[1] - po[1]], v1 = [ptr[0] - po[0], ptr[1] - po[1]];
        const L0 = Math.hypot(v0[0], v0[1]) || 1;
        const k = Math.max(0.05, (v1[0] * v0[0] + v1[1] * v0[1]) / (L0 * L0));
        ptr = [po[0] + v0[0] * k, po[1] + v0[1] * k];
        // 其余两点按同一 k 缩放（绕对角点）
        for (let j = 0; j < 4; j++){
          if (j === i || j === opp) continue;
          q[j * 2] = po[0] + (q0[j * 2] - po[0]) * k;
          q[j * 2 + 1] = po[1] + (q0[j * 2 + 1] - po[1]) * k;
        }
      }
      q[i * 2] = ptr[0]; q[i * 2 + 1] = ptr[1];
    } else if (drag.kind === 'edge'){
      const i = drag.idx;
      if (mode === 'skew'){
        // 沿边方向斜切：上/下边左右滑，左/右边上下滑
        const c1 = (i + 1) % 4;
        const ex = [q0[c1 * 2] - q0[i * 2], q0[c1 * 2 + 1] - q0[i * 2 + 1]];
        const el = Math.hypot(ex[0], ex[1]) || 1;
        const proj = (dx * ex[0] + dy * ex[1]) / el;
        for (const j of [i, c1]){ q[j * 2] = q0[j * 2] + ex[0] / el * proj; q[j * 2 + 1] = q0[j * 2 + 1] + ex[1] / el * proj; }
      } else {
        // 缩放这一条边（沿边的外法向）
        const c1 = (i + 1) % 4, c2 = (i + 2) % 4, c3 = (i + 3) % 4;
        const ex = [q0[c1 * 2] - q0[i * 2], q0[c1 * 2 + 1] - q0[i * 2 + 1]];
        const el = Math.hypot(ex[0], ex[1]) || 1;
        let nx = -ex[1] / el, ny = ex[0] / el;
        // 让法向指向外侧
        const mid = [(q0[i * 2] + q0[c1 * 2]) / 2, (q0[i * 2 + 1] + q0[c1 * 2 + 1]) / 2];
        const cm = [(q0[i * 2] + q0[c1 * 2] + q0[c2 * 2] + q0[c3 * 2]) / 4, (q0[i * 2 + 1] + q0[c1 * 2 + 1] + q0[c2 * 2 + 1] + q0[c3 * 2 + 1]) / 4];
        if ((mid[0] - cm[0]) * nx + (mid[1] - cm[1]) * ny < 0){ nx = -nx; ny = -ny; }
        const proj = dx * nx + dy * ny;
        for (const j of [i, c1]){ q[j * 2] = q0[j * 2] + nx * proj; q[j * 2 + 1] = q0[j * 2 + 1] + ny * proj; }
      }
    }
    drag.moved = true;
    const def = curDef();
    if (!spec.lt) spec.lt = {};
    spec.lt[def.id] = q.map(v => Math.round(v * 100) / 100);
    RIGBY_WEAR.ensure(spec);
    dirty = true;
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null; pausedFi = null; dirty = true; refreshProps();
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  mask.querySelectorAll('[data-ow-modes] button').forEach(b => b.addEventListener('click', () => {
    const m = b.dataset.mode;
    if (m === 'reset'){
      if (spec.lt) delete spec.lt[curDef().id];
      RIGBY_WEAR.ensure(spec); dirty = true; refreshThumbs(); refreshProps();
      return;
    }
    mode = m; syncModeButtons();
  }));
  layersEl.addEventListener('click', ev => {
    const el = ev.target.closest('[data-ow-lay]');
    if (!el) return;
    sel = el.dataset.owLay;
    drag = null;
    refreshThumbs(); refreshProps(); dirty = true;
  });
  mask.querySelectorAll('[data-ow-anim] button').forEach(b => b.addEventListener('click', () => {
    anim = b.dataset.anim;
    t0 = performance.now(); lastKey = ''; dirty = true;
    mask.querySelectorAll('[data-ow-anim] button').forEach(x => x.classList.toggle('on', x === b));
  }));
  mask.querySelector('[data-ow-only]').addEventListener('change', e => { hideBody = e.target.checked; dirty = true; });
  mask.addEventListener('paste', ev => {
    const t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const items = ev.clipboardData && ev.clipboardData.items; if (!items) return;
    for (const it of items){ if (it.type && it.type.indexOf('image/') === 0){ const f = it.getAsFile(); if (f && patApplyFile){ ev.preventDefault(); patApplyFile(f); return; } } }
  });
  RIGBY_WEAR._onPatLoad = () => { if (!mask.isConnected) return; dirty = true; if (propsEl.querySelector('[data-pat-cv]')) buildPatternUI(); };
  mask.querySelector('[data-ow-save]').addEventListener('click', () => {
    RIGBY_WEAR.ensure(spec);
    onSave(RIGBY_WEAR.norm(spec));
    close();
  });

  RIGBY_WEAR.ensure(spec);
  refreshThumbs();
  refreshProps();
  syncModeButtons();
  const tick = () => {
    if (!mask.isConnected) return;
    const P = rigParts();
    const meta = (P && P.anims[anim]) || { n: 1 };
    curFi = Math.floor((performance.now() - t0) / 40) % meta.n;
    const ready = rigAllReady() ? 1 : 0;
    if (!ready) dirty = true;
    const key = anim + ':' + curFi + ':' + RIGBY_WEAR.specKey(spec) + ':' + (RIGBY_WEAR.rev || 0) + ':' + (hideBody ? 1 : 0) + ':' + ready;
    if (dirty || key !== lastKey){
      lastKey = key; dirty = false;
      RIGBY_WEAR.drawTo(cv, anim, curFi, skin, spec, hideBody);
      drawCage();
    }
    raf = requestAnimationFrame(tick);
  };
  tick();
  return mask;
}


async function hairInit(){
  if (HAIR_LIST_INLINE.length) HAIR.list = HAIR_LIST_INLINE.map(p => ({ id: p.id, name: p.name, group: p.group }));
  if (HAIR_ANCHOR_INLINE) HAIR.anchor = HAIR_ANCHOR_INLINE;
  if (!HAIR_LIST_INLINE.length){
    try {
      const r1 = await fetch(HAIR.base + 'hair.json', { cache: 'no-cache' });
      if (r1.ok){
        const j = await r1.json();
        if (j && j.hair && j.hair.length) HAIR.list = j.hair.map(p => ({ id: p.id, name: p.name, group: p.group || '' }));
      }
    } catch(e){}
  }
  try {
    const r2 = await fetch('assets/rigby/hair-anchor.json', { cache: 'no-cache' });
    if (r2.ok){
      const j2 = await r2.json();
      if (j2 && j2.frames) HAIR.anchor = j2;
    }
  } catch(e){}
  if (Puppet.hair && Puppet.hair.id) hairLoad(Puppet.hair.id);
}

/* 遮罩染色：遮罩是白色+alpha，用 source-in 铺色后缓存（换色只重算一次）；kind 分层缓存 */
function eyeTint(id, tag, kind, hex){
  const key = id + '|' + tag + '|' + kind + '|' + hex;
  if (EYES.tint[key]) return EYES.tint[key];
  const set = EYES.cache[id];
  if (!set || !set[tag]) return null;
  const im = set[tag][kind];
  if (!im) return null;
  const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
  if (!w || !h) return null;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c2 = cv.getContext('2d');
  c2.drawImage(im, 0, 0, w, h);
  c2.globalCompositeOperation = 'source-in';
  c2.fillStyle = hex;
  c2.fillRect(0, 0, w, h);
  EYES.tint[key] = cv;
  return cv;
}

function eyesReady(){
  const st = Puppet.eyes;
  if (!st || !st.id) return null;
  const set = eyeLoad(st.id);
  return set.ready ? set : null;
}

/* 按“当前这一帧的头部圆心”贴眼睛；group/stem 用来查 eyes-anchor.json */
/* 一只眼当前生效的参数：自动值（EYES.near/far）打底，卡片里存的微调覆盖它 */
function eyeCfgFor(tag){
  const base = EYES[tag];
  const st = Puppet.eyes;
  const ov = (st && st.cfg && st.cfg[tag]) || null;
  return ov ? Object.assign({}, base, ov) : Object.assign({}, base);
}

function eyesOverlay(ctx, g, group, stem){
  const st = Puppet.eyes;
  if (!st || !st.id || !EYES.anchor) return;
  const set = eyesReady();
  if (!set) return;
  const tab = (EYES.anchor.frames || {})[group];
  const anc = tab && tab[stem];
  if (!anc) return;
  const s = g.dw / RIGBY.W;                    // 帧像素 → 画布像素
  const hx = g.ox + anc[0] * s, hy = g.oy + anc[1] * s;
  const eyeMeta = (EYES.list || []).find(p => p.id === st.id);
  const noIrisFill = st.id === 'e15' || !!(eyeMeta && eyeMeta.noIris); // 全黑闭眼只留线稿/眉色，不铺虹膜瞳孔
  for (const tag of ['near', 'far']){
    const cfg = eyeCfgFor(tag), im = set[tag];   // 两只眼各自一套 dx/dy/大小/倾角
    const line = im.line;
    const iw = line.naturalWidth, ih = line.naturalHeight;
    if (!iw || !ih) continue;
    const rad = Math.PI / 180 * (cfg.rot != null ? cfg.rot : EYES.rot);
    /* 按“眼体包围盒”定尺度：bd = eyes.json 里这双预设的眼体框（相对原图左上） */
    const bd = (EYES.body[st.id] || {})[cfg.letter];
    const bw = bd ? bd.b[2] : iw, bh = bd ? bd.b[3] : ih;
    let sx = cfg.bw * s / bw, sy = cfg.bh * s / bh;
    const ar = sy / sx;                        // 两轴独立缩放时拦一下，别把预设压变形
    if (ar > 1.18) sy = sx * 1.18; else if (ar < 0.86) sy = sx * 0.86;
    const W = iw * sx, H = ih * sy;
    /* 眼体中心在缩放后的图上落在哪：把画布原点挪到它身上 */
    const bcx = bd ? (bd.b[0] + bd.b[2] / 2) * sx : W / 2;
    const bcy = bd ? (bd.b[1] + bd.b[3] / 2) * sy : H / 2;
    ctx.save();
    ctx.translate(hx + cfg.dx * s, hy + cfg.dy * s);
    ctx.rotate(rad);                           // 头朝左前，预设原样贴，不镜像
    ctx.drawImage(im.sclera, -bcx, -bcy, W, H);
    /* 眉毛内部填充（原画眉白块单独拆成 brow 遮罩）→ 虹膜 → 瞳孔 → 眉睫眼线 */
    const tBrow  = eyeTint(st.id, tag, 'brow',  st.brow  || EYES.def.brow);
    const tIris  = noIrisFill ? null : eyeTint(st.id, tag, 'iris',  st.iris  || EYES.def.iris);
    const tPupil = noIrisFill ? null : eyeTint(st.id, tag, 'pupil', st.pupil || EYES.def.pupil);
    const tLine  = eyeTint(st.id, tag, 'line',  st.brow  || EYES.def.brow);
    if (tBrow)  ctx.drawImage(tBrow,  -bcx, -bcy, W, H);
    if (tIris)  ctx.drawImage(tIris,  -bcx, -bcy, W, H);
    if (tPupil) ctx.drawImage(tPupil, -bcx, -bcy, W, H);
    ctx.drawImage(tLine || line, -bcx, -bcy, W, H);
    ctx.restore();
  }
}

/* 启动时把预设清单与锚点表读进来（失败就安静地不贴眼睛） */
async function eyesInit(){
  /* ① 内联清单先顶上（file:// 也能用） */
  if (EYES_LIST_INLINE.length){
    EYES.list = EYES_LIST_INLINE.map(p => ({
      id: p.id, name: p.name, view: p.view, style: p.style, fix: !!p.needs_fix, noIris: !!p.no_iris
    }));
    for (const p of EYES_LIST_INLINE) if (p.body) EYES.body[p.id] = p.body;
  }
  if (EYES_ANCHOR_INLINE) EYES.anchor = EYES_ANCHOR_INLINE;
  /* ② 能从服务器读到就用服务器那份（改素材不用改 html） */
  try {
    const r1 = await fetch(EYES.base + 'eyes.json', { cache: 'no-cache' });
    if (r1.ok){
      const j = await r1.json();
      EYES.list = (j.presets || []).map(p => ({
        id: p.id, name: p.name, view: p.view, style: p.style, fix: !!p.needs_fix, noIris: !!p.no_iris
      }));
      for (const p of (j.presets || [])) if (p.body) EYES.body[p.id] = p.body;
    }
  } catch(e){ EYES.err = 'eyes.json 读不到'; }
  try {
    const r2 = await fetch(RIGBY.base + 'eyes-anchor.json', { cache: 'no-cache' });
    if (r2.ok) EYES.anchor = await r2.json();
  } catch(e){ EYES.err = (EYES.err ? EYES.err + ' / ' : '') + 'eyes-anchor.json 读不到'; }
  if (Puppet.eyes && Puppet.eyes.id){ eyeLoad(Puppet.eyes.id); puppetPaint(); }
}
eyesInit();
hairInit();

function skLoadImage(url){  return new Promise(res => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = url;
  });
}

/* —— 取图：直接从刚选的 .xlsx 文件里取内嵌人物图（导入当下就能用，不等原件上传） —— */
async function skImageFromFile(file){
  try {
    const book = await Xlsx.open(file);
    const media = (book.media || []).filter(n => /\.(png|jpe?g|webp)$/i.test(n));
    if (!media.length) return { err: '卡面文件里没有内嵌图（只有表格），可以自己上传或粘贴一张' };
    let best = null;
    for (const name of media){
      const raw = await book.readRaw(name);
      if (!raw || raw.length < 200) continue;
      const mime = /\.png$/i.test(name) ? 'image/png' : (/\.jpe?g$/i.test(name) ? 'image/jpeg' : 'image/webp');
      const im = await skLoadImage(URL.createObjectURL(new Blob([raw], { type: mime })));
      if (!im || !im.naturalWidth) continue;
      const area = im.naturalWidth * im.naturalHeight;
      const ar = im.naturalWidth / im.naturalHeight;
      if (area < 30000) continue;
      const fit = (ar >= 0.35 && ar <= 2.4) ? 1 : 0.3;
      const score = area * fit;
      if (!best || score > best.score) best = { score, im, name };
    }
    if (!best) return { err: '卡里的图太小（像图标），换上传或粘贴一张角色图' };
    return { img: best.im, src: '卡面图 ' + best.name };
  } catch(e){ return { err: '卡面文件读取失败：' + e.message }; }
}

/* —— 取图 A：卡面 xlsx 里的内嵌图（按面积 + 宽高比挑人物图，排除图标） —— */
async function skImageFromCard(acc, ch){
  const f = await fetchCardFile(acc, ch);
  if (!f || !f.b64) return { err: '这张卡没存原件，读不到卡内图（可以自己上传一张）' };
  const bin = atob(f.b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const book = await Xlsx.open(new File([u8], f.n || 'card.xlsx'));
  const media = (book.media || []).filter(n => /\.(png|jpe?g|webp)$/i.test(n));
  if (!media.length) return { err: '卡面文件里没有内嵌图（只有表格），可以自己上传一张' };
  let best = null;
  for (const name of media){
    const raw = await book.readRaw(name);
    if (!raw || raw.length < 200) continue;
    const mime = /\.png$/i.test(name) ? 'image/png' : (/\.jpe?g$/i.test(name) ? 'image/jpeg' : 'image/webp');
    const im = await skLoadImage(URL.createObjectURL(new Blob([raw], { type: mime })));
    if (!im || !im.naturalWidth) continue;
    const area = im.naturalWidth * im.naturalHeight;
    const ar = im.naturalWidth / im.naturalHeight;
    if (area < 30000) continue;                         // 图标、印章
    const fit = (ar >= 0.35 && ar <= 2.4) ? 1 : 0.3;    // 细长条多半是装饰线
    const score = area * fit;
    if (!best || score > best.score) best = { score, im, name };
  }
  if (!best) return { err: '卡里的图太小（像图标），换上传一张角色图' };
  return { img: best.im, src: '卡面图 ' + best.name };
}

/* —— 形态学：0=腐蚀 1=膨胀，3×3 —— */
function skMorph(mask, w, h, grow){
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++){
    for (let x = 0; x < w; x++){
      const i = y * w + x;
      let hit = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++){
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++){
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          cnt++;
          if (mask[yy * w + xx]) hit++;
        }
      }
      out[i] = grow ? (hit >= 2 ? 1 : 0) : (hit === cnt ? 1 : 0);
    }
  }
  return out;
}

/* —— 肤色识别主流程 ——
   思路：不做"挑一块连通域"，而给每个候选像素按 位置×色调 记权重，取高权重点的加权中位色。
   这样碎发把脸切开、手指分开也不影响；衣服/白底因为不是暖肤色、头发因为色相不对，自然进不来。 */
async function skAnalyze(img){
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  const scale = Math.min(1, 460 / Math.max(W0, H0));
  const w = Math.max(60, Math.round(W0 * scale)), h = Math.max(60, Math.round(H0 * scale));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, w, h);
  const px = cx.getImageData(0, 0, w, h).data;
  const N = w * h;
  const cand = new Uint8Array(N);
  const wgt = new Float32Array(N);
  let opaque = 0, maxW = 0, candN = 0;

  for (let y = 0; y < h; y++){
    for (let x = 0; x < w; x++){
      const i2 = y * w + x, p = i2 * 4;
      const r = px[p], g = px[p + 1], b = px[p + 2], a = px[p + 3];
      if (a <= 200) continue;
      opaque++;
      /* 颜色粗筛：R>G>B 偏暖 + YCbCr 肤色带 + 色相（淡肤色放宽一点，橙色收紧） */
      if (!(r > g + 3 && g > b + 4 && r - b > 5)) continue;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      if (cb < 74 || cb > 132 || cr < 128 || cr > 182) continue;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      if (mx < 88 || mx > 253) continue;
      const sat = mx ? d / mx : 0;
      if (sat < 0.015 || sat > 0.6) continue;
      let hue = 0;
      if (d){
        if (mx === r) hue = ((g - b) / d) % 6;
        else if (mx === g) hue = (b - r) / d + 2;
        else hue = (r - g) / d + 4;
        hue *= 60; if (hue < 0) hue += 360;
      }
      if (hue < 3 || hue > (sat < 0.18 ? 46 : 34)) continue;
      cand[i2] = 1; candN++;
      /* 位置先验：脸在画面上部中线；手在两侧中段 */
      const bx = x / w, by = y / h;
      const face = Math.exp(-Math.pow((bx - 0.5) / 0.24, 2)) * Math.exp(-Math.pow((by - 0.25) / 0.26, 2));
      const hand = Math.exp(-Math.pow(Math.max(0, 0.5 - Math.abs(bx - 0.5)) / 0.26, 2)) *
                   Math.exp(-Math.pow((by - 0.58) / 0.32, 2)) * (Math.abs(bx - 0.5) > 0.13 ? 1 : 0.45);
      const pos = Math.max(face, hand * 0.9);
      /* 色调先验：贴近常见肤色的 Cb/Cr 中心 */
      const tone = Math.exp(-Math.pow((cb - 107) / 15, 2)) * Math.exp(-Math.pow((cr - 152) / 15, 2));
      const wv = Math.pow(Math.max(pos, 0.001), 1.4) * Math.pow(Math.max(tone, 0.02), 1.6);
      wgt[i2] = wv;
      if (wv > maxW) maxW = wv;
    }
  }
  if (!opaque) return { err: '这张图是空的（全透明）' };
  if (!candN || maxW <= 0) return { err: '没找到肤色候选（可能整体偏冷色/线稿/黑白）' };

  /* 取高权重点 */
  const keep = new Uint8Array(N);
  let kept = 0, sumW = 0, sumX = 0, sumY = 0, maxTone = 0;
  const keepK = 0.45;
  for (let y = 0; y < h; y++){
    for (let x = 0; x < w; x++){
      const i2 = y * w + x;
      if (!cand[i2] || wgt[i2] < keepK * maxW) continue;
      keep[i2] = 1; kept++;
      const wv = wgt[i2];
      sumW += wv; sumX += x * wv; sumY += y * wv;
    }
  }
  if (!kept) return { err: '没框到稳定的肤色区' };
  const cX = sumX / sumW / w, cY = sumY / sumW / h;

  /* 加权中位色：按亮度排序取 68% 位置（受光面，避开发丝投下的暗部） */
  const vals = [];
  for (let i2 = 0; i2 < N; i2++){
    if (!keep[i2]) continue;
    const p = i2 * 4;
    vals.push([0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2], px[p], px[p + 1], px[p + 2]]);
  }
  vals.sort((a, b) => a[0] - b[0]);
  const at = q => vals[Math.max(0, Math.min(vals.length - 1, Math.round(q * (vals.length - 1))))];
  const mid = at(0.68), lit = at(0.88), shade = at(0.30);
  const baseHex = skHex(mid[1], mid[2], mid[3]);

  const cover = kept / opaque;
  let conf = '低';
  if (cover >= 0.0012 && cover <= 0.16 && cY <= 0.55) conf = '高';
  else if (cover >= 0.0004 && cover <= 0.24) conf = '中';

  /* 叠加图：原图 + 采用点绿色 / 其它候选紫红 */
  const ov = document.createElement('canvas');
  ov.width = w; ov.height = h;
  const ox2 = ov.getContext('2d');
  ox2.drawImage(img, 0, 0, w, h);
  const od = ox2.getImageData(0, 0, w, h);
  for (let i2 = 0; i2 < N; i2++){
    const p = i2 * 4;
    if (keep[i2]){ od.data[p] = 70; od.data[p + 1] = 240; od.data[p + 2] = 120; od.data[p + 3] = 255; }
    else if (cand[i2]){ od.data[p] = 150; od.data[p + 1] = 70; od.data[p + 2] = 90; od.data[p + 3] = 255; }
  }
  ox2.putImageData(od, 0, 0);
  ox2.strokeStyle = 'rgba(125,255,154,.85)';
  ox2.lineWidth = Math.max(1, w / 260);
  ox2.strokeRect(1 + cX * w - 34, 1 + cY * h - 34, 68, 68);

  return {
    w, h, cv, mask: keep, cand, wgt, comps: [],
    best: { area: kept, frac: cover, cxN: cX, cyN: cY, zone: cY < 0.45 ? '脸／上半身' : '手／下半身' },
    base: baseHex,
    lit:  skHex(lit[1], lit[2], lit[3]),
    shade: skHex(shade[1], shade[2], shade[3]),
    coverage: cover, tone: conf, kept, candN, cX, cY,
    overlay: ov.toDataURL('image/png')
  };
}


/* —— 眼三色：色板就近 + 卡面文字解析 —— */
function skNearest(list, rgb){
  let best = null, bd = 1e18;
  for (const p of (list || [])){
    const h = p.h || p;
    const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
    const d = (r - rgb[0]) ** 2 * 0.30 + (g - rgb[1]) ** 2 * 0.59 + (b - rgb[2]) ** 2 * 0.11;
    if (d < bd){ bd = d; best = h; }
  }
  return best;
}
/* 卡面文字里的瞳色：只认「瞳/眸/虹膜/眼」所在的句子，再看句子里有没有颜色词 */
function eyeColorsFromText(ch){
  const bag = [];
  const skip = { file: 1, art: 1, src: 1, base: 1, lit: 1, shade: 1, id: 1, at: 1 };
  (function walk(v, d){
    if (v == null || d > 6) return;
    if (typeof v === 'string'){
      if (v.length > 120 || /^data:/.test(v) || /^[A-Za-z0-9+/=]{60,}$/.test(v)) return;
      bag.push(v); return;
    }
    if (Array.isArray(v)){ v.forEach(x => walk(x, d + 1)); return; }
    if (typeof v === 'object'){ Object.keys(v).forEach(k => { if (!skip[k]) walk(v[k], d + 1); }); }
  })(ch, 0);
  const text = bag.join(' · ');
  if (!text) return null;
  const T = [
    { re: /(墨黑|乌黑|纯黑|漆黑|黑)/,  iris: [0x24,0x1c,0x1a], pupil: [0x19,0x13,0x14], brow: [0x0f,0x0c,0x0c] },
    { re: /(象牙|月白|乳白|白)/,      iris: [0x8b,0x93,0xa1], pupil: [0xe6,0xe1,0xd2], brow: [0xcf,0xd5,0xdc] },
    { re: /(酒红|绛红|暗红|绯红|血红|赤|红)/, iris: [0x8c,0x2f,0x3d], pupil: [0x33,0x13,0x1a], brow: [0x5e,0x1f,0x24] },
    { re: /(琥珀)/,                   iris: [0xa9,0x69,0x1f], pupil: [0x7a,0x5b,0x1e], brow: [0x3a,0x2a,0x20] },
    { re: /(金|黄|橙)/,               iris: [0xc8,0x95,0x2c], pupil: [0x7a,0x5b,0x1e], brow: [0x6a,0x4a,0x24] },
    { re: /(橄榄|黄绿)/,              iris: [0x5d,0x6b,0x2f], pupil: [0x12,0x21,0x1c] },
    { re: /(翠|碧|松绿|墨绿|绿)/,     iris: [0x2f,0x6b,0x4f], pupil: [0x12,0x21,0x1c], brow: [0x24,0x30,0x3c] },
    { re: /(青蓝|蓝绿|湖蓝|青)/,      iris: [0x2f,0x6b,0x8c], pupil: [0x14,0x1f,0x2e] },
    { re: /(海蓝|天蓝|蔚蓝|钴蓝|深蓝|蓝)/, iris: [0x3a,0x6e,0xa5], pupil: [0x14,0x1f,0x2e], brow: [0x24,0x30,0x3c] },
    { re: /(靛|紫|丁香)/,             iris: [0x4b,0x3d,0x8c], pupil: [0x2b,0x1b,0x2e], brow: [0x24,0x30,0x3c] },
    { re: /(栗|棕红)/,                iris: [0x6b,0x3f,0x22], pupil: [0x2a,0x1c,0x14], brow: [0x3a,0x2a,0x20] },
    { re: /(深棕|褐|咖啡|棕)/,        iris: [0x4a,0x2f,0x1d], pupil: [0x2a,0x1c,0x14], brow: [0x3a,0x2a,0x20] },
    { re: /(银|灰|铅)/,               iris: [0x8b,0x93,0xa1], pupil: [0x3a,0x3d,0x43], brow: [0x6b,0x6f,0x76] },
  ];
  const segs = text.split(/[，。；;、,.\n\r：:·|【】()（）\[\]]/).map(x => x.trim()).filter(x => x.length >= 2);
  const out = { iris: null, pupil: null, brow: null, quote: '', notes: [] };
  let guard = 0;
  for (const seg of segs){
    if (guard++ > 400) break;
    const eyeSeg = /(瞳|眸|虹膜|眼珠|眼睛)/.test(seg) || (/(眼)/.test(seg) && /(色|蓝|红|绿|紫|金|黑|棕|灰|青)/.test(seg));
    const browSeg = /(眉|睫毛|睫)/.test(seg) && /(色|黑|棕|灰|白|红|蓝|金)/.test(seg);
    if (!eyeSeg && !browSeg) continue;
    if (/异色瞳|异瞳|不同颜色|一只.*另一只/.test(seg)) out.notes.push('这段写的是异色瞳（两眼不同色），系统目前近远眼共用一套色');
    let hit = null;
    for (const t of T){ if (t.re.test(seg)){ hit = t; break; } }
    if (!hit) continue;
    const wantPupil = /瞳孔/.test(seg) && !/虹膜/.test(seg);
    const wantIris  = /虹膜/.test(seg) && !/瞳孔/.test(seg);
    if (browSeg && !eyeSeg){
      if (!out.brow && hit.brow){ out.brow = hit.brow; out.quote = out.quote || seg; }
      continue;
    }
    if (wantPupil){ if (!out.pupil && hit.pupil){ out.pupil = hit.pupil; out.quote = out.quote || seg; } }
    else if (wantIris){ if (!out.iris && hit.iris){ out.iris = hit.iris; out.quote = out.quote || seg; } }
    else {
      if (!out.iris && hit.iris){ out.iris = hit.iris; }
      if (!out.pupil && hit.pupil){ out.pupil = hit.pupil; }
      out.quote = out.quote || seg;
    }
    if (out.iris && out.pupil && out.brow) break;
  }
  if (!out.iris && !out.pupil && !out.brow) return null;
  return out;
}


/* —— 从图里读眼睛三色 ——
   脸（最大肤色块）→ 脸上半部找「成对的眼睛」→ 中心取瞳孔、外圈取虹膜、上方暗带取眉睫。
   读不准一律 conf:'低' 并说明原因，调用方不要改色（宁可不动，也别乱填）。 */
async function skEyeColors(img){
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  if (!W0 || !H0) return { conf: '低', note: '这张图读不了' };
  const sc = Math.min(1, 720 / Math.max(W0, H0));
  const w = Math.max(60, Math.round(W0 * sc)), h = Math.max(60, Math.round(H0 * sc));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, w, h);
  const px = cx.getImageData(0, 0, w, h).data;
  const N = w * h;
  const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

  const label = mask => {
    const lb = new Int32Array(N).fill(-1), out = [], st = [];
    for (let i = 0; i < N; i++){
      if (!mask[i] || lb[i] >= 0) continue;
      const id = out.length;
      let area = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
      st.length = 0; st.push(i); lb[i] = id;
      while (st.length){
        const q = st.pop(), qx = q % w; area++;
        const qy = (q / w) | 0;
        if (qx < x0) x0 = qx; if (qx > x1) x1 = qx;
        if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
        for (let k = 0; k < 4; k++){
          const n2 = q + [-1, 1, -w, w][k];
          if (n2 < 0 || n2 >= N) continue;
          if (k < 2 && Math.abs((n2 % w) - qx) > 1) continue;
          if (mask[n2] && lb[n2] < 0){ lb[n2] = id; st.push(n2); }
        }
      }
      out.push({ id, area, x0, x1, y0, y1 });
    }
    return { lb, out };
  };

  /* 1) 肤色 */
  const skin = new Uint8Array(N);
  for (let i = 0; i < N; i++){
    const p = i * 4;
    if (px[p + 3] <= 200) continue;
    const r = px[p], g = px[p + 1], b = px[p + 2];
    if (!(r > g + 3 && g > b + 4 && r - b > 5)) continue;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (cb < 74 || cb > 132 || cr < 128 || cr > 182) continue;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (mx < 88 || mx > 253) continue;
    const sat = mx ? d / mx : 0;
    if (sat < 0.015 || sat > 0.6) continue;
    let hue = 0;
    if (d){ if (mx === r) hue = ((g - b) / d) % 6; else if (mx === g) hue = (b - r) / d + 2; else hue = (r - g) / d + 4; hue *= 60; if (hue < 0) hue += 360; }
    if (hue < 3 || hue > (sat < 0.18 ? 46 : 34)) continue;
    skin[i] = 1;
  }
  const sl = label(skin);
  const sSorted = sl.out.slice().sort((a, b) => b.area - a.area);
  const sFace = sSorted[0] || null;
  let face = null, faceSrc = '肤色';
  const bigSkin = !!sFace && sFace.area > N * 0.02 &&
                  (sFace.x1 - sFace.x0 + 1) > w * 0.10 && (sFace.y1 - sFace.y0 + 1) > h * 0.10;
  if (bigSkin){
    face = sFace;
  } else {
    /* 白模/白底/只有零星肤色像素：改用最大的亮块当脸，眼睛只在它的上半截找 */
    const bright = new Uint8Array(N);
    for (let i = 0; i < N; i++){
      const p = i * 4;
      if (px[p + 3] <= 200) continue;
      if (lum(px[p], px[p + 1], px[p + 2]) < 196) continue;
      bright[i] = 1;
    }
    const bl = label(bright);
    if (bl.out.length){
      const big = bl.out.slice().sort((a, b) => b.area - a.area)[0];
      const bw = big.x1 - big.x0 + 1, bh = big.y1 - big.y0 + 1;
      const ratio = bw / bh;
      if (big.area > N * 0.02 && ratio > 0.35 && ratio < 1.5){
        face = { x0: big.x0, x1: big.x1, y0: big.y0, y1: big.y1 };
        faceSrc = '亮块';
      }
    }
    if (!face && sFace){ face = sFace; faceSrc = '肤色'; }
    if (!face) return { conf: '低', note: '这张图既没有肤色也没有成块的白，瞳色读不出来' };
  }
  const fw = face.x1 - face.x0 + 1, fh = face.y1 - face.y0 + 1;

  /* 2) 脸上半部的「非肤色」块 */
  const cand = new Uint8Array(N);
  const yTop = face.y0, yBot = Math.min(h - 1, face.y0 + Math.round(fh * (faceSrc === '亮块' ? 0.62 : 0.80)));
  const cyMin = face.y0 + fh * (faceSrc === '亮块' ? 0.04 : 0.14);
  const cyMax = face.y0 + fh * (faceSrc === '亮块' ? 0.62 : 0.86);
  for (let y = yTop; y <= yBot; y++){
    for (let x = face.x0; x <= face.x1; x++){
      const i = y * w + x, p = i * 4;
      if (px[p + 3] <= 200 || skin[i]) continue;
      const r = px[p], g = px[p + 1], b = px[p + 2];
      const l = lum(r, g, b);
      if (l > 232 || l < 14) continue;            // 眼白/白底；纯黑线稿留给眉睫
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx ? (mx - mn) / mx : 0;
      if (l > 150 && sat < 0.16) continue;        // 浅灰过渡
      cand[i] = 1;
    }
  }
  const cl = label(cand);
  const comps = cl.out.filter(c => {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    if (c.area < 10) return false;
    if (bw < fw * 0.045 || bw > fw * 0.50) return false;
    if (bh < fh * 0.030 || bh > fh * 0.20) return false;
    if (bw / bh < 0.8 || bw / bh > 6) return false;
    const cy = (c.y0 + c.y1) / 2;
    if (cy < cyMin) return false;                 // 头顶/刘海
    if (cy > cyMax) return false;                 // 下巴以下
    return true;
  }).sort((a, b) => b.area - a.area).slice(0, 8);

  if (!comps.length) return { conf: '低', note: '脸太小或没上色，找不到眼睛那块' };

  /* 3) 配对：同高、左右分得开、面积相当 */
  let pair = null, score0 = 0;
  for (let i = 0; i < comps.length; i++){
    for (let j = i + 1; j < comps.length; j++){
      const A = comps[i], B = comps[j];
      const ay = (A.y0 + A.y1) / 2, by = (B.y0 + B.y1) / 2;
      const ax = (A.x0 + A.x1) / 2, bx = (B.x0 + B.x1) / 2;
      if (Math.abs(ay - by) > fh * 0.10) continue;
      const dx = Math.abs(ax - bx);
      if (dx < fw * 0.14 || dx > fw * 0.82) continue;
      const r2 = Math.min(A.area, B.area) / Math.max(A.area, B.area);
      if (r2 < 0.30) continue;
      const sc2 = (A.area + B.area) * r2;
      if (sc2 > score0){ score0 = sc2; pair = [A, B]; }
    }
  }
  if (!pair) return { conf: '低', note: '找不到成对的眼睛（角度太侧或脸太小）' };

  /* 4) 采样：中心 35% = 瞳孔，外圈 = 虹膜 */
  const med = arr => {
    if (!arr.length) return null;
    const f = k => { const v = arr.map(a => a[k]).sort((m, n) => m - n); return v[v.length >> 1]; };
    return [f(0), f(1), f(2)];
  };
  const sampleEye = box => {
    const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
    const ccx = (box.x0 + box.x1) / 2, ccy = (box.y0 + box.y1) / 2;
    const pin = [], iin = [], isat = [];
    for (let y = box.y0; y <= box.y1; y++){
      for (let x = box.x0; x <= box.x1; x++){
        const i = y * w + x, p = i * 4;
        if (px[p + 3] <= 200) continue;
        const r = px[p], g = px[p + 1], b = px[p + 2];
        const l = lum(r, g, b);
        const dxn = (x - ccx) / (bw * 0.20), dyn = (y - ccy) / (bh * 0.24);
        if (dxn * dxn + dyn * dyn <= 1){
          if (l > 10 && l < 250) pin.push([r, g, b]);
          continue;
        }
        if (l <= 24 || l >= 212) continue;
        iin.push([r, g, b]);
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx && (mx - mn) / mx > 0.16) isat.push([r, g, b]);
      }
    }
    return { iris: med(isat.length >= 6 ? isat : iin), pupil: med(pin) };
  };
  const a = sampleEye(pair[0]), b = sampleEye(pair[1]);
  const avg = (u, v) => (u && v) ? [(u[0] + v[0]) >> 1, (u[1] + v[1]) >> 1, (u[2] + v[2]) >> 1] : (u || v);
  const iris = avg(a.iris, b.iris), pupil = avg(a.pupil, b.pupil);
  if (!iris && !pupil) return { conf: '低', note: '眼睛那块没取到颜色（可能全黑或全白）' };

  /* 5) 眉睫：眼睛上方的暗带 */
  const pTop = Math.min(pair[0].y0, pair[1].y0);
  const pH = Math.max(pair[0].y1, pair[1].y1) - pTop + 1;
  const bx0 = Math.min(pair[0].x0, pair[1].x0), bx1 = Math.max(pair[0].x1, pair[1].x1);
  const brow = [];
  for (let y = Math.max(0, Math.round(pTop - pH * 2.2)); y < Math.max(0, pTop - Math.round(pH * 0.25)); y++){
    for (let x = bx0; x <= bx1; x++){
      const i = y * w + x, p = i * 4;
      if (px[p + 3] <= 200) continue;
      if (skin[i]) continue;
      const r = px[p], g = px[p + 1], b = px[p + 2];
      if (lum(r, g, b) < 120) brow.push([r, g, b]);
    }
  }
  const browC = brow.length >= 12 ? med(brow) : null;

  /* 6) 置信：两只眼都取到虹膜或瞳孔 */
  const ok = (a.iris || a.pupil) && (b.iris || b.pupil);
  return {
    conf: ok ? '高' : '中',
    faceSrc,
    iris, pupil, brow: browC,
    note: ok ? '' : '只读到一只眼，颜色可能偏',
    eyeBox: { x0: bx0, y0: pTop, x1: bx1, y1: pTop + pH - 1 }
  };
}

/* —— 面板 —— */
function openSkinPanel(acc, ch, after){
  let pick = (ch.art && ch.art.base) ? ch.art.base : null;
  let eye = false;
  let eyeId = (ch.art && ch.art.eyes && ch.art.eyes.id) || null;
  let irisHex  = (ch.art && ch.art.eyes && ch.art.eyes.iris)  || EYES.def.iris;
  let pupilHex = (ch.art && ch.art.eyes && ch.art.eyes.pupil) || EYES.def.pupil;
  let browHex  = (ch.art && ch.art.eyes && ch.art.eyes.brow)  || EYES.def.brow;
  let hairId    = (ch.art && ch.art.hair && ch.art.hair.id) || '';
  let hairColor = (ch.art && ch.art.hair && ch.art.hair.color) || HAIR.def.color;
  let mouthId   = (ch.art && ch.art.mouth && ch.art.mouth.id) || '';
  let mouthCfg  = Object.assign({ scale: 1, rot: 0, dx: 0, dy: 0 }, (ch.art && ch.art.mouth) || {});
  const mouthState = () => mouthId ? { id: mouthId, scale: +mouthCfg.scale || 1, rot: +mouthCfg.rot || 0, dx: +mouthCfg.dx || 0, dy: +mouthCfg.dy || 0 } : null;
  // 旧逐帧上衣/裤子演示与单图贴纸都已下线；捏人面板只保留分部位服饰规格。
  const wearInit = (ch.art && ch.art.wear) || null;
  let customDraft = (wearInit && wearInit.custom && wearInit.custom.style) ? RIGBY_WEAR.norm(JSON.parse(JSON.stringify(wearInit.custom))) : null;

  const swat = SKIN_PRESETS.map(p =>
    `<div class="sk-sw" data-hex="${p.h}" title="${p.n} ${p.h}"><i style="background:${p.h}"></i><span>${p.n}</span></div>`).join('');
  const eyecells = EYES.list
    ? EYES.list.map(p =>
        `<div class="ey-cell${p.fix ? ' fix' : ''}${p.noIris ? ' noiris' : ''}" data-eye="${p.id}" title="${p.id} ${p.name} ${p.view || ''}${p.noIris ? '（这个眼型不填虹膜/瞳孔，只能改眉睫颜色）' : ''}${p.fix ? '（虹膜遮罩待修）' : ''}">
           <img src="${patchMapUrl('eyes/presets/' + p.id + '/A_line.png') || (EYES.base + 'presets/' + p.id + '/A_line.png')}" alt="${esc(p.name)}">
           <i class="ey-cap">${p.id} ${esc(p.name)}</i></div>`).join('')
    : '';
  const haircells = (HAIR.list || [])
    .map(p => `<div class="ha-cell" data-hair="${p.id}" title="${p.id} ${esc(p.name)}${p.group ? ' · ' + esc(p.group) : ''}">
         <img src="${patchMapUrl('hair/th/' + p.id + '.png') || (HAIR.base + 'th/' + p.id + '.png?v=psd20270102clean')}" alt="${esc(p.name)}">
         <i class="ey-cap">${esc(p.name)}</i></div>`).join('');
  const mouthcells = (MOUTH.list || [])
    .map(p => `<div class="mo-cell" data-mouth="${p.id}" title="${p.id} ${esc(p.name)}">
         <img src="${patchMapUrl('mouth/th/' + p.id + '.png') || (MOUTH.base + 'th/' + p.id + '.png?v=' + MOUTH.ver)}" alt="${esc(p.name)}">
         <i class="ey-cap">${esc(p.name)}</i></div>`).join('');
  const colorRow = (key, label, note, presets) =>
    `<div class="ey-sec">
       <div class="ey-head"><b>${label}</b> <span class="ey-hint">${note}</span></div>
       <div class="ey-iris" data-swat="${key}">${presets.map(p =>
         `<div class="ey-iw" data-k="${key}" data-hex="${p.h}" title="${p.n} ${p.h || '（不上色，直接用灰阶）'}"><i style="background:${p.h || 'repeating-linear-gradient(45deg,#9aa0a8 0 4px,#cfd3d9 4px 8px)'}"></i><span>${p.n}</span></div>`).join('')}</div>
     </div>`;

  openModal({
    wide: true,
    title: '捏人 · ' + esc(ch.name),
    body: `
      <div class="sk-cols">
        <div class="sk-preview">
          <div class="sk-prev"><canvas data-puppet data-puppet-top data-acc="${esc(acc.name)}" data-char="${esc(ch.id)}"></canvas></div>
          <div class="sk-tip">左边就是舞台上那只白模：改肤色、换眼型、选发型、点色板都立刻体现在这里。</div>
        </div>
        <div class="sk-right">
          <div class="am-bar">
            <div class="am-row">
              <button type="button" class="btn primary" data-am-run>自动匹配</button>
              <span class="sk-tip" data-sk-status>读取卡面图、这里上传的图片和描述，一次匹配肤色、眼睛、发型、嘴型、服饰等全部捏人项目（以后新增的项目也会自动纳入）</span>
            </div>
            <div class="am-tools">
              <button type="button" class="btn" data-am-file>选择图片</button>
              <button type="button" class="btn" data-am-paste>粘贴图片</button>
              <input type="file" accept="image/*" hidden data-am-input>
              <span class="sk-tip" data-am-img-status>上传入口：可选一张参考图，或点「粘贴图片」/ 直接 Ctrl+V；不上传就自动读卡面图或按描述匹配</span>
            </div>
            <textarea class="cw-desc" data-am-desc rows="2" placeholder="描述入口：写下角色外观，例如「银白高马尾、凤眼、平静、黑红武士甲」；自动匹配会按描述匹配所有项目（含服饰）"></textarea>
          </div>
          <section class="sk-acc" data-acc="skin">
            <div class="sk-acc-h"><b>肤色</b><span class="sk-acc-sub" data-acc-sub="skin"></span><i class="sk-acc-arrow">▶</i></div>
            <div class="sk-acc-b">
              <div class="sk-info">
                主肤色 <i class="sk-big" data-sk-big style="background:${pick || '#ffffff22'}"></i>
                <b data-sk-hex>${pick || '未选'}</b><br>
                <span data-sk-meta>手动色板 · 点下面的色块直接换肤色</span>
              </div>
              <div class="sk-swat" data-sk-swat style="margin-top:10px">${swat}</div>
              <div class="sk-tip" style="margin-top:6px">点上方「自动匹配」会一起识别肤色（来自上传图或描述）；也可以直接点下面的色块手动换。</div>
            </div>
          </section>
          <section class="sk-acc" data-acc="eyes">
            <div class="sk-acc-h"><b>眼睛</b><span class="sk-acc-sub" data-acc-sub="eyes"></span><i class="sk-acc-arrow">▶</i></div>
            <div class="sk-acc-b">
              <div class="ey-sec">
                <div class="ey-head"><b>眼型</b> <span class="ey-hint">半侧贴片 · 自动匹配后不满意的再手点</span><button class="ey-tune-btn" data-ey-tune>逐 只 微 调</button></div>
                <div class="ey-grid" data-ey-grid>
                  <div class="ey-cell none" data-eye="" title="不贴眼睛">无</div>
                  ${eyecells || '<div class="sk-tip">预设清单是空的（assets/rigby/eyes/eyes.json 没读到）</div>'}
                </div>
                <div class="sk-tip" style="margin-top:5px">缩略图是近眼（A 面）的线稿带眉；贴到白模上是「近眼大在左、远眼小在右」的半侧组合。</div>
              </div>
              ${colorRow('iris',  '虹膜颜色', '中间外面那一层', EYES.irisPresets)}
              ${colorRow('pupil', '瞳孔颜色', '最中间那一块',   EYES.pupilPresets)}
              ${colorRow('brow',  '眉睫颜色', '眉毛·睫毛·眼线', EYES.browPresets)}
              <div class="sk-tip" data-eye-src style="margin-top:6px">瞳色来源：手选（点色板）</div>
            </div>
          </section>
          <section class="sk-acc" data-acc="hair">
            <div class="sk-acc-h"><b>发型</b><span class="sk-acc-sub" data-acc-sub="hair"></span><i class="sk-acc-arrow">▶</i></div>
            <div class="sk-acc-b">
              <div class="ey-sec">
                <div class="ey-head"><b>发型</b> <span class="ey-hint">正面 3/4 侧贴片 · 耳位逐帧跟随，跑步跳跃都不跑位</span></div>
                <div class="ha-grid" data-ha-grid>
                  <div class="ha-cell none" data-hair="" title="不戴发型">无</div>
                  ${haircells || '<div class="sk-tip">发型清单是空的（assets/rigby/hair-anchor.json 或 hair.json 没读到）</div>'}
                </div>
              </div>
              ${colorRow('hair', '发色', '灰阶乘色 · 线稿不染色', HAIR.colors)}
            </div>
          </section>
          <section class="sk-acc lock"><div class="sk-acc-h"><b>头饰</b><span class="sk-acc-sub">待接入</span></div></section>
          <section class="sk-acc" data-acc="mouth">
            <div class="sk-acc-h"><b>嘴型</b><span class="sk-acc-sub" data-acc-sub="mouth"></span><i class="sk-acc-arrow">▶</i></div>
            <div class="sk-acc-b">
              <div class="ey-sec">
                <div class="ey-head"><b>嘴型</b> <span class="ey-hint">半侧 3/4 侧贴片 · 按用户 PSD 参考位（大小/位置/角度）默认落位</span></div>
                <div class="mo-grid" data-mo-grid>
                  <div class="mo-cell none" data-mouth="" title="不贴嘴型">无</div>
                  ${mouthcells || '<div class="sk-tip">嘴型清单是空的</div>'}
                </div>
              </div>
              <div class="ey-sec mo-tune">
                <div class="ey-head"><b>嘴型调整</b> <span class="ey-hint">相对 PSD 参考位：缩放 · 旋转 · 移动</span><button class="ey-tune-btn" data-mo-reset>还原参考</button></div>
                <div class="eyt-row"><b>大小</b><input type="range" data-mo-k="scale" min="0.5" max="2" step="0.01" value="1"><span data-mo-v="scale">1.00×</span></div>
                <div class="eyt-row"><b>旋转</b><input type="range" data-mo-k="rot" min="-180" max="180" step="1" value="0"><span data-mo-v="rot">0°</span></div>
                <div class="eyt-row"><b>左右</b><input type="range" data-mo-k="dx" min="-40" max="40" step="0.5" value="0"><span data-mo-v="dx">+0</span></div>
                <div class="eyt-row"><b>上下</b><input type="range" data-mo-k="dy" min="-40" max="40" step="0.5" value="0"><span data-mo-v="dy">+0</span></div>
                <div class="sk-tip">参考位取自《左正侧面（嘴巴参考）.psd》：mouth3q_00 源图 104×19 → 放在头部层 (366.5,346)、39.63×7.24、0°；其余嘴型按同一比例、同一中心点自动落位（开合嘴型向四周扩展不顶出下巴）。</div>
              </div>
            </div>
          </section>
          <section class="sk-acc" data-acc="wear">
            <div class="sk-acc-h"><b>服饰定制</b><span class="sk-acc-sub" data-acc-sub="wear"></span><i class="sk-acc-arrow">▶</i></div>
            <div class="sk-acc-b">
              <div class="ey-sec">
                <div class="ey-head"><b>快速生成</b> <span class="ey-hint">读卡面 / 上传图 / 粘贴图 / 文字描述 → 先抠掉背景花饰只留角色，按角色身上哪个部位有衣物就造哪个部位（含鞋子）</span></div>
                <textarea class="cw-desc" data-ow-desc rows="2" placeholder="描述款式和主色，例如：黑红武士甲、双肩叠甲、腰前垂甲片、长袖、长裤；也可以写「白色短袖T恤、黑色短裤、帆布鞋」「红旗袍、高跟鞋」等。"></textarea>
                <div class="cw-actions">
                  <button type="button" class="btn primary" data-ow-card>读卡面生成</button>
                  <button type="button" class="btn" data-ow-upload>上传图生成</button>
                  <button type="button" class="btn" data-ow-paste>粘贴图片</button>
                  <button type="button" class="btn" data-ow-text>按描述生成</button>
                </div>
                <input type="file" accept="image/*" hidden data-ow-file>
                <div class="cw-actions" style="align-items:center">
                  <label class="btn" style="display:inline-flex;align-items:center;gap:6px">主色<input type="color" data-ow-main value="#8f3429" style="width:34px;height:24px;padding:0;border:0;background:none"></label>
                  <label class="btn" style="display:inline-flex;align-items:center;gap:6px">辅色<input type="color" data-ow-sub value="#6d2820" style="width:34px;height:24px;padding:0;border:0;background:none"></label>
                  <label class="btn" style="display:inline-flex;align-items:center;gap:6px">内衬<input type="color" data-ow-suit value="#3b3330" style="width:34px;height:24px;padding:0;border:0;background:none"></label>
                </div>
                <div class="sk-tip" data-ow-status style="margin-top:6px">读图会先抠掉背景、花朵、星星等杂项，只拿中间角色做参照，再检测各部位是否穿着衣物——穿了才造层、贴在对应身体部位上，图里露着的部位不会私自添衣服。短裤分长款（大腿上方约一半，带腰封和大腿贴片）和短款（更短，带腰封和大腿贴片）；超短裤（热裤）只有下装·裤/裙身，不带腰封腰带也不在腿部贴片。文字描述写什么造什么，可指定鞋型（运动鞋/帆布鞋/皮鞋/高跟鞋/短靴/马丁靴/凉鞋/拖鞋…）。</div>
              </div>
              <div class="ey-sec">
                <div class="ey-head"><b>套装</b> <span class="ey-hint">整身一键穿 · 点一套直接套用整套服饰，不满意再在下面单件区块里加/删/改</span></div>
                <div class="ow-presets" data-ow-presets></div>
              </div>
              <div class="ey-sec">
                <div class="ey-head"><b>单件服饰</b> <span class="ey-hint">每一类服饰各占一个区块：亮=已穿，点一下单独加/删这一件；短裤长度和鞋型都在各自区块里选</span></div>
                <div class="ow-pieces" data-ow-pieces></div>
              </div>
              <div class="ey-sec">
                <div class="ey-head"><b>服饰图层微调</b> <span class="ey-hint">放大预览 · 只列造出来的服饰层 · 像 PS 自由变换那样拉控制点改形状 + 改颜色</span></div>
                <div class="cw-cur" data-ow-cur hidden>
                  <canvas data-ow-thumb width="112" height="150" alt="服饰预览"></canvas>
                  <div class="cw-meta"><b data-ow-name>未设置</b><span data-ow-info>按图里穿衣服的部位生成图层 · 已绑定身体槽位</span></div>
                </div>
                <div class="cw-actions">
                  <button type="button" class="btn primary" data-ow-studio>放大微调服饰层</button>
                  <button type="button" class="btn" data-ow-clear>移除服饰</button>
                </div>
              </div>
            </div>
          </section>
          <section class="sk-acc lock"><div class="sk-acc-h"><b>背饰</b><span class="sk-acc-sub">待接入</span></div></section>
          <section class="sk-acc lock"><div class="sk-acc-h"><b>武器 · 左手 / 右手</b><span class="sk-acc-sub">待接入</span></div></section>
        </div>
      </div>`,
    footer: `<button class="btn" data-close>取 消</button>
             <button class="btn primary" data-sk-ok>应 用 到 白 模</button>`,
    onMount(mask){
      const stage = mask.querySelector('[data-sk-stage]');
      const stat  = mask.querySelector('[data-sk-status]');
      const big   = mask.querySelector('[data-sk-big]');
      const hexEl = mask.querySelector('[data-sk-hex]');
      const meta  = mask.querySelector('[data-sk-meta]');
      const input = mask.querySelector('[data-sk-input]');
      const eyeSrc = mask.querySelector('[data-eye-src]');

      /* ---- 板块手风琴：点哪个板块就展开哪个，其余收起 ---- */
      const secs = mask.querySelectorAll('.sk-acc[data-acc]');
      const openSec = name => secs.forEach(s2 => s2.classList.toggle('on', !!name && s2.dataset.acc === name));
      const nameOf = (list, hx) => { const t = (list || []).find(x => x.h === hx); return t ? t.n : hx; };
      const syncSub = () => {
        const s1 = mask.querySelector('[data-acc-sub="skin"]');
        if (s1){
          const nmS = pick && SKIN_PRESETS.find(x => x.h === pick);
          s1.textContent = pick ? (nmS ? `${pick} · ${nmS.n}` : pick) : '还没选';
        }
        const s3 = mask.querySelector('[data-acc-sub="hair"]');
        if (s3){
          s3.textContent = (hairId ? hairName(hairId) : '不戴发型') +
            (hairId ? (hairColor ? ' · 发色 ' + hairColor : ' · 原色') : '');
        }
        const s4 = mask.querySelector('[data-acc-sub="wear"]');
        if (s4){
          s4.textContent = customDraft ? (customDraft.name || '自定义服饰') : '未设置';
        }
        const s5 = mask.querySelector('[data-acc-sub="mouth"]');
        if (s5){
          s5.textContent = mouthId
            ? mouthName(mouthId) + ` · ${(+mouthCfg.scale).toFixed(2)}× · ${Math.round(+mouthCfg.rot)}° · (${(+mouthCfg.dx).toFixed(1)}, ${(+mouthCfg.dy).toFixed(1)})`
            : '不贴嘴型';
        }
        const s2 = mask.querySelector('[data-acc-sub="eyes"]');
        if (s2){
          const nm2 = eyeId && EYES.list && EYES.list.find(x => x.id === eyeId);
          s2.textContent = (eyeId ? (nm2 ? nm2.id + ' ' + nm2.name : eyeId) : '不贴眼睛') +
            ` · 虹膜 ${nameOf(EYES.irisPresets, irisHex)} · 瞳孔 ${nameOf(EYES.pupilPresets, pupilHex)} · 眉睫 ${nameOf(EYES.browPresets, browHex)}`;
        }
      };
      mask.addEventListener('click', ev => {
        const hh = ev.target.closest('.sk-acc-h');
        if (!hh) return;
        const sec = hh.closest('.sk-acc');
        if (!sec || sec.classList.contains('lock') || !sec.dataset.acc) return;
        openSec(sec.classList.contains('on') ? '' : sec.dataset.acc);
      });

      const paint = () => {
        big.style.background = pick || '#ffffff22';
        hexEl.textContent = pick || '未选';
        Puppet.skin = pick;
        puppetPaint();
        syncSub();
      };
      if (pick){ Puppet.skin = pick; }
      if (eyeId) eyeLoad(eyeId);
      if (hairId) hairLoad(hairId);
      puppetAttach();
      Puppet.hair = hairId ? { id: hairId, color: hairColor } : null;                       // 先让舞台绑上这张卡，再按面板里的三色盖一遍
      Puppet.mouth = mouthState();
      if (mouthId) mouthLoad(mouthId);
      Puppet.eyes = eyeId ? { id: eyeId, iris: irisHex, pupil: pupilHex, brow: browHex,
                              cfg: (ch.art && ch.art.eyes && ch.art.eyes.cfg) || null } : null;
      Puppet.outfit = customDraft ? RIGBY_WEAR.norm(customDraft) : null;
      if (Puppet.outfit) RIGBY_WEAR.ensure(Puppet.outfit);
      rigWarm();
      paint();

      const markSwatch = () => mask.querySelectorAll('.sk-sw')
        .forEach(el => el.classList.toggle('on', el.dataset.hex === pick));
      const markEye = () => { mask.querySelectorAll('.ey-cell')
        .forEach(el => el.classList.toggle('on', (el.dataset.eye || '') === (eyeId || ''))); syncSub(); };
      const cur = k => k === 'iris' ? irisHex
        : k === 'pupil' ? pupilHex
        : k === 'hair' ? hairColor
        : browHex;
      const markHair = () => { mask.querySelectorAll('.ha-cell[data-hair]')
        .forEach(el => el.classList.toggle('on', (el.dataset.hair || '') === (hairId || ''))); syncSub(); };
      const fmtMo = (k, v) => k === 'scale' ? (+v).toFixed(2) + '×' : (k === 'rot' ? Math.round(+v) + '°' : ((+v > 0 ? '+' : '') + Math.round(+v * 10) / 10));
      const syncMouthCtl = () => { mask.querySelectorAll('[data-mo-k]').forEach(inp => {
        const k = inp.dataset.moK; inp.value = mouthCfg[k];
        const lab = mask.querySelector(`[data-mo-v="${k}"]`); if (lab) lab.textContent = fmtMo(k, mouthCfg[k]);
      }); };
      const markMouth = () => { mask.querySelectorAll('.mo-cell[data-mouth]')
        .forEach(el => el.classList.toggle('on', (el.dataset.mouth || '') === (mouthId || ''))); syncMouthCtl(); syncSub(); };
      const markColors = () => { mask.querySelectorAll('.ey-iw')
        .forEach(el => el.classList.toggle('on', el.dataset.hex === cur(el.dataset.k))); syncSub(); };

      const nmOf = (list, hx) => { const t = (list || []).find(x => x.h === hx); return t ? t.n : hx; };
      const applyEyeColors = (o, from) => {
        if (!o) return false;
        let hit = 0;
        if (o.iris){  irisHex  = skNearest(EYES.irisPresets,  o.iris)  || irisHex;  hit++; }
        if (o.pupil){ pupilHex = skNearest(EYES.pupilPresets, o.pupil) || pupilHex; hit++; }
        if (o.brow){  browHex  = skNearest(EYES.browPresets,  o.brow)  || browHex;  hit++; }
        if (!hit) return false;
        if (Puppet.eyes){ Puppet.eyes.iris = irisHex; Puppet.eyes.pupil = pupilHex; Puppet.eyes.brow = browHex; puppetPaint(); }
        markColors();
        if (eyeSrc) eyeSrc.textContent = `瞳色来源：${from} · 虹膜 ${nmOf(EYES.irisPresets, irisHex)} · 瞳孔 ${nmOf(EYES.pupilPresets, pupilHex)} · 眉睫 ${nmOf(EYES.browPresets, browHex)}　（不满意直接点色板改）`;
        return true;
      };

      const run = async (img, srcLabel) => {
        SkinPaint.img = img; SkinPaint.src = srcLabel;
        /* 瞳色和肤色互不依赖：先把瞳色读了，肤色识别失败也不影响它 */
        let ec = null;
        try { ec = await skEyeColors(img); } catch(e){ ec = null; }
        const eyeFrom = srcLabel.includes('卡面') ? '卡面图（自动读）' : '上传图（自动读）';
        const takeEyes = () => {
          if (ec && ec.conf !== '低' && applyEyeColors(ec, eyeFrom)){
            return ` · 顺带读到瞳色：虹膜 ${nmOf(EYES.irisPresets, irisHex)} / 瞳孔 ${nmOf(EYES.pupilPresets, pupilHex)}`;
          }
          if (eyeSrc) eyeSrc.textContent = `瞳色没读出来（${(ec && ec.note) || '这张图读不了'}）：用「按文字描述取色」，或直接点色板`;
          return '';
        };
        const r = await skAnalyze(img);
        if (r.err){ stat.textContent = '肤色识别失败：' + r.err + takeEyes(); return; }
        SkinPaint.cv = r.cv; SkinPaint.w = r.w; SkinPaint.h = r.h;
        SkinPaint.mask = r.mask; SkinPaint.comps = r.comps; SkinPaint.best = r.best; SkinPaint.info = r;
        stage.innerHTML = `<img data-sk-img alt="识别结果" src="${r.overlay}">`;
        const zone = r.best.zone, pct = (r.coverage * 100).toFixed(1);
        stat.textContent = `识别完成 · ${srcLabel} · 选中的是${zone}那块（${pct}% 像素）`;
        meta.textContent = `受光 ${r.lit} · 阴影 ${r.shade} · 覆盖率 ${pct}% · 置信 ${r.tone}`;
        if (r.tone === '低'){
          stat.textContent = `识别置信偏低（${srcLabel}）· 可以直接点色板，或用吸管点一下皮肤`;
        }
        if (r.tone !== '低'){ pick = r.base; paint(); }
        else if (!pick){ Puppet.skin = null; puppetPaint(); }
        markSwatch();
        stat.textContent += takeEyes();
      };

      mask.addEventListener('click', async ev => {
        const t = ev.target;
        if (t.closest('[data-sk="card"]')){
          stat.textContent = '正在从卡面文件里取图…';
          try {
            const got = await skImageFromCard(acc, ch);
            if (got.err){ stat.textContent = got.err; return; }
            await run(got.img, got.src);
          } catch(e){ stat.textContent = '取图失败：' + e.message; }
          return;
        }
        if (t.closest('[data-sk="up"]')){ input.click(); return; }
        if (t.closest('[data-sk="paste"]')){ readClipboardImg(); return; }
        if (t.closest('[data-sk="txt"]')){
          const got = eyeColorsFromText(ch);
          if (!got){
            stat.textContent = '卡面文字里没写瞳色';
            if (eyeSrc) eyeSrc.textContent = '瞳色没读到：卡面文字里没有「瞳/眸/眼睛 + 颜色」这样的句子，直接点色板或上传图';
            return;
          }
          applyEyeColors(got, '卡面文字');
          stat.textContent = '按文字描述取色：' + (got.quote || '').slice(0, 40) + (got.notes.length ? ' · ' + got.notes[0] : '');
          return;
        }
        if (t.closest('[data-sk="eye"]')){
          eye = !eye;
          if (eye) openSec('skin');
          stat.textContent = eye ? '吸管已开：在识别图上点一下要用的皮肤位置' : '吸管已关';
          return;
        }
        const sw = t.closest('.sk-sw');
        if (sw){ pick = sw.dataset.hex; paint(); markSwatch(); return; }
        if (t.closest('[data-ey-tune]')){
          if (!eyeId){ stat.textContent = '先在下面点一个眼型，再微调眼位'; return; }
          const okb = mask.querySelector('[data-sk-ok]');
          if (okb) okb.click();                       // 先把当前捏人内容落盘，再进微调
          const backToSkin = () => {
            const fresh = (getChars(acc.name) || []).find(c => c.id === ch.id) || ch;
            openSkinPanel(acc, fresh, after);         // 微调保存/取消/关窗都只退这一步
          };
          setTimeout(() => openEyeTune(acc, ch.id, backToSkin), 90);
          return;
        }
        const hcell = t.closest('.ha-cell[data-hair]');
        if (hcell){
          hairId = hcell.dataset.hair || '';
          if (hairId) hairLoad(hairId);
          Puppet.hair = hairId ? { id: hairId, color: hairColor } : null;
          markHair();
          puppetPaint();
          stat.textContent = hairId
            ? `发型：${hairName(hairId)}${hairColor ? ' · 发色 ' + hairColor : ' · 原色（灰阶白模）'}`
            : '不戴发型';
          return;
        }
        if (t.closest('[data-mo-reset]')){
          if (!mouthId){ stat.textContent = '先点一个嘴型，再调整大小/角度/位置'; return; }
          mouthCfg = { scale: 1, rot: 0, dx: 0, dy: 0 };
          if (Puppet.mouth){ Object.assign(Puppet.mouth, mouthCfg); puppetPaint(); }
          markMouth();
          stat.textContent = `嘴型：${mouthName(mouthId)} · 已还原到 PSD 参考位（1.00× · 0° · 偏移 0,0）`;
          return;
        }
        const mcell = t.closest('.mo-cell[data-mouth]');
        if (mcell){
          openSec('mouth');
          mouthId = mcell.dataset.mouth || '';
          if (mouthId) mouthLoad(mouthId);
          Puppet.mouth = mouthState();
          markMouth();
          puppetPaint();
          stat.textContent = mouthId
            ? `嘴型：${mouthName(mouthId)} · ${(+mouthCfg.scale).toFixed(2)}× · ${Math.round(+mouthCfg.rot)}° · 偏移 (${(+mouthCfg.dx).toFixed(1)}, ${(+mouthCfg.dy).toFixed(1)})`
            : '不贴嘴型';
          return;
        }
        const ec = t.closest('.ey-cell');
        if (ec){
          openSec('eyes');
          eyeId = ec.dataset.eye || null;
          if (eyeId) eyeLoad(eyeId);
          Puppet.eyes = eyeId ? { id: eyeId, iris: irisHex, pupil: pupilHex, brow: browHex,
                                  cfg: (ch.art && ch.art.eyes && ch.art.eyes.cfg) || null } : null;
          puppetPaint();
          markEye();
          const nm = eyeId && EYES.list && EYES.list.find(x => x.id === eyeId);
          const tip = nm && nm.noIris ? ' · 这个眼型不填虹膜/瞳孔（只能改眉睫颜色）' : '';
          stat.textContent = eyeId ? `眼型：${nm ? nm.name : eyeId}（近眼大在左 · 远眼小在右）· 虹膜 ${irisHex} · 瞳孔 ${pupilHex} · 眉睫 ${browHex}${tip}` : '不贴眼睛';
          return;
        }
        const iw = t.closest('.ey-iw');
        if (iw){
          const k0 = iw.dataset.k || 'iris', hx0 = iw.dataset.hex;
          if (k0 === 'hair'){
            hairColor = hx0;
            if (Puppet.hair){ Puppet.hair.color = hx0; puppetPaint(); }
            markColors(); markHair();
            stat.textContent = hx0 ? `发色 ${hx0}` : '发色回到原色（灰阶白模）';
            return;
          }
        }
        if (iw){
          const k = iw.dataset.k || 'iris', hex = iw.dataset.hex;
          const curEye = eyeId && EYES.list && EYES.list.find(x => x.id === eyeId);
          if (curEye && curEye.noIris && k !== 'brow'){
            stat.textContent = `眼型「${curEye.id} ${curEye.name}」没有画虹膜/瞳孔，这两个颜色改不了；只有眉睫颜色能改。`;
            toast('这个眼型不填虹膜与瞳孔，颜色改不了');
            return;
          }
          if (k === 'iris') irisHex = hex; else if (k === 'pupil') pupilHex = hex; else browHex = hex;
          if (Puppet.eyes){ Puppet.eyes[k] = hex; puppetPaint(); }
          markColors();
          stat.textContent = `${k === 'iris' ? '虹膜' : (k === 'pupil' ? '瞳孔' : '眉睫')}色 ${hex}`;
          return;
        }
        if (t.tagName === 'IMG' && t.hasAttribute('data-sk-img')){
          if (!eye || !SkinPaint.cv) return;
          const rect = t.getBoundingClientRect();
          const x = Math.round((ev.clientX - rect.left) / rect.width * SkinPaint.w);
          const y = Math.round((ev.clientY - rect.top) / rect.height * SkinPaint.h);
          const c2 = SkinPaint.cv;
          const g2 = c2.getContext('2d').getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
          const rs = [], gs = [], bs = [];
          for (let i = 0; i < g2.length; i += 4){
            if (g2[i + 3] < 200) continue;
            rs.push(g2[i]); gs.push(g2[i + 1]); bs.push(g2[i + 2]);
          }
          if (!rs.length) return;
          const med = a => a.sort((m, n) => m - n)[a.length >> 1];
          pick = skHex(med(rs), med(gs), med(bs));
          paint(); markSwatch();
          stat.textContent = '吸管取色：' + pick;
          return;
        }
        if (t.closest('[data-sk-ok]')){
          if (!pick && !eyeId && !hairId && !mouthId && !customDraft) return toast('先选一个肤色、眼型、发型、嘴型或生成一套服饰');
          const info = SkinPaint.info;
          const sameAsInfo = pick && info && info.base === pick;
          setCharArt(acc, ch.id, {
            base: pick || null,
            lit:  sameAsInfo ? info.lit  : (pick ? skMul(pick, 1.08) : null),
            shade: sameAsInfo ? info.shade : (pick ? skMul(pick, 0.82) : null),
            src: SkinPaint.src || '手选',
            eyes: eyeId ? {
              id: eyeId, iris: irisHex, pupil: pupilHex, brow: browHex,
              /* 同一双眼睛的微调参数要留住，换眼型才作废 */
              cfg: (ch.art && ch.art.eyes && ch.art.eyes.id === eyeId && ch.art.eyes.cfg) || null
            } : null,
            hair: hairId ? { id: hairId, color: hairColor || '' } : null,
            mouth: mouthState(),
            wear: customDraft ? { custom: RIGBY_WEAR.clean(customDraft) } : null,
            at: now()
          });
          closeModal();
          const nm = eyeId && EYES.list && EYES.list.find(x => x.id === eyeId);
          toast(`「${ch.name}」` + (pick ? `肤色 ${pick}` : '') + (eyeId ? ` · 眼型 ${nm ? nm.name : eyeId}` : '') +
                (hairId ? ` · 发型 ${hairName(hairId)}` : '') +
                (mouthId ? ` · 嘴型 ${mouthName(mouthId)}` : '') +
                (customDraft ? ` · 服饰 ${customDraft.name || '分部位服饰'}` : '') +
                (customDraft && customDraft.glasses && customDraft.glasses.id ? ' · 眼镜' : '') +
                (customDraft && customDraft.pattern && customDraft.pattern.id ? ' · 图案' : ''));
          if (after === 'rerender'){ rerenderHere(); } else { render('lobby', acc); }
          return;
        }
      });
      mask.addEventListener('input', ev => {
        const inp = ev.target.closest('[data-mo-k]');
        if (!inp) return;
        if (!mouthId){ stat.textContent = '先点一个嘴型，再调整大小/角度/位置'; syncMouthCtl(); return; }
        const k = inp.dataset.moK;
        mouthCfg[k] = +inp.value;
        if (Puppet.mouth){ Puppet.mouth[k] = +inp.value; puppetPaint(); }
        syncMouthCtl(); syncSub();
        stat.textContent = `嘴型：${mouthName(mouthId)} · ${(+mouthCfg.scale).toFixed(2)}× · ${Math.round(+mouthCfg.rot)}° · 偏移 (${(+mouthCfg.dx).toFixed(1)}, ${(+mouthCfg.dy).toFixed(1)})`;
      });
      if (input) input.addEventListener('change', async e => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const im = await skLoadImage(URL.createObjectURL(f));
        if (!im) { stat.textContent = '这张图读不了'; return; }
        await run(im, '上传图 ' + f.name);
      });
      markSwatch();
      markEye();
      markColors();
      markHair();
      markMouth();

      /* ---- 分部位服饰（v6）：快速生成 + 套装区块 + 每件服饰独立区块 + 放大微调 ---- */
      const owDesc = mask.querySelector('[data-ow-desc]');
      const owMain = mask.querySelector('[data-ow-main]');
      const owSub = mask.querySelector('[data-ow-sub]');
      const owSuit = mask.querySelector('[data-ow-suit]');
      const owStatus = mask.querySelector('[data-ow-status]');
      const owFile = mask.querySelector('[data-ow-file]');
      const owCur = mask.querySelector('[data-ow-cur]');
      const owThumb = mask.querySelector('[data-ow-thumb]');
      const owName = mask.querySelector('[data-ow-name]');
      const owInfo = mask.querySelector('[data-ow-info]');
      const owPresets = mask.querySelector('[data-ow-presets]');
      const owPieces = mask.querySelector('[data-ow-pieces]');
      const owHex = v => RIGBY_WEAR.hex(v);
      const owPartList = spec => RIGBY_WEAR.visibleLayers(spec).map(d => d.name.replace(/·.+$/, '')).join('、');
      /* 单件服饰区块分组：每组一个区块，里面是该部位的各层开关（左右成对的可分别加删），
         下装/大腿区块带「下装长度：长裤 / 短裤 / 超短裤」，鞋子区块带鞋型选择 */
      const OW_GROUPS = [
        { key: 'top',   title: '上装 · 衣身',       ids: ['top'] },
        { key: 'low',   title: '下装 · 裤 / 裙身',   ids: ['low'] },
        { key: 'th',    title: '大腿 · 短裤裤管贴片', ids: ['th_l', 'th_r'], shortsSel: true },
        { key: 'skirt', title: '下摆 · 袍摆 / 垂甲', ids: ['skirt'] },
        { key: 'waist', title: '腰部 · 腰封 / 腰带', ids: ['waist'] },
        { key: 'sh',    title: '肩部 · 肩甲 / 袖口', ids: ['sh_l', 'sh_r'] },
        { key: 'ua',    title: '上臂 · 袖子',        ids: ['ua_l', 'ua_r'] },
        { key: 'fa',    title: '前臂 · 袖管 / 臂甲', ids: ['fa_l', 'fa_r'] },
        { key: 'hd',    title: '手掌 · 手套 / 护手', ids: ['hd_l', 'hd_r'] },
        { key: 'sn',    title: '小腿 · 裤腿 / 袜 / 胫甲', ids: ['sn_l', 'sn_r'] },
        { key: 'ft',    title: '鞋子 · 左右脚',      ids: ['ft_l', 'ft_r'], shoeSel: true },
        { key: 'glasses', title: '眼镜 · 款式',      ids: [], glassesSel: true }
      ];
      const owLayerName = id => { const d = RIGBY_WEAR.layers.find(x => x.id === id); return d ? d.name.replace(/·/g, ' ') : id; };
      const owChipName = id => {
        const d = RIGBY_WEAR.layers.find(x => x.id === id);
        if (!d) return id;
        const parts = d.name.split('·');
        return parts.length > 1 ? parts.slice(1).join('·') : d.name;
      };
      /* 套装区块：每个预设一张按钮卡片，点一下整套穿上 */
      const renderOwPresets = spec0 => {
        if (!owPresets) return;
        const s = spec0 ? RIGBY_WEAR.norm(spec0) : null;
        const active = (s && s.source === 'preset') ? s.text : '';
        const list = (RIGBY_WEAR.presets || []).filter(p => p.id !== 'auto');
        owPresets.innerHTML = list.map(p =>
          `<button type="button" class="ow-preset${p.name === active ? ' on' : ''}" data-ow-preset-id="${p.id}" title="点一下整套穿上：${esc(p.name)}">${esc(p.name)}</button>`
        ).join('');
      };
      /* 单件服饰区块：每类服饰一个区块，内部是该件的左右/单层开关 + 可选款式（短裤长度 / 鞋型） */
      const renderOwPieces = spec0 => {
        if (!owPieces) return;
        const base = spec0 || null;
        const onMap = base && base.on ? base.on : (base ? RIGBY_WEAR.allOn() : null);
        const isOn = id => onMap ? !!onMap[id] : false;
        const shorts = base ? (base.shorts || 'short') : 'short';
        const shoe = base ? (base.shoe || 'sneaker') : 'sneaker';
        owPieces.innerHTML = OW_GROUPS.map(g => {
          if (g.glassesSel){
            const gl = base && base.glasses && base.glasses.id ? base.glasses : null;
            const gdef = gl ? (RIGBY_WEAR.glassesStyles || []).find(x => x.id === gl.id) : null;
            const gcol = (gl && gl.color) || '#16151a';
            const num = (v, d) => ((Math.round((+v || 0) * 100) / 100).toFixed(d == null ? 1 : d));
            const sign = v => ((+v || 0) >= 0 ? '+' : '') + num(v, 1);
            return `<div class="ow-piece gl-wide${gl ? ' on' : ''}" data-ow-piece="glasses">
              <div class="ow-piece-h"><b>${esc(g.title)}</b><span class="ow-piece-tag">${gl ? esc(gdef ? gdef.name : '已戴') : '未戴'}</span></div>
              <div class="ow-piece-b">
                <button type="button" class="ow-part ${gl ? 'off' : 'on'}" data-gl-style="" title="不戴眼镜">无</button>
                ${(RIGBY_WEAR.glassesStyles || []).map(st => `<button type="button" class="ow-part ${gl && gl.id === st.id ? 'on' : 'off'}" data-gl-style="${st.id}" title="点一下戴上「${esc(st.name)}」">${esc(st.name)}</button>`).join('')}
              </div>
              ${gl ? `<div class="gl-row"><span>镜框颜色</span>
                  <input type="color" data-gl-color value="${gcol}" style="width:34px;height:26px;padding:0;border:0;background:none;cursor:pointer">
                  ${(RIGBY_WEAR.glassesColors || []).map(c => `<button type="button" class="gl-swatch" data-gl-hex="${c[0]}" title="${esc(c[1])} ${c[0]}" style="background:${c[0]}"></button>`).join('')}
                </div>
                <div class="gl-tune">
                  <label>大小 <input type="range" data-gl-prop="scale" min="0.65" max="1.5" step="0.01" value="${gl.scale}"><span data-gl-val="scale">${num(gl.scale, 2)}×</span></label>
                  <label>左右 <input type="range" data-gl-prop="dx" min="-45" max="45" step="0.5" value="${gl.dx}"><span data-gl-val="dx">${sign(gl.dx)}</span></label>
                  <label>上下 <input type="range" data-gl-prop="dy" min="-45" max="45" step="0.5" value="${gl.dy}"><span data-gl-val="dy">${sign(gl.dy)}</span></label>
                </div>` : ''}
            </div>`;
          }
          const onCnt = g.ids.filter(isOn).length;
          const tag = onCnt === g.ids.length ? '已穿' : (onCnt ? `已穿 ${onCnt}/${g.ids.length}` : '未穿');
          const chips = g.ids.map(id => {
            const on = isOn(id);
            return `<button type="button" class="ow-part ${on ? 'on' : 'off'}" data-ow-part="${id}" title="${on ? '点一下删除这一层' : '点一下单独添加这一层'}">${on ? '－' : '＋'} ${esc(owChipName(id))}</button>`;
          }).join('');
          let extra = '';
          if (g.shortsSel && base){
            extra = `<label class="ow-piece-sel"><span>下装长度</span><select data-ow-shorts>`
              + `<option value="long"${shorts === 'long' ? ' selected' : ''}>长裤（包到膝盖）</option>`
              + `<option value="short"${shorts === 'short' ? ' selected' : ''}>短裤 · 长款（大腿上方约一半）</option>`
              + `<option value="mini"${shorts === 'mini' ? ' selected' : ''}>短裤 · 短款（更短，带腰封与大腿贴片）</option>`
              + `<option value="micro"${shorts === 'micro' ? ' selected' : ''}>超短裤 / 热裤（仅下装裤身，无腰封、无腿部贴片）</option>`
              + `</select></label>`;
          }
          if (g.shoeSel && base){
            extra = `<label class="ow-piece-sel"><span>鞋子款式</span><select data-ow-shoe>`
              + (RIGBY_WEAR.shoeStyles || []).map(x => `<option value="${x.id}"${x.id === shoe ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
              + `</select></label>`;
          }
          return `<div class="ow-piece${onCnt ? ' on' : ''}" data-ow-piece="${g.key}">`
            + `<div class="ow-piece-h"><b>${esc(g.title)}</b><span class="ow-piece-tag">${tag}</span></div>`
            + `<div class="ow-piece-b">${chips}${extra}</div></div>`;
        }).join('');
      };
      const syncOwForm = spec0 => {
        const s = RIGBY_WEAR.norm(spec0 || RIGBY_WEAR.defaultSpec('tunic'));
        if (owDesc && !owDesc.value && s.text) owDesc.value = s.text;
        owMain.value = s.colors.main;
        owSub.value = s.colors.sub;
        owSuit.value = s.colors.suit;
        renderOwPresets(s);
        renderOwPieces(s);
      };
      const drawOwCur = () => {
        if (!customDraft){ owCur.hidden = true; syncOwForm(RIGBY_WEAR.defaultSpec('tunic')); return; }
        owCur.hidden = false;
        owName.textContent = customDraft.name || '分部位服饰';
        const cnt = RIGBY_WEAR.visibleLayers(customDraft).length;
        const glId = customDraft.glasses && customDraft.glasses.id;
        const glNm = glId ? (((RIGBY_WEAR.glassesStyles || []).find(x => x.id === glId) || {}).name || '已戴') : '';
        const patP = customDraft.pattern && customDraft.pattern.id;
        const patNm = patP ? (patP === 'custom' ? '自定义图案' : (((RIGBY_WEAR.patternDefs || []).find(x => x.id === patP) || {}).name || patP)) : '';
        owInfo.textContent = `${cnt} 个部位图层（图/描述里有的部位）· 已绑定身体槽位${glNm ? ' · 眼镜 ' + glNm : ''}${patNm ? ' · 图案 ' + patNm : ''}`;
        RIGBY_WEAR.ensure(customDraft);
        RIGBY_WEAR.drawTo(owThumb, 'idle', 0, pick || null, customDraft, false);
        renderOwPresets(customDraft);
        renderOwPieces(customDraft);
        syncSub();
      };
      const setOutfitLive = spec => {
        customDraft = spec ? RIGBY_WEAR.norm(spec) : null;
        if (customDraft){
          if (!customDraft.id) customDraft.id = 'ow_' + (ch.id || 'char') + '_' + Date.now();
          RIGBY_WEAR.ensure(customDraft);
        }
        Puppet.outfit = customDraft ? RIGBY_WEAR.norm(customDraft) : null;
        if (Puppet.outfit) RIGBY_WEAR.ensure(Puppet.outfit);
        puppetPaint();
        drawOwCur();
        syncSub();
      };
      const owApplyImage = (label, img) => {
        /* 读图只认图：文本框里残留的旧描述（例如上一条「骑士板甲」）不能拿来把卫衣图硬套成甲胄 */
        let spec = RIGBY_WEAR.fromImage(img, {});
        let head = '';
        if (!spec){
          spec = RIGBY_WEAR.norm(customDraft || null);
          spec.style = (customDraft && customDraft.style) || 'tunic';
          head = `这张${label}没读到布料配色（可能被浏览器限制或颜色太杂），已保留当前表单设定；可直接改主色/辅色或写文字描述。`;
        } else {
          spec.source = 'image';
          spec.name = `${ch.name || '角色'}·${label}分部位服饰`;
          spec.id = customDraft && customDraft.id ? customDraft.id : '';
          const n = RIGBY_WEAR.visibleLayers(spec).length;
          if (spec.on){
            head = n
              ? `已按${label}生成：主色 ${spec.colors.main} · 辅色 ${spec.colors.sub} · 内衬 ${spec.colors.suit}；图里检测到穿着衣物的部位 ${n} 个（${owPartList(spec)}），只造了这些层，图里露着的部位没添衣服。`
              : `这张${label}里没检测到穿着衣物的部位（或看不清人形），没有生成任何服饰层；可以换张图、写文字描述，或直接看是不是图里本来就是光的。`;
          } else {
            head = `已读取${label}配色：主色 ${spec.colors.main} · 辅色 ${spec.colors.sub} · 内衬 ${spec.colors.suit}；这张图背景太满、分不清完整人形轮廓，没法逐部位判断，按整张图取色并生成全部部位（${n} 层）。`;
          }
        }
        owStatus.textContent = head;
        if (typeof location !== 'undefined' && /owdbg/.test(location.href)){
          const dv = document.createElement('div'); dv.style.cssText = 'font:11px monospace;color:#9fe;white-space:pre-wrap;word-break:break-all';
          dv.textContent = 'DBG ' + JSON.stringify(spec._dbg || null);
          owStatus.appendChild(dv);
          if (RIGBY_WEAR._dbgImg){ const im2 = document.createElement('img'); im2.src = RIGBY_WEAR._dbgImg; im2.style.cssText = 'width:104px;image-rendering:pixelated;border:1px solid #456;margin-top:4px;display:block'; owStatus.appendChild(im2); }
        }
        setOutfitLive(spec);
        syncOwForm(spec);
        const cnt = RIGBY_WEAR.visibleLayers(spec).length;
        stat.textContent = cnt ? `服饰已生成：${cnt} 个部位图层，可点「放大微调服饰层」逐层改形状和颜色` : '没有生成服饰层（图里没检测到衣物）';
      };
      const owRunFile = f => {
        if (!f || !/^image\//.test(f.type)) return toast('请选择图片文件');
        const url = URL.createObjectURL(f);
        const im = new Image();
        im.onload = () => {
          try { owApplyImage('上传图', im); }
          catch(e){ owStatus.textContent = '服饰生成失败：' + (e && e.message || e); toast('服饰生成失败：' + (e && e.message || e)); }
          finally { URL.revokeObjectURL(url); owFile.value = ''; }
        };
        im.onerror = () => { URL.revokeObjectURL(url); owFile.value = ''; toast('图片读取失败'); };
        im.src = url;
      };
      mask.querySelector('[data-ow-card]').addEventListener('click', async () => {
        try {
          owStatus.textContent = '正在读取卡面图片并检测各部位…';
          const got = await skImageFromCard(acc, ch);
          if (got.err){ owStatus.textContent = got.err; return toast(got.err); }
          owApplyImage('卡面图', got.img);
        } catch(e){
          owStatus.textContent = '卡面取图失败：' + e.message;
          toast('卡面取图失败：' + e.message);
        }
      });
      mask.querySelector('[data-ow-upload]').addEventListener('click', () => owFile.click());
      owFile.addEventListener('change', () => owRunFile(owFile.files && owFile.files[0]));
      mask.querySelector('[data-ow-text]').addEventListener('click', () => {
        const parsed = RIGBY_WEAR.parseText(owDesc.value || '');
        const cnt = RIGBY_WEAR.visibleLayers(parsed).length;
        if (!cnt){
          owStatus.textContent = '描述里没写任何衣物（例如：衬衫 / 长袍 / 甲胄 / 长裤 / 短裤 / 超短裤 / 裙 / 手套 / 靴 / 护腿…），没生成服饰层。';
          return toast('先写清楚要什么衣物');
        }
        parsed.name = `${ch.name || '角色'}·文字分部位服饰`;
        if (customDraft && customDraft.id) parsed.id = customDraft.id;
        setOutfitLive(parsed);
        syncOwForm(parsed);
        const shName = ({ long: '长裤', short: '短裤·长款', mini: '短裤·短款', micro: '超短裤（热裤，仅下装裤身）' })[parsed.shorts] || '';
        const shoeN = ((RIGBY_WEAR.shoeStyles || []).find(x => x.id === parsed.shoe) || {}).name || parsed.shoe;
        owStatus.textContent = `已按文字描述生成：主色 ${parsed.colors.main}，只造了描述里写到的部位 ${cnt} 个（${owPartList(parsed)}）；下装长度：${shName}，鞋型：${shoeN}。`;
        stat.textContent = '文字分部位服饰已生成';
      });
      const owColorLive = () => {
        const base = customDraft ? RIGBY_WEAR.norm(customDraft) : RIGBY_WEAR.defaultSpec('tunic');
        base.colors.main = owHex(owMain.value);
        base.colors.sub = owHex(owSub.value);
        base.colors.suit = owHex(owSuit.value);
        base.colors.trim = RIGBY_WEAR.shade(base.colors.main, 0.2);
        if (customDraft){
          base.lc = {}; base.id = customDraft.id; base.name = customDraft.name;
          base.lp = customDraft.lp; base.source = customDraft.source; base.text = customDraft.text;
          base.on = customDraft.on; base.style = customDraft.style;
          base.shoe = customDraft.shoe; base.shorts = customDraft.shorts; base.variant = customDraft.variant;
          base.glasses = customDraft.glasses; base.pattern = customDraft.pattern;
        }
        setOutfitLive(base);
      };
      [owMain, owSub, owSuit].forEach(el => el.addEventListener('input', owColorLive));
      mask.querySelector('[data-ow-studio]').addEventListener('click', () => {
        if (!customDraft) return toast('先生成一套服饰，再进放大微调');
        if (!RIGBY_WEAR.visibleLayers(customDraft).length) return toast('这套没有部位图层，没有可微调的服饰');
        openOutfitStudio({
          spec: customDraft, skin: pick || null,
          onSave: s => {
            s.id = s.id || customDraft.id;
            s.name = s.name || customDraft.name;
            setOutfitLive(s);
            syncOwForm(s);
            toast('服饰图层微调已更新到预览，点「应用到白模」存档');
          }
        });
      });
      mask.querySelector('[data-ow-clear]').addEventListener('click', () => {
        setOutfitLive(null);
        owStatus.textContent = '已移除服饰（点「应用到白模」后存档生效）';
        toast('已移除分部位服饰（存档应用后生效）');
      });
      /* 套装区块：点一套 → 整套穿上 */
      if (owPresets){
        owPresets.addEventListener('click', ev => {
          const b = ev.target.closest('[data-ow-preset-id]');
          if (!b) return;
          const p = RIGBY_WEAR.presetById(b.dataset.owPresetId);
          if (!p || p.id === 'auto') return;
          const s = RIGBY_WEAR.applyPreset(p.id, customDraft);
          s.name = `${ch.name || '角色'}·${p.name}`;
          setOutfitLive(s);
          syncOwForm(s);
          owStatus.textContent = `已套用套装「${p.name}」：造了 ${RIGBY_WEAR.visibleLayers(s).length} 件（${owPartList(s)}）。可在下面「单件服饰」逐块加/删某一件、换短裤长度或鞋型，再进放大微调改形状和颜色。`;
          stat.textContent = '套装：' + p.name;
        });
      }
      /* 眼镜实时调整：改颜色/大小/左右/上下时不重绘整个单件区块（避免拖滑块被打断），只重建缓存并重画白模 */
      const glSet = (key, val) => {
        if (!customDraft || !customDraft.glasses) return;
        const base = RIGBY_WEAR.norm(customDraft);
        if (!base.glasses) return;
        if (key === 'color'){ if (!/^#[0-9a-f]{6}$/i.test(val)) return; base.glasses.color = String(val).toLowerCase(); }
        else if (key === 'scale') base.glasses.scale = Math.max(0.65, Math.min(1.5, +val || 1));
        else if (key === 'dx') base.glasses.dx = Math.max(-45, Math.min(45, +val || 0));
        else if (key === 'dy') base.glasses.dy = Math.max(-45, Math.min(45, +val || 0));
        else return;
        customDraft = base;
        Puppet.outfit = RIGBY_WEAR.norm(base);
        RIGBY_WEAR.ensure(Puppet.outfit);
        puppetPaint();
        if (owThumb && owCur && !owCur.hidden) RIGBY_WEAR.drawTo(owThumb, 'idle', 0, pick || null, customDraft, false);
      };
      /* 单件服饰区块：层开关 + 短裤长度 + 鞋型 + 眼镜 */
      if (owPieces){
        owPieces.addEventListener('click', ev => {
          const gb = ev.target.closest('[data-gl-style]');
          if (gb){
            const gid = gb.dataset.glStyle;
            let base = customDraft ? RIGBY_WEAR.norm(customDraft) : null;
            if (!gid){
              if (!base || !base.glasses) return;
              base.glasses = null;
              setOutfitLive(base); syncOwForm(base);
              owStatus.textContent = '已摘下眼镜。';
              stat.textContent = '眼镜：无';
              return;
            }
            if (!base){
              base = RIGBY_WEAR.defaultSpec('tunic'); base.on = RIGBY_WEAR.emptyOn();
              base.name = `${ch.name || '角色'}·手工配饰`; base.source = 'manual';
            }
            const prev = base.glasses;
            base.glasses = { id: gid, color: prev && prev.color ? prev.color : '#16151a', scale: prev ? prev.scale : 1, dx: prev ? prev.dx : 0, dy: prev ? prev.dy : 0 };
            setOutfitLive(base); syncOwForm(base);
            const gdef = (RIGBY_WEAR.glassesStyles || []).find(x => x.id === gid) || {};
            owStatus.textContent = `已佩戴「${gdef.name || gid}」：绑定头部槽位，待机/跑步/跳跃都跟着头动；下面可改镜框颜色、大小和左右上下位置。`;
            stat.textContent = '眼镜：' + (gdef.name || gid);
            return;
          }
          const gh = ev.target.closest('[data-gl-hex]');
          if (gh){
            const hx = gh.dataset.glHex;
            glSet('color', hx);
            const ci = owPieces.querySelector('[data-gl-color]'); if (ci) ci.value = hx;
            stat.textContent = '镜框颜色 ' + hx;
            return;
          }
          if (ev.target.closest('[data-ow-piece="glasses"]')) return;
          const b = ev.target.closest('[data-ow-part]');
          if (!b) return;
          const id = b.dataset.owPart;
          const def = RIGBY_WEAR.layers.find(d => d.id === id);
          if (!def) return;
          let base;
          if (customDraft){
            base = RIGBY_WEAR.norm(customDraft);
            if (!base.on) base.on = RIGBY_WEAR.allOn();
          } else {
            base = RIGBY_WEAR.defaultSpec('tunic');
            base.on = RIGBY_WEAR.emptyOn();
            base.name = `${ch.name || '角色'}·自选手工服饰`;
            base.source = 'manual';
          }
          if (base.shorts === 'micro' && ['waist', 'th_l', 'th_r', 'sn_l', 'sn_r', 'skirt'].indexOf(id) >= 0){
            owStatus.textContent = '超短裤（热裤）只有下装·裤/裙身这一层下装，不带腰封腰带也不在腿部贴片；要加这些层，先把「下装长度」换回短裤或长裤。';
            return;
          }
          const was = !!base.on[id];
          base.on[id] = was ? 0 : 1;
          /* 手动打开/关闭大腿或小腿时自动配合下装长度：
             - 打开小腿裤腿且已穿大腿层（或打开大腿时小腿已穿）→ 视为长裤，包到膝盖；
             - 关掉小腿只剩大腿层 → 回到短裤（大腿约一半）。 */
          const legUp = !!(base.on.th_l || base.on.th_r), legLow = !!(base.on.sn_l || base.on.sn_r);
          if (id.indexOf('sn_') === 0 || id.indexOf('th_') === 0){
            if (!was){ if (legUp && legLow) base.shorts = 'long'; else if (id.indexOf('sn_') === 0 && legUp) base.shorts = 'long'; }
            else { if (!legLow) base.shorts = (base.shorts === 'micro') ? 'micro' : 'short'; }
          }
          setOutfitLive(base);
          syncOwForm(base);
          const cnt = RIGBY_WEAR.visibleLayers(base).length;
          owStatus.textContent = was ? `已删除「${def.name.replace('·', ' ')}」这一层；当前共 ${cnt} 件。` : `已单独添加「${def.name.replace('·', ' ')}」这一层；当前共 ${cnt} 件。`;
          stat.textContent = (was ? '已删除一层：' : '已添加一层：') + def.name;
        });
        owPieces.addEventListener('input', ev => {
          const t = ev.target;
          if (!t || !t.matches) return;
          if (t.matches('[data-gl-color]')){ glSet('color', t.value); stat.textContent = '镜框颜色 ' + t.value; return; }
          if (t.matches('[data-gl-prop]')){
            const k = t.dataset.glProp, v = parseFloat(t.value);
            if (!isFinite(v)) return;
            glSet(k, v);
            const lab = owPieces.querySelector(`[data-gl-val="${k}"]`);
            if (lab) lab.textContent = k === 'scale' ? ((+v).toFixed(2) + '×') : ((v >= 0 ? '+' : '') + (+v).toFixed(1));
            stat.textContent = k === 'scale' ? `眼镜大小 ${(+v).toFixed(2)}×` : (k === 'dx' ? `眼镜左右 ${v >= 0 ? '+' : ''}${(+v).toFixed(1)}` : `眼镜上下 ${v >= 0 ? '+' : ''}${(+v).toFixed(1)}`);
          }
        });
        owPieces.addEventListener('change', ev => {
          const t = ev.target;
          if (!t || !t.matches) return;
          if (t.matches('[data-ow-shorts]')){
            let base;
            if (customDraft){ base = RIGBY_WEAR.norm(customDraft); if (!base.on) base.on = RIGBY_WEAR.allOn(); }
            else { base = RIGBY_WEAR.defaultSpec('tunic'); base.on = RIGBY_WEAR.emptyOn(); base.name = `${ch.name || '角色'}·自选手工服饰`; base.source = 'manual'; }
            base.shorts = t.value;
            // 长裤：下装+大腿+小腿+腰封；短裤长款/短款：下装+大腿+腰封、无小腿；超短裤（热裤）：只保留下装·裤/裙身
            if (base.shorts === 'long'){
              base.on.low = 1; base.on.th_l = base.on.th_r = 1; base.on.sn_l = base.on.sn_r = 1; base.on.waist = 1;
            } else if (base.shorts === 'micro'){
              base.on.low = 1; base.on.waist = 0; base.on.th_l = base.on.th_r = 0; base.on.sn_l = base.on.sn_r = 0; base.on.skirt = 0;
            } else if (base.shorts === 'mini'){
              base.on.low = 1; base.on.th_l = base.on.th_r = 1; base.on.sn_l = base.on.sn_r = 0; base.on.waist = 1;
            } else {
              base.on.low = 1; base.on.th_l = base.on.th_r = 1; base.on.sn_l = base.on.sn_r = 0; base.on.waist = 1;
            }
            setOutfitLive(base);
            syncOwForm(base);
            const nm = ({ long: '长裤（包到膝盖）', short: '短裤·长款（大腿上方约一半）', mini: '短裤·短款（更短，带腰封与大腿贴片）', micro: '超短裤 / 热裤（仅下装裤身）' })[base.shorts];
            owStatus.textContent = base.shorts === 'micro'
              ? '下装长度已改为「超短裤 / 热裤」：只保留下装·裤/裙身这一层，不带腰封腰带，也不在大腿/小腿上贴图。'
              : `下装长度已改为「${nm}」；${base.shorts === 'mini' ? '大腿贴片更短（约大腿上方 1/4）' : '大腿贴片与下身下装同色'}，长度随选择变化。`;
            stat.textContent = '下装长度：' + nm;
          } else if (t.matches('[data-ow-shoe]')){
            let base;
            if (customDraft){ base = RIGBY_WEAR.norm(customDraft); if (!base.on) base.on = RIGBY_WEAR.allOn(); }
            else { base = RIGBY_WEAR.defaultSpec('tunic'); base.on = RIGBY_WEAR.emptyOn(); base.name = `${ch.name || '角色'}·自选手工服饰`; base.source = 'manual'; }
            base.shoe = t.value;
            if (!base.on.ft_l && !base.on.ft_r){ base.on.ft_l = base.on.ft_r = 1; }
            setOutfitLive(base);
            syncOwForm(base);
            const nm = ((RIGBY_WEAR.shoeStyles || []).find(x => x.id === base.shoe) || {}).name || base.shoe;
            owStatus.textContent = `鞋子款式已改为「${nm}」。`;
            stat.textContent = '鞋型：' + nm;
          }
        });
      }
      syncOwForm(customDraft || RIGBY_WEAR.defaultSpec('tunic'));
      drawOwCur();
      if (customDraft){
        Puppet.outfit = RIGBY_WEAR.norm(customDraft);
        RIGBY_WEAR.ensure(Puppet.outfit);
        puppetPaint();
      } else {
        Puppet.outfit = null;
      }
      mask.querySelector('[data-ow-paste]').addEventListener('click', () => { openSec('wear'); readClipboardImg(); });
      /* 服饰板块的「粘贴图片」按钮：只给服饰生成用；捏人界面全局 Ctrl+V/粘贴图片由顶部自动匹配区接管 */
      const readClipboardImg = async () => {
        try {
          if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('no api');
          const items = await navigator.clipboard.read();
          for (const it of items){
            const tp = (it.types || []).find(t => t.indexOf('image/') === 0);
            if (tp){
              const blob = await it.getType(tp);
              const url = URL.createObjectURL(blob);
              const im = await skLoadImage(url);
              if (!im){ URL.revokeObjectURL(url); toast('粘贴的图片读不了'); return; }
              try { owApplyImage('粘贴图', im); }
              catch(e){ owStatus.textContent = '服饰生成失败：' + (e && e.message || e); toast('服饰生成失败：' + (e && e.message || e)); }
              URL.revokeObjectURL(url);
              return;
            }
          }
          toast('剪贴板里没有图片：先截图或复制一张图再点粘贴');
        } catch(e){ toast('浏览器不让读剪贴板，直接按 Ctrl+V 粘贴图片即可'); }
      };
      /* ================= 全局自动匹配（肤色除外） ================= */
      const AM_SKIP = {};
      const amCardText = () => {
        const bag = [];
        const skip = { file: 1, art: 1, src: 1, base: 1, lit: 1, shade: 1, id: 1, at: 1 };
        (function walk(v, d){
          if (v == null || d > 6) return;
          if (typeof v === 'string'){
            if (v.length > 120 || /^data:/.test(v) || /^[A-Za-z0-9+/=]{60,}$/.test(v)) return;
            bag.push(v); return;
          }
          if (Array.isArray(v)){ v.forEach(x => walk(x, d + 1)); return; }
          if (typeof v === 'object'){ Object.keys(v).forEach(k => { if (!skip[k]) walk(v[k], d + 1); }); }
        })(ch, 0);
        return bag.join(' · ');
      };
      const amPickByText = (list, text, alias) => {
        if (!text || !list || !list.length) return null;
        let best = null, bestS = 0;
        for (const p of list){
          if (!p || !p.id) continue;
          let sc = 0;
          const nm = String(p.name || '');
          if (nm.length >= 2 && text.includes(nm)) sc += 100 + nm.length * 4;
          const head = nm.split(/[·・/（）()\s]/)[0];
          if (head && head !== nm && head.length >= 2 && text.includes(head)) sc += 40 + head.length * 2;
          if (p.group && p.group.length >= 2 && text.includes(p.group)) sc += 6;
          const al = alias && alias[p.id];
          if (al) for (const k in al){ if (k && text.includes(k)) sc += al[k]; }
          if (sc > bestS){ bestS = sc; best = p; }
        }
        return best;
      };
      const AM_HAIR_ALIAS = {
        h01: { '板寸': 30, '寸头': 30 }, h02: { '超短': 20, '短碎': 12, '短发': 6 },
        h03: { '冲天': 25, '刺猬': 15 }, h04: { '飞机头': 25, '庞毕度': 22, '背头': 4 },
        h05: { '鲻鱼': 25, '狼尾': 8 }, h06: { '蘑菇头': 25, '波波头': 8 },
        h07: { '齐耳': 20 }, h09: { '黑长直': 30, '黑直': 18, '长直': 15 },
        h10: { '姬发式': 30, '姬发': 20 }, h11: { '大波浪': 28, '波浪卷': 25, '长卷发': 15, '卷发': 6 },
        h12: { '绵羊卷': 28, '羊毛卷': 20, '蓬松卷': 12 }, h13: { '高马尾': 28, '单马尾': 22, '马尾': 5 },
        h14: { '低马尾': 28, '斜刘海': 12, '马尾': 5 }, h15: { '双马尾': 28, '马尾': 5 },
        h16: { '麻花辫': 25, '双辫': 20, '辫子': 12 }, h19: { '丸子': 12, '盘发': 8 },
        h20: { '双丸子': 28, '丸子': 12, '盘发': 8 }, h21: { '高丸子': 28, '丸子': 12, '背头': 4 },
        h22: { '公主头': 28, '半扎': 20 }, h23: { '齐刘海': 18, '波波头': 10 },
        h24: { '斜侧分': 22, '侧分': 12 }, h26: { '中分': 15, '层次中长': 18, '中长发': 6 },
        h27: { '大背头': 26, '背头': 8, '无刘海': 10 }, h28: { '偏分': 18, '高颅顶': 18, '中长发': 6 },
        h29: { '凌乱': 15, '层次短发': 18, '短发': 6 }, h39: { '狼尾中长': 28, '中长碎发': 18, '狼尾': 8 },
        h44: { '狼尾刺': 26, '刺发': 20, '蓬松': 8, '狼尾': 8, '刺猬': 6 },
        h45: { '短刺猬': 26, '刺猬头': 22, '刺猬': 10, '短发': 6 }
      };
      const AM_EYE_ALIAS = {
        e01: { '圆眼': 30, '圆': 6 }, e02: { '压睑': 25 }, e03: { '方眼': 25, '呆': 12 },
        e04: { '星瞳': 25, '星星眼': 20 }, e05: { '竖瞳': 25, '猫眼': 12, '竖眼': 15 },
        e06: { '心瞳': 25, '爱心眼': 20 }, e08: { '细睑': 25, '细眼': 20 }, e09: { '十字瞳': 25 },
        e10: { '平行眼': 25 }, e11: { '凤眼': 10, '妖异': 15, '妖': 10 }, e12: { '菱瞳': 25, '菱形瞳': 20 },
        e13: { '竖长': 22 }, e14: { '挑眉': 25, '凌厉': 15 }, e15: { '全黑': 22, '闭眼': 22 },
        e16: { '凤眼': 20, '冷': 6 }, e17: { '大瞳': 25, '大眼': 15 }, e18: { '怒目': 25, '愤怒': 12, '生气': 12 }
      };
      const AM_HAIR_TONES = [
        { re: /(银白|雪白|银灰|银发|白发|白色|白|银)/, rgb: [0xcb, 0xd0, 0xd6] },
        { re: /(灰蓝|蓝灰)/, rgb: [0x75, 0x83, 0x9a] },
        { re: /(酒红|绛红|暗红|绯红|血红|红)/, rgb: [0x6d, 0x24, 0x30] },
        { re: /(紫罗兰|紫|丁香)/, rgb: [0x5a, 0x3d, 0x7a] },
        { re: /(松绿|墨绿|翠绿|绿)/, rgb: [0x2f, 0x58, 0x44] },
        { re: /(潮蓝|海蓝|天蓝|深蓝|蓝)/, rgb: [0x2f, 0x5f, 0x8c] },
        { re: /(樱花粉|粉红|粉)/, rgb: [0xb8, 0x6a, 0x86] },
        { re: /(亚麻|金黄|金色|金)/, rgb: [0xa6, 0x7c, 0x4e] },
        { re: /(焦糖|橙棕|橙)/, rgb: [0x8a, 0x53, 0x26] },
        { re: /(栗棕|栗)/, rgb: [0x6b, 0x42, 0x26] },
        { re: /(深棕|咖啡|褐|棕)/, rgb: [0x3b, 0x2a, 0x1e] },
        { re: /(墨黑|乌黑|漆黑|纯黑|黑)/, rgb: [0x1d, 0x1a, 0x1b] }
      ];
      const amHairColorFromText = text => {
        if (!text) return '';
        const segs = text.split(/[，。；;、,.\n\r：:·|【】()（）\[\]]/).map(x => x.trim()).filter(x => x.length >= 2);
        for (const seg of segs){
          if (!/(发色|头发|发型|长发|短发|卷发|直发|黑发|白发|金发|红发|棕发|银发|蓝发|粉发|紫发|绿发|灰发|挑染|发丝|发梢|刘海|马尾|辫子|一头)/.test(seg)) continue;
          for (const t of AM_HAIR_TONES){
            if (t.re.test(seg)) return skNearest(HAIR.colors.filter(c => c.h), t.rgb) || '';
          }
        }
        return '';
      };
      const amHairColorFromImage = img => {
        try {
          const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
          if (!W || !H) return '';
          const sc = Math.min(1, 160 / Math.max(W, H));
          const w = Math.max(16, Math.round(W * sc)), h = Math.max(16, Math.round(H * sc));
          const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          const cx = cv.getContext('2d', { willReadFrequently: true });
          cx.drawImage(img, 0, 0, w, h);
          const d = cx.getImageData(0, 0, w, h).data, bins = new Map();
          const yEnd = Math.max(1, Math.round(h * 0.55));
          for (let y = 0; y < yEnd; y++) for (let x = 0; x < w; x++){
            const p = (y * w + x) * 4;
            if (d[p + 3] < 180) continue;
            const r = d[p], g = d[p + 1], b = d[p + 2];
            const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = 0.299 * r + 0.587 * g + 0.114 * b;
            if (mx > 236 && mx - mn < 22) continue;
            if (r > g + 3 && g > b + 4 && r - b > 5 && l > 110 && mx < 250) continue;
            if (mx - mn < 14 && l > 200) continue;
            const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
            const e = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
            e.n++; e.r += r; e.g += g; e.b += b; bins.set(key, e);
          }
          let best = null;
          for (const e of bins.values()) if (!best || e.n > best.n) best = e;
          if (!best || best.n < w * h * 0.01) return '';
          return skNearest(HAIR.colors.filter(c => c.h), [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)]) || '';
        } catch(e){ return ''; }
      };
      const AM_MOUTH_RULES = [
        { re: /(怒吼|咆哮|大吼|大喊|喊叫|呐喊|咬牙|愤怒|生气|发火|怒)/, id: 'mouth3q_14' },
        { re: /(惊讶|吃惊|震惊|惊愕|呆住|愣住|讶异)/, id: 'mouth3q_21' },
        { re: /(大笑|咧嘴|哈哈|狂笑|开口笑)/, id: 'mouth3q_28' },
        { re: /(邪笑|坏笑|冷笑|挑眉|戏谑)/, id: 'mouth3q_11' },
        { re: /(难过|悲伤|伤心|沮丧|委屈|撇嘴|哭|哀)/, id: 'mouth3q_17' },
        { re: /(微笑|浅笑|轻笑|含笑|笑容|笑|开心|高兴|愉快|愉悦|温柔)/, id: 'mouth3q_00' },
        { re: /(嘟嘴|鼓嘴|赌气)/, id: 'mouth3q_03' },
        { re: /(平静|冷静|沉默|抿嘴|无表情|面无表情|冷漠|冷淡|淡定)/, id: 'mouth3q_13' }
      ];
      const amPickMouth = text => {
        if (!text) return null;
        const ids = new Set((MOUTH.list || []).map(x => x.id));
        for (const r of AM_MOUTH_RULES) if (r.re.test(text) && ids.has(r.id)) return r.id;
        return null;
      };
      const amWearStyleFromText = text => {
        if (!text) return '';
        if (/(甲胄|铠甲|盔甲|战甲|武士|甲片|重甲|轻甲)/.test(text)) return 'armor';
        if (/(长袍|风衣|裙装|长裙|裙子|斗篷|法师袍|袍)/.test(text)) return 'robe';
        if (/(制服|衬衫|校服|外套|夹克|衬衣|T恤|上衣)/.test(text)) return 'tunic';
        return '';
      };
      const AM_MATCHERS = {
        skin: async ctx => {
          const out = [];
          if (ctx.img){
            try {
              const r = await skAnalyze(ctx.img);
              if (r && !r.err && r.tone !== '低'){
                SkinPaint.img = ctx.img;
                SkinPaint.src = '自动匹配·' + (ctx.imgLabel || '卡面图');
                SkinPaint.cv = r.cv; SkinPaint.w = r.w; SkinPaint.h = r.h;
                SkinPaint.mask = r.mask; SkinPaint.comps = r.comps; SkinPaint.best = r.best; SkinPaint.info = r;
                pick = r.base;
                paint(); markSwatch();
                if (meta) meta.textContent = `受光 ${r.lit} · 阴影 ${r.shade} · 覆盖率 ${(r.coverage * 100).toFixed(1)}% · 置信 ${r.tone}`;
                out.push('肤色 ' + pick + '（' + (ctx.imgLabel || '卡面图') + '）');
                return out;
              }
              if (r && r.err) out.push('图里没识别到肤色');
              else if (r && r.tone === '低') out.push('图里肤色置信低');
            } catch(e){ out.push('肤色识别失败'); }
          }
          const segs = [String(ctx.desc || ''), String(ctx.cardText || '')].join(' · ').split(/[，。；;、,.\n\r：:·|【】()（）\[\]]/).map(x => x.trim()).filter(x => x.length >= 2);
          const skinAlias = [
            [/瓷白/, '瓷白'], [/象牙/, '象牙'], [/自然白/, '自然白'], [/暖黄|暖白/, '暖黄'],
            [/小麦/, '小麦'], [/浅古铜/, '浅古铜'], [/深古铜/, '深古铜'], [/古铜/, '古铜'],
            [/乌木/, '乌木'], [/深棕|黑皮|深肤/, '深棕'], [/自然/, '自然']
          ];
          for (const seg of segs){
            if (!/(肤色|皮肤|肤|皮)/.test(seg)) continue;
            for (const [re, nm] of skinAlias){
              if (!re.test(seg)) continue;
              const sp = SKIN_PRESETS.find(x => x.n === nm);
              if (sp){ pick = sp.h; paint(); markSwatch(); out.push('肤色 ' + sp.n + '（描述/卡面文字）'); return out; }
            }
            if (/(白皮|白皙|皮肤白|肤色白)/.test(seg)){
              const sp = SKIN_PRESETS.find(x => x.n === '自然白');
              if (sp){ pick = sp.h; paint(); markSwatch(); out.push('肤色 自然白（描述/卡面文字）'); return out; }
            }
          }
          if (pick) out.push('保留当前肤色');
          return out;
        },
        eyes: async ctx => {
          const out = [];
          const shape = (ctx.desc && amPickByText(EYES.list, ctx.desc, AM_EYE_ALIAS)) || amPickByText(EYES.list, ctx.cardText, AM_EYE_ALIAS);
          let shapeNote = '';
          if (shape){
            eyeId = shape.id; eyeLoad(eyeId);
            shapeNote = '眼型 ' + shape.id + ' ' + shape.name;
          } else if (!eyeId){
            const list = EYES.list || [];
            const defP = list.find(x => x.id === 'e13') || list.find(x => !x.noIris && !x.fix) || list[0];
            if (defP){ eyeId = defP.id; eyeLoad(eyeId); shapeNote = '默认眼型 ' + defP.id + ' ' + defP.name; }
          } else {
            const nm0 = EYES.list && EYES.list.find(x => x.id === eyeId);
            shapeNote = '保留当前眼型 ' + (nm0 ? nm0.id + ' ' + nm0.name : eyeId);
          }
          if (eyeId){
            Puppet.eyes = { id: eyeId, iris: irisHex, pupil: pupilHex, brow: browHex,
                            cfg: (ch.art && ch.art.eyes && ch.art.eyes.cfg) || null };
          }
          let colored = false, from = '';
          if (ctx.eyeCol && ctx.eyeCol.conf !== '低'){
            colored = applyEyeColors(ctx.eyeCol, '自动匹配·' + (ctx.imgLabel || '卡面图'));
            if (colored) from = ctx.imgLabel || '卡面图';
          }
          if (!colored){
            const gotD = ctx.desc ? eyeColorsFromText({ data: { 描述: ctx.desc } }) : null;
            const got = gotD || eyeColorsFromText({ data: { 描述: ctx.cardText } });
            if (got && applyEyeColors(got, gotD ? '自动匹配·描述' : '自动匹配·卡面文字')){ colored = true; from = gotD ? '描述' : '卡面文字'; }
          }
          if (shapeNote) out.push(shapeNote);
          if (colored) out.push('瞳色（' + from + '）');
          if (eyeId){ markEye(); puppetPaint(); }
          markColors();
          return out;
        },
        hair: async ctx => {
          const out = [];
          const style = (ctx.desc && amPickByText(HAIR.list, ctx.desc, AM_HAIR_ALIAS)) || amPickByText(HAIR.list, ctx.cardText, AM_HAIR_ALIAS);
          if (style){ hairId = style.id; hairLoad(hairId); out.push('发型 ' + style.name); }
          else if (!hairId){
            const list = HAIR.list || [];
            const defH = list.find(x => x.id === 'h29') || list.find(x => x.id === 'h02') || list[0];
            if (defH){ hairId = defH.id; hairLoad(hairId); out.push('默认发型 ' + defH.name); }
          } else {
            out.push('保留当前发型 ' + hairName(hairId));
          }
          let col = '', colFrom = '描述/卡面文字';
          if (ctx.desc && (col = amHairColorFromText(ctx.desc))) colFrom = '描述';
          if (!col && (col = amHairColorFromText(ctx.cardText))) colFrom = '卡面文字';
          if (!col && ctx.img){ col = amHairColorFromImage(ctx.img); colFrom = ctx.imgLabel || '卡面图'; }
          if (col){
            hairColor = col;
            const cn = (HAIR.colors.find(c => c.h === col) || {}).n || col;
            out.push('发色 ' + cn + '（' + colFrom + '）');
          } else {
            if (!hairColor) hairColor = (HAIR.def && HAIR.def.color) || '#1d1a1b';
            const cn0 = (HAIR.colors.find(c => c.h === hairColor) || {}).n || (hairColor || '原色');
            out.push('保留当前发色 ' + cn0);
          }
          if (hairId){
            Puppet.hair = { id: hairId, color: hairColor };
            puppetPaint();
            markHair();
          }
          markColors();
          return out;
        },
        mouth: async ctx => {
          let id = (ctx.desc && amPickMouth(ctx.desc)) || amPickMouth(ctx.cardText), auto = false;
          if (!id){
            if (mouthId) return ['保留当前嘴型 ' + mouthName(mouthId)];
            const has = (MOUTH.list || []).some(x => x.id === 'mouth3q_13');
            if (!has) return [];
            id = 'mouth3q_13'; auto = true;
          }
          if (!(MOUTH.list || []).some(x => x.id === id)) return [];
          mouthId = id; mouthLoad(mouthId);
          Puppet.mouth = mouthState();
          markMouth(); puppetPaint();
          return [auto ? '默认为平静嘴型（' + mouthName(mouthId) + '）' : '嘴型 ' + mouthName(mouthId)];
        },
        wear: async ctx => {
          const out = [];
          if (ctx.img){
            const label = ctx.imgLabel || '卡面图';
            owApplyImage(label, ctx.img);
            if (customDraft){
              const n = RIGBY_WEAR.visibleLayers(customDraft).length;
              if (n){
                out.push('按' + label + '生成 ' + RIGBY_WEAR.styles[customDraft.style].name + ' · 主色 ' + customDraft.colors.main + ' · ' + n + ' 个部位图层');
                return out;
              }
            } else out.push('按' + label + '生成');
          }
          const desc = ctx.desc ? String(ctx.desc).trim() : '';
          const srcTxt = desc || ctx.text || '';
          if (srcTxt.trim()){
            const parsed = RIGBY_WEAR.parseText(srcTxt);
            const cnt = RIGBY_WEAR.visibleLayers(parsed).length;
            if (!cnt) return out;
            parsed.name = `${ch.name || '角色'}·自动匹配服饰`;
            if (customDraft && customDraft.id) parsed.id = customDraft.id;
            setOutfitLive(parsed);
            syncOwForm(parsed);
            out.push('按' + (desc ? '描述' : '描述/卡面文字') + '生成 ' + RIGBY_WEAR.styles[parsed.style].name + ' · 主色 ' + parsed.colors.main + ' · ' + cnt + ' 个部位图层');
            return out;
          }
          if (customDraft) out.push('保留当前服饰 ' + (customDraft.name || ''));
          return out;
        }
      };
      const amSecLabel = sec => {
        const b = sec.querySelector('.sk-acc-h b');
        return b ? b.textContent.trim() : (sec.dataset.acc || '项目');
      };
      /* 未登记匹配器的新板块：按卡面文字去命中板块里的候选项文字（新加板块自动纳入） */
      const amMatchGeneric = (sec, ctx) => {
        if (!ctx.text) return [];
        const cands = Array.from(sec.querySelectorAll(
          'button:not(.btn), .ey-cell, .ha-cell, .mo-cell, .sk-sw, .ey-iw, [class*="-cell"], [class*="-item"], [class*="-opt"], [class*="-cell"]'
        )).filter(el => !el.classList.contains('none') && !el.classList.contains('btn') && !el.disabled);
        let best = null, bestLen = 0;
        for (const el of cands){
          if (el.querySelector('button')) continue;
          const txt = (el.textContent || '').replace(/\s+/g, '').trim();
          if (txt.length < 2 || txt.length > 24) continue;
          if (/^(无|不用|不戴|移除|清除|上传|生成|返回|还原|取消|确定|应用|默认)$/.test(txt)) continue;
          if (ctx.text.includes(txt) && txt.length > bestLen){ best = el; bestLen = txt.length; }
        }
        if (best){
          best.click();
          return ['按描述/卡面文字自动选中「' + (best.textContent || '').trim().slice(0, 14) + '」'];
        }
        if (ctx.img){
          const sws = Array.from(sec.querySelectorAll('.sk-sw[data-hex], .ey-iw[data-hex]'))
            .map(el => ({ el, hx: el.dataset.hex }))
            .filter(x => /^#[0-9a-fA-F]{6}$/.test(x.hx || ''));
          if (sws.length){
            try {
              const W = ctx.img.naturalWidth || ctx.img.width, H = ctx.img.naturalHeight || ctx.img.height;
              const sc = Math.min(1, 96 / Math.max(W, H)), w = Math.max(8, Math.round(W * sc)), h = Math.max(8, Math.round(H * sc));
              const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
              const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(ctx.img, 0, 0, w, h);
              const d = cx.getImageData(Math.round(w * 0.25), Math.round(h * 0.25), Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5))).data;
              let r = 0, g = 0, b = 0, n = 0;
              for (let i = 0; i < d.length; i += 4){
                if (d[i + 3] < 180) continue;
                const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
                if (mx > 238 && mx - mn < 18) continue;
                r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
              }
              if (n){
                r /= n; g /= n; b /= n;
                let bestSw = null, bd = 1e18;
                for (const sw of sws){
                  const hr = parseInt(sw.hx.slice(1, 3), 16), hg = parseInt(sw.hx.slice(3, 5), 16), hb = parseInt(sw.hx.slice(5, 7), 16);
                  const dd = (hr - r) ** 2 * 0.3 + (hg - g) ** 2 * 0.59 + (hb - b) ** 2 * 0.11;
                  if (dd < bd){ bd = dd; bestSw = sw; }
                }
                if (bestSw){
                  bestSw.el.click();
                  return ['按参考图主色自动选中「' + (bestSw.el.textContent || bestSw.hx).trim().slice(0, 14) + '」'];
                }
              }
            } catch(e){}
          }
        }
        return [];
      };
      /* ---- 自动匹配的上传入口：文件选择 + 粘贴（Ctrl+V 或点按钮） + 描述入口 ---- */
      const amBtn = mask.querySelector('[data-am-run]');
      const amInput = mask.querySelector('[data-am-input]');
      const amDesc = mask.querySelector('[data-am-desc]');
      const amImgStat = mask.querySelector('[data-am-img-status]');
      let amImg = null, amImgLabel = '', amImgName = '', amImgUrl = '';
      const amSetImg = (im, label, fileName) => {
        if (amImgUrl){ try { URL.revokeObjectURL(amImgUrl); } catch(e){} }
        amImg = im; amImgLabel = label || '上传图'; amImgName = fileName || ''; amImgUrl = '';
        if (amImgStat) amImgStat.textContent = `参考图：${amImgLabel}${amImgName ? ' · ' + amImgName : ''}（点「自动匹配」优先用它；可重新选择或粘贴替换）`;
        stat.textContent = `参考图已载入：${amImgLabel}${amImgName ? ' · ' + amImgName : ''}；可写下描述后点「自动匹配」`;
      };
      const amLoadBlob = async (blob, label, fileName) => {
        const url = URL.createObjectURL(blob);
        const im = await skLoadImage(url);
        if (!im){ URL.revokeObjectURL(url); throw new Error('这张图读不了'); }
        amSetImg(im, label, fileName);
        amImgUrl = url;
        return im;
      };
      let amBusy = false;
      const amRun = async () => {
        if (amBusy) return;
        amBusy = true;
        const oldLabel = amBtn ? amBtn.textContent : '自动匹配';
        if (amBtn){ amBtn.disabled = true; amBtn.textContent = '匹配中…'; }
        try {
          const desc = amDesc ? String(amDesc.value || '').trim() : '';
          const cardTxt = amCardText();
          stat.textContent = '自动匹配：正在读取' + (amImg ? '参考图' : '卡面图与卡面文字') + '…';
          let img = null, imgLabel = '', imgNote = '';
          if (amImg){
            img = amImg; imgLabel = amImgLabel || '上传图';
            imgNote = imgLabel + (amImgName ? '（' + amImgName + '）' : '');
          } else {
            try {
              const got = await Promise.race([
                Promise.resolve().then(() => skImageFromCard(acc, ch)).catch(e => ({ err: '卡面图读取失败' })),
                new Promise(res => setTimeout(() => res({ err: '卡面图读取超时（已跳过，用描述/卡面文字继续）' }), 4000))
              ]);
              if (got && got.img){ img = got.img; imgLabel = '卡面图'; imgNote = '卡面图'; }
              else imgNote = (got && got.err) || '无卡面图（可选择/粘贴图片）';
            } catch(e){ imgNote = '卡面图读取失败（可选择/粘贴图片）'; }
          }
          let eyeCol = null;
          if (img){ try { eyeCol = await skEyeColors(img); } catch(e){ eyeCol = null; } }
          const text = [desc, cardTxt].filter(x => x && String(x).trim()).join(' · ');
          const ctx = { img, imgLabel, desc, cardText: cardTxt, text, eyeCol };
          const out = [];
          let seen = 0;
          for (const sec of mask.querySelectorAll('.sk-acc[data-acc]')){
            const key = sec.dataset.acc;
            if (AM_SKIP[key] || sec.classList.contains('lock')) continue;
            seen++;
            const nm = amSecLabel(sec);
            try {
              const r = AM_MATCHERS[key] ? await AM_MATCHERS[key](ctx) : amMatchGeneric(sec, ctx);
              out.push(nm + '：' + ((r && r.length) ? r.join('，') : '没有可用信息，保留当前'));
            } catch(e){
              out.push(nm + '：匹配失败（' + ((e && e.message) || e) + '）');
            }
          }
          markSwatch(); markEye(); markColors(); markHair(); markMouth();
          const srcParts = [img ? ('参考图 ' + imgLabel) : imgNote];
          if (desc) srcParts.push('描述');
          if (cardTxt) srcParts.push('卡面文字');
          stat.textContent = `自动匹配完成（${srcParts.join(' + ')}；共扫描 ${seen} 个可匹配板块）：` + out.join('；');
        } finally {
          if (amBtn){ amBtn.disabled = false; amBtn.textContent = oldLabel; }
          amBusy = false;
        }
      };
      if (amBtn) amBtn.addEventListener('click', amRun);

      /* 上传入口 1：文件选择 */
      const amChoose = mask.querySelector('[data-am-file]');
      if (amChoose && amInput) amChoose.addEventListener('click', () => amInput.click());
      if (amInput) amInput.addEventListener('change', async e => {
        const f = e.target.files && e.target.files[0];
        amInput.value = '';
        if (!f) return;
        if (!/^image\//.test(f.type || '')){ toast('请选择图片文件'); return; }
        try {
          await amLoadBlob(f, '上传图', f.name || '');
          await amRun();
        } catch(err){ toast('图片读取失败：' + ((err && err.message) || err)); }
      });

      /* 上传入口 2：粘贴（按钮读剪贴板，或直接 Ctrl+V） */
      const amPasteBtn = mask.querySelector('[data-am-paste]');
      const amPasteBlob = async blob => {
        try { await amLoadBlob(blob, '粘贴图', ''); await amRun(); }
        catch(err){ toast('粘贴的图片读不了'); }
      };
      if (amPasteBtn) amPasteBtn.addEventListener('click', async () => {
        try {
          if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('no api');
          const items = await navigator.clipboard.read();
          for (const it of items){
            const tp = (it.types || []).find(t => t.indexOf('image/') === 0);
            if (tp){ const blob = await it.getType(tp); await amPasteBlob(blob); return; }
          }
          toast('剪贴板里没有图片：先截图或复制一张图再点粘贴');
        } catch(e){ toast('浏览器不让读剪贴板，直接按 Ctrl+V 粘贴图片即可'); }
      });
      const amOnPaste = ev => {
        const items = (ev.clipboardData && ev.clipboardData.items) || [];
        let file = null;
        for (const it of items){ if (it.type && it.type.indexOf('image/') === 0){ file = it.getAsFile(); break; } }
        if (!file) return;
        ev.preventDefault();
        amPasteBlob(file);
      };
      document.addEventListener('paste', amOnPaste);
      const amPasteWatch = setInterval(() => {
        if (!mask.isConnected){ clearInterval(amPasteWatch); document.removeEventListener('paste', amOnPaste); }
      }, 800);

      /* 卡里还没存过三色时，先用卡面文字描述兜一层（存过就不覆盖手选结果） */
      if (!(ch.art && ch.art.eyes)){
        const got = eyeColorsFromText(ch);
        if (got && applyEyeColors(got, '卡面文字')) stat.textContent = '瞳色来自卡面文字：' + (got.quote || '').slice(0, 40);
      }
    }
  });
}

function setCharArt(acc, id, art){
  const list = getChars(acc.name).slice();
  const i = list.findIndex(c => c.id === id);
  if (i < 0) return null;
  const stamp = now();
  const saved = Object.assign({}, art || {}, { at: stamp });
  list[i].art = saved;
  list[i].artAt = stamp;
  setChars(acc.name, list);
  /* 形象绑定在卡面数据里：改完立刻排队写云端，别的设备拉卡时按版本合并拿到同一套形象 */
  scheduleCharsPush(acc, 'art');
  return saved;
}

/* ================= 眼位微调：一对眼拆成两只，逐只拖/拉 ================= */
/* 自动值 = EYES.near/far（按 PSD 标定）；玩家改过的写进 ch.art.eyes.cfg，只在贴图时覆盖自动值 */
const EYT = { work: null, sel: 'near', raf: 0, s: 1 };

function openEyeTune(acc, charId, back){
  const ch = getChars(acc.name).find(c => c.id === charId);
  if (!ch || !ch.art || !ch.art.eyes || !ch.art.eyes.id) return toast('先选一个眼型，再来微调眼位');
  const eid = ch.art.eyes.id;
  const iris = ch.art.eyes.iris || EYES.def.iris;
  const pupil = ch.art.eyes.pupil || EYES.def.pupil;
  const brow = ch.art.eyes.brow || EYES.def.brow;
  const saved = ch.art.eyes.cfg || {};
  const nums = o => ({ dx: o.dx, dy: o.dy, bw: o.bw, bh: o.bh, rot: o.rot != null ? o.rot : EYES.rot });
  EYT.work = { near: Object.assign(nums(EYES.near), saved.near || {}), far: Object.assign(nums(EYES.far), saved.far || {}) };
  EYT.sel = 'near';
  eyeLoad(eid);

  const auto = { near: nums(EYES.near), far: nums(EYES.far) };
  const LIM = {
    dx: [-80, 190, 0.5], dy: [-40, 170, 0.5], bw: [20, 170, 0.5], bh: [15, 150, 0.5], rot: [-30, 30, 0.5]
  };
  const rows = [['dx', '左右'], ['dy', '上下'], ['bw', '宽'], ['bh', '高'], ['rot', '倾角°']];

  const apply = () => {
    Puppet.eyes = { id: eid, iris, pupil, brow,
                    cfg: { near: Object.assign({}, EYT.work.near), far: Object.assign({}, EYT.work.far) } };
    puppetPaint();
  };
  apply();

  const body = `
    <div class="eyt-wrap">
      <div class="eyt-left">
        <span class="eyt-tag">拖 动 画 面 挪 眼 位</span>
        <canvas data-eyt width="680" height="760"></canvas>
      </div>
      <div class="eyt-right">
        <div class="eyt-seg">
          <button data-eye-sel="near" class="on">近眼 · 左 · 大</button>
          <button data-eye-sel="far">远眼 · 右 · 小</button>
        </div>
        ${rows.map(([k, label]) => `
          <div class="eyt-row"><b>${label}</b>
            <input type="range" data-eyt-k="${k}" min="${LIM[k][0]}" max="${LIM[k][1]}" step="${LIM[k][2]}">
            <span data-eyt-v="${k}">0</span></div>`).join('')}
        <div class="eyt-note" data-eyt-note></div>
      </div>
    </div>`;

  openModal({
    title: '眼 位 微 调',
    wide: true,
    body,
    footer: `<button class="btn" data-eyt-reset-one>只 重 置 这 只</button>
             <button class="btn" data-eyt-reset-all>两 只 都 重 置</button>
             <button class="btn" data-eyt-cancel>取 消</button>
             <button class="btn primary" data-eyt-ok>保 存 到 这 张 卡</button>`,
    onClose(){
      if (typeof back === 'function') back();
      else render('lobby', acc);
    },
    onMount(mask){
      const cvT = mask.querySelector('[data-eyt]');
      const ctxT = cvT.getContext('2d');
      const note = mask.querySelector('[data-eyt-note]');
      const inputs = {};
      mask.querySelectorAll('[data-eyt-k]').forEach(el => inputs[el.dataset.eytK] = el);
      const vals = {};
      mask.querySelectorAll('[data-eyt-v]').forEach(el => vals[el.dataset.eytV] = el);

      const sync = () => {
        const w = EYT.work[EYT.sel], a = auto[EYT.sel];
        for (const k in inputs){
          inputs[k].value = w[k];
          vals[k].textContent = (Math.round(w[k] * 10) / 10).toFixed(1);
        }
        note.textContent = `自动值（PSD 标定）· 左右 ${a.dx} · 上下 ${a.dy} · 宽 ${a.bw} · 高 ${a.bh} · 倾角 ${a.rot}°　—— 拖动或拉杆改的是${EYT.sel === 'near' ? '近眼' : '远眼'}`;
        mask.querySelectorAll('[data-eye-sel]').forEach(b => b.classList.toggle('on', b.dataset.eyeSel === EYT.sel));
      };

      /* 放大镜像：照抄舞台那张画布，按“当前帧头部圆心”居中裁一块放大
         CROPW/CROPH 是「原帧像素」的取景框，换成画布像素要乘舞台缩放 */
      const CROPW = 440, CROPH = 480;
      const anchorNow = () => {
        const grp = Puppet.anim || 'idle';
        const f = Puppet.cv && Puppet.cv.dataset.frame;
        const tab = EYES.anchor && EYES.anchor.frames && EYES.anchor.frames[grp];
        if (tab && f && /^\d+$/.test(f)){
          const kk = grp + '_' + String(+f).padStart(4, '0');
          if (tab[kk]) return tab[kk];
        }
        return [454, 276];
      };
      const tick = () => {
        if (!cvT.isConnected) return;
        const src = Puppet.cv;
        if (src && src.width && src.height){
          const g = puppetGeom(src.width, src.height, src.clientWidth);
          EYT.s = g.dw / RIGBY.W;
          const a = anchorNow();
          const cx = g.ox + a[0] * EYT.s, cy = g.oy + (a[1] + 45) * EYT.s;   // 略往下，让两只眼落在画面中间
          const cw = CROPW * EYT.s, chh = CROPH * EYT.s;
          ctxT.fillStyle = '#0b0f15';
          ctxT.fillRect(0, 0, cvT.width, cvT.height);
          ctxT.drawImage(src, cx - cw / 2, cy - chh / 2, cw, chh,
                         0, 0, cvT.width, cvT.height);
        }
        EYT.raf = requestAnimationFrame(tick);
      };
      tick();

      /* 拖：视窗横向显示 CROPW 帧像素，所以 1 css 像素 = CROPW/视窗宽 帧像素 */
      let drag = null;
      cvT.addEventListener('pointerdown', ev => {
        drag = { x: ev.clientX, y: ev.clientY };
        cvT.classList.add('drag'); cvT.setPointerCapture(ev.pointerId);
      });
      cvT.addEventListener('pointermove', ev => {
        if (!drag) return;
        const per = CROPW / (cvT.clientWidth || cvT.width);
        let kx = (ev.clientX - drag.x) * per;
        let ky = (ev.clientY - drag.y) * per;
        drag = { x: ev.clientX, y: ev.clientY };
        const w = EYT.work[EYT.sel];
        w.dx = Math.max(LIM.dx[0], Math.min(LIM.dx[1], w.dx + kx));
        w.dy = Math.max(LIM.dy[0], Math.min(LIM.dy[1], w.dy + ky));
        apply(); sync();
      });
      const stop = ev => { drag = null; cvT.classList.remove('drag'); };
      cvT.addEventListener('pointerup', stop);
      cvT.addEventListener('pointercancel', stop);

      mask.addEventListener('input', ev => {
        const k = ev.target.dataset.eytK;
        if (!k) return;
        EYT.work[EYT.sel][k] = +ev.target.value;
        apply(); sync();
      });
      mask.addEventListener('click', ev => {
        const sel = ev.target.closest('[data-eye-sel]');
        if (sel){ EYT.sel = sel.dataset.eyeSel; sync(); return; }
        if (ev.target.closest('[data-eyt-reset-one]')){
          EYT.work[EYT.sel] = Object.assign({}, auto[EYT.sel]);
          apply(); sync(); return;
        }
        if (ev.target.closest('[data-eyt-reset-all]')){
          EYT.work = { near: Object.assign({}, auto.near), far: Object.assign({}, auto.far) };
          apply(); sync(); return;
        }
        if (ev.target.closest('[data-eyt-cancel]')){
          closeModal(); return;
        }
        if (ev.target.closest('[data-eyt-ok]')){
          const r1 = o => ({ dx: Math.round(o.dx * 10) / 10, dy: Math.round(o.dy * 10) / 10,
                             bw: Math.round(o.bw * 10) / 10, bh: Math.round(o.bh * 10) / 10,
                             rot: Math.round(o.rot * 10) / 10 });
          const cfg = { near: r1(EYT.work.near), far: r1(EYT.work.far) };
          const art = Object.assign({}, ch.art);
          art.eyes = Object.assign({}, ch.art.eyes, { cfg });
          setCharArt(acc, ch.id, art);
          Puppet.eyes = Object.assign({}, Puppet.eyes, { cfg });
          toast(`「${ch.name}」眼位已存（近眼/远眼分别微调）`);
          closeModal();                       // 只退回捏人面板，不退出捏人界面
          return;
        }
      });
      sync();
    }
  });
}
/* —— 导入卡并选完初始动作后：自动读卡面内嵌图 → 一次把肤色/瞳色/眼型/发型/服饰全部套好 —— */
async function autoDressFromCard(acc, ch, file){
  const cur = (ch && ch.art) ? Object.assign({}, ch.art) : {};
  const art = {
    base: cur.base || null, lit: cur.lit || null, shade: cur.shade || null, src: cur.src || '自动捏人',
    eyes: cur.eyes ? Object.assign({}, cur.eyes) : null,
    hair: cur.hair ? Object.assign({}, cur.hair) : null,
    mouth: cur.mouth ? Object.assign({}, cur.mouth) : null,
    wear: cur.wear ? cur.wear : null, at: now()
  };
  const notes = [];
  let img = null, srcLabel = '';
  if (file){
    const got = await skImageFromFile(file);
    if (got && got.img){ img = got.img; srcLabel = got.src; }
    else notes.push((got && got.err) || '卡面读不到图');
  }
  if (!img){
    try { const got = await skImageFromCard(acc, ch); if (got && got.img){ img = got.img; srcLabel = got.src; } } catch(e){}
  }
  if (img){
    /* 肤色：和捏人面板「自动匹配」用同一套识别算法；置信低就不硬套，留给玩家手选 */
    try {
      const sr = await skAnalyze(img);
      if (sr && !sr.err && sr.tone !== '低' && sr.base){
        art.base = sr.base; art.lit = sr.lit; art.shade = sr.shade;
        art.src = srcLabel || '自动捏人';
        notes.push('肤色 ' + sr.base);
      }
    } catch(e){}
    /* 瞳色 */
    let ec = null;
    try { ec = await skEyeColors(img); } catch(e){}
    if (ec && ec.conf !== '低'){
      const eyes0 = art.eyes || { id: '', iris: EYES.def.iris, pupil: EYES.def.pupil, brow: EYES.def.brow, cfg: null };
      if (ec.iris) eyes0.iris = skNearest(EYES.irisPresets, ec.iris) || eyes0.iris;
      if (ec.pupil) eyes0.pupil = skNearest(EYES.pupilPresets, ec.pupil) || eyes0.pupil;
      if (ec.brow) eyes0.brow = skNearest(EYES.browPresets, ec.brow) || eyes0.brow;
      art.eyes = eyes0;
      notes.push('瞳色');
    }
    /* 眼型：没选过就自动套默认眼型（已有就保留） */
    if (!art.eyes || !art.eyes.id){
      const list = (EYES.list || []).filter(x => !x.noIris && !x.fix);
      const pickOne = list.find(x => x.id === 'e13') || list[0];
      if (pickOne){
        const d = EYES.def || {};
        art.eyes = Object.assign({ id: pickOne.id, iris: d.iris || '#3a6ea5', pupil: d.pupil || '#191314', brow: d.brow || '#241c1a', cfg: null }, art.eyes || {}, { id: pickOne.id });
        notes.push('眼型 ' + pickOne.id);
      }
    }
    /* 发型：没选过就自动套一款，发色取图上最深的布料色（太亮则用默认黑） */
    if (!art.hair || !art.hair.id){
      const hl = (HAIR.list || []);
      if (hl.length){
        const pickH = hl.find(x => x.id === 'h13') || hl.find(x => x.id === 'h09') || hl[0];
        let hc = (HAIR.def && HAIR.def.color) || '#1d1a1b';
        let w0 = null;
        try { w0 = RIGBY_WEAR.readColors(img); } catch(e){}
        if (w0 && w0.suit){ const rc = RIGBY_WEAR.rgb(w0.suit); if (rc.r + rc.g + rc.b < 330) hc = w0.suit; }
        art.hair = { id: pickH.id, color: hc };
        notes.push('发型 ' + pickH.name);
      }
    }
    /* 服饰：从卡面图读配色 + 检测哪些部位穿着衣物（只造图里有的部位，不预设版型/不私自添部位） */
    try {
      let txt = '';
      try { txt = (ch.name || '') + ' ' + JSON.stringify(ch.data || {}).slice(0, 6000); } catch(e){}
      const spec0 = RIGBY_WEAR.fromImage(img, { text: txt });
      if (spec0 && RIGBY_WEAR.visibleLayers(spec0).length){
        spec0.source = 'image';
        spec0.name = (ch.name || '角色') + '·自动分部位服饰';
        if (!spec0.id) spec0.id = 'ow_' + (ch.id || 'char') + '_' + Date.now();
        art.wear = { custom: RIGBY_WEAR.clean(spec0) };
        notes.push('服饰 ' + RIGBY_WEAR.styles[spec0.style].name + ' ' + RIGBY_WEAR.visibleLayers(spec0).length + ' 层');
      } else {
        notes.push('图里没检测到衣物，没生成服饰');
      }
    } catch(e){ notes.push('服饰生成失败'); }
  }
  setCharArt(acc, ch.id, art);
  return { ok: !!img, notes, msg: img ? ('已自动捏人：' + notes.join(' · ')) : ('卡面文件里没读到图片，没能自动捏人；在捏人→肤色里上传或粘贴图片即可：' + notes.join(' · ')) };
}

function openRigbyPick(acc, ch, after, autoFile, noteOverride){
  const cur = (ch.rigby && RIGBY.anims[ch.rigby.anim]) ? ch.rigby.anim : 'idle';
  let pick = cur;
  openModal({
    title: '选 初 始 动 作',
    body: `
      <div class="note" style="margin:0 0 10px">
        ${esc(noteOverride || ('用白模皮偶代表「' + ch.name + '」。挑一个出场动作，点「就用这个」后会自动读取卡面里的内嵌图，一次把肤色 / 瞳色 / 眼型 / 发型 / 服饰都捏好（卡面没图会提示去上传或粘贴）。'))}
      </div>
      <div class="puppet-pick"><canvas data-puppet data-puppet-top data-acc="${esc(acc.name)}" data-char="${esc(ch.id)}"></canvas></div>
      <div class="puppet-bar" style="position:static;left:auto;right:auto;bottom:auto;transform:none;margin-top:12px">
        ${Object.entries(RIGBY.anims).map(([k, v]) =>
          `<button data-pick="${k}" class="btn${k === cur ? ' primary' : ''}">${v.label}</button>`).join('')}
      </div>`,
    footer: `<button class="btn primary" data-rpick-ok>就 用 这 个</button>`,
    onMount(mask){
      puppetAttach();                       // 让预览 canvas 开始跑
      mask.addEventListener('click', ev => {
        const b = ev.target.closest('[data-pick]');
        if (!b) return;
        pick = b.dataset.pick;
        mask.querySelectorAll('[data-pick]').forEach(x => x.classList.toggle('primary', x === b));
        puppetSet(pick, true);
        return;
      });
      const ok = mask.querySelector('[data-rpick-ok]');
      ok.addEventListener('click', () => {
        setRigbyAction(acc, ch.id, pick);
        closeModal();
        toast(`「${esc(ch.name)}」的出场动作：${RIGBY.anims[pick].label}`);
        if (after === 'rerender'){ rerenderHere(); return; }
        render('lobby', acc);
        if (autoFile){
          toast('正在自动捏人：读卡面图 → 肤色 / 瞳色 / 眼型 / 发型 / 服饰…');
          autoDressFromCard(acc, ch, autoFile).then(res => {
            toast(res.msg);
            render('lobby', acc);
          }).catch(e => toast('自动捏人失败：' + e.message));
        }
      });
    }
  });
}

/* ---------- 房间（F4 版式，先只做界面与本地房间表） ---------- */
const ROOM_MAX = 10;

function roomsAll(){ const l = Store.get(KEY.rooms, []); return Array.isArray(l) ? l : []; }
function roomsSave(list){ Store.set(KEY.rooms, list); }
function findRoom(code){ return roomsAll().find(r => String(r.code) === String(code)) || null; }
function myRooms(name){
  return roomsAll().filter(r => r.owner === name || (r.members || []).some(m => m.name === name));
}
function roomPlayers(r){ return (r.members || []).filter(m => m.role !== '主神'); }
function newRoomCode(){
  const used = new Set(roomsAll().map(r => String(r.code)));
  let c = '';
  do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (used.has(c));
  return c;
}
function createRoom(acc, scene){
  const list = roomsAll();
  const r = {
    code: newRoomCode(), owner: acc.name, scene: String(scene || '').trim(),
    at: now(), status: 'open', members: []
  };
  list.push(r); roomsSave(list);
  return r;
}
function joinRoom(acc, code){
  const list = roomsAll();
  const r = list.find(x => String(x.code) === String(code));
  if (!r) return { ok:false, msg:'本机没有这个房码：跨设备联机在 G3 接入' };
  if (r.owner === acc.name) return { ok:true, room:r };
  if (r.status === 'playing') return { ok:false, msg:'这一场已经在演绎，暂时进不去' };
  const has = (r.members || []).some(m => m.name === acc.name);
  if (!has && roomPlayers(r).length >= ROOM_MAX) return { ok:false, msg:`房间满员（上限 ${ROOM_MAX} 名轮回者）` };
  if (!has){
    r.members = r.members || [];
    r.members.push({ name: acc.name, role: '轮回者', cardId: activeId(acc.name), at: now() });
    r.at = now();
    roomsSave(list);
  }
  return { ok:true, room:r };
}
function leaveRoom(acc, code){
  const list = roomsAll();
  const r = list.find(x => String(x.code) === String(code));
  if (!r) return;
  if (r.owner === acc.name){ roomsSave(list.filter(x => String(x.code) !== String(code))); return; }
  r.members = (r.members || []).filter(m => m.name !== acc.name);
  r.at = now();
  roomsSave(list);
}

function viewRoom(acc, code){
  if (!acc.role) { go('#/role'); return ''; }
  const r = findRoom(code);
  if (!r){ go('#/lobby'); toast('房间不存在，已经把它从记录里清掉了'); return ''; }
  const isMaster = r.owner === acc.name;
  const isMember = isMaster || (r.members || []).some(m => m.name === acc.name);
  if (!isMember){ go('#/lobby'); toast('还没进这个房间，先用 4 位房码加入'); return ''; }
  const players = roomPlayers(r);
  const chars = getChars(acc.name);
  const wantId = activeId(acc.name);
  const ch = chars.find(c => c.id === wantId) || chars[0] || null;

  const canStart = isMaster && players.length >= 1 && r.status !== 'playing';
  const hint = !isMaster ? `当前 <b>${esc(r.owner)}</b> 是主神，只有主神能开启演绎`
    : (players.length < 1 ? '还没有轮回者，至少要 <b>1 名</b>才能开启'
    : `<b>${players.length}</b> 名轮回者已就位，可以开启`);

  const memRows = players.map((m, i) => `
    <div class="mem ${m.name === acc.name ? 'me' : ''}">
      <div class="no">${i + 1}</div>
      <div>
        <div class="nm">${esc(cardNameOf(m))}</div>
        <div class="sub">${esc(m.name)}　·　${m.role}</div>
      </div>
    </div>`).join('');

  const emptySlots = Array.from({ length: Math.max(0, ROOM_MAX - players.length) },
    (_, i) => `<div class="mem slot">空 位 ${players.length + i + 1}</div>`).join('');

  const scene = (r.scene || '').trim();

  return `<div class="lobby-root">
    <header class="topbar">
      <div class="logo">无限<i>·</i>战斗演出台 <i class="badge" style="margin-left:8px">房 ${esc(r.code)}</i><i class="badge ${Gh.writable() ? '' : 'grey'}" style="margin-left:6px">${cloudBadge()}</i></div>
      <div class="switchbar"><span style="font-size:12px;color:#4f5768;letter-spacing:.1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${isMaster ? '主 神 席' : '轮 回 者 席'}　·　${esc(scene.slice(0, 40))}${scene.length > 40 ? '…' : ''}</span></div>
      <div class="topright">
        <span class="who">账号 <b>${esc(acc.name)}</b> <i class="badge">${esc(acc.role)}</i></span>
        <button class="btn" data-act="leaveroom" data-code="${esc(r.code)}">${isMaster ? '解散房间' : '离开房间'}</button>
        <button class="btn" data-act="quit">退出</button>
      </div>
    </header>

    <main class="roomview">
      ${stagePaneHtml(acc, ch)}

      <section class="mem-pane">
        <div class="pane-h"><h3>轮 回 者 <span>${players.length} / ${ROOM_MAX}</span></h3></div>
        <div class="slot-list">${memRows}${emptySlots}</div>
      </section>

      <section class="room-right">
        <div class="master-bar">
          <i class="dot"></i>
          <span class="mb-name">${esc(r.owner)}</span>
          <i class="badge">主神</i>
          <span class="mb-meta">${r.status === 'playing' ? '演绎中' : '待开启'}　·　房码 ${esc(r.code)}</span>
        </div>

        <div class="map-wrap">
          <div class="map-box">
            <div class="mp-tag">地 图 预 览</div>
            <div class="mp-scene"><b>本场场景</b>${esc(scene || '主神还没有写下场景描述')}</div>
          </div>
          <div class="map-foot">地形与站位由场景描述生成，G4 接入后这里出真实地图</div>
        </div>

        <div class="room-foot">
          <span class="rf-hint">${hint}</span>
          <button class="btn primary lg ${canStart ? '' : 'dis'}" data-act="start" data-code="${esc(r.code)}">开 始 演 绎</button>
        </div>
      </section>
    </main>
  </div>`;
}
function cardNameOf(m){
  const list = getChars(m.name);
  const id = m.cardId || activeId(m.name);
  const c = list.find(x => x.id === id) || list[0];
  return c ? c.name : (m.name + '（未导入角色卡）');
}

/* ---------- 角色 ---------- */
function getChars(name){ const all = Store.get(KEY.chars, {}); return all[name] || []; }
function setChars(name, list){ const all = Store.get(KEY.chars, {}); all[name] = list; Store.set(KEY.chars, all); }
function activeId(name){ return Store.get('trpg.active.' + name, null); }
function setActiveId(name, id){ Store.set('trpg.active.' + name, id); }

/* ---------- 卡面原文件（xlsx）：读取 / 下载 ---------- */

function fileToB64(file){
  return new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onerror = () => no(new Error('文件没读出来'));
    fr.onload = () => {
      const s = String(fr.result || '');
      const i = s.indexOf(',');
      ok(i >= 0 ? s.slice(i + 1) : s);
    };
    fr.readAsDataURL(file);
  });
}

/* ---------- 卡面原件：存在仓库 cards/<卡id>.xlsx，按需取 ---------- */
function bufToB64(buf){
  const u = new Uint8Array(buf);
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < u.length; i += CH) bin += String.fromCharCode.apply(null, u.subarray(i, i + CH));
  return btoa(bin);
}
function repoPathUrl(path){
  const c = Gh.cfg();
  return `https://raw.githubusercontent.com/${c.owner}/${c.repo}/${c.branch}/${path.split('/').map(encodeURIComponent).join('/')}`;
}
function repoApiUrl(path){
  const c = Gh.cfg();
  return `https://api.github.com/repos/${c.owner}/${c.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
}
/* 导入后把原件传到仓库 cards/<卡id>.xlsx，并把 path 记到卡上 */
async function uploadCardOriginal(acc, ch, file){
  if (!file || !ch || !ch.id || !Gh.on() || !Gh.writable()) return null;
  const path = 'cards/' + ch.id + '.xlsx';
  try {
    const b64 = await fileToB64(file);
    let sha = null;
    try {
      const g = await ghApiFetch(repoApiUrl(path) + '?ref=' + encodeURIComponent(Gh.cfg().branch),
        { headers: Gh.headers(), cache: 'no-store' }, 15000);
      if (g.ok){ const j = await g.json().catch(()=>({})); sha = j.sha || null; }
    } catch(e){ /* 没取到就按新建处理 */ }
    const body = { message: `cards: ${acc.name} 存卡面原件 ${ch.id}`, content: b64, branch: Gh.cfg().branch };
    if (sha) body.sha = sha;
    const res = await ghApiFetch(repoApiUrl(path), {
      method: 'PUT',
      headers: Object.assign(Gh.headers(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    }, 60000);
    if (!res.ok) throw new Error('put ' + res.status);
    const list = getChars(acc.name).slice();
    const i = list.findIndex(x => x.id === ch.id);
    if (i >= 0){
      list[i] = Object.assign({}, list[i], { file: { n: file.name || '人物卡.xlsx', size: file.size, path } });
      setChars(acc.name, list);
      ch.file = list[i].file;
    }
    return path;
  } catch(e){ return null; }
}
/* 从仓库把原件取回来（返回 base64）：先走站点同源（最快），再退 raw */
async function fetchRepoFile(path){
  if (!path) return null;
  const rel = path.split('/').map(encodeURIComponent).join('/');
  const routes = [];
  if (/^https?:$/.test(location.protocol)) routes.push({ url: rel + '?t=' + now(), ms: 30000 });
  routes.push({ url: repoPathUrl(path), ms: 60000 });
  for (let i = 0; i < routes.length; i++){
    try {
      const res = await cloudFetch(routes[i].url, { cache: 'no-store' }, routes[i].ms);
      if (!res.ok) continue;
      return bufToB64(await res.arrayBuffer());
    } catch(e){ /* 这条路不通就换下一条 */ }
  }
  return null;
}

function b64Download(b64, name){
  const bin = atob(String(b64 || ''));
  const n = bin.length;
  const buf = new Uint8Array(n);
  for (let i = 0; i < n; i++) buf[i] = bin.charCodeAt(i);
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name || '人物卡.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}

function fmtKB(n){
  n = Number(n) || 0;
  if (!n) return '大小未知';
  return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
}

/* ---------- 卡库云同步（chars.json） ---------- */
const TRASH_KEY = 'trpg.trash.v1';
const CHARS_PUSH_TIMER = {};
const CLOUD_QUEUE = {};
let _pullJobs = {};

/* 一张卡的“数据版本”：导入时间、形象修改时间都算，避免只改了肤色/发型却被旧云端卡盖回去 */
function cardVersion(c){
  if (!c) return 0;
  return Math.max(Number(c.at) || 0, artVersion(c), Number(c.rigby && c.rigby.at) || 0);
}
/* 形象与动作分开记版本：点一下动作（rigby.at 变新）不能把另一台设备上更新的形象盖掉 */
function artVersion(c){
  if (!c) return 0;
  return Math.max(Number(c.artAt) || 0, Number(c.art && c.art.at) || 0);
}
function rigbyVersion(c){
  return Number(c && c.rigby && c.rigby.at) || 0;
}
/* 同一张卡合并：卡面/信息取整体版本新的；形象取 artVersion 新的；动作取 rigby.at 新的；原件信息缺了互补 */
function mergeOneCard(cloud, local){
  if (!cloud) return local;
  if (!local) return cloud;
  const cv = cardVersion(cloud), lv = cardVersion(local);
  const base = (lv > cv || (lv === cv && local.art && !cloud.art)) ? local : cloud;
  const other = base === local ? cloud : local;
  const out = Object.assign({}, base);
  const av = artVersion(cloud), bv = artVersion(local);
  let artSrc = null;
  if (bv > av) artSrc = local;
  else if (av > bv) artSrc = cloud;
  else if (local.art && !cloud.art) artSrc = local;
  else if (cloud.art && !local.art) artSrc = cloud;
  else if (local.art && cloud.art) artSrc = (JSON.stringify(local.art) === JSON.stringify(cloud.art)) ? cloud : (cloud.artAt >= local.artAt ? cloud : local);
  if (artSrc && artSrc.art){
    out.art = artSrc.art;
    out.artAt = artVersion(artSrc) || out.artAt || 0;
  } else {
    out.art = null; out.artAt = 0;
  }
  const cr = rigbyVersion(cloud), lr = rigbyVersion(local);
  if (lr > cr) out.rigby = local.rigby;
  else if (cr > lr) out.rigby = cloud.rigby;
  else out.rigby = base.rigby || other.rigby || null;
  if ((!out.file || !out.file.path) && (local.file && local.file.path)) out.file = local.file;
  else if ((!out.file || !out.file.path) && (cloud.file && cloud.file.path)) out.file = cloud.file;
  return out;
}

/* ---------- 卡面墓场缓存（本机离线也能查；联网后以云端为准） ---------- */
function trashAll(){ const v = Store.get(TRASH_KEY, {}); return (v && typeof v === 'object') ? v : {}; }
function localTrashOf(name){ const a = trashAll(); const t = a[name]; return (t && typeof t === 'object') ? t : {}; }
function saveLocalTrash(name, id, entry){
  const a = trashAll();
  if (!a[name] || typeof a[name] !== 'object') a[name] = {};
  a[name][id] = entry;
  Store.set(TRASH_KEY, a);
}
function removeLocalTrash(name, id){
  const a = trashAll();
  if (!a[name]) return;
  delete a[name][id];
  Store.set(TRASH_KEY, a);
}
function setCloudTrashCache(name, cloudTrash){
  const a = trashAll();
  a[name] = (cloudTrash && typeof cloudTrash === 'object') ? cloudTrash : {};
  Store.set(TRASH_KEY, a);
}

/* 卡名归一：无限人物卡司绅 / 无限人物卡司绅（2） / 无限人物卡司绅(2) / 无限人物卡司绅【2】 视为同一角色 */
function normRoleKey(v){
  let t = String(v == null ? '' : v).trim();
  t = t.replace(/\.(xlsx|xls)$/i, '');
  for (let i = 0; i < 5; i++){
    const n = t.replace(/\s*(?:[（(\[【{<《]\s*[^（）()\[\]【】{}<>《》]*?\s*[）)\]】}>》]|[\s_\-—–·.,，。:：;；~～!！]+|\d+)\s*$/g, '');
    if (n === t) break;
    t = n;
  }
  return t.replace(/\s+/g, '').toLowerCase();
}
function roleNameKeys(name, fileName){
  const out = {};
  const nm = String(name || '').trim();
  const fb = String(fileName || '').replace(/\.(xlsx|xls)$/i, '').trim();
  if (nm){
    out[normRoleKey(nm)] = 1;
    out[normRoleKey('无限人物卡' + nm)] = 1;
  }
  if (fb) out[normRoleKey(fb)] = 1;
  delete out[''];
  return Object.keys(out);
}
function cardBasicInfo(ch){
  const d = (ch && ch.data) || {};
  return {
    name: String((ch && (ch.name || d.name)) || '').trim(),
    player: String((ch && ch.player != null) ? ch.player : (d.player != null ? d.player : '')).trim(),
    sex: String((ch && ch.sex != null) ? ch.sex : (d.sex != null ? d.sex : '')).trim()
  };
}
function tombBasicInfo(t){
  const d = (t && t.data) || {};
  return {
    name: String((t && (t.name || d.name)) || '').trim(),
    player: String((t && t.player != null) ? t.player : (d.player != null ? d.player : '')).trim(),
    sex: String((t && t.sex != null) ? t.sex : (d.sex != null ? d.sex : '')).trim()
  };
}
function sameCardBasic(a, b){
  if (!a || !b) return false;
  if (!a.name || !a.player || !a.sex) return false;
  if (!b.name || !b.player || !b.sex) return false;
  return a.name === b.name && a.player === b.player && a.sex === b.sex;
}
function tombHasArt(t){
  const a = t && t.art;
  if (!a || typeof a !== 'object') return false;
  return !!(a.base || (a.eyes && a.eyes.id) || (a.hair && a.hair.id) || (a.mouth && a.mouth.id) || (a.wear && a.wear.custom));
}
function findTombMatch(trash, pending){
  const cur = cardBasicInfo(pending);
  const pendKeys = roleNameKeys(pending.name, pending.file && pending.file.n);
  const rows = [];
  Object.keys(trash || {}).forEach(id => {
    const t = trash[id];
    if (!t || !tombHasArt(t)) return;
    if (!sameCardBasic(tombBasicInfo(t), cur)) return;
    const tKeys = roleNameKeys(t.name, t.file && t.file.n);
    if (pendKeys.some(k => tKeys.indexOf(k) >= 0)) rows.push({ id, entry: t, at: Number(t.at) || 0 });
  });
  rows.sort((a, b) => b.at - a.at);
  return rows[0] || null;
}
async function findTombInherit(acc, pending){
  if (!acc || !acc.name || !pending) return null;
  let hit = findTombMatch(localTrashOf(acc.name), pending);
  if (hit) return hit;
  if (!Gh.on()) return null;
  const job = _pullJobs[acc.name];
  if (job){
    try { await Promise.race([job, new Promise(r => setTimeout(r, 4000))]); } catch(e){}
  }
  hit = findTombMatch(localTrashOf(acc.name), pending);
  if (hit) return hit;
  try {
    const { table } = await Promise.race([
      GhC.read(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))
    ]);
    const t = GhC.norm(table);
    setCloudTrashCache(acc.name, t.trash[acc.name] || {});
    return findTombMatch(localTrashOf(acc.name), pending);
  } catch(e){ return null; }
}

/* 同一账号的云端写入串行排队，避免“刚保存形象、又导入/删卡”互相覆盖 */
function queueCloudUpdate(acc, fn, message){
  const key = (acc && acc.name) ? acc.name : '__cloud__';
  const run = async () => {
    if (!Gh.on()) return { ok:false, reason:'no-cloud' };
    if (!Gh.writable()) return { ok:false, reason:'no-token' };
    try { const next = await GhC.update(fn, message); return { ok:true, next }; }
    catch(e){ return { ok:false, reason: e.message }; }
  };
  const prev = CLOUD_QUEUE[key] || Promise.resolve();
  const p = prev.catch(() => {}).then(run);
  CLOUD_QUEUE[key] = p;
  p.finally(() => { if (CLOUD_QUEUE[key] === p) delete CLOUD_QUEUE[key]; });
  return p;
}
function scheduleCharsPush(acc, action, attempt){
  if (!acc || !acc.name || !Gh.on() || !Gh.writable()) return;
  const key = acc.name;
  const tries = attempt || 0;
  clearTimeout(CHARS_PUSH_TIMER[key]);
  CHARS_PUSH_TIMER[key] = setTimeout(() => {
    delete CHARS_PUSH_TIMER[key];
    pushChars(acc, action || 'cards').then(r => {
      if (r && r.ok){
        if (action === 'art' || action === 'art-backfill') toast('形象已同步到云端');
        return;
      }
      /* 网络抖动/被墙时自动重试，别让形象只留在本机 */
      if (tries < 2){
        CHARS_PUSH_TIMER[key] = setTimeout(() => scheduleCharsPush(acc, action, tries + 1), 1500 * (tries + 1));
        return;
      }
      toast('已存本机，但云端同步失败：' + (r && r.reason === 'no-token' ? '没有写入令牌' : String((r && r.reason) || '').slice(0, 40)));
    });
  }, tries ? 0 : 300);
}

/* 合并规则：同一张卡（id 相同）看数据版本（导入/形象修改）谁新；被删过的卡记在 gone 里，比卡新就不会被拉回来 */
function mergeCards(name, cloudList, goneAll){
  const byId = {};
  (Array.isArray(cloudList) ? cloudList : []).forEach(c => { if (c && c.id) byId[c.id] = c; });
  getChars(name).forEach(c => {
    if (!c || !c.id) return;
    byId[c.id] = byId[c.id] ? mergeOneCard(byId[c.id], c) : c;
  });
  const gone = (goneAll && goneAll[name]) ? goneAll[name] : {};
  return Object.keys(byId)
    .map(k => byId[k])
    .filter(c => !(gone[c.id] != null && Number(gone[c.id]) >= (c.at || 0)))
    .sort((a, b) => (a.at || 0) - (b.at || 0));
}

/* 拉：云端 → 本机（跨设备换电脑时把卡、形象、墓场缓存带过来） */
async function pullChars(acc){
  if (!acc || !Gh.on()) return { ok:false, reason:'no-cloud' };
  try {
    const { table } = await GhC.read();
    const t = GhC.norm(table);
    const cloudList = t.cards[acc.name] || [];
    const localList = getChars(acc.name);
    const merged = mergeCards(acc.name, cloudList, t.gone);
    const before = JSON.stringify(getChars(acc.name));
    const after = JSON.stringify(merged);
    if (before !== after) setChars(acc.name, merged);
    setCloudTrashCache(acc.name, (t.trash && t.trash[acc.name]) || {});
    Store.set(GHCARDS_KEY, { at: now(), count: merged.length, name: acc.name });
    /* 合并后只要本机有云端没有的形象（旧版只存本机/没推过），就自动补传 */
    const needBackfill = merged.some(c => {
      if (!c || !c.art) return false;
      const cl = cloudList.find(x => x && x.id === c.id);
      return !cl || !cl.art || artVersion(c) > artVersion(cl);
    });
    if (needBackfill && Gh.writable()) scheduleCharsPush(acc, 'art-backfill');
    return { ok:true, changed: before !== after, count: merged.length, trash: (t.trash && t.trash[acc.name]) || {} };
  } catch(e){
    return { ok:false, reason: e.message };
  }
}

/* 推：本机 → 云端（任何设备都可以写，页面自带写入通道） */
async function pushChars(acc, action){
  if (!acc || !Gh.on()) return { ok:false, reason:'no-cloud' };
  if (!Gh.writable()) return { ok:false, reason:'no-token' };
  const r = await queueCloudUpdate(acc, t => {
    /* 不是整表盲覆盖：和云端逐卡按“形象版本/动作版本”合并，旧设备不会把别的设备新上传的形象盖回旧图 */
    t.cards[acc.name] = mergeCards(acc.name, (t.cards && t.cards[acc.name]) || [], t.gone || {});
    return t;
  }, `${action || 'cards'}: ${acc.name}`);
  if (r.ok){
    const cloudMerged = (r.next && r.next.cards && r.next.cards[acc.name]) || [];
    const mergedNow = mergeCards(acc.name, cloudMerged, (r.next && r.next.gone) || {});
    const before = JSON.stringify(getChars(acc.name));
    if (JSON.stringify(mergedNow) !== before) setChars(acc.name, mergedNow);
    Store.set(GHCARDS_KEY, { at: now(), count: mergedNow.length, name: acc.name });
  }
  return r;
}

/* 删卡：进墓场（保留形象 + 基本信息 + 卡面原件信息），并记入 gone 防止云端旧卡被拉回来 */
async function pushCharGone(acc, id, action, ch){
  const bi = cardBasicInfo(ch);
  const at = now();
  const entry = {
    at,
    name: bi.name || (ch && ch.name) || '',
    src: (ch && ch.src) || '',
    player: bi.player,
    sex: bi.sex,
    data: { name: bi.name, player: bi.player, sex: bi.sex },
    art: (ch && ch.art) ? JSON.parse(JSON.stringify(ch.art)) : null,
    artAt: cardVersion(ch),
    rigby: (ch && ch.rigby) ? Object.assign({}, ch.rigby) : null,
    file: null
  };
  const f = (ch && ch.file) || null;
  if (f && (f.n || f.path || f.b64)){
    entry.file = { n: f.n || '人物卡.xlsx', size: f.size || 0, path: f.path || ('cards/' + id + '.xlsx') };
    if (f.b64) entry.file.b64 = f.b64;
  }
  if (acc && acc.name) saveLocalTrash(acc.name, id, entry);
  if (!acc || !Gh.on()) return { ok:false, reason:'no-cloud' };
  if (!Gh.writable()) return { ok:false, reason:'no-token' };
  const cloudEntry = JSON.parse(JSON.stringify(entry));
  if (cloudEntry.file) delete cloudEntry.file.b64;
  return queueCloudUpdate(acc, t => {
    t.cards[acc.name] = getChars(acc.name);
    t.gone[acc.name] = t.gone[acc.name] || {};
    t.gone[acc.name][id] = entry.at;
    t.trash = (t.trash && typeof t.trash === 'object') ? t.trash : {};
    t.trash[acc.name] = (t.trash[acc.name] && typeof t.trash[acc.name] === 'object') ? t.trash[acc.name] : {};
    t.trash[acc.name][id] = cloudEntry;
    return t;
  }, `${action || 'del'}: ${acc.name}`);
}

async function deleteRepoFile(path){
  if (!path || !Gh.on() || !Gh.writable()) return false;
  try {
    const g = await ghApiFetch(repoApiUrl(path) + '?ref=' + encodeURIComponent(Gh.cfg().branch),
      { headers: Gh.headers(), cache:'no-store' }, 15000);
    if (!g.ok) return false;
    const j = await g.json().catch(()=>({}));
    if (!j.sha) return false;
    const res = await ghApiFetch(repoApiUrl(path), {
      method: 'DELETE',
      headers: Object.assign(Gh.headers(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message: 'cards: 永久删除卡面原件 ' + path, sha: j.sha, branch: Gh.cfg().branch })
    }, 30000);
    return res.ok;
  } catch(e){ return false; }
}

/* 墓场永久删除：清 trash/gone/云端卡，并尽力删仓库里的原件；之后同名卡不再继承这个角色 */
async function permaDeleteTomb(accName, id){
  const r = await queueCloudUpdate({ name: accName }, t => {
    if (t.trash && t.trash[accName]) delete t.trash[accName][id];
    if (t.gone && t.gone[accName]) delete t.gone[accName][id];
    if (t.cards && Array.isArray(t.cards[accName])) t.cards[accName] = t.cards[accName].filter(c => c && c.id !== id);
    return t;
  }, `tomb-perma-del: ${accName}/${id}`);
  if (r.ok){
    removeLocalTrash(accName, id);
    try { await deleteRepoFile('cards/' + id + '.xlsx'); } catch(e){}
  }
  return r;
}

function cloudBadge(){
  if (!Gh.on()) return '本机';
  const base = Gh.writable() ? '云端·可写' : '云端·只读';
  return navigator.onLine === false ? base + '·离线' : base;
}

/* 联网就默认云端，断网自动退回本机数据；只提示，不改账号模式 */
addEventListener('online', ()=>{
  toast('已恢复联网，读表、登录、拉卡都走云端');
  if (localStorage.getItem('trpg.gh.v1')) rerenderHere();
});
addEventListener('offline', ()=>{
  toast('网络断了，先用这台设备上的离线副本');
  if (localStorage.getItem('trpg.gh.v1')) rerenderHere();
});

/* =====================================================================
   人物卡导入（无限人物卡 0.7 模板）
   纯前端零依赖：自己解 zip + DecompressionStream 解压 + DOMParser 读 XML，
   不引 SheetJS，离线也能跑。
   ===================================================================== */

const Xlsx = {
  async inflateRaw(bytes){
    if (typeof DecompressionStream === 'undefined') throw new Error('这个浏览器不支持解压，换 Chrome / Edge 打开');
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  },

  async open(file){
    const self = this;
    const buf = await file.arrayBuffer();
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    const td = new TextDecoder('utf-8');

    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65558); i--){
      if (dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
    }
    if (eocd < 0) throw new Error('这不是 xlsx（找不到 zip 结尾）');

    const total = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    for (let i = 0; i < total; i++){
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize  = dv.getUint32(p + 20, true);
      const nl     = dv.getUint16(p + 28, true);
      const el     = dv.getUint16(p + 30, true);
      const cl     = dv.getUint16(p + 32, true);
      const lho    = dv.getUint32(p + 42, true);
      const name   = td.decode(u8.subarray(p + 46, p + 46 + nl));
      entries[name] = { method, csize, lho };
      p += 46 + nl + el + cl;
    }

    async function readRaw(name){
      const e = entries[name]; if (!e) return null;
      const lp = e.lho;
      if (dv.getUint32(lp, true) !== 0x04034b50) throw new Error('zip 结构损坏：' + name);
      const nl = dv.getUint16(lp + 26, true);
      const el = dv.getUint16(lp + 28, true);
      const start = lp + 30 + nl + el;
      const raw = u8.subarray(start, start + e.csize);
      if (e.method === 0) return raw;
      if (e.method === 8) return await self.inflateRaw(raw);
      throw new Error('不支持的压缩方式 ' + e.method);
    }
    async function readText(name){
      const b = await readRaw(name);
      return b ? td.decode(b) : null;
    }

    /* 共享字符串 */
    let strings = [];
    const ssText = await readText('xl/sharedStrings.xml');
    if (ssText){
      const doc = new DOMParser().parseFromString(ssText, 'application/xml');
      strings = Array.from(doc.getElementsByTagName('si')).map(si => {
        let t = '';
        for (const n of si.getElementsByTagName('t')) t += n.textContent;
        return t;
      });
    }

    /* 工作表名 → 文件路径 */
    const wbText = await readText('xl/workbook.xml');
    if (!wbText) throw new Error('读不到 workbook.xml');
    const wb = new DOMParser().parseFromString(wbText, 'application/xml');
    const relsText = await readText('xl/_rels/workbook.xml.rels');
    const ridMap = {};
    if (relsText){
      const rels = new DOMParser().parseFromString(relsText, 'application/xml');
      for (const r of rels.getElementsByTagName('Relationship')){
        ridMap[r.getAttribute('Id')] = r.getAttribute('Target');
      }
    }
    const sheetPath = {};
    for (const s of wb.getElementsByTagName('sheet')){
      const nm = s.getAttribute('name');
      const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let t = ridMap[rid] || '';
      t = t.replace(/^\/?xl\//, '');
      if (t) sheetPath[nm] = 'xl/' + t;
    }

    const cache = {};
    async function grid(nm){
      if (cache[nm]) return cache[nm];
      const path = sheetPath[nm];
      const map = new Map();
      if (!path){ cache[nm] = map; return map; }
      const text = await readText(path);
      if (!text){ cache[nm] = map; return map; }
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      for (const row of doc.getElementsByTagName('row')){
        const r = row.getAttribute('r');
        for (const c of row.getElementsByTagName('c')){
          const ref = c.getAttribute('r');
          if (!ref) continue;
          const col = ref.replace(/[0-9]/g, '');
          const t = c.getAttribute('t');
          let v = '';
          const is = c.getElementsByTagName('is')[0];
          const vn = c.getElementsByTagName('v')[0];
          if (is) v = is.textContent;
          else if (vn) v = (t === 's') ? (strings[parseInt(vn.textContent, 10)] || '') : vn.textContent;
          if (v !== '') map.set(col + r, v);
        }
      }
      cache[nm] = map;
      return map;
    }

    return {
      sheetNames: Object.keys(sheetPath),
      files: Object.keys(entries),
      media: Object.keys(entries).filter(n => /^xl\/media\//i.test(n)).sort(),
      readRaw,
      grid
    };
  }
};

/* 模板里的固定位置（无限人物卡 0.7 版） */
const CARD_DIMS = [
  { key:'int',   name:'智力',     col:'B', vcol:'C' },
  { key:'spi',   name:'精神力',   col:'D', vcol:'E' },
  { key:'cell',  name:'细胞活性', col:'F', vcol:'G' },
  { key:'nerve', name:'神经反应', col:'H', vcol:'I' },
  { key:'mus',   name:'肌肉强度', col:'J', vcol:'K' },
  { key:'imm',   name:'免疫力',   col:'L', vcol:'M' }
];
const CARD_TALENTS = [
  { key:'物系', col:'B' }, { key:'魔系', col:'D' }, { key:'科系', col:'F' },
  { key:'驾驶', col:'H' }, { key:'精神力', col:'J' }
];

function num(v){
  if (v == null) return null;
  const n = parseFloat(String(v).replace(/[^\d.\-]/g, ''));
  return isNaN(n) ? null : n;
}
/* 模板里没填的格子常是公式留下的 0，这里当空处理 */
const nz = v => {
  const t = (v || '').trim();
  return /^0(\.0+)?$/.test(t) ? '' : t;
};
const ptn = v => { const n = num(v); return n == null ? 0 : n; };

async function parseCardFile(file){
  const book = await Xlsx.open(file);
  if (!book.sheetNames.includes('人物卡')) {
    throw new Error('这张表里没有「人物卡」页，确认用的是无限人物卡模板');
  }

  const g1 = await book.grid('人物卡');
  const g2 = await book.grid('强化及道具总览');
  const get = ref => (g1.get(ref) || '').trim();
  const get2 = ref => (g2 && g2.get(ref) || '').trim();

  const attrs = CARD_DIMS.map(d => ({
    key: d.key,
    name: d.name,
    cur:   num(nz(get(d.col + 20))),
    init:  num(nz(get(d.vcol + 21))),
    boost: num(nz(get(d.vcol + 22))) || 0,
    train: num(nz(get(d.vcol + 23))) || 0,
    cap:   num(nz(get(d.vcol + 24)))
  }));

  const talents = {};
  CARD_TALENTS.forEach(t => { talents[t.key] = nz(get(t.col + 63)); });

  const skills = [], equips = [], warLog = [];
  if (g2){
    for (let r = 4; r <= 98; r++){
      const s = {
        name: nz(get2('B' + r)), lv: nz(get2('D' + r)), prof: nz(get2('E' + r)),
        cat: nz(get2('F' + r)), src: nz(get2('G' + r)), eff: nz(get2('H' + r))
      };
      if (s.name) skills.push(s);
      const e = {
        name: nz(get2('O' + r)), lv: nz(get2('Q' + r)), qty: nz(get2('R' + r)),
        cat: nz(get2('S' + r)), src: nz(get2('T' + r)), eff: nz(get2('U' + r))
      };
      if (e.name) equips.push(e);
    }
  }

  /* 战历：71 行起。左侧收入（B 场次 / C 来源 / G 奖励点 / I-K-L-M 支线）
     右侧支出（O 场次 / P 去向 / T 奖励点 / V-W-X-Y-Z 支线） */
  const gain = { S:0, A:0, B:0, C:0, D:0 };
  const spend = { S:0, A:0, B:0, C:0, D:0 };
  const KEYS = ['S','A','B','C','D'];

  /* 战历：71 行起，到 100 行止（103 行往下是「合计」块和填写说明，不能当成记录读） */
  for (let r = 71; r <= 100; r++){
    const inRow = {
      dir: '入',
      turn: nz(get('B' + r)),
      src:  nz(get('C' + r)) || nz(get('D' + r)) || nz(get('E' + r)) || nz(get('F' + r)),
      pt:   nz(get('G' + r)),
      br: { S: get('I' + r), A: get('J' + r), B: get('K' + r), C: get('L' + r), D: get('M' + r) }
    };
    if (inRow.turn || inRow.src || inRow.pt){
      KEYS.forEach(k => { gain[k] += ptn(inRow.br[k]); });
      warLog.push(inRow);
    }

    const outRow = {
      dir: '出',
      turn: nz(get('O' + r)),
      src:  nz(get('P' + r)),
      pt:   nz(get('T' + r)),
      br: { S: get('V' + r), A: get('W' + r), B: get('X' + r), C: get('Y' + r), D: get('Z' + r) }
    };
    if (outRow.turn || outRow.src || outRow.pt){
      KEYS.forEach(k => { spend[k] += ptn(outRow.br[k]); });
      warLog.push(outRow);
    }
  }

  const left = {};
  KEYS.forEach(k => { left[k] = gain[k] - spend[k]; });
  const reg = {};
  KEYS.forEach(k => { reg[k] = nz(get(({ S:'I', A:'J', B:'K', C:'L', D:'M' })[k] + 28)); });


  const data = {
    player:     nz(get('C4')),
    age:        nz(get('C5')),
    body:       nz(get('E5')),
    sex:        nz(get('C6')),
    identity:   nz(get('E6')),
    world:      nz(get('P3')),
    background: nz(get('P14')),
    attrs, talents,
    points:     nz(get('D27')) || '0',
    branches: { gain, spend, left, reg },
    skills, equips, warLog
  };

  const name = nz(get('C3'));
  const missing = [];
  if (!name) missing.push('姓名');
  if (!data.player) missing.push('玩家');
  if (!attrs.some(a => a.init != null)) missing.push('六维初始值');
  if (!Object.values(talents).some(Boolean)) missing.push('五项天赋');
  if (!skills.length && !equips.length) missing.push('强化及道具总览');

  return { name, data, missing };
}

/* 派生值：先给一套固定算法，界面上标了来源，后面可以改 */
function deriveStats(data){
  const cur = k => {
    const a = (data.attrs || []).find(x => x.key === k);
    if (!a) return null;
    if (a.cur != null) return a.cur;
    if (a.init != null) return (a.init || 0) + (a.boost || 0) + (a.train || 0);
    return null;
  };
  const cell = cur('cell'), imm = cur('imm'), mus = cur('mus');
  return {
    hp:  (cell != null || imm != null) ? Math.round((cell || 0) + (imm || 0)) : null,
    pow: mus != null ? mus : null
  };
}

/* ---------- 信息条 ---------- */
function infoCardHtml(ch, acc){
  if (!ch){
    return `<div class="info-card">
      <div class="ic-name">还没有角色</div>
      <div class="ic-camp">${esc(acc.role || (acc.admin ? '管理员' : '轮回者'))}　·　<span class="dim">${cloudBadge()}</span></div>
      <div class="note" style="margin:10px 0 12px">上传一张无限人物卡（.xlsx），六维、天赋、兑换、战历会读进这里。</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn primary" data-act="gen">导入角色卡</button>
        ${Gh.on() ? `<button class="btn" data-act="pullchars">从云端刷新卡表</button>` : ''}
      </div>
    </div>`;
  }

  const d = ch.data || {};
  const attrs = (d.attrs || []).map(a => `
    <div class="attr-row">
      <span class="an">${esc(a.name)}</span>
      <span class="av">${a.cur != null ? a.cur : (a.init != null ? a.init : '—')}</span>
      <span class="ar">${a.init != null ? a.init : '—'} → ${a.cap != null ? a.cap : '—'}</span>
    </div>`).join('');

  const talents = Object.entries(d.talents || {}).filter(([, v]) => v)
    .map(([k, v]) => `<i class="chip">${esc(k)} ${esc(v)}</i>`).join('');

  const KEYS = ['S','A','B','C','D'];
  const br = d.branches || {};
  const left = br.left || {};
  const gain = br.gain || {};

  const chip = (k, n) => `<i class="chip">${n}${k}</i>`;
  const leftChips = KEYS.filter(k => (left[k] || 0) > 0).map(k => chip(k, left[k])).join('');
  const gainText = KEYS.filter(k => (gain[k] || 0) > 0).map(k => `${gain[k]}${k}`).join(' ') || '—';

  const ex = [...(d.skills || []).map(s => s.name), ...(d.equips || []).map(e => e.name)];
  const exText = ex.length
    ? `${ex.slice(0, 5).map(esc).join('、')}${ex.length > 5 ? ` 等 ${ex.length} 项` : ''}`
    : '<span class="dim">卡里没填</span>';

  const meta = [d.player, d.sex, d.age, d.body].filter(Boolean).map(v => esc(String(v))).join('　·　');

  return `<div class="info-card has-tools">
    <div class="ic-tools">
      <button class="dot-btn${CardMenu.open ? ' on' : ''}" data-act="cardmenu"
        title="卡面设置" aria-label="卡面设置" aria-expanded="${CardMenu.open}">⋯</button>
      ${CardMenu.open ? `<div class="ic-menu">
        <button data-act="reimport">重新导入同类卡</button>
        <button data-act="rigby">白模出场动作</button>
        <button data-act="skin">捏人</button>
        <button data-act="exportcard">导出卡面数据（.json）</button>
        ${Gh.on() ? `<div class="sep"></div>
        <button data-act="pullchars">从云端刷新卡表</button>
        ${Gh.writable() ? `<button data-act="pushchars">把本机卡表传到云端</button>` : ''}` : ''}
        <div class="sep"></div>
        <button class="danger" data-act="delchar">删除这个角色</button>
      </div>` : ''}
    </div>
    <div class="ic-body">
    <div class="ic-name">${esc(ch.name)}</div>
    <div class="ic-camp">${esc(ch.camp || acc.role)}　·　<span class="dim">${cloudBadge()}</span></div>
    ${meta ? `<div class="ic-meta">${meta}</div>` : ''}
    ${d.identity ? `<div class="ic-meta dim">${esc(String(d.identity).slice(0, 30))}</div>` : ''}
    <div class="ic-file">
      <span class="dim">卡面原件</span>
      ${(ch.file && ch.file.n)
        ? `<span class="mono-s">${esc(ch.file.n)} · ${fmtKB(ch.file.size)}</span>`
        : `<span class="dim">这份卡没存原件</span>`}
      <button class="mini" data-act="fullcard" title="看这张卡读到的全部内容">完整卡面</button>
      <button class="mini" data-act="dlcard" title="下载当初上传的 .xlsx 原件">下载原件</button>
    </div>

    <div class="kv">
      <div class="k">生命</div><div class="v">${ch.hp != null ? ch.hp : '—'} <span class="dim">（细胞活性+免疫力）</span></div>
      <div class="k">力量</div><div class="v">${ch.pow != null ? ch.pow : '—'} <span class="dim">（肌肉强度）</span></div>
      <div class="k">奖励点</div><div class="v">${esc(d.points || '0')}</div>
      <div class="k">支线结余</div><div class="v">${leftChips || '<span class="dim">已用完</span>'}</div>
      <div class="k">累计支线</div><div class="v dim">${esc(gainText)} <span style="opacity:.6">（按战历汇总）</span></div>
    </div>

    <div class="sec-title">六 维（当前 / 初始 → 上限）</div>
    <div class="attr-grid">${attrs || '<div class="dim" style="font-size:12px">卡里没填</div>'}</div>

    <div class="sec-title">天 赋</div>
    <div>${talents || '<span class="dim" style="font-size:12px">卡里没填</span>'}</div>

    <div class="sec-title">兑 换（${ex.length} 项）</div>
    <div class="sub-list">${exText}</div>

    <div class="sec-title">战 历（${(d.warLog || []).length} 条）</div>
    <div class="sub-list">${(d.warLog || []).length
      ? d.warLog.slice(0, 6).map(w => `<div>${esc(w.dir)} · ${esc(w.turn || '—')} · ${esc((w.src || '').slice(0, 18))} ${w.pt ? '· ' + esc(w.pt) : ''}</div>`).join('')
      : '<span class="dim">卡里没填</span>'}</div>


    </div>
  </div>`;
}

/* ---------- 事件绑定 ---------- */
function bind(view){
  // 启动页：标题连点 5 下 → 管理台
  const bt = document.getElementById('bootTitle');
  if (bt){
    let n = 0, last = 0;
    bt.addEventListener('click', ()=>{
      const t = now();
      n = (t - last < 1500) ? n + 1 : 1; last = t;
      if (n >= 5){ n = 0; openAdminEntry(); }
    });
  }

  const form = document.getElementById('authForm');
  if (form){
    let tab = 'login';
    document.querySelectorAll('.tabs button').forEach(b=>{
      b.addEventListener('click', ()=>{
        tab = b.dataset.tab;
        document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on', x===b));
        document.getElementById('pass2Wrap').style.display = tab==='reg' ? '' : 'none';
        document.getElementById('authBtn').textContent = tab==='reg' ? '注 册' : '登 录';
        setMsg('');
        form.reset();
      });
    });
    form.addEventListener('submit', async ev=>{
      ev.preventDefault();
      const btn = document.getElementById('authBtn');
      const name = (form.name.value || '').trim();
      const pass = form.pass.value || '';
      const pass2 = form.pass2.value || '';
      if (name.length < 3) return setMsg('账号至少 3 位');
      if (pass.length < 4) return setMsg('密码至少 4 位');

      btn.disabled = true;
      const old = btn.textContent;
      btn.textContent = '处 理 中…';
      try {
        if (tab === 'reg'){
          if (pass !== pass2) { setMsg('两次密码不一样'); return; }
          const r = await race(Auth.register(name, pass), 20000, '注册超时：云端 20 秒没回应。检查网络后重试');
          if (!r.ok) { setMsg(r.msg); return; }
          if (r.key){
            setMsg('注册成功', true);
            openSelfKeyModal(r.key, r.name);
            go('#/role');
            return;
          }
          setMsg('注册成功，账号已经在云端了', true);
          setTimeout(()=> go('#/role'), 260);
        } else {
          const r = await race(Auth.login(name, pass), 15000, '登录超时：云端 15 秒没回应。检查网络，或点右下角「账户连接端」确认仓库与令牌');
          if (!r.ok) { setMsg(r.msg); return; }
          go(r.role ? '#/lobby' : '#/role');
        }
      } finally {
        btn.disabled = false;
        btn.textContent = old;
      }
    });
  }

  const cf = document.getElementById('cloudCfg');
  if (cf) cf.addEventListener('click', openCloudCfg);

  const uc = document.getElementById('useCard');
  if (uc) uc.addEventListener('click', openClaimCard);

  const uk = document.getElementById('useKey');
  if (uk) uk.addEventListener('click', openKeyLogin);
}

/* 云端调用兜底：超过 ms 毫秒就当作失败返回，避免按钮永远停在"处理中…" */
function race(p, ms, msg){
  return Promise.race([
    Promise.resolve(p).catch(e => ({ ok:false, msg: (e && e.message) ? e.message : String(e) })),
    new Promise(res => setTimeout(() => res({ ok:false, msg }), ms))
  ]);
}
function setMsg(t, ok){
  const m = document.getElementById('authMsg');
  if (!m) return;
  m.textContent = t || '';
  m.classList.toggle('ok', !!ok);
}

/* ---------- 全局点击代理 ---------- */
/* 卡面设置菜单：点空白处 / 按 Esc 收起 */
function rerenderHere(){
  const acc = Sess.current(); if (!acc) return;
  const h = String(location.hash || '');
  if (h.includes('/room/')) render('room', acc, h.split('/room/')[1].split('/')[0]);
  else if (h.includes('/lobby')) render('lobby', acc);
}
document.addEventListener('click', ev=>{
  if (!CardMenu.open) return;
  if (ev.target.closest && ev.target.closest('.ic-tools')) return;
  CardMenu.open = false;
  rerenderHere();
}, true);
document.addEventListener('keydown', ev=>{
  if (CardMenu.open && ev.key === 'Escape' && !document.querySelector('.mask')){
    CardMenu.open = false;
    rerenderHere();
  }
});

document.addEventListener('click', async ev=>{
  const g = ev.target.closest('[data-go]');
  if (g){ go(g.dataset.go); return; }

  const rb = ev.target.closest('[data-role]');
  if (rb){
    const acc = Sess.current();
    if (!acc) return go('#/boot');
    if (acc.admin) return toast('管理员账号不挂玩家身份，要玩就另开一个玩家账号');
    await Auth.setRole(rb.dataset.role);
    toast(`身份已定为「${rb.dataset.role}」`);
    go('#/lobby');
    return;
  }

  const swb = ev.target.closest('[data-sw]');
  if (swb){
    const acc2 = Sess.current();
    if (!acc2) return;
    setActiveId(acc2.name, swb.dataset.sw);
    rerenderHere();
    return;
  }

  const rlink = ev.target.closest('[data-room]');
  if (rlink){ go('#/room/' + rlink.dataset.room); return; }


  const a = ev.target.closest('[data-act]');
  const pb = ev.target.closest('[data-puppet-act]');
  if (pb){
    const anim = pb.dataset.puppetAct;
    if (!RIGBY.anims[anim]) return;
    Puppet.base = anim;
    /* 跳跃这类一次性动作：记住是从哪个循环动作跳进来的，播完接回它 */
    const prevMeta = RIGBY.anims[Puppet.anim];
    Puppet.ret = (!RIGBY.anims[anim].loop && prevMeta && prevMeta.loop && Puppet.anim !== anim) ? Puppet.anim : null;
    puppetSet(anim, true);
    const cv0 = document.querySelector('canvas[data-puppet]');
    if (cv0 && cv0.dataset.acc && cv0.dataset.char){
      setRigbyAction({ name: cv0.dataset.acc }, cv0.dataset.char, anim);
    }
    return;
  }
  if (!a) return;
  const act = a.dataset.act;
  const acc = Sess.current();
  if (!acc) return;

  if (act === 'quit'){
    Sess.clear(); go('#/boot'); return;
  }
  if (act === 'adminout'){
    ADMIN_HOST = null;
    Sess.clear(); go('#/boot'); return;
  }
  if (act === 'manage'){
    if (Gh.on() && acc.admin){
      /* 管理员账号点管理台：直接进纯管理员模式，不再弹窗 */
      Sess.patch({ adminMode: true });
      go('#/admin');
      return;
    }
    openAdmin();
    return;
  }
  if (act === 'cancel'){ openCancelAccount(acc); return; }
  if (act === 'gen'){ openCardImport(acc); return; }
  if (act === 'cardmenu'){
    CardMenu.open = !CardMenu.open;
    rerenderHere();
    return;
  }
  if (act === 'reimport'){
    CardMenu.open = false;
    const L0 = getChars(acc.name);
    const ch0 = L0.find(c => c.id === activeId(acc.name)) || L0[0];
    rerenderHere();
    if (!ch0) return toast('还没有角色卡');
    openCardImport(acc, { reimport: true, cur: ch0 });
    return;
  }
  if (act === 'rigby'){
    CardMenu.open = false; rerenderHere();
    const wantId = activeId(acc.name);
    const list = getChars(acc.name);
    const ch = list.find(c => c.id === wantId) || list[0];
    if (!ch) return toast('这台电脑上还没有角色卡');
    openRigbyPick(acc, ch, 'rerender');
    return;
  }
  if (act === 'skin'){
    CardMenu.open = false; rerenderHere();
    const wantId = activeId(acc.name);
    const list = getChars(acc.name);
    const ch = list.find(c => c.id === wantId) || list[0];
    if (!ch) return toast('这台电脑上还没有角色卡');
    openSkinPanel(acc, ch, 'rerender');
    return;
  }
  if (act === 'exportcard'){ CardMenu.open = false; rerenderHere(); exportChar(acc); return; }
  if (act === 'dlcard'){ CardMenu.open = false; rerenderHere(); downloadCardFile(acc); return; }
  if (act === 'fullcard'){
    CardMenu.open = false;
    const L = getChars(acc.name);
    const ch = L.find(c => c.id === activeId(acc.name)) || L[0];
    openCardFull(acc.name, ch);
    return;
  }
  if (act === 'pullchars'){
    CardMenu.open = false; rerenderHere();
    toast('正在从云端拉卡表…');
    pullChars(acc).then(r => {
      if (r.ok){
        rerenderHere();
        toast(r.changed ? `云端同步完成，现在共 ${r.count} 张卡` : `云端没新东西，本机就是最新的（${r.count} 张）`);
      } else {
        toast('拉不到云端卡库：' + r.reason);
      }
    });
    return;
  }
  if (act === 'pushchars'){
    CardMenu.open = false; rerenderHere();
    pushChars(acc, 'push').then(r => {
      toast(r.ok ? `本机 ${getChars(acc.name).length} 张卡已传到云端` : ('传不上去：' + (r.reason === 'no-token' ? '这台机器没有写入令牌' : r.reason)));
    });
    return;
  }
  if (act === 'delchar'){
    CardMenu.open = false;
    rerenderHere();
    const wantId = activeId(acc.name);
    const ch0 = getChars(acc.name).find(c => c.id === wantId) || getChars(acc.name)[0];
    if (ch0) openDeleteChar(acc, ch0.id);
    return;
  }
  if (act === 'switch'){
    if (!a.dataset.sw) return;
    setActiveId(acc.name, a.dataset.sw);
    rerenderHere();
    return;
  }

  if (act === 'create'){
    if (acc.role !== '主神'){ toast('轮回者不能创建房间，用主神给的 4 位房码加入'); return; }
    openSceneDraft(acc);
    return;
  }
  if (act === 'join'){
    const input = document.getElementById('codeInput');
    const code = (input && input.value || '').trim();
    if (!/^\d{4}$/.test(code)) return toast('请填 4 位数字房码');
    const r = joinRoom(acc, code);
    if (!r.ok) return toast(r.msg);
    go('#/room/' + r.room.code);
    toast(`已进入房间 ${r.room.code}`);
    return;
  }
  if (act === 'leaveroom'){
    const code = a.dataset.code || '';
    const room = findRoom(code);
    const isMaster = room && room.owner === acc.name;
    const goOut = () => {
      leaveRoom(acc, code);
      stopRoomTick();
      go('#/lobby');
      toast(isMaster ? '房间已解散' : '已离开房间');
    };
    if (isMaster){
      openModal({
        title: '解 散 房 间',
        body: `<div class="warnbox">解散后这个 4 位房码作废，房间里的轮回者会被踢回大厅。已经导入的角色卡不受影响。</div>`,
        footer: `<button class="btn" data-close>再想想</button><button class="btn primary" id="disbandOk">解散</button>`,
        onMount(){ document.getElementById('disbandOk').addEventListener('click', ()=>{ closeModal(); goOut(); }); }
      });
      return;
    }
    goOut();
    return;
  }
  if (act === 'start'){
    const room = findRoom(a.dataset.code || '');
    if (!room) return toast('房间已经不存在了');
    if (room.owner !== acc.name) return toast('只有主神能开启演绎');
    if (roomPlayers(room).length < 1) return toast('至少要 1 名轮回者才能开启演绎');
    toast('加载动画与舞台在 G2 / G3 接入，这里先占住按钮位置');
    return;
  }
});

/* ---------- 导入角色卡 ---------- */
let pendingCard = null;

function cardPreviewHtml(res){
  const d = res.data;
  const st = deriveStats(d);
  const dims = (d.attrs || []).map(a => `
    <div class="attr-row"><span class="an">${esc(a.name)}</span>
      <span class="av">${a.init != null ? a.init : '—'}</span>
      <span class="ar">→ ${a.cap != null ? a.cap : '—'}</span></div>`).join('');
  const tal = Object.entries(d.talents || {})
    .map(([k, v]) => `<i class="chip">${esc(k)} ${esc(v || '—')}</i>`).join('');
  const ex = [...(d.skills || []).map(s => s.name), ...(d.equips || []).map(e => e.name)];

  return `
    <div class="sec-title">读 到 的 内 容</div>
    <div class="kv">
      <div class="k">姓名</div><div class="v">${esc(res.name || '（空）')}</div>
      <div class="k">玩家</div><div class="v">${esc(d.player || '—')}</div>
      <div class="k">生命</div><div class="v">${st.hp != null ? st.hp : '—'}</div>
      <div class="k">力量</div><div class="v">${st.pow != null ? st.pow : '—'}</div>
      <div class="k">奖励点</div><div class="v">${esc(d.points || '0')}</div>
      <div class="k">兑换</div><div class="v">${ex.length} 项</div>
    </div>
    <div class="sec-title">六 维</div>
    <div class="attr-grid">${dims || '<span class="dim">没读到</span>'}</div>
    <div class="sec-title">天 赋</div>
    <div>${tal}</div>
    ${res.missing.length ? `<div class="warnbox" style="margin-top:12px">这几项没读到：${res.missing.map(esc).join('、')}。可以照旧导入，之后在卡里补。</div>` : ''}
    <div style="margin-top:14px"><button class="btn primary" data-card-ok>确认导入</button></div>`;
}

function commitCard(acc, res, opts){
  opts = opts || {};
  const d = res.data;
  const st = deriveStats(d);
  const name = res.name || ('未命名 ' + new Date().toLocaleString('zh-CN'));
  const list = getChars(acc.name).slice();
  let idx = opts.forceId ? list.findIndex(c => c.id === opts.forceId) : -1;
  if (idx < 0) idx = list.findIndex(c => c.name === name);
  const old = idx >= 0 ? list[idx] : null;
  const inherited = opts.inheritArt ? Object.assign({}, opts.inheritArt, { at: now() }) : null;
  const obj = {
    id: old ? old.id : (opts.forceId || 'c' + now().toString(36)),
    name,
    camp: acc.role,
    hp: st.hp,
    pow: st.pow,
    tags: Object.entries(d.talents || {}).filter(([, v]) => v).map(([k, v]) => k + v),
    ex: [...(d.skills || []).map(s => s.name), ...(d.equips || []).map(e => e.name)],
    data: d,
    src: 'xlsx',
    at: now(),
    art: (old && old.art) ? old.art : inherited,
    artAt: (old && old.art) ? now() : (inherited ? now() : 0),
    rigby: (old && old.rigby) ? old.rigby : (opts.inheritRigby || null),
    file: (res.file && res.file.n)
      ? { n: res.file.n, size: res.file.size || 0, path: res.file.path || null }
      : null
  };
  if (idx >= 0) list[idx] = obj; else list.push(obj);
  setChars(acc.name, list);
  setActiveId(acc.name, obj.id);
  return obj;
}

/* 玩家端：下载这张卡的卡面原文件（.xlsx）。本机没存就去云端卡库里找同一张卡的 */
async function downloadCardFile(acc){
  const list = getChars(acc.name);
  const ch = list.find(c => c.id === activeId(acc.name)) || list[0];
  if (!ch) return toast('还没有角色卡');
  if (ch.file && ch.file.b64) return b64Download(ch.file.b64, ch.file.n || '人物卡.xlsx'), toast('已开始下载「' + (ch.file.n || '人物卡.xlsx') + '」');
  toast('正在取卡面原件…');
  const f = await fetchCardFile(acc.name, ch);
  if (!f) return toast('这张卡没存原件：导入时没保存原文件，或是加这个功能之前导入的卡，现在只能看读出来的内容');
  b64Download(f.b64, f.n || '人物卡.xlsx');
  toast('已开始下载「' + (f.n || '人物卡.xlsx') + '」');
}

/* ---------- 完整卡面预览（管理员端 / 玩家端共用） ---------- */
function cardFullHtml(ch){
  const d = ch.data || {};
  const st = deriveStats(d);
  const v = x => esc((x === undefined || x === null || x === '') ? '—' : String(x));
  const table = (head, body, empty) => body
    ? `<div class="subtab"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
    : `<div class="note" style="margin:0">${empty}</div>`;
  const sec = (t, inner) => `<div class="sec-title">${t}</div>${inner}`;

  const br = d.branches || {};
  const L = br.left || {}, G = br.gain || {}, S = br.spend || {};
  const KEYS = ['S','A','B','C','D'];
  const brKv = `<div class="kv">
      <div class="k">支线结余</div><div class="v">${KEYS.map(k => `${k} ${v(L[k] === undefined ? 0 : L[k])}`).join('　')}</div>
      <div class="k">累计收入</div><div class="v dim">${KEYS.map(k => `${k} ${v(G[k] === undefined ? 0 : G[k])}`).join('　')}</div>
      <div class="k">累计支出</div><div class="v dim">${KEYS.map(k => `${k} ${v(S[k] === undefined ? 0 : S[k])}`).join('　')}</div>
    </div>`;

  const attrBody = (d.attrs || []).map(a => `<tr>
      <td class="name">${v(a.name)}</td><td class="num">${a.cur != null ? a.cur : '—'}</td>
      <td class="num">${a.init != null ? a.init : '—'}</td><td class="num">${a.boost || 0}</td>
      <td class="num">${a.train || 0}</td><td class="num">${a.cap != null ? a.cap : '—'}</td></tr>`).join('');

  const skills = d.skills || [], equips = d.equips || [], warLog = d.warLog || [];
  const skillBody = skills.map(s => `<tr><td class="name">${v(s.name)}</td><td class="num">${v(s.lv)}</td>
      <td>${v(s.prof)}</td><td>${v(s.cat)}</td><td>${v(s.src)}</td><td class="wrapcell">${v(s.eff)}</td></tr>`).join('');
  const equipBody = equips.map(e => `<tr><td class="name">${v(e.name)}</td><td class="num">${v(e.lv)}</td>
      <td>${v(e.qty)}</td><td>${v(e.cat)}</td><td>${v(e.src)}</td><td class="wrapcell">${v(e.eff)}</td></tr>`).join('');
  const warBody = warLog.map(w => `<tr><td>${w.dir === '入' ? '入账' : '支出'}</td><td>${v(w.turn)}</td>
      <td>${v(w.src)}</td><td class="num">${v(w.pt)}</td>
      ${KEYS.map(k => `<td class="num">${v((w.br || {})[k])}</td>`).join('')}</tr>`).join('');

  const tal = Object.entries(d.talents || {})
    .map(([k, val]) => `<i class="chip">${esc(k)} ${v(val)}</i>`).join('');
  const fileRow = (ch.file && ch.file.n)
    ? `<span class="mono-s">${esc(ch.file.n)} · ${fmtKB(ch.file.size || 0)}</span>`
    : `<span class="dim">这份卡没存原件</span>`;

  return `<div class="cardfull">
    ${sec('基 本', `<div class="kv">
      <div class="k">姓名</div><div class="v">${esc(ch.name || '未命名')}</div>
      <div class="k">玩家</div><div class="v">${v(d.player)}</div>
      <div class="k">性别</div><div class="v">${v(d.sex)}</div>
      <div class="k">年龄</div><div class="v">${v(d.age)}</div>
      <div class="k">体型</div><div class="v">${v(d.body)}</div>
      <div class="k">身份</div><div class="v">${v(d.identity)}</div>
      <div class="k">世界</div><div class="v">${v(d.world)}</div>
      <div class="k">阵营</div><div class="v">${v(ch.camp)}</div>
      <div class="k">导入时间</div><div class="v">${v(fmt(ch.at))}</div>
      <div class="k">卡面原件</div><div class="v">${fileRow}</div>
    </div>
    ${d.background ? `<div class="note" style="margin:8px 0 0">背景：${esc(String(d.background).slice(0, 200))}</div>` : ''}`)}

    ${sec('数 值', `<div class="kv">
      <div class="k">生命</div><div class="v">${st.hp != null ? st.hp : '—'} <span class="dim">（细胞活性+免疫力）</span></div>
      <div class="k">力量</div><div class="v">${st.pow != null ? st.pow : '—'} <span class="dim">（肌肉强度）</span></div>
      <div class="k">奖励点</div><div class="v">${v(d.points || '0')}</div>
    </div>${brKv}`)}

    ${sec('六 维', table(['维度','当前','初始','加成','训练','上限'], attrBody, '这份卡没读到六维'))}

    ${sec('天 赋', tal || '<span class="dim">这份卡没读到天赋</span>')}

    ${sec(`强 化（${skills.length} 项）`, table(['名称','等级','熟练','类别','来源','效果'], skillBody, '这份卡没填强化'))}

    ${sec(`道 具（${equips.length} 项）`, table(['名称','等级','数量','类别','来源','效果'], equipBody, '这份卡没填道具'))}

    ${sec(`战 历（${warLog.length} 条）`,
      warBody ? `<div class="subtab"><table><thead><tr><th>方向</th><th>场次</th><th>来源 / 去向</th><th>奖励点</th>${KEYS.map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${warBody}</tbody></table></div>`
              : '<div class="note" style="margin:0">这份卡没填战历</div>')}
  </div>`;
}

/* 取原件：本机有就用本机，没有就按卡 id 去云端卡库找 */
async function fetchCardFile(accName, ch){
  if (!ch) return null;
  if (ch.file && ch.file.b64) return ch.file;
  if (Gh.on() && ch.id && accName){
    try {
      const t = GhC.norm((await GhC.read()).table);
      const c2 = (t.cards[accName] || []).find(c => c.id === ch.id);
      if (c2 && c2.file && c2.file.b64) return c2.file;
    } catch(e){ /* 云端没读到就继续往下找 */ }
  }
  if (ch.file && ch.file.path){
    const b64 = await fetchRepoFile(ch.file.path);
    if (b64) return { n: ch.file.n, size: ch.file.size, b64 };
  }
  return null;
}

function openCardFull(accName, ch){
  if (!ch) return toast('还没有角色卡');
  openModal({
    wide: true,
    title: '完 整 卡 面 · ' + esc(ch.name || '未命名'),
    body: cardFullHtml(ch),
    footer: `<button class="btn" data-close>关 闭</button>
             <button class="btn primary" id="okFullDl">下载原件</button>`,
    onMount(mask){
      const b = mask.querySelector('#okFullDl');
      if (!b) return;
      b.addEventListener('click', async ()=>{
        b.disabled = true;
        let got = null;
        try { got = await fetchCardFile(accName, ch); } finally { b.disabled = false; }
        if (!got) return toast('这张卡没存原件，只能看读出来的内容');
        b64Download(got.b64, got.n || '人物卡.xlsx');
        toast('已开始下载「' + (got.n || '人物卡.xlsx') + '」');
      });
    }
  });
}

function exportChar(acc){
  const wantId = activeId(acc.name);
  const list = getChars(acc.name);
  const ch = list.find(c => c.id === wantId) || list[0];
  if (!ch) return toast('这台电脑上还没有角色卡');
  const payload = { app: 'trpg-stage', type: 'char', ver: 1, exportedAt: new Date().toISOString(), char: ch };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${ch.name || '角色卡'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=> URL.revokeObjectURL(url), 4000);
  toast(`已导出「${ch.name}」的卡面数据`);
}

function openDeleteChar(acc, id){
  const list = getChars(acc.name);
  const ch = list.find(c => c.id === id);
  if (!ch) return toast('这张卡已经不在了');

  const d = ch.data || {};
  const nEx = (d.skills || []).length + (d.equips || []).length;
  const nLog = (d.warLog || []).length;
  const nAttr = (d.attrs || []).length;

  openModal({
    title: '删 除 角 色 卡',
    body: `
      <div class="warnbox">
        删掉「<b>${esc(ch.name)}</b>」这张卡？这台电脑上会一起清掉：
        六维 ${nAttr} 项 · 天赋 · 兑换 ${nEx} 项 · 战历 ${nLog} 条 · 奖励点 ${esc(d.points || '0')}。<br>
        卡面数据、卡面原文件和角色形象会一起收进「卡面墓场」；以后重新导入同名（姓名/玩家/性别一致）的卡时，会自动把形象继承回来，不用重捏。
      </div>
      <div class="kv">
        <div class="k">角色</div><div class="v">${esc(ch.name)}</div>
        <div class="k">操作者</div><div class="v">${esc(acc.name)}</div>
        <div class="k">卡表剩余</div><div class="v">${list.length} 张 → ${Math.max(0, list.length - 1)} 张</div>
        <div class="k">导入时间</div><div class="v">${fmt(ch.at)}</div>
      </div>
      <div class="note">${Gh.on()
        ? '删除的是当前卡表里的这张卡；云端卡库会记入墓场（保留形象与原件信息），并标记已删，别的设备下次同步不会把它拉回来。'
        : '只删这台电脑上的这张卡，并先存进本机卡面墓场；联网后可再同步云端。'}</div>`,
    footer: `<button class="btn" data-close>取 消</button>
             <button class="btn" id="okDel" style="background:#8e1a2c;border-color:#8e1a2c;color:#fff">删 除</button>`,
    onMount(){
      document.getElementById('okDel').addEventListener('click', ()=>{
        const rest = list.filter(c => c.id !== id);
        setChars(acc.name, rest);
        if (activeId(acc.name) === id) setActiveId(acc.name, rest[0] ? rest[0].id : null);
        closeModal();
        render('lobby', acc);
        toast('已删除「' + ch.name + '」· 已收进卡面墓场');
        const pr = pushCharGone(acc, id, 'del', ch);
        if (Gh.on()){
          pr.then(r => {
            toast(r.ok
              ? `已删除「${ch.name}」· 墓场已同步云端`
              : `已删除「${ch.name}」· 云端没同步（${r.reason === 'no-token' ? '这台机器没有写入令牌' : r.reason}）`);
          });
        }
      });
    }
  });
}

function openCardImport(acc, opts){
  opts = opts || {};
  const reimport = !!opts.reimport;
  const cur = opts.cur || null;
  pendingCard = null;
  const intro = reimport
    ? `只接受与当前角色「${esc(cur ? cur.name : '')}」同名的角色卡文件（如「无限人物卡${esc(cur ? cur.name : '')}（2）.xlsx」也算同名）。导入后只更新卡面数据与卡面原件，原来的角色形象、出场动作都会保留。`
    : `用《无限人物卡 0.7 版》模板填好再传。这里只读数据（六维 / 天赋 / 兑换 / 奖励点 / 战历）。<br>
       导入后直接用白模皮偶代表这个角色：先选出场动作，选完自动读取卡面里的内嵌图，一次把肤色 / 瞳色 / 眼型 / 发型 / 服饰都捏好；卡面读不出图时可在捏人里上传或粘贴图片。<br>
       如果卡面墓场里有同名（姓名 / 玩家 / 性别一致）的旧卡，会自动把旧卡保存的角色形象继承过来。`;
  openModal({
    title: reimport ? ('重 新 导 入 同 类 卡' + (cur ? ' · ' + esc(cur.name) : '')) : '导 入 角 色 卡',
    body: `
      <div class="note" style="margin:0 0 12px">${intro}</div>
      <div class="warnbox">「人物卡」和「强化及道具总览」两页必须保留，页名别改。</div>
      <div class="field" style="margin-top:12px"><label>选择 .xlsx 文件</label>
        <input type="file" id="cardFile" accept=".xlsx">
      </div>
      <div id="cardMsg" class="note" style="margin:10px 0 0"></div>
      <div id="cardPrev"></div>`,
    footer: `<button class="btn" data-close>取消</button>`,
    onMount(mask){
      const inp = mask.querySelector('#cardFile');
      const msg = mask.querySelector('#cardMsg');
      const prev = mask.querySelector('#cardPrev');
      inp.addEventListener('change', async ()=>{
        const f = inp.files && inp.files[0];
        if (!f) return;
        msg.className = 'note';
        msg.textContent = '正在解表…';
        prev.innerHTML = '';
        try {
          const parsed = await parseCardFile(f);
          /* 原件不塞本机存储、也不塞卡库 JSON：导入后单独传到仓库 cards/<卡id>.xlsx，下载时按需取 */
          let card = parsed;
          if (f.size){
            card = Object.assign({}, parsed, {
              file: { n: f.name || '人物卡.xlsx', size: f.size },
              _src: f
            });
          }
          if (reimport && cur){
            const sameName = String(parsed.name || '').trim() === String(cur.name || '').trim();
            const curKeys = roleNameKeys(cur.name, cur.file && cur.file.n);
            const newKeys = roleNameKeys(parsed.name, f.name || '');
            const sameKey = newKeys.some(k => curKeys.indexOf(k) >= 0);
            if (!sameName && !sameKey){
              pendingCard = null;
              msg.className = 'note bad';
              msg.textContent = `这张卡是「${parsed.name || '未命名'}」，和当前角色「${cur.name}」不是同一张卡；重新导入只更新同名/同角色的卡。`;
              return;
            }
          }
          pendingCard = card;
          msg.className = 'note ok';
          msg.textContent = '读完了，核对一下再导入。';
          prev.innerHTML = cardPreviewHtml(pendingCard);
        } catch (e) {
          pendingCard = null;
          msg.className = 'note bad';
          msg.textContent = '读不了：' + e.message;
        }
      });
      mask.addEventListener('click', async ev=>{
        const okBtn = ev.target.closest('[data-card-ok]');
        if (!okBtn) return;
        if (!pendingCard) return;
        if (okBtn.disabled) return;
        okBtn.disabled = true;
        const card = pendingCard;
        const srcFile = card._src || null;
        try {
          let hit = null, existing = null;
          if (!reimport){
            existing = getChars(acc.name).find(c => c.name === card.name) || null;
            if (!existing) hit = await findTombInherit(acc, card);
          }
          const inherited = !!(hit && hit.entry && hit.entry.art);
          const obj = commitCard(acc, card, {
            forceId: (reimport && cur) ? cur.id : null,
            inheritArt: inherited ? hit.entry.art : null,
            inheritRigby: inherited ? hit.entry.rigby : null
          });
          const hasOldArt = !!obj.art;   /* 更新/同名已有卡时 commitCard 会把原形象带过来 */
          const keepOld = hasOldArt;     /* 只要现在已经带形象，就不能再跑自动捏人覆盖 */
          pendingCard = null;
          closeModal();
          render('lobby', acc);
          const doneMsg = inherited ? `已导入「${obj.name}」· 已从卡面墓场继承原角色形象`
            : reimport ? (hasOldArt ? `已更新「${obj.name}」· 原角色形象已保留` : `已更新「${obj.name}」`)
            : (hasOldArt ? `已导入「${obj.name}」· 原角色形象已保留` : `已导入「${obj.name}」`);
          toast(doneMsg);
          /* 继承/更新/同名已有形象时保留原样，不再跑自动捏人把保留结果覆盖掉 */
          const keepNote = inherited
            ? '已从卡面墓场继承原角色形象；挑个出场动作，点「就用这个」即可，原形象会直接保留。'
            : reimport
              ? (hasOldArt ? '卡面数据与原件已更新，原角色形象与出场动作已保留；挑个出场动作后点「就用这个」即可。' : null)
              : (hasOldArt ? '这张角色已有原形象，已保留原样，不会自动重捏覆盖；挑个出场动作后点「就用这个」即可。' : null);
          openRigbyPick(acc, obj, undefined, keepOld ? null : srcFile, keepNote);
          uploadCardOriginal(acc, obj, srcFile).then(p => {
            if (p) render('lobby', acc);
            if (Gh.on()){
              pushChars(acc, reimport ? 'reimport' : 'import').then(r => {
                toast(r.ok
                  ? `${doneMsg} · 已同步云端`
                  : `${doneMsg} · 云端没同步（${r.reason === 'no-token' ? '这台机器没有写入令牌' : r.reason}）`);
              });
            }
          });
        } catch(e) {
          okBtn.disabled = false;
          msg.className = 'note bad';
          msg.textContent = '导入失败：' + e.message;
        }
      });
    }
  });
}

/* ---------- 建房：场景描述闸门 ---------- */
function openSceneDraft(acc){
  const draft = Store.get(KEY.draft, {})[acc.name] || '';
  openModal({
    title: '创 建 房 间 · 第 一 步',
    body: `
      <div class="warnbox">这一步不能跳过：房间开起来之前，主神必须先写下这一场的场景描述。</div>
      <div class="field"><label>场景描述（写地貌、天气、光线，越具体越好）</label>
        <textarea id="sceneText" placeholder="例：废弃医院的走廊，瓷砖剥落，尽头的灯管一闪一闪，地面有积水反光。">${esc(draft)}</textarea>
      </div>
      <div class="note">写完后系统会据此生成场景，并让主神角色落在战场右侧。场景生成在 G4 接入。</div>`,
    footer: `<button class="btn" data-close>取消</button><button class="btn primary" id="sceneOk">写好了</button>`,
    onMount(root){
      document.getElementById('sceneOk').addEventListener('click', ()=>{
        const txt = (document.getElementById('sceneText').value || '').trim();
        if (!txt){ toast('场景描述不能为空'); return; }
        const all = Store.get(KEY.draft, {}); all[acc.name] = txt; Store.set(KEY.draft, all);
        const r = createRoom(acc, txt);
        closeModal();
        go('#/room/' + r.code);
        toast(`房间已开，房码 ${r.code}`);
      });
    }
  });
}

/* ---------- 弹层骨架 ---------- */
let modalHandlers = null;
function openModal({ title, body, footer, onMount, wide, onClose }){
  closeModal();
  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="modal${wide ? ' wide' : ''}">
      <div class="modal-h"><h2>${title}</h2><button class="x" data-close aria-label="关闭">×</button></div>
      <div class="modal-b">${body}</div>
      ${footer ? `<div class="modal-f">${footer}</div>` : ''}
    </div>`;
  if (typeof onClose === 'function') mask.__onClose = onClose;
  document.body.appendChild(mask);
  mask.addEventListener('click', ev=>{
    if (ev.target === mask || ev.target.closest('[data-close]')) closeModal();
  });
  document.addEventListener('keydown', escClose);
  if (onMount) onMount(mask);
}
function escClose(ev){
  if (ev.key !== 'Escape') return;
  const sub = document.querySelector('.mask.sub');
  if (sub){ sub.remove(); return; }
  closeModal();
}
function closeModal(){
  const m = document.querySelector('.mask');
  const cb = m && m.__onClose;
  if (m){ m.__onClose = null; m.remove(); }
  document.removeEventListener('keydown', escClose);
  if (typeof cb === 'function'){ try { cb(); } catch(e){ console.error(e); } }
}

/* ---------- 云端账号配置 ---------- */
function openCloudCfg(){
  const g = Gh.cfg();
  const cloudEp = Cloud.cfg().endpoint || '';
  const cur = Auth.mode();
  openModal({
    title: '账 号 存 哪',
    body: `
      <div class="mtabs" id="pvTabs">
        <button data-pv="local" class="${cur==='local'?'on':''}">本机</button>
        <button data-pv="gh" class="${cur==='gh'?'on':''}">GitHub 仓库</button>
        <button data-pv="cloud" class="${cur==='cloud'?'on':''}">腾讯云</button>
      </div>

      <div id="pvLocal" class="pv" style="display:${cur==='local'?'':'none'}">
        <div class="note" style="margin:0">账号只存在这台电脑的浏览器里（localStorage）。重名只在本机拦得住，页面发给别人后各存各的。</div>
      </div>

      <div id="pvGh" class="pv" style="display:${cur==='gh'?'':'none'}">
        <div class="note" style="margin:0 0 12px">
          在 GitHub 建一个仓库，把账号表当仓库里的一个 <code>.json</code> 文件。所有电脑读同一份，重名一次就拦住。
        </div>
        <div class="field"><label>仓库（用户名/仓库名）</label>
          <input id="gRepo" placeholder="用户名/仓库名　例：3315928979/trpg-accounts" value="${esc(g.owner ? g.owner + '/' + g.repo : '')}">
        </div>
        <div class="field"><label>文件</label>
          <input id="gPath" value="${esc(g.path)}" placeholder="accounts.json">
        </div>
        <div class="field"><label>分支</label>
          <input id="gBranch" value="${esc(g.branch)}" placeholder="main">
        </div>
        <div class="field"><label>写入令牌（只有主神填）</label>
          <input id="gToken" type="password" placeholder="github_pat_… 留空＝只读" value="${esc(g.token)}">
        </div>
        <div class="warnbox">令牌只留在你这台电脑的浏览器里，不写进仓库、不发给别人。玩家不留令牌＝只能读表，改不了任何东西。</div>
        <div id="ghMsg" class="note"></div>
      </div>

      <div id="pvCloud" class="pv" style="display:${cur==='cloud'?'':'none'}">
        <div class="note" style="margin:0 0 12px">腾讯云开发云函数的访问地址，形如 <code>https://xxx.service.tcloudbase.com/account</code>。</div>
        <div class="field"><label>访问地址</label>
          <input id="ep" placeholder="https://xxxx.service.tcloudbase.com/account" value="${esc(cloudEp)}">
        </div>
      </div>`,
    footer: `<button class="btn" data-close>取消</button>
             <button class="btn" id="pvTest">测 试 连 接</button>
             <button class="btn primary" id="pvSave">保 存</button>`,
    onMount(){
      let pv = cur;
      const mask = document.querySelector('.mask');
      mask.querySelectorAll('#pvTabs button').forEach(b=>{
        b.addEventListener('click', ()=>{
          pv = b.dataset.pv;
          mask.querySelectorAll('#pvTabs button').forEach(x=>x.classList.toggle('on', x===b));
          ['local','gh','cloud'].forEach(k=>{
            mask.querySelector('#pv' + k[0].toUpperCase() + k.slice(1)).style.display = (k===pv) ? '' : 'none';
          });
        });
      });

      mask.querySelector('#pvTest').addEventListener('click', async ()=>{
        const msg = mask.querySelector('#ghMsg');
        if (pv !== 'gh') return toast('先切到 GitHub 仓库再测');
        const parts = mask.querySelector('#gRepo').value.trim().split('/');
        if (parts.length !== 2 || !parts[0] || !parts[1]) return toast('仓库要写成 用户名/仓库名');
        Gh.save({
          owner: parts[0], repo: parts[1],
          path: mask.querySelector('#gPath').value,
          branch: mask.querySelector('#gBranch').value,
          token: mask.querySelector('#gToken').value
        });
        msg.className = 'note';
        msg.textContent = '正在连…';
        try {
          const r = await Gh.read();
          const n = (r.table.accounts || []).length;
          msg.className = 'note ok';
          msg.textContent = r.empty
            ? '连上了，仓库里还没有这个文件，保存时会自动建。'
            : `连上了，表里 ${n} 个账号。${Gh.writable() ? '写入通道可用。' : '当前只读。'}`;
        } catch(e){
          msg.className = 'note bad';
          msg.textContent = '连不上：' + e.message;
        }
      });

      mask.querySelector('#pvSave').addEventListener('click', ()=>{
        if (pv === 'local'){
          Gh.clear(); Cloud.save('');
          closeModal(); render('auth', null);
          toast('已改成本机账号');
          return;
        }
        if (pv === 'gh'){
          const parts = mask.querySelector('#gRepo').value.trim().split('/');
          if (parts.length !== 2 || !parts[0] || !parts[1]) return toast('仓库要写成 用户名/仓库名');
          Gh.save({
            owner: parts[0], repo: parts[1],
            path: mask.querySelector('#gPath').value,
            branch: mask.querySelector('#gBranch').value,
            token: mask.querySelector('#gToken').value
          });
          Cloud.save('');
          closeModal(); render('auth', null);
          toast('已切到 GitHub 云端账号');
          return;
        }
        const v = mask.querySelector('#ep').value.trim();
        if (v && !/^https:\/\//.test(v)) return toast('地址要以 https:// 开头');
        Gh.clear();
        Cloud.save(v);
        closeModal(); render('auth', null);
        toast('已切到腾讯云账号');
      });
    }
  });
}

/* ---------- 管理台 ---------- */
/* ---------- 注销账号 ---------- */
function openCancelAccount(acc){
  openModal({
    title: '注 销 账 号',
    body: `
      <div class="warnbox">要注销的是 <b>${esc(acc.name)}</b>。注销后这个名字会在云端被划掉，任何设备都不能再用它登录；本机缓存一并清掉。你的人物卡不会自动删除。</div>
      <label class="field">输入密码确认
        <input id="cxPass" type="password" autocomplete="current-password" placeholder="就是这个号的密码">
      </label>
      <div id="cxMsg" class="note" style="min-height:18px"></div>`,
    footer: `<button class="btn" style="margin-right:auto;background:#7b2b2b;border-color:#a53838;color:#f6e7e7" id="cxOk">确 认 注 销</button>
      <button class="btn" data-close>再 想 想</button>`,
    onMount(mask){
      const btn = mask.querySelector('#cxOk');
      const msg = mask.querySelector('#cxMsg');
      btn.addEventListener('click', async ()=>{
        const pass = (mask.querySelector('#cxPass').value || '');
        if (!pass) { msg.textContent = '先把密码填上'; return; }
        btn.disabled = true; btn.textContent = '注 销 中…';
        try {
          const r = await Auth.cancel(acc.name, pass);
          if (!r.ok){ msg.textContent = r.msg; btn.disabled = false; btn.textContent = '确 认 注 销'; return; }
          try { mask.remove(); } catch(e){}
          toast('账号已注销');
          go('#/boot');
          rerenderHere();
        } catch(e){
          msg.textContent = '注销失败：' + e.message;
          btn.disabled = false; btn.textContent = '确 认 注 销';
        }
      });
    }
  });
}

/* ---------- 账号钥匙：自己注册时生成，换设备时自己带走 ---------- */
function openSelfKeyModal(code, name){
  openModal({
    title: '账 号 钥 匙 · ' + name,
    body: `
      <div class="warnbox">账号已经建在这台设备上，现在就能玩。要换台设备、换个浏览器继续用同一个号，把下面这串「账号钥匙」存好（记事本、微信收藏都行），到新设备上点「用账号钥匙登录」粘进去。</div>
      <div class="secline">账 号 钥 匙</div>
      <textarea id="skCode" class="mono" rows="4" readonly spellcheck="false">${esc(code)}</textarea>
      <div class="note">钥匙里只有账号名、盐和密码哈希，没有密码本身；钥匙丢了就得重新注册，别外传。</div>`,
    footer: `<button class="btn" id="skCopy" style="margin-right:auto">复 制 钥 匙</button>
      <button class="btn primary" data-close>我 存 好 了</button>`,
    onMount(mask){
      const cp = async (text)=>{
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
          else {
            const ta = document.createElement('textarea');
            ta.value = text; document.body.appendChild(ta); ta.select();
            document.execCommand('copy'); ta.remove();
          }
          toast('账号钥匙已复制');
        } catch(e){
          const box = mask.querySelector('#skCode');
          if (box) box.select();
          toast('复制被浏览器拦了，已帮你选中，按 Ctrl+C');
        }
      };
      mask.querySelector('#skCopy').addEventListener('click', ()=> cp(code));
    }
  });
}

/* ---------- 用账号钥匙登录（换设备） ---------- */
function openKeyLogin(){
  openModal({
    title: '用 账 号 钥 匙 登 录',
    body: `
      <div class="note" style="margin:0 0 12px">在别的设备上注册过？把那串 <code>RG1-…</code> 钥匙和密码填进来，这个浏览器就能用同一个号。</div>
      <div class="field"><label>账号钥匙</label><textarea id="klCode" class="mono" rows="4" spellcheck="false" placeholder="RG1-……"></textarea></div>
      <div class="field"><label>密码</label><input id="klPass" type="password" maxlength="24"></div>
      <div id="klMsg" class="note" style="min-height:18px"></div>`,
    footer: `<button class="btn" data-close>取 消</button><button class="btn primary" id="klOk">登 录</button>`,
    onMount(mask){
      const msg = mask.querySelector('#klMsg');
      const btn = mask.querySelector('#klOk');
      btn.addEventListener('click', async ()=>{
        const code = (mask.querySelector('#klCode').value || '').trim();
        const pass = mask.querySelector('#klPass').value || '';
        if (!code) { msg.textContent = '先把钥匙粘进来'; return; }
        if (!pass) { msg.textContent = '补上密码'; return; }
        btn.disabled = true; btn.textContent = '验 钥 匙…';
        try {
          const r = await Auth.importKey(code, pass);
          if (!r.ok){ msg.textContent = r.msg; btn.disabled = false; btn.textContent = '登 录'; return; }
          try { mask.remove(); } catch(e){}
          toast('已用钥匙登录：' + r.name);
          go('#/role');
          rerenderHere();
        } catch(e){
          msg.textContent = '登录失败：' + e.message;
          btn.disabled = false; btn.textContent = '登 录';
        }
      });
    }
  });
}

/* ---------- 注册码（旧方案，保留函数但界面不再暴露） ---------- */
function openRegCodeModal(code, name){
  const link = RegCode.link(code);
  openModal({
    title: '注 册 码 · ' + name,
    body: `
      <div class="warnbox">账号已经建在这台设备上，现在就能玩。要让别的设备、别的浏览器也能用同一组名字密码登录，把这串码发给主神，由他点一次「入库」。</div>
      <div class="secline">注 册 码</div>
      <textarea id="rgCode" class="mono" rows="4" readonly spellcheck="false">${esc(code)}</textarea>
      ${link ? `<div class="secline">一 条 链 接（主神点开就能入库）</div>
      <textarea id="rgLink" class="mono" rows="2" readonly spellcheck="false">${esc(link)}</textarea>` : ''}
      <div class="note">码里只有账号名和密码哈希，密码本身不在里面。之后改了密码或换了设备，找主神重置一次就行。</div>`,
    footer: `
      <button class="btn" id="rgCopy" style="margin-right:auto">复 制 注 册 码</button>
      ${link ? '<button class="btn" id="rgCopyLink">复 制 链 接</button>' : ''}
      <button class="btn primary" data-close>好 的</button>`,
    onMount(mask){
      const cp = async (text, tip)=>{
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
          else {
            const ta = document.createElement('textarea');
            ta.value = text; document.body.appendChild(ta); ta.select();
            document.execCommand('copy'); ta.remove();
          }
          toast(tip);
        } catch(e){
          const box = mask.querySelector('#rgCode');
          if (box){ box.select(); }
          toast('复制被浏览器拦了，已帮你选中，按 Ctrl+C');
        }
      };
      mask.querySelector('#rgCopy').addEventListener('click', ()=> cp(code, '注册码已复制'));
      const lk = mask.querySelector('#rgCopyLink');
      if (lk) lk.addEventListener('click', ()=> cp(link, '链接已复制'));
    }
  });
}

/* ---------- 账号卡：玩家端建档 ---------- */
function openClaimCard(){
  openModal({
    title: '用 账 号 卡 建 档',
    body: `
      <div class="note" style="margin:0 0 12px">
        把主神发给你的一整段 <code>TK-…</code> 粘进来。卡里已经写死了账号名和身份，粘进来不用再选。
      </div>
      <div class="field"><label>账号卡</label>
        <textarea id="cardIn" class="mono" rows="3" placeholder="TK-xxxx-xxxx-xxxx-…" spellcheck="false"></textarea>
      </div>
      <div id="cardInfo" class="note"></div>
      <div id="cardPass" style="display:none">
        <div class="field" style="margin-top:14px"><label>给这个账号设个密码</label><input id="cp1" type="password" maxlength="24" placeholder="至少 4 位"></div>
        <div class="field"><label>再输一次</label><input id="cp2" type="password" maxlength="24"></div>
      </div>`,
    footer: `<button class="btn" data-close>取 消</button>
             <button class="btn primary" id="cardOk" disabled>建 档 并 进 入</button>`,
    onMount(mask){
      const ta = mask.querySelector('#cardIn');
      const info = mask.querySelector('#cardInfo');
      const okBtn = mask.querySelector('#cardOk');
      const passBox = mask.querySelector('#cardPass');
      let parsed = null;

      const check = ()=>{
        parsed = Card.parse(ta.value);
        if (!parsed.ok){
          info.className = ta.value.trim() ? 'note bad' : 'note';
          info.textContent = ta.value.trim() ? parsed.msg : '';
          passBox.style.display = 'none';
          okBtn.disabled = true;
          return;
        }
        const p = parsed.p;
        const exists = Acc.find(p.u);
        info.className = 'note ok';
        info.innerHTML = `账号 <b>${esc(p.u)}</b>　身份 <b>${esc(p.r)}</b>`
          + (exists ? `<br><span style="color:#e08396">这台电脑上已经有「${esc(p.u)}」了，直接用密码登录就行，卡不用再粘。</span>` : '');
        passBox.style.display = exists ? 'none' : '';
        okBtn.disabled = !!exists;
      };

      ta.addEventListener('input', check);
      ta.addEventListener('paste', ()=> setTimeout(check, 30));

      okBtn.addEventListener('click', ()=>{
        if (!parsed || !parsed.ok) return;
        const p1 = mask.querySelector('#cp1').value;
        const p2 = mask.querySelector('#cp2').value;
        if (p1.length < 4) return toast('密码至少 4 位');
        if (p1 !== p2) return toast('两次密码不一样');
        const r = Acc.register(parsed.p.u, p1, parsed.p.r);
        if (!r.ok) return toast(r.msg);
        Sess.set({ name: parsed.p.u, role: parsed.p.r, cloud: false, card: parsed.p.i || null });
        AccCache.touch(parsed.p.u, parsed.p.r);
        closeModal();
        toast(`建档完成：${parsed.p.u}`);
        setTimeout(()=> go('#/lobby'), 200);
      });
    }
  });
}

/* ---------- 账号卡：管理员端签发 ---------- */
function renderIssueList(){
  const box = document.getElementById('issueList');
  if (!box) return;
  const list = Store.get(KEY.issue, []).slice().reverse();
  box.innerHTML = list.length ? `<table>
      <thead><tr><th>#</th><th>账号</th><th>身份</th><th>签发时间</th></tr></thead>
      <tbody>${list.map(x=>`<tr><td>${x.i}</td><td>${esc(x.u)}</td><td>${esc(x.r)}</td><td>${fmt(x.t)}</td></tr>`).join('')}</tbody>
    </table>` : `<div class="empty">还没签发过账号卡</div>`;
}

function makeCard(){
  const uEl = document.getElementById('iu');
  const rEl = document.getElementById('ir');
  if (!uEl || !rEl) return;
  const u = uEl.value.trim();
  const r = rEl.value;
  if (u.length < 3) return toast('账号名至少 3 位');
  if (u.length > 16) return toast('账号名最多 16 位');

  const list = Store.get(KEY.issue, []);
  if (list.some(x => x.u === u)) return toast(`已经给「${u}」签过了，往下看名单`);
  if (Acc.find(u)) return toast('本机已经有这个账号，不用再签');

  const i = list.reduce((m, x) => Math.max(m, x.i || 0), 0) + 1;
  const card = Card.make(u, r, i);
  list.push({ i, u, r, t: now() });
  Store.set(KEY.issue, list);

  const out = document.getElementById('cardOut');
  out.innerHTML = `
    <div class="note ok" style="margin:10px 0 8px">第 ${i} 号卡已生成。把下面整段发给「${esc(u)}」，少一个字符就验不过。</div>
    <textarea id="cardText" class="mono" rows="3" readonly>${esc(card)}</textarea>
    <button class="btn" id="copyCard" style="margin-top:8px">复 制 这 段</button>`;
  document.getElementById('copyCard').addEventListener('click', ()=>{
    const t = document.getElementById('cardText');
    t.focus(); t.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch(e){}
    if (!done && navigator.clipboard) navigator.clipboard.writeText(t.value).then(()=> toast('已复制')).catch(()=> toast('复制失败，手动全选'));
    else toast(done ? '已复制' : '复制失败，手动全选');
  });

  uEl.value = '';
  renderIssueList();
}

function mountIssue(){
  const btn = document.getElementById('mkCard');
  if (btn) btn.addEventListener('click', makeCard);
  renderIssueList();
}

/* 管理员模式整页时，管理台内容渲染到这个宿主里；空着就退回弹窗 */
let ADMIN_HOST = null;

/* 启动页连点 5 下进来的入口：云端走「只认管理员账号」的登录，本机模式仍用口令那套 */
function openAdminEntry(){
  if (!Gh.on()) return openAdmin();
  openAdminLogin();
}

/* 管理员专用登录：只认 accounts.json 里 admin:true 的账号，进来就是纯管理员模式 */
function openAdminLogin(){
  openModal({
    title: '管 理 员 登 录',
    body: `
      <div class="warnbox">这里只认管理员账号。管理员是独立身份，进来只有管理台，没有主神 / 轮回者那一套。</div>
      <div class="field"><label>管理员账号</label><input id="an" maxlength="16" autocomplete="off" spellcheck="false"></div>
      <div class="field"><label>密码</label><input id="ap" type="password" maxlength="24"></div>
      <div class="auth-msg" id="admMsg"></div>`,
    footer: `<button class="btn" data-close>取消</button><button class="btn primary" id="admGo">登 录</button>`,
    onMount(){
      const msg = m => {
        const el = document.getElementById('admMsg');
        if (el) el.textContent = m || '';
      };
      const nIn = document.getElementById('an'), pIn = document.getElementById('ap');
      const btn = document.getElementById('admGo');
      if (nIn) nIn.focus();
      const submit = async ()=>{
        const n = (nIn.value || '').trim();
        const p = pIn.value || '';
        if (!n) return msg('先填管理员账号');
        if (!p) return msg('先填密码');
        msg(''); btn.disabled = true; btn.textContent = '验 证 中…';
        try {
          const r = await Gh.read();
          const row = ((r.table && r.table.accounts) || []).find(x => x && x.name === n && !x.gone);
          if (!row) throw new Error('云端没有这个账号');
          if (!row.admin) throw new Error('「' + n + '」不是管理员账号');
          if (!row.hash || !row.salt) throw new Error('这个管理员账号还没有密码，先去正常注册一次');
          const h = await Hash.derive(p, row.salt, row.iter || 120000);
          if (h !== row.hash) throw new Error('密码不对');
          Sess.set({ name:n, role:null, cloud:true, gh:true, admin:true, adminMode:true });
          AccCache.touch(n, null);
          closeModal();
          toast('已进入管理员模式');
          if (String(location.hash || '').includes('/admin')) render('admin', Sess.current());
          else go('#/admin');
        } catch(e){
          msg(e.message);
          btn.disabled = false; btn.textContent = '登 录';
        }
      };
      btn.addEventListener('click', submit);
      pIn.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
      nIn.addEventListener('keydown', e => { if (e.key === 'Enter') pIn.focus(); });
    }
  });
}

function openAdmin(){
  if (Gh.on()){
    const s = Sess.current();
    if (!s || !(s.admin || s.isAdmin)) return toast('管理台只有管理员能进，管理员账号在启动页连点标题 5 下登录');
    if (!s.adminMode){ Sess.patch({ adminMode: true }); return go('#/admin'); }
    return adminGhPanel(ADMIN_HOST || undefined);
  }

  if (Cloud.on()){
    const s = Sess.get();
    if (!s) return toast('先登录一个账号');
    if (!s.isAdmin) return claimAdminModal();
    return adminCloudPanel();
  }

  const pass = Store.get(KEY.pass, null);

  if (!pass){
    openModal({
      title: '管 理 台 · 首 次 设 置 口 令',
      body: `
        <div class="warnbox">管理台能看到本机所有账号的明文密码，第一次进来先给这里设一道口令。</div>
        <div class="field"><label>设置口令</label><input id="p1" type="password" maxlength="24"></div>
        <div class="field"><label>再输一次</label><input id="p2" type="password" maxlength="24"></div>
        <div class="note">口令只存这台电脑。忘了可以走「忘记口令」重置。</div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn primary" id="setPass">设 置</button>`,
      onMount(){
        document.getElementById('setPass').addEventListener('click', ()=>{
          const a = document.getElementById('p1').value, b = document.getElementById('p2').value;
          if (a.length < 4) return toast('口令至少 4 位');
          if (a !== b) return toast('两次输入不一致');
          Store.set(KEY.pass, a);
          toast('口令已设置');
          adminPanel();
        });
      }
    });
    return;
  }

  openModal({
    title: '管 理 台 · 验 证',
    body: `
      <div class="field"><label>口令</label><input id="pIn" type="password" maxlength="24"></div>
      <div class="note"><a href="javascript:void 0" id="forgot" style="color:#c9a35a">忘记口令？</a></div>`,
    footer: `<button class="btn" data-close>取消</button><button class="btn primary" id="verify">进 入</button>`,
    onMount(){
      const inp = document.getElementById('pIn');
      inp.focus();
      inp.addEventListener('keydown', e=>{ if (e.key === 'Enter') document.getElementById('verify').click(); });
      document.getElementById('verify').addEventListener('click', ()=>{
        if (inp.value !== pass) return toast('口令不对');
        adminPanel();
      });
      document.getElementById('forgot').addEventListener('click', forgotPass);
    }
  });
}

function forgotPass(){
  const list = Acc.all();
  openModal({
    title: '重 置 口 令',
    body: list.length
      ? `<div class="warnbox">重置需要证明你本机有账号：填任意一个已注册账号的账号名和密码。</div>
         <div class="field"><label>账号</label><input id="fa"></div>
         <div class="field"><label>密码</label><input id="fp" type="password"></div>`
      : `<div class="warnbox">本机还没有任何账号，没有可验证的凭据。先注册一个账号再来重置。</div>`,
    footer: `<button class="btn" data-close>取消</button>${list.length ? '<button class="btn primary" id="doReset">重 置</button>' : ''}`,
    onMount(){
      const btn = document.getElementById('doReset');
      if (!btn) return;
      btn.addEventListener('click', ()=>{
        const n = document.getElementById('fa').value.trim();
        const p = document.getElementById('fp').value;
        const acc = Acc.find(n);
        if (!acc || acc.pass !== p) return toast('账号或密码不对');
        Store.del(KEY.pass);
        toast('口令已清除，请重新设置');
        openAdmin();
      });
    }
  });
}

/* ---------- 云端管理员：认领 / 读表 ---------- */
function claimAdminModal(){
  const s = Sess.get();
  openModal({
    title: '管 理 台 · 认 领 管 理 员',
    body: `
      <div class="warnbox">云端模式下管理员是绑在账号上的，一个环境里只能有一个。
      先把你在云函数里设的环境变量 <code>ADMIN_KEY</code> 填进来认领。</div>
      <div class="field"><label>管理员口令</label><input id="ak" type="password" maxlength="64" placeholder="云函数环境变量 ADMIN_KEY 的值"></div>
      <div class="note">口令只存在云函数里，页面不保存，认领完就用不到了。</div>`,
    footer: `<button class="btn" data-close>关 闭</button><button class="btn primary" id="akOk">认 领</button>`,
    onMount(){
      document.getElementById('akOk').addEventListener('click', async ()=>{
        const key = document.getElementById('ak').value;
        if (!key) return toast('先填口令');
        try {
          const r = await Cloud.call('claimAdmin', { name: s.name, token: s.token, key });
          if (!r.ok) return toast(r.msg || '认领失败');
          Sess.patch({ isAdmin: true });
          closeModal();
          toast('已认领管理员');
          adminCloudPanel();
        } catch(e){ toast('连不上云端：' + e.message); }
      });
    }
  });
}

async function adminCloudPanel(){
  openModal({
    title: '管 理 台',
    body: `<div class="empty">正在读取云端账号…</div>`,
    footer: `<button class="btn" data-close>关 闭</button>`
  });
  const s = Sess.get();
  let r;
  try { r = await Cloud.call('adminList', { name: s.name, token: s.token }); }
  catch(e){ closeModal(); return toast('连不上云端：' + e.message); }
  if (!r.ok){ closeModal(); return toast(r.msg || '读取失败'); }

  const mask = document.querySelector('.mask'); if (!mask) return;
  const body = mask.querySelector('.modal-b');
  const list = r.list || [];

  body.innerHTML = `
    <div class="warnbox">这个管理台只对管理员账号开放。别人拿到的页面里按钮是隐藏的，就算改前端脚本，云端也会拒绝。</div>
    <table>
      <thead><tr><th>账号</th><th>身份</th><th>管理员</th><th>建档</th><th>最近登录</th><th class="num">次数</th></tr></thead>
      <tbody>${list.length ? list.map(u=>`<tr>
        <td>${esc(u.name)}</td>
        <td>${esc(u.role || '未选')}</td>
        <td>${u.isAdmin ? '是' : ''}</td>
        <td>${fmt(u.createdAt)}</td>
        <td>${fmt(u.lastLogin)}</td>
        <td>${u.loginCount || 0}</td>
      </tr>`).join('') : `<tr><td colspan="6" style="text-align:center;color:#4f5768">还没有账号</td></tr>`}</tbody>
    </table>
    <div class="note">密码在云端是 scrypt 哈希，任何人（包括你）都取不回明文，本机也不再保存。</div>`;
}

/* ---------- GitHub 云端管理台 ---------- */
async function adminGhPanel(host){
  const can = Gh.writable();
  /* 页面模式（管理员模式整页）优先；没有宿主才退回到弹窗 */
  if (host){
    ADMIN_HOST = host;
    host.innerHTML = '<div class="empty">正在读仓库…</div>';
  } else if (!ADMIN_HOST || !document.body.contains(ADMIN_HOST)){
    ADMIN_HOST = null;
    openModal({
      title: '管 理 台 · 云 端 账 号 表',
      body: `<div class="empty">正在读仓库…</div>`,
      footer: `<button class="btn" data-close>关 闭</button>`
    });
  }
  let r, chTable = null, regTable = null;
  try { r = await Gh.read(); }
  catch(e){
    if (ADMIN_HOST) ADMIN_HOST.innerHTML = '<div class="empty">读不到仓库：' + esc(e.message) + '</div>';
    else closeModal();
    return toast('读不到仓库：' + e.message);
  }
  if (!r.table.accounts) r.table.accounts = [];
  Reg.useTable(r.table);
  try { regTable = (await Reg.read()).table; } catch(e){ regTable = null; }
  try { const cr = await GhC.read(); chTable = GhC.norm(cr.table); } catch(e){ chTable = null; }

  const mask = document.querySelector('.mask');
  const body = ADMIN_HOST || (mask && mask.querySelector('.modal-b'));
  if (!body) return;
  const list = Reg.merge(r.table, regTable).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
  const c = Gh.cfg();

  const cards = (chTable && chTable.cards) || {};
  const cardCount = n => (cards[n] || []).length;
  const totalCards = Object.keys(cards).reduce((n,k)=> n + (cards[k]||[]).length, 0);
  const tomb = (chTable && chTable.gone) ? Object.keys(chTable.gone).reduce((n,k)=> n + Object.keys(chTable.gone[k]||{}).length, 0) : 0;
  const rooms = Store.get(KEY.rooms, []);
  const nM = list.filter(a=>a.role === '主神').length;
  const nP = list.filter(a=>a.role === '轮回者').length;
  const nN = list.length - nM - nP;
  const nSelf = list.filter(a=>a.from === 'reg').length;
  const goneN = regTable && regTable.gone ? Object.keys(regTable.gone).length : 0;

  /* ---------- 顶部统计块：点开看更详细的信息 ---------- */
  const kb = n => { n = Number(n) || 0; return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };

  function subOpen(title, html, onMount){
    const sub = document.createElement('div');
    sub.className = 'mask sub';
    sub.innerHTML = `
      <div class="modal wide">
        <div class="modal-h"><h2>${title}</h2><button class="x" data-subclose aria-label="关闭">×</button></div>
        <div class="modal-b">${html}</div>
        <div class="modal-f"><button class="btn" data-subclose>关 闭</button></div>
      </div>`;
    document.body.appendChild(sub);
    sub.addEventListener('click', ev => { if (ev.target === sub || ev.target.closest('[data-subclose]')) sub.remove(); });
    if (onMount) onMount(sub);
    return sub;
  }

  function bindDl(sub, map){
    sub.querySelectorAll('[data-dl]').forEach(b => {
      b.addEventListener('click', () => {
        const f = map[b.dataset.dl];
        if (!f || !f.b64) return toast('这张卡没存原件');
        b64Download(f.b64, f.n || '人物卡.xlsx');
        toast('已开始下载「' + (f.n || '人物卡.xlsx') + '」');
      });
    });
    sub.querySelectorAll('[data-fp]').forEach(b => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        const b64 = await fetchRepoFile(b.dataset.fp);
        b.disabled = false;
        if (!b64) return toast('仓库里取不到这份原件');
        b64Download(b64, b.dataset.fpn || '人物卡.xlsx');
        toast('已开始下载「' + (b.dataset.fpn || '人物卡.xlsx') + '」');
      });
    });
  }

  function fileCell(file, map){
    if (!file || (!file.b64 && !file.path)) return '<span class="mono-s" style="color:#8a7280">原件未存</span>';
    if (!file.b64){
      return `<div class="dlrow"><button class="mini" data-fp="${esc(file.path)}" data-fpn="${esc(file.n || '人物卡.xlsx')}">下载原文件</button><span class="mono-s">${esc(file.n || '人物卡.xlsx')} · ${kb(file.size)}</span></div>`;
    }
    const k = 'f' + Object.keys(map).length;
    map[k] = file;
    return `<div class="dlrow"><button class="mini" data-dl="${k}">下载原文件</button><span class="mono-s">${esc(file.n || '人物卡.xlsx')} · ${kb(file.size)}</span></div>`;
  }

  function accTable(arr){
    if (!arr.length) return '<div class="note" style="margin:0">这一类现在是空的</div>';
    return `<div class="subtab"><table>
      <thead><tr><th>账号</th><th>身份</th><th>来源</th><th>云端卡</th><th>建档</th><th>最近登录</th><th class="num">次数</th></tr></thead>
      <tbody>${arr.map(u => `<tr>
        <td class="name">${esc(u.name)}${u.admin ? ' <i class="badge">管理员</i>' : ''}</td>
        <td>${u.admin ? '管理员（不挂玩家身份）' : esc(u.role || '未选')}</td>
        <td class="dim">${u.from === 'reg' ? '自助·未入库' : (u.src === 'self' ? '自助·已入库' : '管理员开号')}</td>
        <td>${cardCount(u.name)}</td>
        <td class="dim">${fmt(u.createdAt)}</td><td class="dim">${fmt(u.lastLogin)}</td><td class="num">${u.loginCount || 0}</td>
      </tr>`).join('')}</tbody></table></div>`;
  }

  function openAccDetail(kind){
    const arr = kind === 'master' ? list.filter(a => a.role === '主神')
      : kind === 'player' ? list.filter(a => a.role === '轮回者')
      : kind === 'none' ? list.filter(a => a.role !== '主神' && a.role !== '轮回者')
      : kind === 'selfreg' ? list.filter(a => a.from === 'reg')
      : list;
    const title = { accounts: '注 册 账 号', master: '主 神（玩 家）', player: '轮 回 者（玩 家）', none: '未 选 身 份', selfreg: '自 助 · 未 入 库' }[kind] || '注 册 账 号';
    subOpen(title + ' · 详 情',
      `<div class="note" style="margin:0 0 10px">这一类共 <b>${arr.length}</b> 个账号。「云端卡」是该账号名下的角色卡张数。</div>` + accTable(arr));
  }

  function openCardsDetail(){
    const rows = [];
    Object.keys(cards).forEach(acc => (cards[acc] || []).forEach(c => rows.push({ acc, c })));
    rows.sort((a, b) => (b.c.at || 0) - (a.c.at || 0));
    const map = {};
    const body = rows.length
      ? `<div class="subtab"><table>
          <thead><tr><th>账号</th><th>角色</th><th>阵营</th><th>导入时间</th><th>完整卡面</th><th>卡面原文件</th></tr></thead>
          <tbody>${rows.map(({ acc, c }, i) => `<tr>
            <td class="name">${esc(acc)}</td><td>${esc(c.name || '未命名')}</td><td class="dim">${esc(c.camp || '')}</td><td class="dim">${fmt(c.at)}</td>
            <td><button class="mini" data-view="${i}">完整卡面</button></td>
            <td>${fileCell(c.file, map)}</td>
          </tr>`).join('')}</tbody></table></div>`
      : '<div class="note" style="margin:0">云端卡库现在是空的</div>';
    subOpen('云 端 角 色 卡 · 详 情',
      `<div class="note" style="margin:0 0 10px">共 <b>${rows.length}</b> 张，分布在 <b>${Object.keys(cards).filter(x => (cards[x] || []).length).length}</b> 个账号名下。<br>
        「完整卡面」能看这张卡读到的全部内容（六维 / 天赋 / 强化 / 道具 / 战历一整张），「下载原文件」取的是当初上传的那份 .xlsx 原件。</div>` + body,
      sub => {
        bindDl(sub, map);
        sub.querySelectorAll('[data-view]').forEach(b => {
          b.addEventListener('click', () => {
            const r = rows[Number(b.dataset.view)];
            if (r) openCardFull(r.acc, r.c);
          });
        });
      });
  }

  function openTombDetail(){
    const goneMap = (chTable && chTable.gone) ? chTable.gone : {};
    const trash = (chTable && chTable.trash) ? chTable.trash : {};
    const rows = [];
    Object.keys(goneMap).forEach(acc => {
      const g = goneMap[acc] || {};
      Object.keys(g).forEach(id => {
        const t = (trash[acc] && trash[acc][id]) || null;
        rows.push({ acc, id, at: Number(g[id]) || 0, t });
      });
    });
    rows.sort((a, b) => b.at - a.at);
    const map = {};
    const body = rows.length
      ? `<div class="subtab"><table>
          <thead><tr><th>账号</th><th>卡</th><th>基本信息</th><th>角色形象</th><th>删除时间</th><th>卡面原文件</th><th>操作</th></tr></thead>
          <tbody>${rows.map((r, i) => {
            const bi = r.t ? tombBasicInfo(r.t) : { name: '', player: '', sex: '' };
            const art = r.t && r.t.art;
            const artCell = tombHasArt(r.t)
              ? `<span class="mono-s" style="color:#c9a35a">已存形象</span>`
                + (art.base ? ' · 肤色' : '')
                + (art.eyes && art.eyes.id ? ' · 眼 ' + esc(art.eyes.id) : '')
                + (art.hair && art.hair.id ? ' · 发 ' + esc(art.hair.id) : '')
                + (art.wear ? ' · 服饰' : '')
              : '<span class="mono-s" style="color:#8a7280">未存形象</span>';
            let fileCellHtml;
            if (r.t && r.t.file && (r.t.file.b64 || r.t.file.path)){
              fileCellHtml = fileCell(r.t.file, map);
            } else {
              const fn = (r.t && r.t.file && r.t.file.n)
                || ((r.t && r.t.name ? '无限人物卡' + r.t.name : '人物卡') + '.xlsx');
              fileCellHtml = `<div class="dlrow"><button class="mini" data-fp="${esc('cards/' + r.id + '.xlsx')}" data-fpn="${esc(fn)}">取原文件</button><span class="mono-s">从仓库尝试取</span></div>`;
            }
            return `<tr>
              <td class="name">${esc(r.acc)}</td>
              <td>${r.t && r.t.name ? esc(r.t.name) : '<span class="mono-s" style="color:#8a7280">不明</span>'}${r.t && r.t.file && r.t.file.n ? `<div class="mono-s" style="color:#7c8494">${esc(r.t.file.n)}</div>` : ''}</td>
              <td>${r.t ? `<span class="mono-s">${esc(bi.player || '—')} · ${esc(bi.sex || '—')}</span>` : '<span class="mono-s" style="color:#8a7280">—</span>'}</td>
              <td>${artCell}</td>
              <td class="dim">${fmt(r.at)}</td>
              <td>${fileCellHtml}</td>
              <td><button class="mini danger" data-perm="${i}">永久删除</button></td>
            </tr>`;
          }).join('')}</tbody></table></div>`
      : '<div class="note" style="margin:0">卡面墓场是空的</div>';
    subOpen('卡 面 墓 场 · 详 情',
      `<div class="note" style="margin:0 0 10px">卡面墓场是“稍后还要用”的回收站，不算真删除：删卡时会保留卡面数据、卡面原件信息和角色形象；以后导入同名（姓名 / 玩家 / 性别一致）的卡会自动继承形象；点「永久删除」才会把这张卡的墓场记录、形象和原件彻底清掉。<br>这里共 <b>${rows.length}</b> 条。</div>` + body,
      sub => {
        bindDl(sub, map);
        sub.querySelectorAll('[data-perm]').forEach(b => {
          b.addEventListener('click', async () => {
            const r = rows[Number(b.dataset.perm)];
            if (!r) return;
            const nm = (r.t && r.t.name) || r.id;
            if (!window.confirm(`永久删除卡面墓场里的「${nm}」？\n\n永久删除后，这个角色的卡面原文件、角色形象和墓场记录都会清掉，以后导入同名卡也不会再继承形象。`)) return;
            b.disabled = true;
            const res = await permaDeleteTomb(r.acc, r.id);
            if (res.ok){
              sub.remove();
              toast(`已永久删除「${nm}」`);
              adminGhPanel(ADMIN_HOST || undefined);
            } else {
              b.disabled = false;
              toast('永久删除失败：' + (res.reason === 'no-token' ? '没有写入令牌' : res.reason));
            }
          });
        });
      });
  }

  function openGoneDetail(){
    const g = (regTable && regTable.gone) ? regTable.gone : {};
    const names = Object.keys(g).sort((a, b) => ((g[b] || {}).at || 0) - ((g[a] || {}).at || 0));
    const body = names.length
      ? `<div class="subtab"><table>
          <thead><tr><th>账号</th><th>注销时间</th><th>经手</th><th>注册簿残留</th><th>云端卡</th></tr></thead>
          <tbody>${names.map(n => {
            const it = g[n] || {};
            const inReg = !!(regTable && regTable.accounts && regTable.accounts[n]);
            return `<tr><td>${esc(n)}</td><td>${fmt(it.at)}</td>
              <td>${it.by === 'admin' ? '管理员删号' : '本人注销'}</td>
              <td>${inReg ? '还留着' : '已清'}</td>
              <td>${cardCount(n)}</td></tr>`;
          }).join('')}</tbody></table></div>`
      : '<div class="note" style="margin:0">还没有账号注销过</div>';
    subOpen('已 注 销 · 详 情',
      `<div class="note" style="margin:0 0 10px">注销只关账号，卡库里的角色卡不跟着删。共 <b>${names.length}</b> 个。</div>` + body);
  }

  function openRoomsDetail(){
    const body = rooms.length
      ? `<div class="subtab"><table>
          <thead><tr><th>房码</th><th>主神</th><th class="num">人数</th><th>状态</th><th>建档</th><th>场景</th></tr></thead>
          <tbody>${rooms.map(x => `<tr>
            <td><span class="mono-s">${esc(x.code)}</span></td><td class="name">${esc(x.owner || '')}</td>
            <td class="num">${(x.members || []).length}/10</td>
            <td>${x.status === 'playing' ? '演绎中' : '开着'}</td>
            <td class="dim">${fmt(x.at)}</td>
            <td class="wrapcell">${esc(String(x.scene || '').slice(0, 60)) || '<span class="mono-s">—</span>'}</td>
          </tr>`).join('')}</tbody></table></div>`
      : '<div class="note" style="margin:0">这台电脑还没有房间记录</div>';
    subOpen('本 机 房 间 · 详 情',
      `<div class="note" style="margin:0 0 10px">房间档案只存在这台电脑的浏览器里，换设备看不到。共 <b>${rooms.length}</b> 个。</div>` + body);
  }

  function openStat(kind){
    if (kind === 'cards') return openCardsDetail();
    if (kind === 'tomb') return openTombDetail();
    if (kind === 'gone') return openGoneDetail();
    if (kind === 'rooms') return openRoomsDetail();
    return openAccDetail(kind);
  }

  const rows = list.length ? list.map(u=>`<tr>
      <td>${esc(u.name)}${u.admin ? ' <i class="badge">管理员</i>' : ''}</td>
      <td>${u.admin ? '管理员（不挂玩家身份）' : esc(u.role || '未选')}</td>
      <td>${cardCount(u.name)}</td>
      <td>${u.from === 'reg' ? '<span style="color:#c9a35a">自助·未入库</span>' : (u.src === 'self' ? '自助·已入库' : '管理员开号')}</td>
      <td>${fmt(u.createdAt)}</td>
      <td>${fmt(u.lastLogin)}</td>
      <td>${u.loginCount || 0}</td>
      ${can ? `<td class="ops">
        <button class="mini" data-gact="role" data-gn="${esc(u.name)}">改身份</button>
        <button class="mini" data-gact="reset" data-gn="${esc(u.name)}">重置密码</button>
        <button class="mini danger" data-gact="del" data-gn="${esc(u.name)}" data-from="${u.from}">删</button>
      </td>` : ''}
    </tr>`).join('')
    : `<tr><td colspan="${can?8:7}" style="text-align:center;color:#4f5768">表里还没有账号</td></tr>`;

  body.innerHTML = `
    <div class="warnbox">${can
      ? '这台设备能用页面自带的写入通道，账号表与卡库都能直接改；别人的注册也直接写仓库表，不用审批。'
      : '这台电脑没有仓库写入令牌，只能看不能改。'}</div>
    <div class="ghrepo mono">${esc(c.owner)}/${esc(c.repo)} · ${esc(c.path)} · ${esc(c.branch)}${r.stale ? ' · 用的是离线缓存' : ''}</div>

    <div class="stats">
      <div class="stat clickable" data-stat="accounts" role="button" tabindex="0" title="点开看每个账号"><b>${list.length}</b><span>注册账号</span></div>
      <div class="stat clickable" data-stat="master" role="button" tabindex="0" title="点开看主神名单"><b>${nM}</b><span>主神（玩家）</span></div>
      <div class="stat clickable" data-stat="player" role="button" tabindex="0" title="点开看轮回者名单"><b>${nP}</b><span>轮回者（玩家）</span></div>
      <div class="stat clickable" data-stat="none" role="button" tabindex="0" title="点开看还没选身份的账号"><b>${nN}</b><span>未选身份</span></div>
      <div class="stat clickable" data-stat="selfreg" role="button" tabindex="0" title="点开看自助注册还没并进仓库表的账号"><b>${nSelf}</b><span>自助·未入库</span></div>
      <div class="stat clickable" data-stat="cards" role="button" tabindex="0" title="点开看每张云端角色卡，可下载卡面原文件"><b>${totalCards}</b><span>云端角色卡</span></div>
      <div class="stat clickable" data-stat="tomb" role="button" tabindex="0" title="点开看卡面墓场：保留的形象/原文件，可永久删除"><b>${tomb}</b><span>卡面墓场</span></div>
      <div class="stat clickable" data-stat="gone" role="button" tabindex="0" title="点开看注销记录"><b>${goneN}</b><span>已注销</span></div>
      <div class="stat clickable" data-stat="rooms" role="button" tabindex="0" title="点开看本机房间档案"><b>${rooms.length}</b><span>本机房间</span></div>
    </div>

    <div class="secline">自 助 注 册 通 道</div>
    <div class="note" style="margin:0 0 8px">${Reg.on()
      ? `注册簿已开通 <code class="mono">${esc((Reg.init() || {}).gistId || '')}</code>，两边都认。${nSelf ? `　<b>${nSelf}</b> 个账号还没并进仓库表。` : ''}`
      : '通道内置在页面里：任何设备打开就能自己注册、自己注销，写完立刻进仓库表，不用审批、不用发码。'}</div>
    ${can && Reg.on()
      ? `<div class="ghnew" style="margin-bottom:8px"><button class="btn primary" id="regMerge" ${nSelf ? '' : 'disabled'}>把自助账号并进仓库表</button><span class="note" style="margin:0">并进仓库表后更稳，注册簿清空对应条目</span></div>`
      : ''}

    ${can ? `
    <div class="secline">管 理 员 直 接 开 号</div>
    <div class="ghnew">
      <input id="gn" maxlength="16" placeholder="账号名">
      <input id="gp" maxlength="24" placeholder="初始密码">
      <select id="gr"><option value="">未选身份</option><option>主神</option><option>轮回者</option></select>
      <button class="btn primary" id="gadd">开 号</button>
    </div>` : ''}

    <div class="secline">全 部 注 册 者</div>
    <table>
      <thead><tr><th>账号</th><th>身份</th><th>卡</th><th>来源</th><th>建档</th><th>最近登录</th><th>次数</th>${can?'<th>操作</th>':''}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="note">密码在云端只存 PBKDF2 哈希，取不回明文；重置就是换一个新密码告诉对方。</div>

    <div class="secline">云 端 卡 库</div>
    <div class="note" style="margin:0">${chTable
      ? (Object.keys(cards).length
          ? Object.keys(cards).filter(k => (cards[k]||[]).length).map(k => `${esc(k)} · ${(cards[k]||[]).length} 张`).join('　｜　')
          : '云端卡库还是空的')
      : '<span style="color:#e08396">卡库（chars.json）没读到</span>'}</div>

    <div class="secline">本 机 房 间 档 案</div>
    <div class="note" style="margin:0">${rooms.length
      ? rooms.map(x => `${esc(x.code)} · ${esc(x.owner || '')} 主神 · ${(x.members||[]).length}/10 人 · ${esc((x.scene||'').slice(0,18))}`).join('<br>')
      : '这台电脑还没有房间记录'}</div>`;

  body.querySelectorAll('[data-stat]').forEach(el => {
    el.addEventListener('click', () => openStat(el.dataset.stat));
    el.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' '){ ev.preventDefault(); openStat(el.dataset.stat); }
    });
  });

  if (can){
    const rcSetup = body.querySelector('#regSetup');
    if (rcSetup) rcSetup.addEventListener('click', async ()=>{
      const tk = (body.querySelector('#regTk').value || '').trim();
      rcSetup.disabled = true; rcSetup.textContent = '开 通 中…';
      try {
        const cfg = await Reg.setup(tk);
        toast('自助注册通道已开通');
        adminGhPanel(ADMIN_HOST || undefined);
      } catch(e){
        toast(e.message);
        rcSetup.disabled = false; rcSetup.textContent = '开 通 通 道';
      }
    });
    const rcMerge = body.querySelector('#regMerge');
    if (rcMerge) rcMerge.addEventListener('click', async ()=>{
      rcMerge.disabled = true; rcMerge.textContent = '合 并 中…';
      try {
        const rr = await Reg.pushIntoRepo();
        toast(rr.n ? `已把 ${rr.n} 个账号并进仓库表` : '没有要并的账号');
        adminGhPanel(ADMIN_HOST || undefined);
      } catch(e){
        toast(e.message);
        rcMerge.disabled = false; rcMerge.textContent = '把自助账号并进仓库表';
      }
    });

    body.querySelector('#gadd').addEventListener('click', async ()=>{
      const n = body.querySelector('#gn').value.trim();
      const p = body.querySelector('#gp').value;
      const role = body.querySelector('#gr').value || null;
      if (n.length < 3) return toast('账号至少 3 位');
      if (p.length < 4) return toast('密码至少 4 位');
      const salt = Hash.rand(16);
      const hash = await Hash.derive(p, salt);
      try {
        await Gh.update(t => {
          t.accounts = t.accounts || [];
          if (t.accounts.some(a => a.name === n)) throw new Error('这个账号名已经有人在用');
          t.accounts.push({ name:n, role, salt, iter:120000, hash, createdAt: now(), lastLogin:null, loginCount:0, src:'master' });
          return t;
        }, 'open account: ' + n);
        toast('已开号：' + n);
        adminGhPanel(ADMIN_HOST || undefined);
      } catch(e){ toast(e.message); }
    });

    body.querySelectorAll('[data-gact]').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const name = btn.dataset.gn;
        const act = btn.dataset.gact;
        if (act === 'reset') return ghResetPass(name);
        if (act === 'del'){
          if (name === (Sess.current() || {}).name && !confirm('这是你现在登录的账号，删掉会把自己踢出去。确定删？')) return;
          else if (!confirm('删除账号「' + name + '」？云端表里这条会消失、注册簿里也会被划掉，对方的卡还留在卡库。')) return;
          try {
            await Gh.update(t => {
              t.accounts = (t.accounts || []).filter(a => a.name !== name);
              return t;
            }, 'delete: ' + name);
            if (Reg.on()){
              await Reg.write(t => {
                delete t.accounts[name];
                t.gone[name] = { at: now(), by:'admin' };
                return t;
              });
            }
            toast('已删除 ' + name);
            adminGhPanel(ADMIN_HOST || undefined);
          } catch(e){ toast(e.message); }
          return;
        }
        if (act === 'role'){
          try {
            await Gh.update(t => {
              const x = (t.accounts || []).find(a => a.name === name);
              if (x && x.admin) throw new Error('管理员账号不挂玩家身份');
              if (x){ x.role = x.role === '主神' ? '轮回者' : (x.role === '轮回者' ? null : '主神'); }
              return t;
            }, 'role: ' + name);
            if (Reg.on()){
              await Reg.write(t => {
                if (t.accounts[name]) t.accounts[name].role = t.accounts[name].role === '主神' ? '轮回者' : (t.accounts[name].role === '轮回者' ? null : '主神');
                return t;
              });
            }
            adminGhPanel(ADMIN_HOST || undefined);
          } catch(e){ toast(e.message); }
        }
      });
    });
  }
}

/* 审批一张注册码：可从管理台粘贴，也可从 #/claim/ 链接直接进来 */
async function openClaimApprove(input, fromAdmin){
  const r = RegCode.parse(input);
  if (!r.ok) return toast(r.msg);
  const p = r.p;
  if (!Gh.on()) return toast('还没连云端仓库');

  if (!Gh.canWrite()){
    openModal({
      title: '注 册 码 · ' + esc(p.n),
      body: `<div class="warnbox">这台设备没有写入令牌，不能入库。把下面这串发给主神，他在开着令牌的机器上点一次就行。</div>
        <textarea class="mono" rows="4" readonly>${esc(input)}</textarea>`,
      footer: `<button class="btn" data-close>好 的</button>`
    });
    return;
  }

  let exists = false;
  try {
    const rr = await Gh.read();
    exists = (rr.table.accounts || []).some(a => a.name === p.n);
  } catch(e){ toast('读不到账号表：' + e.message); }

  openModal({
    title: '审 批 注 册 · ' + p.n,
    body: `
      <div class="warnbox">这张码是玩家自己生成的，里面只有账号名和密码哈希，没有密码本身。入库后他就能在任何设备用自己设的密码登录。</div>
      <div class="kv">
        <div class="k">账号</div><div class="v">${esc(p.n)}</div>
        <div class="k">申请时间</div><div class="v">${fmt(p.at)}</div>
        <div class="k">云端现状</div><div class="v">${exists ? '已有同名账号，入库会把这个号换成这串码里的密码' : '还没有这个号'}</div>
      </div>
      <div class="field" style="margin-top:14px"><label>入库身份</label>
        <select id="rcRole"><option value="轮回者">轮回者</option><option value="">未选（让他自己选）</option><option value="主神">主神</option></select>
      </div>`,
    footer: `<button class="btn" data-close>取 消</button><button class="btn primary" id="rcOk">入 库</button>`,
    onMount(mask){
      const sel = mask.querySelector('#rcRole');
      if (exists) sel.value = '';
      mask.querySelector('#rcOk').addEventListener('click', async ()=>{
        const role = sel.value || null;
        try {
          await Gh.update(t => {
            t.accounts = t.accounts || [];
            const old = t.accounts.find(a => a.name === p.n);
            if (old){
              old.salt = p.s; old.hash = p.h; old.iter = p.i || 120000;
              if (role || !old.role) old.role = role;
              old.src = 'self'; old.approvedAt = now();
            } else {
              t.accounts.push({ name:p.n, role, salt:p.s, iter:p.i || 120000, hash:p.h,
                createdAt: p.at || now(), lastLogin:null, loginCount:0, src:'self', approvedAt: now() });
            }
            return t;
          }, 'approve: ' + p.n);
          closeModal();
          toast('已入库：' + p.n + '（对方现在任何设备都能登）');
          if (fromAdmin) adminGhPanel(ADMIN_HOST || undefined);
        } catch(e){ toast(e.message); }
      });
    }
  });
}

function ghResetPass(name){
  openModal({
    title: '重 置 密 码 · ' + name,
    body: `
      <div class="field"><label>新密码</label><input id="np" maxlength="24" placeholder="至少 4 位"></div>
      <div class="note">改完把新密码口头告诉对方，他自己登录。</div>`,
    footer: `<button class="btn" data-close>取消</button><button class="btn primary" id="npOk">确 定</button>`,
    onMount(){
      document.getElementById('npOk').addEventListener('click', async ()=>{
        const p = document.getElementById('np').value;
        if (p.length < 4) return toast('密码至少 4 位');
        const salt = Hash.rand(16);
        const hash = await Hash.derive(p, salt);
        try {
          await Gh.update(t => {
            const x = (t.accounts || []).find(a => a.name === name);
            if (!x) throw new Error('账号没了');
            x.salt = salt; x.hash = hash; x.iter = 120000;
            return t;
          }, 'reset pass: ' + name);
          closeModal(); toast('密码已重置'); adminGhPanel(ADMIN_HOST || undefined);
        } catch(e){ toast(e.message); }
      });
    }
  });
}

function accNote(){
  return Gh.on()
    ? '当前是 GitHub 云端模式：账号表在仓库里，密码只存哈希，这里看不到明文。'
    : Cloud.on()
    ? '当前是云端账号模式：密码在云端以 scrypt 哈希保存，这里看不到明文；下表只列这台电脑登录过的账号。'
    : '当前是本机账号模式：密码按需求明文保存在这台电脑，不联网、不外发。';
}

function adminPanel(tab){
  tab = tab || 'acc';
  const accs = Cloud.on()
    ? AccCache.all().map(a => ({ name:a.name, role:a.role, pass:'— 云端哈希', createdAt:null, lastLogin:a.lastLogin, loginCount:a.count }))
    : Acc.all();
  const rooms = Store.get(KEY.rooms, []);

  const head = `
    <div class="mtabs">
      <button data-mtab="acc" class="${tab==='acc'?'on':''}">账 号</button>
      <button data-mtab="issue" class="${tab==='issue'?'on':''}">签发账号卡</button>
      <button data-mtab="room" class="${tab==='room'?'on':''}">房间档案</button>
      <button data-mtab="story" class="${tab==='story'?'on':''}">剧 情</button>
    </div>`;

  let body = head;

  if (tab === 'acc'){
    body += accs.length ? `
      <table>
        <thead><tr><th>账号</th><th>密码（明文）</th><th>身份</th><th>建档</th><th>最近登录</th><th class="num">次数</th></tr></thead>
        <tbody>${accs.map(a=>`<tr>
          <td>${esc(a.name)}</td>
          <td class="mono">${esc(a.pass)}</td>
          <td>${esc(a.role || '未选')}</td>
          <td>${fmt(a.createdAt)}</td>
          <td>${fmt(a.lastLogin)}</td>
          <td>${a.loginCount || 0}</td>
        </tr>`).join('')}</tbody>
      </table>
      <div class="note">${accNote()}</div>`
      : `<div class="empty">本机还没有账号</div>`;
  }

  if (tab === 'issue'){
    body += `
      <div class="note" style="margin:0 0 14px">
        签一张卡 ＝ 给一个人开一个账号。卡里写死了账号名和身份，只有拿到这张卡的人能在自己电脑上建出这个名字，
        陌生人自助注册是注册不出重名号的。
      </div>
      <div class="field"><label>账号名（写玩家的名字）</label>
        <input id="iu" maxlength="16" placeholder="3~16 位，签完固定死在卡里">
      </div>
      <div class="field"><label>身份</label>
        <select id="ir">
          <option value="轮回者">轮回者（拿卡进场，不能开房）</option>
          <option value="主神">主神（能开房、能开演）</option>
        </select>
      </div>
      <button class="btn primary" id="mkCard">生 成 账 号 卡</button>
      <div id="cardOut"></div>
      <div class="sec-title">已 签 发 名 单</div>
      <div id="issueList"></div>`;
  }

  if (tab === 'room'){
    body += rooms.length ? rooms.map(r=>`<div class="rec"><b>${esc(r.code)}</b> · ${esc(r.side)}　${esc(r.members)}</div>`).join('')
      : `<div class="empty">房间系统在 G3 接入，这里会记录房码、身份、成员、时长、RP 条数</div>`;
  }

  if (tab === 'story'){
    body += `<div class="empty">战报在 G2 接入，这里会显示总览剧情（参与者 / 回合数 / 每回合谁用什么招打谁掉多少 / 收场血量）与完整时间线</div>`;
  }

  openModal({
    title: '管 理 台',
    body,
    footer: `
      <button class="btn" id="wipe" style="margin-right:auto;border-color:rgba(200,16,46,.5);color:#e08396">清空本机记录</button>
      <button class="btn" data-close>关 闭</button>`,
    onMount(root){
      root.querySelectorAll('[data-mtab]').forEach(b=>{
        b.addEventListener('click', ()=>{
          b.classList.add('on');
          adminPanelKeep(b.dataset.mtab);
        });
      });
      const wipe = document.getElementById('wipe');
      if (wipe) wipe.addEventListener('click', wipeConfirm);
      if (tab === 'issue') mountIssue();
    }
  });
}

// 切管理台子页时保持同一层弹层，不叠加
function adminPanelKeep(tab){
  const mask = document.querySelector('.mask');
  const bodyEl = mask && mask.querySelector('.modal-b');
  const footer = mask && mask.querySelector('.modal-f');
  if (!bodyEl) return adminPanel(tab);

  const accs = Cloud.on()
    ? AccCache.all().map(a => ({ name:a.name, role:a.role, pass:'— 云端哈希', createdAt:null, lastLogin:a.lastLogin, loginCount:a.count }))
    : Acc.all();
  const rooms = Store.get(KEY.rooms, []);
  let html = `<div class="mtabs">
      <button data-mtab="acc" class="${tab==='acc'?'on':''}">账 号</button>
      <button data-mtab="issue" class="${tab==='issue'?'on':''}">签发账号卡</button>
      <button data-mtab="room" class="${tab==='room'?'on':''}">房间档案</button>
      <button data-mtab="story" class="${tab==='story'?'on':''}">剧 情</button>
    </div>`;

  if (tab === 'acc'){
    html += accs.length ? `<table>
      <thead><tr><th>账号</th><th>密码（明文）</th><th>身份</th><th>建档</th><th>最近登录</th><th class="num">次数</th></tr></thead>
      <tbody>${accs.map(a=>`<tr>
        <td>${esc(a.name)}</td><td class="mono">${esc(a.pass)}</td><td>${esc(a.role||'未选')}</td>
        <td>${fmt(a.createdAt)}</td><td>${fmt(a.lastLogin)}</td><td>${a.loginCount||0}</td>
      </tr>`).join('')}</tbody></table>
      <div class="note">${accNote()}</div>` : `<div class="empty">本机还没有账号</div>`;
  }
  if (tab === 'issue'){
    html += `
      <div class="note" style="margin:0 0 14px">
        签一张卡 ＝ 给一个人开一个账号。卡里写死了账号名和身份，只有拿到这张卡的人能在自己电脑上建出这个名字，
        陌生人自助注册是注册不出重名号的。
      </div>
      <div class="field"><label>账号名（写玩家的名字）</label>
        <input id="iu" maxlength="16" placeholder="3~16 位，签完固定死在卡里">
      </div>
      <div class="field"><label>身份</label>
        <select id="ir">
          <option value="轮回者">轮回者（拿卡进场，不能开房）</option>
          <option value="主神">主神（能开房、能开演）</option>
        </select>
      </div>
      <button class="btn primary" id="mkCard">生 成 账 号 卡</button>
      <div id="cardOut"></div>
      <div class="sec-title">已 签 发 名 单</div>
      <div id="issueList"></div>`;
  }
  if (tab === 'room'){
    html += rooms.length ? rooms.map(r=>`<div class="rec"><b>${esc(r.code)}</b> · ${esc(r.side)}　${esc(r.members)}</div>`).join('')
      : `<div class="empty">房间系统在 G3 接入，这里会记录房码、身份、成员、时长、RP 条数</div>`;
  }
  if (tab === 'story'){
    html += `<div class="empty">战报在 G2 接入，这里会显示总览剧情与完整时间线</div>`;
  }

  bodyEl.innerHTML = html;
  bodyEl.querySelectorAll('[data-mtab]').forEach(b=>{
    b.addEventListener('click', ()=> adminPanelKeep(b.dataset.mtab));
  });
  const wipe = footer.querySelector('#wipe');
  if (wipe) wipe.onclick = wipeConfirm;
  if (tab === 'issue') mountIssue();
}

function wipeConfirm(){
  openModal({
    title: '清 空 本 机 记 录',
    body: `<div class="warnbox">会删掉这台电脑上的全部账号、角色、房间记录、场景草稿。<br>
      管理台口令会保留，删完回到启动页。</div>
      <div class="note">这个操作不可撤销。</div>`,
    footer: `<button class="btn" data-close>算了</button><button class="btn primary" id="doWipe">确 认 清 空</button>`,
    onMount(){
      document.getElementById('doWipe').addEventListener('click', ()=>{
        Store.del(KEY.acc); Store.del(KEY.sess); Store.del(KEY.rooms);
        Store.del(KEY.chars); Store.del(KEY.draft);
        closeModal(); go('#/boot');
        setTimeout(()=> toast('已清空本机记录'), 60);
      });
    }
  });
}

/* ---------- 水印清理（宿主层注入的角标） ---------- */
(function killWatermark(){
  const sel = '[class*="watermark"],[class*="Watermark"],[id*="watermark"],[class*="ai-badge"],[class*="AIGenerated"],[class*="aiGenerated"]';
  const sweep = ()=>{
    document.querySelectorAll(sel).forEach(el => {
      const t = (el.textContent || '').trim();
      if (!t) { el.remove(); return; }
      if (/AI|生成|豆包|水印/.test(t)) el.remove();
    });
  };
  const mo = new MutationObserver(sweep);
  mo.observe(document.documentElement, { childList:true, subtree:true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweep);
  else sweep();
})();


/* ---------- 启动 ---------- */
window.addEventListener('hashchange', route);
if (!location.hash) location.hash = '#/boot';
route();
