// 首頁（index.html）、我的借閱（mine.html）、借閱管理（admin.html）共用：連線、錯誤訊息、登入狀態。
// 三頁一律用這裡的函式，不要各寫一份，才不會只修到其中一頁。
(function () {
  'use strict';
  const API = String((window.LIBRARY_CONFIG || {}).borrowApiUrl || '').trim();
  const KEY = 'clab-me';
  const MSG = {
    net: '連不上借閱系統，請確認網路後再按一次。重複按不會重複借書或還書。',
    slow: '借閱系統回應比較慢，請再按一次。重複按不會重複借書或還書。',
    bad: '借閱系統暫時沒有回應，請過幾分鐘再試。'
  };
  const err = (msg, extra) => Object.assign(new Error(msg), extra);

  // 所有瀏覽器的斷線訊息都不同（Chrome、Safari、Firefox），一律換成中文說明；
  // Google 偶爾會回傳網頁而不是資料，也不能把程式錯誤直接顯示給同事看
  async function call(url, opt, ms) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 60000);
    let text;
    try { const r = await fetch(url, { ...opt, signal: ctl.signal }); text = await r.text(); }
    catch (e) { throw err(ctl.signal.aborted ? MSG.slow : MSG.net, { net: true }); }
    finally { clearTimeout(t); }
    let d;
    try { d = JSON.parse(text); } catch (e) { throw err(MSG.bad, { net: true }); }
    if (!d || !d.ok) {
      const m = (d && d.error) || MSG.bad;
      throw err(m, { expired: /登入已失效/.test(m), adminExpired: /登入已過期/.test(m) });
    }
    return d;
  }
  const post = (body, ms) => call(API, { method: 'POST', body: JSON.stringify(body) }, ms);
  async function status() {
    const url = API + (API.includes('?') ? '&' : '?') + 'action=status';
    try { return await call(url, {}, 30000); } catch (e) { return call(url, {}, 30000); } // 只是查詢，失敗自動再試一次
  }

  /* 登入狀態：勾「記住我」存在這台裝置（localStorage），沒勾只存在這個分頁（sessionStorage）。只存系統發的憑證，不存借閱碼。
     每次使用前都重新讀取，另一個分頁登出或換了借閱碼時，這一頁不會拿舊的憑證。 */
  const read = st => { try { const m = JSON.parse(st.getItem(KEY) || 'null'); if (m && m.token) return m; if (m) st.removeItem(KEY); } catch (e) {} return null; };
  const session = {
    get() { try { return read(localStorage) || read(sessionStorage); } catch (e) { return null; } },
    clear() { try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch (e) {} },
    // 直接覆寫，不要先清空：清空會讓其他開著的分頁以為登出了
    set(m) {
      try {
        const tab = m.keep === false;
        (tab ? sessionStorage : localStorage).setItem(KEY, JSON.stringify(m));
        (tab ? localStorage : sessionStorage).removeItem(KEY);
      } catch (e) {}
    },
    // 憑證失效時只清掉「那一組」；如果其他分頁已經重新登入，就保留新的
    drop(token) { const m = session.get(); if (m && m.token === token) session.clear(); },
    logout() { const m = session.get(); session.clear(); if (m) post({ action: 'logout', token: m.token }).catch(() => {}); }
  };

  // 注音輸入法常打出全形英數字，送出前先轉半形
  const code = v => String(v || '').normalize('NFKC').replace(/\s+/g, '').toUpperCase();
  const pin = v => String(v || '').normalize('NFKC').trim();
  // 館藏貼紙的 QR code 是網址（…/#book=A0123），掃描後只取出登錄號
  const bookId = v => { const m = String(v || '').match(/[#&?]book=([^&\s]+)/i); if (!m) return v; try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } };
  window.ClabBorrow = { API, bookId, post, status, session, code, pin };
})();
