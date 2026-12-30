// 圖書館管理頁。資料都在兩份試算表，這裡只透過 Apps Script（借閱系統程式_Code.gs）讀寫。
{
'use strict';
const API = ClabBorrow.API, $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = v => String(v || '').normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/\s+/g, '');
const key = v => String(v || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
const PAGES = ['今日', '借還', '館藏', '同事', '設定'], CATS = ['圖書', '影音', '單位簡介／畫冊', 'C-LAB出版'];
let at = sessionStorage.getItem('clab-admin-at') || '', D = null, books = null, topics = {}, ISSUES = {}, COVERS = {}, page = '今日', filt = '', shown = 50, booksErr = '';

/* ---------- 連線與登入 ---------- */
async function api(body) {
  if (!API) throw new Error('config.js 還沒有填 borrowApiUrl');
  try { return await ClabBorrow.post({ at, ...body }); }
  catch (e) { if (e.adminExpired) toLogin('登入已過期，請重新登入。'); throw e; }
}
function toLogin(txt) {
  at = ''; D = null; books = null; sessionStorage.removeItem('clab-admin-at');
  $('login').hidden = false; $('app').hidden = true; $('dr').hidden = true;
  $('lmsg').className = 'msg err'; $('lmsg').textContent = txt || '';
}
function enter() { $('lmsg').textContent = ''; $('login').hidden = true; $('app').hidden = false; draw(); loadBooks(); if (matchMedia('(hover: hover)').matches) $('q').focus(); }
let seq = 0;
async function refresh() {
  const n = ++seq, d = await api({ action: 'adminList' });
  if (n !== seq) return; // 只用最後一次查詢的結果
  D = d; draw();
}
async function loadBooks() {
  try {
    const [d, i, c] = await Promise.all([api({ action: 'books' }), fetch('issues.json').then(r => r.json()).catch(() => ({})), fetch('covers.json').then(r => r.json()).catch(() => ({}))]);
    ISSUES = i; COVERS = c; topics = d.topics; booksErr = '';
    books = d.rows.map(r => Object.fromEntries(d.head.map((h, k) => [h, r[k]])));
    const n = {}; books.forEach(b => { const k = key(b.登錄號); n[k] = (n[k] || 0) + 1; });
    books.forEach(b => { b._dup = !!b.登錄號 && n[key(b.登錄號)] > 1; b._hay = norm([b.登錄號, b.題名, b.其他題名, b.期刊系列, b.期數, b.作者, b['ISBN／ISSN']].join('|')); });
  } catch (e) { booksErr = e.message; }
  if (D && (page === '館藏' || page === '今日')) draw(true);
  if ($('q').value) hits();
}
const say = (t, bad) => { $('msg').className = bad ? 'err' : 'ok'; $('msg').textContent = t; };

/* ---------- 8 秒內可以復原：時間到、做下一件事或離開頁面時才真的送出 ---------- */
const UNDO_MS = 8000;
let wait = null;
const jobs = new Set(); // 已經按下、還沒更新到清單的項目，先從畫面上拿掉
function later(k, text, body, done) {
  sendWait();
  wait = { k, body, done, timer: setTimeout(sendWait, UNDO_MS) }; [].concat(k).forEach(x => jobs.add(x));
  $('undo-t').textContent = text; $('undo').hidden = false; $('dr').hidden = true; draw(true);
}
const drop = k => [].concat(k).forEach(x => jobs.delete(x));
async function sendWait() {
  const w = wait; if (!w) return;
  wait = null; clearTimeout(w.timer); $('undo').hidden = true;
  await run(w.body, w.done); drop(w.k); draw(true);
}
$('undo-b').addEventListener('click', () => { if (!wait) return; clearTimeout(wait.timer); drop(wait.k); wait = null; $('undo').hidden = true; say('已復原，沒有送出。'); draw(true); });
addEventListener('pagehide', () => { if (!wait) return; clearTimeout(wait.timer); $('undo').hidden = true; navigator.sendBeacon(API, JSON.stringify({ at, ...wait.body })); drop(wait.k); wait = null; });
// 送出並更新清單。成功但清單沒更新到時，不能把成功訊息蓋成失敗
async function run(body, done) {
  say('處理中…');
  let d;
  try { d = await api(body); } catch (e) { say(e.message, true); return null; }
  if (d.ask) return d;
  const txt = typeof done === 'function' ? done(d) : done;
  say(txt + (d.mailed === false ? '通知信還沒寄出，系統會自動補寄。' : ''), !!(d.missing && d.missing.length));
  if (!at) return d; // 已經登出
  try { await refresh(); } catch (e) { if (!e.adminExpired) $('msg').textContent += '（清單沒有更新成功，請重新整理頁面）'; }
  if (/^(return|confirm|lend|lost|found|renew|book)/.test(body.action)) loadBooks();
  return d;
}

/* ---------- 共用畫面 ---------- */
const btn = (a, x, t, c = '', more = '') => `<button type="button" class="${c}" data-a="${a}" data-x="${esc(x)}"${more}>${t}</button>`;
const label = l => `${l.title}`;
const openB = (id, t) => btn('book', id, esc(t || id), 'link');
const days = l => Math.round((Date.parse(D.today) - Date.parse(l.due)) / 864e5);
const dueTxt = l => l.overdue ? `<span class="late">逾期 ${days(l)} 天</span>` : `${esc(l.due)} 到期`;
const loans = () => D.loans.filter(l => !jobs.has(l.loan)), pend = () => D.pending.filter(l => !jobs.has(l.loan)), apps = () => D.apps.filter(a => !jobs.has(a.app));
const sec = (t, h) => h ? `<h2>${t}</h2>${h}` : '';
const loanRow = (l, b) => `<div class="r"><div>${openB(l.id, label(l))}<small>${esc(l.id)}・${btn('member', l.code, esc(l.name), 'link')}・${dueTxt(l)}</small></div><div class="b">${b}</div></div>`;
const bRet = l => btn('ret', l.loan, '歸還', 'go', ` data-ret="${esc(l.id)}"`), bRenew = l => btn('renew', l.loan, '續借');

/* ---------- 館藏資料問題 ---------- */
const isJ = b => b.館藏類別 === '期刊';
const CHECK = {
  off: ['不在架上，但沒有借閱紀錄', b => b.館藏狀態 === '不在架上' && !b.預計歸還日],
  id: ['登錄號重複、空白或是舊號', b => b._dup || !b.登錄號 || /未編號|舊號/.test(b.登錄號)],
  title: ['缺題名或類別', b => !b.題名 || !b.館藏類別],
  reg: ['缺登錄日期', b => !b.登錄日期],
  cover: ['期刊沒有封面', b => isJ(b) && !b.封面網址 && !COVERS[b.登錄號]],
  desc: ['缺簡介或本期主題', b => isJ(b) ? !b.本期主題 && !(ISSUES[b.登錄號] || {}).theme : !b.簡介],
  lost: ['已標記遺失', b => b.館藏狀態 === '遺失']
};
const pick = k => books.filter(b => !jobs.has('b' + b.登錄號) && CHECK[k][1](b));

/* ---------- 各頁 ---------- */
const V = {
  今日() {
    const L = loans().filter(l => l.overdue), P = pend(), A = apps(), M = D.mails || {}, sys = D.issues.slice();
    if (M.failed && !sys.some(x => /寄不出去/.test(x))) sys.push(`有 ${M.failed} 封信一直寄不出去，請到借閱管理試算表的「待寄信件」分頁檢查 Email`);
    const n = P.length + A.length + L.length + sys.length;
    let html = `<h1>${n ? `今天有 ${n} 件事` : '目前沒有要處理的事'}</h1><p class="mute">${D.loans.length} 件借出中${M.left ? `・${M.left} 封通知信等待補寄` : ''}</p>`;
    html += sec('打開還書箱', P.map(l => `<div class="r ph"><div class="photo" data-photo="${esc(l.photo)}">${l.photo ? '載入照片中…' : '沒有照片'}</div><div>${openB(l.id, label(l))}<small>${esc(l.id)}・${esc(l.name)}・${esc(l.at)}</small></div><div class="b">${btn('ok', l.loan, '收到了', 'go', ` data-ok="${esc(l.loan)}"`)}${btn('no', l.loan, '沒找到', 'no', ` data-no="${esc(l.loan)}"`)}</div></div>`).join('') + (P.length > 1 ? `<div class="b" style="margin-top:12px">${btn('okall', '', `${P.length} 件都收到了`)}</div>` : ''));
    let nc = D.nextCode || '';
    html += sec('新的帳號申請', A.map((a, k) => `<div class="r"><div><b>${esc(a.name)}</b>　${esc(a.dept)}<small>${esc(a.email)}・${esc(a.at)} 申請${a.note ? '・備註：' + esc(a.note) : ''}</small></div><div class="b"><input class="code" data-code="${esc(a.app)}" value="${esc(a.want || bump(nc, k))}" maxlength="12" autocomplete="off" aria-label="${esc(a.name)} 的代號">${btn('approve', a.app, '核准', 'go', ' data-approve')}${btn('reject', a.app, '拒絕', 'no')}</div></div>`).join(''));
    html += sec('逾期', L.sort((a, b) => a.due.localeCompare(b.due)).map(l => loanRow(l, btn('remind', l.loan, '寄提醒') + bRenew(l) + bRet(l))).join(''));
    html += sec('系統檢查', sys.map(x => `<div class="r"><div>${esc(x)}</div></div>`).join(''));
    const todo = books ? Object.keys(CHECK).filter(k => k !== 'lost').map(k => [k, pick(k).length]).filter(x => x[1]) : [];
    html += sec('有空再整理的館藏資料', books ? todo.map(([k, c]) => `<div class="r"><div>${CHECK[k][0]}</div><div class="b">${btn('filt', k, `看 ${c.toLocaleString()} 件`)}</div></div>`).join('') : `<p class="mute" style="padding-top:12px">${esc(booksErr) || '讀取館藏中…'}</p>`);
    return html;
  },
  借還() {
    const L = loans().sort((a, b) => a.due.localeCompare(b.due));
    return `<h1>借出中 ${L.length} 件</h1><p class="mute">單本可以直接在最上面掃描或搜尋。一次還很多本時，用下面的格子。</p>
      <form id="ret"><div class="b" style="margin-top:14px"><input id="rid" placeholder="多個登錄號用空白分開，例如 A0123 A0124" autocomplete="off" aria-label="要歸還的登錄號" style="flex:1 1 240px"><button class="go">全部歸還</button></div></form>
      <h2>全部借閱</h2>${L.map(l => loanRow(l, bRenew(l) + bRet(l))).join('') || '<p class="mute" style="padding-top:12px">目前沒有借出中的館藏。</p>'}
      ${sec('還書箱待核對', pend().map(l => loanRow(l, btn('ok', l.loan, '收到了', 'go'))).join(''))}`;
  },
  館藏() {
    if (!books) return `<h1>館藏</h1><p class="mute">${esc(booksErr) || '讀取館藏中…'}</p>`;
    const list = filt ? pick(filt) : books.slice().sort((a, b) => (b.登錄日期 || '').localeCompare(a.登錄日期 || ''));
    return `<h1>館藏 ${books.length.toLocaleString()} 件</h1><div class="b" style="margin-top:14px">${btn('add', '', '登錄新書刊', 'go')}<select id="fk" aria-label="篩選館藏"><option value="">最近登錄的在前</option>${Object.keys(CHECK).map(k => `<option value="${k}"${k === filt ? ' selected' : ''}>${CHECK[k][0]}（${pick(k).length}）</option>`).join('')}</select></div>
      <h2>${filt ? CHECK[filt][0] : '全部館藏'}</h2>${list.slice(0, shown).map(b => `<div class="r"><div>${bookBtn(b)}<small>${esc(b.登錄號 || '沒有登錄號')}・${esc(b.館藏狀態)}${b.狀態備註 ? '・' + esc(b.狀態備註) : ''}</small></div><div class="b">${filt === 'off' && b.登錄號 ? btn('found', books.indexOf(b), '找到了', 'go') + btn('lost', books.indexOf(b), '確定遺失', 'no') : btn('bk', books.indexOf(b), '編輯')}</div></div>`).join('') || '<p class="mute" style="padding-top:12px">沒有符合的館藏。</p>'}
      ${list.length > shown ? `<div class="b" style="margin-top:16px">${btn('more', '', `顯示更多（還有 ${(list.length - shown).toLocaleString()} 件）`)}</div>` : ''}`;
  },
  同事() {
    const cnt = {}; D.loans.forEach(l => { cnt[key(l.code)] = (cnt[key(l.code)] || 0) + 1; });
    const M = D.roster.slice().sort((a, b) => (a.state === '停用') - (b.state === '停用') || a.name.localeCompare(b.name, 'zh-Hant'));
    return `<h1>${M.filter(m => m.state !== '停用').length} 位借閱人</h1><div class="b" style="margin-top:14px">${btn('newm', '', '新增同事', 'go')}</div><h2>名冊</h2>${M.map(m => `<div class="r"><div>${btn('member', m.code, esc(m.name), 'link')}<small>${esc(m.code)}・借閱中 ${cnt[key(m.code)] || 0} 件${m.admin ? '・管理員' : ''}${m.state === '停用' ? '・已停用' : ''}</small></div><div class="b">${btn('member', m.code, '查看')}</div></div>`).join('')}`;
  },
  設定() {
    const c = D.conf, s = D.shelves || { starts: {} }, st = s.starts || {};
    return `<h1>設定</h1><form id="conf"><h2>借閱規則</h2><div class="f">${[['每人上限', '每人最多借幾件'], ['借期月數', '借期（月）'], ['到期前幾天提醒', '到期前幾天寄提醒'], ['逾期每隔幾天提醒', '逾期後每隔幾天再提醒']].map(([k, t]) => `<label>${t}<input type="number" min="1" name="${k}" value="${esc(c[k])}" required></label>`).join('')}</div>
      <h2>書架分段</h2><p class="hint" style="margin-top:8px">填每一櫃的第一本登錄號，網站就會標出館藏在哪一櫃。A1、B1 從最小號開始，不用填。</p><div class="f">${['A2', 'A3', 'A4', 'B2', 'B3'].map(k => `<label>${k} 櫃的第一本<input name="s-${k}" value="${esc(st[k])}" placeholder="${k[0] === 'A' ? '例如 A0201' : '例如 B-bn001'}" autocomplete="off"></label>`).join('')}<label>C-LAB 出版品放在哪一櫃<select name="s-E">${opts(['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'C1', 'D1'], s.E || '', '還沒決定')}</select></label></div>
      <div class="b" style="margin-top:18px"><button class="go">儲存設定</button></div></form>
      <h2>列印</h2><p style="margin-top:12px"><a href="labels.html" style="color:inherit;font-weight:700">列印館藏 QR 貼紙 →</a></p>
      <div class="qrp"><p style="margin-top:18px;font-weight:700">還書箱 QR code</p><div id="qr"></div><p>還書請掃我：放進箱子，掃描，拍書背照片</p></div>
      <p class="hint" style="margin-top:12px">管理密碼、管理員信箱和還書箱代碼仍在借閱管理試算表的「設定」分頁。</p>
      <div class="b only-ph"><a href="./" style="color:inherit">圖書館首頁</a><button type="button" data-a="logout">登出（${esc(D.who)}）</button></div>`;
  }
};
const bookBtn = b => btn('bk', books.indexOf(b), esc(b.題名 || '（沒有題名）') + (b.期數 ? ' ' + esc(b.期數) : ''), 'link');
// soft：資料更新造成的重畫。正在填表時不重畫，免得打到一半的內容不見
function draw(soft) {
  if (!D) return;
  const n = pend().length + apps().length + loans().filter(l => l.overdue).length + D.issues.length;
  $('nav').innerHTML = '<strong>C-LAB 圖書館</strong>' + PAGES.map(p => btn('go', p, `${p}${p === '今日' && n ? `<span>${n}</span>` : ''}`, '', p === page ? ' aria-current="page"' : '')).join('') + `<div class="foot"><span class="mute">${esc(D.who)}</span><a href="./">圖書館首頁</a><button type="button" id="logout" data-a="logout">登出</button></div>`;
  const a = document.activeElement, typing = a && $('v').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
  if (soft && (typing || page === '設定')) return;
  const keep = {}; $('v').querySelectorAll('[data-code]').forEach(i => { if (i.value !== i.defaultValue) keep[i.dataset.code] = i.value; });
  const rid = $('rid') && $('rid').value;
  $('v').innerHTML = V[page]();
  $('v').querySelectorAll('[data-code]').forEach(i => { if (keep[i.dataset.code]) i.value = keep[i.dataset.code]; });
  if (rid && $('rid')) $('rid').value = rid;
  $('v').querySelectorAll('.photo[data-photo]').forEach(photo);
  if ($('qr') && D.box && window.QRCode) new QRCode($('qr'), { text: location.href.replace(/admin\.html.*$/, '').replace(/[#?].*$/, '').replace(/\/?$/, '/') + 'index.html#ret=' + encodeURIComponent(D.box), width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
}
const photos = {};
async function photo(el) {
  const id = el.dataset.photo; if (!id) return;
  try { const p = photos[id] || (photos[id] = api({ action: 'photo', file: id })); el.innerHTML = `<img src="${esc((await p).src)}" alt="還書照片">`; }
  catch (e) { delete photos[id]; el.textContent = '照片載入失敗'; }
}
function bump(code, n) { const m = String(code).match(/^(.*?)(\d+)$/); return m ? m[1] + String(Number(m[2]) + n).padStart(m[2].length, '0') : code; }

/* ---------- 搜尋 ---------- */
function hits() {
  const raw = ClabBorrow.bookId($('q').value.trim()), qs = String(raw).split(/\s+/).map(norm).filter(Boolean);
  $('hits').hidden = !qs.length; if (!qs.length) return [];
  const M = D.roster.filter(m => qs.every(q => norm(m.name + '|' + m.code).includes(q))).slice(0, 4);
  const B = (books || []).filter(b => qs.every(q => b._hay.includes(q))).sort((a, b) => (norm(b.登錄號) === norm(raw)) - (norm(a.登錄號) === norm(raw))).slice(0, 8);
  $('hits').innerHTML = M.map(m => btn('member', m.code, `<b>${esc(m.name)}</b><small>同事・${esc(m.code)}</small>`)).join('') + B.map(b => btn('bk', books.indexOf(b), `<b>${esc(b.題名)} ${esc(b.期數)}</b><small>${esc(b.登錄號)}・${esc(b.館藏狀態)}</small>`)).join('') || `<p>${books ? '找不到符合的館藏或同事。' : esc(booksErr) || '館藏讀取中，請稍等…'}</p>`;
  return B;
}
$('q').addEventListener('input', hits);
$('q').addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('hits').hidden = true; return; }
  if (e.key !== 'Enter') return;
  e.preventDefault(); const B = hits(), id = norm(ClabBorrow.bookId($('q').value.trim())), same = B.filter(b => norm(b.登錄號) === id);
  if (same.length === 1) A.bk(books.indexOf(same[0])); else if (!same.length && $('hits').querySelectorAll('button').length === 1) $('hits').querySelector('button').click();
});

/* ---------- 右側詳細資料 ---------- */
let back = null;
function drawer(html) { if ($('dr').hidden) back = document.activeElement; $('d').innerHTML = `<button type="button" class="x" data-a="close" aria-label="關閉">×</button>` + html; $('dr').hidden = false; $('d').scrollTop = 0; $('hits').hidden = true; $('q').value = ''; ($('d').querySelector('.acts .go') || $('d').querySelector('.x')).focus(); }
function close() { if ($('dr').hidden) return; $('dr').hidden = true; if (back && back.isConnected) back.focus(); else $('q').focus(); }
const FIELDS = [['題名', 'w'], ['登錄號'], ['館藏類別', 'cat'], ['期刊系列', 'series'], ['期數'], ['作者'], ['出版單位'], ['出版日期'], ['ISBN／ISSN'], ['登錄日期'], ['語言'], ['放置位置'], ['附件'], ['其他題名'], ['主題標籤'], ['封面網址', 'w'], ['本期主題', 'w'], ['簡介', 'area'], ['狀態備註', 'w']];
const HINT = { 主題標籤: '可從下方選單加入', 封面網址: 'https:// 開頭，留空會自動找' };
// 手動輸入容易寫成不同的值：固定選項用選單，其他的提供館藏裡用過的寫法
const nameKey = v => String(v || '').normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/[\s\p{P}\p{S}]+/gu, '');
const LISTED = ['出版單位', '作者'], OTHER = '__other', lang = v => v.replace(/\s*[∕/、,，]\s*/g, '／');
const tags = v => String(v || '').split(/[、,，;；]/).map(x => x.trim()).filter(Boolean);
// 這一欄用過的值，常用的在前
function used(h) {
  const n = {}; (books || []).forEach(b => (h === '主題標籤' ? tags(b[h]) : [h === '語言' ? lang(b[h] || '') : b[h]]).forEach(x => { if (x) n[x] = (n[x] || 0) + 1; }));
  return Object.entries(n).sort((a, b) => b[1] - a[1]);
}
const opts = (list, v, blank) => (blank === undefined ? '' : `<option value="">${blank}</option>`) + (v && !list.includes(v) ? [v, ...list] : list).map(x => `<option${x === v ? ' selected' : ''}>${esc(x)}</option>`).join('');
// 期刊選單依主題分組，每組照名稱排
function seriesOpts(v, blank) {
  const g = {}; Object.keys(series()).forEach(s => { const t = topics[s] || '未分類'; (g[t] = g[t] || []).push(s); });
  const all = Object.values(g).flat();
  return `<option value="">${blank}</option>` + (v && !all.includes(v) ? `<option selected>${esc(v)}</option>` : '') + Object.keys(g).sort((a, b) => a.localeCompare(b, 'zh-Hant')).map(t => `<optgroup label="${esc(t)}">${g[t].sort((a, b) => a.localeCompare(b, 'zh-Hant')).map(s => `<option${s === v ? ' selected' : ''}>${esc(s)}</option>`).join('')}</optgroup>`).join('');
}
/* 日期：年、月、日三個選單，旁邊的「月曆」按鈕在頁面裡打開月曆，點一天就填好（不用瀏覽器內建的月曆，各種電腦、手機都一樣）。真正的值放在 hidden 欄位。
   出版日期可以只選年，或只選年和月；登錄日期、到期日（full）要選到日。 */
const pad = n => String(n).padStart(2, '0'), num = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const dayMax = (y, m) => new Date(Date.UTC(+y || 2000, +m || 1, 0)).getUTCDate();
function dateBox(h, v, o = {}) {
  const y = +D.today.slice(0, 4), m = String(v || '').match(/^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/), Y = String(v || '').slice(0, 4), odd = v && !m;
  const years = num(o.from || 1900, y + 1).reverse().map(String); if (/^\d{4}$/.test(Y) && !years.includes(Y)) years.push(Y);
  const [yy, mm, dd] = m ? [m[1], m[2], m[3]] : [];
  const sel = (k, t, list) => `<select data-d="${k}" aria-label="${o.label || h}：${t}">${opts(list, '', t)}</select>`.replace(`<option>${[yy, mm, dd]['ymd'.indexOf(k)]}</option>`, x => x.replace('<option', '<option selected'));
  return `<div class="dt" role="group" aria-label="${o.label || h}"${o.full ? ' data-full' : ''}${o.min ? ` data-min="${o.min}"` : ''}><b>${o.label || h}</b>${o.full ? '' : ' <span class="hint">可以只選年，或只選年和月</span>'}<input type="hidden" name="${h}" value="${esc(v)}">
    <span class="ds">${sel('y', '年', years)}${sel('m', '月', num(1, 12).map(pad))}${sel('d', '日', num(1, dayMax(yy, mm)).map(pad))}<button type="button" data-cal="open" aria-expanded="false" aria-label="${o.label || h}：打開月曆">月曆</button></span><div class="mc" hidden></div>${odd ? `<span class="hint">目前寫的是「${esc(v)}」，重新選日期才會改掉。</span>` : ''}</div>`;
}
// 把日期填進選單
function setDate(box, v) {
  const [y, m, d] = String(v || '').split('-'), q = k => box.querySelector(`[data-d=${k}]`);
  if (y && ![...q('y').options].some(o => o.value === y)) q('y').add(new Option(y, y));
  q('y').value = y || ''; q('m').value = m || ''; readDate(box, d || '');
}
// 選單有變動時算出日期；少選了就在那一格提醒
function readDate(box, day) {
  const q = k => box.querySelector(`[data-d=${k}]`), y = q('y').value, m = q('m').value, max = dayMax(y, m), was = day === undefined ? q('d').value : day, full = 'full' in box.dataset;
  q('d').innerHTML = opts(num(1, max).map(pad), '', '日'); const d = q('d').value = was && +was > max ? pad(max) : was;
  const v = [y, m, d].filter(Boolean).join('-'), any = y || m || d;
  q('y').setCustomValidity(any && !y ? '請選年份' : full && v.length === 10 && v < (box.dataset.min || '') ? `日期不能早於 ${box.dataset.min}` : '');
  q('m').setCustomValidity((d || full && any) && !m ? '請選月份' : ''); q('d').setCustomValidity(full && any && !d ? '請選日期' : '');
  box.querySelector('[type=hidden]').value = y ? v : '';
}
// 月曆：ym 是要顯示的月份；沒有給就關閉
function drawCal(box, ym) {
  const p = box.querySelector('.mc'), b = box.querySelector('[data-cal=open]'); p.hidden = !ym; b.setAttribute('aria-expanded', !!ym); if (!ym) { p.innerHTML = ''; return; }
  const years = [...box.querySelector('[data-d=y]').options].map(o => o.value).filter(Boolean).sort().reverse(); let [y, m] = ym.split('-');
  if (!years.includes(y)) { const up = y > years[0]; y = up ? years[0] : years[years.length - 1]; m = up ? '12' : '01'; }
  const now = box.querySelector('[type=hidden]').value, min = box.dataset.min || '', first = new Date(Date.UTC(+y, +m - 1, 1)).getUTCDay();
  p.innerHTML = `<div class="mh"><button type="button" data-cal="-1" aria-label="上個月">‹</button><select data-cy aria-label="月曆：年">${years.map(x => `<option value="${x}"${x === y ? ' selected' : ''}>${x} 年</option>`).join('')}</select><select data-cm aria-label="月曆：月">${num(1, 12).map(pad).map(x => `<option value="${x}"${x === m ? ' selected' : ''}>${+x} 月</option>`).join('')}</select><button type="button" data-cal="1" aria-label="下個月">›</button></div>
    <div class="md">${[...'日一二三四五六'].map(x => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(first)}${num(1, dayMax(y, m)).map(d => { const v = `${y}-${m}-${pad(d)}`; return `<button type="button" data-cal="${v}" aria-label="${v}"${v === now ? ' aria-pressed="true"' : ''}${v === D.today ? ' class="now"' : ''}${v < min ? ' disabled' : ''}>${d}</button>`; }).join('')}</div>`;
}
function calClick(t) {
  const box = t.closest('.dt'), x = t.dataset.cal, y = box.querySelector('[data-cy]'), v = box.querySelector('[type=hidden]').value;
  if (x === 'open') { if (y) return drawCal(box); document.querySelectorAll('.dt').forEach(o => o === box || drawCal(o)); drawCal(box, /^\d{4}(-\d\d){0,2}$/.test(v) ? (v + '-01').slice(0, 7) : D.today.slice(0, 7)); box.querySelector('.mc').scrollIntoView({ block: 'nearest' }); return; }
  if (x.length === 10) { setDate(box, x); drawCal(box); box.querySelector('[data-cal=open]').focus(); return; }
  const d = new Date(Date.UTC(+y.value, +box.querySelector('[data-cm]').value - 1 + +x, 1)); drawCal(box, d.toISOString().slice(0, 7)); box.querySelector(`[data-cal="${x}"]`).focus();
}
const lists = () => LISTED.map(h => `<datalist id="dl-${h}">${used(h).map(([x]) => `<option value="${esc(x)}">`).join('')}</datalist>`).join('');
function control(h, t, v) {
  if (t === 'cat') return `<select name="${h}">${opts(['期刊', ...CATS], v, '')}</select>`;
  if (t === 'area') return `<textarea name="${h}" rows="5">${esc(v)}</textarea>`;
  if (t === 'series') return `<select name="${h}">${seriesOpts(v, '（不是期刊）')}</select>`;
  if (h === '語言' || h === '放置位置') return `<select name="${h}">${opts(used(h).map(x => x[0]), v, '')}<option value="${OTHER}">其他（自行輸入）…</option></select>`;
  return `<input name="${h}" value="${esc(v)}" autocomplete="off"${LISTED.includes(h) ? ` list="dl-${h}"` : ''}>`
    + (h === '主題標籤' ? `<select data-tag aria-label="加入用過的主題標籤">${opts(used(h).map(x => x[0]), '', '＋ 加入用過的標籤…')}</select>` : '');
}
const field = (h, t, v) => h === '出版日期' ? dateBox(h, v) : h === '登錄日期' ? dateBox(h, v, { full: true, from: 2015 }) : `<label class="${t === 'w' || t === 'area' ? 'w' : ''}">${h}${HINT[h] ? ` <span class="hint">${HINT[h]}</span>` : ''}${control(h, t, v)}</label>`;
// 打的寫法和館藏裡常用的只差標點、臺／台或大小寫時，改成常用的寫法，並讓人改回來
function unify(el) {
  const h = el.name, all = used(h), typed = el.value.trim();
  const best = x => { const m = all.find(([y]) => nameKey(y) === nameKey(x)); return m && nameKey(x) ? m[0] : x; };
  const next = h === '主題標籤' ? [...new Set(tags(typed).map(best))].join('、') : best(typed);
  const old = el.parentNode.querySelector('.fix'); if (old) old.remove();
  if (!typed || next === typed) return;
  el.value = next;
  const p = document.createElement('span'); p.className = 'fix hint'; p.append(`已改成館藏裡常用的寫法。`);
  const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = `改回「${typed}」`; b.onclick = e => { e.preventDefault(); el.value = typed; p.remove(); };
  p.append(b); el.after(p);
}
const loanOf = id => D.loans.find(l => key(l.id) === key(id)), pendOf = id => D.pending.find(l => key(l.id) === key(id));
const hist = (el, body) => api({ action: 'history', ...body }).then(d => { if (el.isConnected) el.innerHTML = d.list.map(l => `<div class="r"><div>${body.id ? esc(l.name) : `${esc(l.id)}《${esc(l.title)}》`}<small>${esc(l.out)} 借出・${l.back ? esc(l.back) + ' 歸還' : esc(l.state)}</small></div></div>`).join('') || '<p class="mute" style="padding-top:10px">沒有借閱紀錄。</p>'; }, e => { if (el.isConnected) el.textContent = e.message; });
let cur = null;

const A = {
  go(x) { page = x; filt = ''; shown = 50; say(''); draw(); scrollTo(0, 0); },
  close,
  logout() { sendWait(); const t = at; toLogin(); if (t) ClabBorrow.post({ action: 'adminLogout', at: t }).catch(() => {}); },
  filt(k) { page = '館藏'; filt = k; shown = 50; draw(); scrollTo(0, 0); },
  more() { shown += 50; draw(); },
  book(id) { if (!books) { say('館藏讀取中，請稍等再按一次。'); return; } const i = books.findIndex(b => key(b.登錄號) === key(id)); if (i > -1) A.bk(i); },
  bk(i) {
    const b = cur = books[+i]; if (!b) return;
    const l = loanOf(b.登錄號), p = pendOf(b.登錄號), busy = (l && jobs.has(l.loan)) || (p && jobs.has(p.loan));
    let st = esc(b.館藏狀態), acts = '';
    if (busy) st = '處理中…';
    else if (p) { st = `${esc(p.name)} 說已放進還書箱`; acts = btn('ok', p.loan, '收到了', 'go') + btn('no', p.loan, '沒找到', 'no'); }
    else if (l) { st = `${btn('member', l.code, esc(l.name), 'link')} 借閱中，${dueTxt(l)}`; acts = bRet(l) + bRenew(l) + btn('remind', l.loan, '寄提醒') + btn('lost', i, '遺失', 'no'); }
    else if (b.館藏狀態 === '在架上' && b.登錄號) acts = `<select id="who" aria-label="借給哪位同事"><option value="">借給哪位同事…</option>${D.roster.filter(m => m.state !== '停用').map(m => `<option value="${esc(m.code)}">${esc(m.name)}（${esc(m.code)}）</option>`).join('')}</select>` + btn('lend', i, '借出', 'go') + btn('lost', i, '遺失', 'no');
    else if (b.登錄號) acts = btn('found', i, '找到了，放回架上', 'go') + (b.館藏狀態 === '遺失' ? '' : btn('lost', i, '確定遺失', 'no'));
    drawer(`<h2>${esc(b.題名)} ${esc(b.期數)}</h2><p class="mute">${esc(b.登錄號)}・${esc(b.館藏類別)}</p><p style="margin-top:10px">${st}</p><div class="b acts">${acts}</div>
      ${l && !busy ? `<form id="due" class="b">${dateBox('due', l.due, { full: true, min: D.today, from: +D.today.slice(0, 4), label: '指定到期日' })}<button>更改</button></form>` : ''}
      <h3>館藏資料</h3><form id="edit" class="f">${FIELDS.map(([h, t]) => field(h, t, b[h])).join('')}<div class="w b" style="margin-top:16px"><button class="go">儲存</button><span id="dm" role="status"></span></div>${lists()}</form>
      <h3>借過的人</h3><div id="hist"><p class="mute" style="padding-top:10px">讀取中…</p></div>`);
    if (b.登錄號) hist($('hist'), { id: b.登錄號 }); else $('hist').textContent = '';
  },
  member(code) {
    const m = D.roster.filter(x => key(x.code) === key(code)).sort((a, b) => (a.state === '停用') - (b.state === '停用'))[0]; if (!m) return;
    const off = m.state === '停用', L = loans().filter(l => key(l.code) === key(code));
    drawer(`<h2>${esc(m.name)}</h2><p class="mute">代號 ${esc(m.code)}${off ? '・已停用' : ''}</p><div class="b acts">${off ? '' : btn('reset', m.code, '寄重設借閱碼連結')}</div>
      <h3>借閱中 ${L.length} 件</h3>${L.map(l => `<div class="r"><div>${openB(l.id, l.title)}<small>${esc(l.id)}・${dueTxt(l)}</small></div><div class="b">${bRenew(l) + bRet(l)}</div></div>`).join('')}
      <h3>帳號</h3><form id="mem" class="f" data-code0="${esc(m.code)}"><label>姓名<input name="name" value="${esc(m.name)}" maxlength="30"></label><label>Email<input name="email" type="email" value="${esc(m.email)}" maxlength="100"></label><label class="chk"><input type="checkbox" name="admin"${m.admin ? ' checked' : ''}> 可以登入管理頁</label><label class="chk"><input type="checkbox" name="off"${off ? ' checked' : ''}> 停用帳號</label><div class="w b" style="margin-top:16px"><button class="go">儲存</button><span id="dm" role="status"></span></div></form>
      <h3>借閱紀錄</h3><div id="hist"><p class="mute" style="padding-top:10px">讀取中…</p></div>`);
    hist($('hist'), { member: m.code });
  },
  newm() { drawer(`<h2>新增同事</h2><p class="mute">儲存後，系統會把代號和借閱碼寄給對方。</p><form id="mem" class="f"><label>姓名<input name="name" maxlength="30" required></label><label>代號 <span class="hint">3–12 個英文或數字</span><input name="member" maxlength="12" value="${esc(D.nextCode)}" autocapitalize="characters" required></label><label class="w">Email<input name="email" type="email" maxlength="100" required></label><label class="chk w"><input type="checkbox" name="admin"> 可以登入管理頁</label><div class="w b" style="margin-top:16px"><button class="go">新增並寄出借閱碼</button><span id="dm" role="status"></span></div></form>`); },
  add() {
    drawer(`<h2>登錄新書刊</h2><form id="new" class="f"><label class="w">種類<select name="kind"><option value="新增一期">期刊：已收藏的期刊，新增一期</option><option value="新期刊">期刊：第一次收藏的新期刊</option>${CATS.map(c => `<option>${c}</option>`).join('')}</select></label><p class="w" id="no"></p><div class="w" id="nf"></div><div class="w b" style="margin-top:16px"><button class="go">登錄並上架</button></div><p class="w msg" id="dm" role="status"></p></form>`);
    newForm();
  },
  useSeries(s) { const f = $('new').elements; f.kind.value = '新增一期'; newForm(); f.期刊系列.value = s; fillSeries(s); f.期數.focus(); },
  ret(x) { const l = D.loans.find(l => l.loan === x); later(x, `${l.id} 即將歸還`, { action: 'return', ids: [l.id] }, d => `已歸還 ${d.returned.join('、')}，已寄信通知借閱人。`); },
  ok(x) { const l = D.pending.find(l => l.loan === x); later(x, `${l.id} 即將上架`, { action: 'confirm', loans: [x], found: true }, d => `已確認 ${d.done.join('、')}，已恢復在架上。`); },
  no(x) { const l = D.pending.find(l => l.loan === x); later(x, `${l.id} 即將改回借出中，並通知借閱人`, { action: 'confirm', loans: [x], found: false }, d => `${d.done.join('、')} 已改回借出中，已寄信通知借閱人。`); },
  okall() { const P = pend().map(l => l.loan); later(P, `${P.length} 件即將上架`, { action: 'confirm', loans: P, found: true }, d => `已確認 ${d.done.join('、')}，已恢復在架上。`); },
  renew(x) { const l = D.loans.find(l => l.loan === x); later(x, `${l.id} 即將續借 ${D.conf.借期月數} 個月，並通知借閱人`, { action: 'renew', loan: x }, d => `${l.id} 已續借到 ${d.due}。`); },
  remind(x) { const l = D.loans.find(l => l.loan === x); later(x, `即將寄提醒給 ${l.name}`, { action: 'remind', loan: x }, `已寄提醒給 ${l.name}。`); },
  approve(x) {
    const a = D.apps.find(a => a.app === x), code = ClabBorrow.code(document.querySelector(`[data-code="${CSS.escape(x)}"]`).value);
    if (!/^[A-Z0-9]{2,12}$/.test(code)) { say('代號只能用 2–12 個英文字母或數字。', true); return; }
    if (D.roster.some(m => key(m.code) === code)) { say(`代號 ${code} 已經有人用了，請換一個。`, true); return; }
    later(x, `即將核准 ${a.name}（${code}）並寄出借閱碼`, { action: 'approve', app: x, code }, d => `已核准 ${d.name}，代號 ${d.code}${d.mailed === false ? '。' : '，借閱碼已寄出。'}`);
  },
  reject(x) { const a = D.apps.find(a => a.app === x); later(x, `即將拒絕 ${a.name} 的申請`, { action: 'reject', app: x }, `已拒絕 ${a.name} 的申請。`); },
  lend(i) { const b = books[+i], m = $('who').value; if (!m) { $('who').focus(); return; } const n = D.roster.find(r => r.code === m).name; later('b' + b.登錄號, `${b.登錄號} 即將借給 ${n}`, { action: 'lend', ids: [b.登錄號], member: m }, d => `${b.登錄號} 已借給 ${n}，${d.due} 到期。`); },
  lost(i) { const b = books[+i], l = loanOf(b.登錄號); if (l) jobs.add(l.loan); later('b' + b.登錄號, `${b.登錄號} 即將標記遺失，網站不再顯示`, { action: 'lost', id: b.登錄號, was: { title: b.題名, issue: b.期數 } }, `${b.登錄號} 已標記遺失。`); if (l) jobs.delete(l.loan); },
  found(i) { const b = books[+i]; later('b' + b.登錄號, `${b.登錄號} 即將恢復在架上`, { action: 'found', id: b.登錄號, was: { title: b.題名, issue: b.期數 } }, `${b.登錄號} 已恢復在架上。`); },
  reset(x) { const m = D.roster.find(r => r.code === x); later('m' + x, `即將寄重設連結給 ${m.name}`, { action: 'memberReset', member: x }, `已寄重設連結給 ${m.name}，30 分鐘內有效。`); }
};

/* ---------- 登錄新書刊 ---------- */
const codeOf = id => (String(id).match(/^(B-[a-z]{2})\d+/i) || [])[1] || '';
function series() {
  const g = {}; books.filter(isJ).forEach(b => { if (b.期刊系列 && codeOf(b.登錄號)) (g[b.期刊系列] = g[b.期刊系列] || []).push(b); });
  return g;
}
// 先算出下一個館藏編號給館員看；規則和借閱系統程式的 bookAdd 相同，真正的編號以登錄成功時回傳的為準
const PREFIX = { 圖書: 'A', 影音: 'C', '單位簡介／畫冊': 'D', 'C-LAB出版': 'E' };
function nextNo(kind, name) {
  let code = PREFIX[kind], width = 4;
  if (!code) {
    width = 3; const n = {}; if (kind === '新增一期') { books.filter(b => b.期刊系列 === name).forEach(b => { const c = codeOf(b.登錄號); if (c) n[c] = (n[c] || 0) + 1; }); code = Object.keys(n).sort((x, y) => n[y] - n[x])[0]; if (!name || !code) return ''; }
    else { const last = books.map(b => codeOf(b.登錄號).toLowerCase()).filter(Boolean).sort().pop(), k = last ? (last.charCodeAt(2) - 97) * 26 + last.charCodeAt(3) - 97 + 1 : 0; code = 'B-' + String.fromCharCode(97 + Math.floor(k / 26), 97 + k % 26); }
  }
  const re = new RegExp('^' + code + '(\\d+)', 'i'); let max = 0;
  books.forEach(b => { const m = b.登錄號.match(re); if (m && !/舊號/.test(b.登錄號) && +m[1] >= max) { max = +m[1]; width = m[1].length; } });
  return code + String(max + 1).padStart(width, '0');
}
function showNo(wait) {
  if (!$('no')) return; const f = $('new').elements, no = wait || !books ? '' : nextNo(f.kind.value, f.期刊系列 && f.期刊系列.value);
  $('no').innerHTML = `館藏編號 <b>${esc(no || (wait || !books ? '讀取中…' : '選好期刊就會出現'))}</b> <span class="hint">自動產生，不用填</span>`;
}
function newForm() {
  const kind = $('new').elements.kind.value, today = D.today;
  let h = '';
  if (kind === '新增一期') h = `<label>期刊<select name="期刊系列" required>${seriesOpts('', '選擇期刊…')}</select></label><p id="last" class="hint"></p>${['期數', '出版日期', '本期主題', '題名', '出版單位', 'ISBN／ISSN', '主題標籤', '語言', '附件'].map(x => field(x, '', '')).join('')}`;
  else if (kind === '新期刊') h = `<label>期刊名稱<input name="期刊系列" autocomplete="off" required></label><div id="near" class="w" role="status"></div><label>主題分類<select name="_topic" required><option value="">選擇主題…</option>${[...new Set(Object.values(topics))].map(t => `<option>${esc(t)}</option>`).join('')}</select></label>` + ['期數', '出版日期', '本期主題', '出版單位', 'ISBN／ISSN', '主題標籤', '語言'].map(x => field(x, '', '')).join('');
  else h = ['題名', '作者', '出版單位', '出版日期', 'ISBN／ISSN', '主題標籤', '語言', '附件'].map(x => field(x, '', '')).join('') + field('簡介', 'area', '');
  $('nf').innerHTML = h + field('封面網址', '', '') + field('登錄日期', '', today) + lists(); showNo();
}
const setVal = (el, v) => { if (el.closest('.dt')) { setDate(el.closest('.dt'), v); return; } if (el.name === '語言') v = lang(v); if (el.tagName === 'SELECT' && v && ![...el.options].some(o => o.value === v)) el.add(new Option(v, v)); el.value = v; };
function fillSeries(name) {
  const l = (series()[name] || []).slice().sort((a, b) => a.登錄號.localeCompare(b.登錄號, 'en', { numeric: true })).pop(), f = $('new').elements;
  ['出版單位', 'ISBN／ISSN', '語言', '主題標籤'].forEach(h => { setVal(f[h], l ? l[h] || '' : ''); });
  f.題名.value = l ? name : ''; $('last').textContent = l ? `上一期：${l.期數 || l.題名}（${l.登錄號}）` : ''; showNo();
}
// 新期刊的名稱和已收藏的相近時，直接提供改用的按鈕
function near(v) {
  const k = nameKey(v), two = x => Array.from({ length: Math.max(0, x.length - 1) }, (_, i) => x.slice(i, i + 2)), A2 = two(k);
  const hit = k.length < 2 ? [] : Object.keys(series()).filter(s => { const n = nameKey(s), B = two(n); return n.includes(k) || k.includes(n) || A2.filter(x => B.includes(x)).length * 2 / (A2.length + B.length || 1) >= 0.6; }).slice(0, 4);
  $('near').innerHTML = hit.length ? `<p class="hint" style="margin:8px 0">已經收藏的期刊，是這本嗎？</p><div class="b">${hit.map(s => btn('useSeries', s, esc(s))).join('')}</div>` : '';
}
let force = '';
async function submitNew(f) {
  const o = Object.fromEntries(new FormData(f)), kind = o.kind, J = /期/.test(kind) && !CATS.includes(kind), topic = o._topic; delete o.kind; delete o._topic;
  o.館藏類別 = J ? '期刊' : kind; if (J && !o.題名) o.題名 = o.期刊系列;
  const sign = JSON.stringify(o), b = f.querySelector('button.go'); b.disabled = true; const m = $('dm'); m.className = 'w msg'; m.textContent = '登錄中…';
  try {
    const d = await api({ action: 'bookAdd', fields: o, isNew: kind === '新期刊', topic, force: force === sign });
    if (d.ask) { force = sign; m.className = 'w msg err'; m.textContent = `${d.ask}。確定是另一本的話，再按一次「登錄並上架」。`; }
    else {
      force = ''; if (kind === '新增一期') { ['期數', '出版日期', '本期主題', '封面網址'].forEach(h => setVal(f.elements[h], '')); } else newForm();
      m.className = 'w msg ok'; m.textContent = `已登錄 ${d.id}，請把這個號碼貼在書上。網站約 5 分鐘內更新。`; showNo(true); loadBooks().then(() => showNo());
    }
  } catch (e) { m.className = 'w msg err'; m.textContent = e.message; }
  b.disabled = false;
}
// 抽屜裡的表單：成功後留在原地顯示結果，失敗時保留輸入內容
async function save(f, body, txt) {
  const m = $('dm'), b = f.querySelector('button'); b.disabled = true; m.className = ''; m.textContent = '儲存中…';
  try { const d = await api(body); m.className = 'ok'; m.textContent = txt + (d.mailed === false ? '通知信會晚一點補寄。' : ''); refresh().catch(() => {}); return d; }
  catch (e) { m.className = 'err'; m.textContent = e.message; return null; } finally { b.disabled = false; }
}

/* ---------- 事件 ---------- */
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'login') {
    $('lmsg').className = 'msg'; $('lmsg').textContent = '登入中…';
    try { at = (await api({ action: 'adminLogin', code: ClabBorrow.code($('acode').value), pw: ClabBorrow.pin($('pw').value) })).at; $('pw').value = ''; sessionStorage.setItem('clab-admin-at', at); await refresh(); enter(); }
    catch (err) { $('lmsg').className = 'msg err'; $('lmsg').textContent = err.message; }
  } else if (f.id === 'ret') {
    const ids = $('rid').value.split(/[\s,，、]+/).map(x => ClabBorrow.bookId(x.trim())).filter(Boolean), b = f.querySelector('button');
    if (!ids.length || b.disabled) return;
    b.disabled = true;
    const d = await run({ action: 'return', ids }, d => `已歸還 ${d.returned.join('、')}，已寄信通知借閱人。${d.missing.length ? `找不到 ${d.missing.join('、')} 的借出紀錄，請確認登錄號。` : ''}`);
    b.disabled = false; if (d && $('rid')) { $('rid').value = d.missing.join(' '); draw(); }
  } else if (f.id === 'conf') {
    const o = Object.fromEntries(new FormData(f)), conf = {}, shelves = {}; Object.keys(o).forEach(k => { if (k.startsWith('s-')) shelves[k.slice(2)] = o[k]; else conf[k] = o[k]; });
    const b = f.querySelector('button'); b.disabled = true; await run({ action: 'confSave', conf, shelves }, '設定已儲存。'); b.disabled = false; scrollTo(0, 0);
  } else if (f.id === 'edit') {
    const o = Object.fromEntries(new FormData(f)), fields = {}; Object.keys(o).forEach(h => { if (o[h].replace(/\r/g, '').trim() !== (cur[h] || '').trim()) fields[h] = o[h].replace(/\r/g, ''); });
    if (!Object.keys(fields).length) { $('dm').textContent = '沒有修改。'; return; }
    const d = await save(f, { action: 'bookSave', id: cur.登錄號, was: { title: cur.題名, issue: cur.期數 }, fields }, '已儲存，網站約 5 分鐘內更新。');
    if (d) { Object.assign(cur, fields); loadBooks(); }
  } else if (f.id === 'mem') {
    const o = Object.fromEntries(new FormData(f)), code = f.dataset.code0;
    if (code) {
      const n = loans().filter(l => key(l.code) === key(code)).length;
      if (o.off && n && !f.dataset.sure) { f.dataset.sure = 1; $('dm').className = 'err'; $('dm').textContent = `這位同事還有 ${n} 件沒還，停用後就不能登入還書。確定的話再按一次「儲存」。`; return; }
      save(f, { action: 'memberSave', member: code, name: o.name, email: o.email, admin: !!o.admin, state: o.off ? '停用' : '在職' }, '已儲存。');
    } else if (await save(f, { action: 'memberAdd', member: ClabBorrow.code(o.member), name: o.name, email: o.email, admin: !!o.admin }, '已新增，借閱碼已寄出。')) f.querySelector('button').disabled = true;
  } else if (f.id === 'due') { const l = loanOf(cur.登錄號), due = f.elements.due.value; if (!due || due === l.due) return; later(l.loan, `${l.id} 到期日即將改為 ${due}，並通知借閱人`, { action: 'renew', loan: l.loan, due }, d => `${l.id} 的到期日已改為 ${d.due}。`); }
  else if (f.id === 'new') submitNew(f);
});
document.addEventListener('change', e => {
  if (e.target.id === 'fk') { filt = e.target.value; shown = 50; e.target.blur(); draw(); }
  else if (e.target.dataset.d) { const box = e.target.closest('.dt'); readDate(box); drawCal(box); }
  else if (e.target.closest('.mc')) { const box = e.target.closest('.dt'), k = 'cy' in e.target.dataset ? 'cy' : 'cm'; drawCal(box, box.querySelector('[data-cy]').value + '-' + box.querySelector('[data-cm]').value); box.querySelector(`[data-${k}]`).focus(); }
  else if (e.target.name === 'kind') newForm();
  else if (e.target.value === OTHER) { const i = document.createElement('input'); i.name = e.target.name; i.autocomplete = 'off'; e.target.replaceWith(i); i.focus(); }
  else if ('tag' in e.target.dataset) { const i = e.target.parentNode.querySelector('input'); if (e.target.value) i.value = [...new Set([...tags(i.value), e.target.value])].join('、'); e.target.value = ''; }
  else if ((LISTED.includes(e.target.name) || e.target.name === '主題標籤') && e.target.closest('#new, #edit')) unify(e.target);
  else if ($('new') && e.target.name === '期刊系列' && e.target.tagName === 'SELECT') fillSeries(e.target.value);
});
document.addEventListener('input', e => { if (e.target.name === '期刊系列' && $('near')) near(e.target.value); });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b) { A[b.dataset.a](b.dataset.x); return; }
  const c = e.target.closest('[data-cal]'); if (c) { calClick(c); return; }
  if (!e.target.closest('.mc')) document.querySelectorAll('.mc:not([hidden])').forEach(p => drawCal(p.closest('.dt')));
  if (e.target.id === 'dr') close();
  if (!e.target.closest('.find')) $('hits').hidden = true;
  if (e.target.matches('.photo img')) { $('zoom').querySelector('img').src = e.target.src; $('zoom').hidden = false; } else if (e.target.closest('#zoom')) $('zoom').hidden = true;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { const p = document.querySelector('.mc:not([hidden])'); if (p) { const box = p.closest('.dt'); drawCal(box); box.querySelector('[data-cal=open]').focus(); } else if (!$('zoom').hidden) $('zoom').hidden = true; else close(); }
  if (e.key === 'Tab' && !$('dr').hidden) { const f = [...$('d').querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled), i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1 || i < 0) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } }
});
// 重新整理頁面時沿用登入；只有登入真的過期才登出，一時連不上就請管理員再試
if (at) {
  $('lmsg').textContent = '讀取中…';
  refresh().then(enter, e => { if (!e.adminExpired) { $('lmsg').className = 'msg err'; $('lmsg').textContent = e.message + '（重新整理這個頁面即可，不用重新登入）'; } });
}
}
