const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => n.toLocaleString('he-IL') + ' ₪';
const STATUS = { new: 'התקבלה', preparing: 'בהכנה', ready: 'מוכנה', delivered: 'נמסרה', cancelled: 'בוטלה' };
const MODE = { fresh: 'טרי', frozen: 'קפוא' };
const fmtDay = d => new Date(d + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
const PAYST = { unpaid: 'ממתין לתשלום', claimed: 'ממתין לאישור', paid: 'שולם', cash: 'מזומן' };
const PAY = { bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן' };

async function api(path, opts = {}) {
  const t = localStorage.getItem('token');
  const r = await fetch('/api' + path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', ...(t && { Authorization: 'Bearer ' + t }) }, body: opts.body && JSON.stringify(opts.body) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || 'שגיאה'), { data: d, status: r.status }); return d;
}
function toast(m) { const e = document.createElement('div'); e.className = 'toast'; e.textContent = m; document.body.append(e); setTimeout(() => e.remove(), 2800); }
document.addEventListener('click', e => { if (e.target.matches('[data-close]')) e.target.closest('dialog').close(); });

let settings = {}, minDate = '', maxDate = '', products = [], payInfo = {}, cart = JSON.parse(localStorage.getItem('cart') || '[]'), user = null, authMode = 'login';

async function init() {
  const m = await api('/menu'); products = m.products; settings = m.settings || {}; payInfo = m.pay; minDate = m.minDate; maxDate = m.maxDate;
  $('#regInvite').hidden = !payInfo.inviteRequired;
  initGoogle();
  initFacebook();
  initApple();
  renderMenu(); renderCart();
  for (const [k, sel] of [['menuBg', '.menu-band'], ['howBg', '.how-band'], ['footBg', 'footer']]) if (settings[k]) { const el = document.querySelector(sel); el.classList.add('has-bg'); el.style.setProperty('--bg-img', `url(${settings[k]})`); }
  if (settings.heroImage) { const sc = document.querySelector('.scene'); sc.classList.add('photo'); sc.innerHTML = `<img src="${esc(settings.heroImage)}" alt="" fetchpriority="high"><div class="stamp"><div>72<small>שעות מראש</small></div></div>`; }
  if (localStorage.getItem('token')) { try { user = (await api('/me')).user; } catch { localStorage.removeItem('token'); } }
  renderAuth();
}
function tray(n) {
  const cols = Math.min(n, 4), rows = Math.ceil(n / cols), w = (cols - 1) * 74 + (rows > 1 ? 20 : 0) + 68, h = (rows - 1) * 40 + 60, dx = (330 - w) / 2 - 12, dy = (150 - h) / 2 - 16, balls = Array.from({ length: n }, (_, i) => `<ellipse cx="${46 + (i % cols) * 74 + (Math.floor(i / cols) % 2) * 20}" cy="${46 + Math.floor(i / cols) * 40}" rx="34" ry="30" fill="url(#t${n})"/>`).join('');
  return `<svg viewBox="0 0 330 150" aria-hidden="true"><defs><radialGradient id="t${n}" cx=".35" cy=".3" r=".85"><stop offset="0" stop-color="#FFFDF4"/><stop offset=".65" stop-color="#F1E6C8"/><stop offset="1" stop-color="#D2BF92"/></radialGradient></defs><g transform="translate(${dx} ${dy})">${balls}</g></svg>`;
}
function renderMenu() {
  $('#list').innerHTML = products.map((p, i) => `
    <article class="item">
      <div class="tray ${p.image ? 'has-img' : ''}">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">` : tray([3, 5, 2, 4, 6, 3][i % 6])}<span class="grams">${p.grams} גרם לכדור</span></div>
      <div class="body">
        <h3>${esc(p.name)}</h3><p>${esc(p.desc)}</p>
        <div class="modes" role="radiogroup" aria-label="טרי או קפוא">${(p.modes || ['fresh']).map((m, k) => `<label><input type="radio" name="mode-${p.id}" value="${m}" ${k ? '' : 'checked'}><span>${MODE[m]}</span></label>`).join('')}</div>
        <div class="buy">
          <select data-sel="${p.id}" aria-label="גודל מארז">${p.variants.map((v, j) => `<option value="${j}">${esc(v.label)} · ${money(v.price)}</option>`).join('')}</select>
          <button class="btn solid" data-add="${p.id}">הוספה לסל</button>
        </div>
      </div>
    </article>`).join('');
}
$('#list').addEventListener('click', e => {
  const id = e.target.dataset.add; if (!id) return;
  const variant = +$(`[data-sel="${id}"]`).value, mode = document.querySelector(`[name="mode-${id}"]:checked`).value, ex = cart.find(c => c.productId === id && c.variant === variant && c.mode === mode);
  ex ? ex.qty++ : cart.push({ productId: id, variant, mode, qty: 1 }); saveCart(); toast('נוסף לסל');
});
const lineOf = c => { const p = products.find(x => x.id === c.productId), v = p?.variants[c.variant]; return p && v && (p.modes || ['fresh']).includes(c.mode) ? { ...c, name: p.name, label: v.label, price: v.price } : null; };
const lines = () => cart.map(lineOf).filter(Boolean);
const sum = () => lines().reduce((s, l) => s + l.price * l.qty, 0);
function saveCart() { cart = cart.filter(lineOf); localStorage.setItem('cart', JSON.stringify(cart)); renderCart(); }
function renderCart() {
  const ls = lines(); $('#cartCount').textContent = ls.reduce((s, l) => s + l.qty, 0);
  $('#cartLines').innerHTML = ls.length ? ls.map((l, i) => `<div class="line"><div><b>${esc(l.name)}</b><br><small>${MODE[l.mode]} · ${esc(l.label)} · ${money(l.price)}</small></div>
    <div class="qty"><button data-q="${i}" data-d="-1" aria-label="פחות">−</button>${l.qty}<button data-q="${i}" data-d="1" aria-label="יותר">+</button></div></div>`).join('') : '<p class="note">הסל ריק. בחרו בצק מהתפריט.</p>';
  $('#cartTotal').textContent = money(sum()); $('#checkoutBtn').disabled = !ls.length;
}
$('#cartLines').addEventListener('click', e => { const i = e.target.dataset.q; if (i == null) return; cart[i].qty += +e.target.dataset.d; if (cart[i].qty < 1) cart.splice(i, 1); saveCart(); });
$('#cartBtn').onclick = () => $('#drawer').classList.add('open');
$('#closeCart').onclick = () => $('#drawer').classList.remove('open');

function shipping() { return document.querySelector('[name=delivery]:checked').value === 'delivery' && sum() < 200 ? 25 : 0; }
function updTotal() {
  const del = document.querySelector('[name=delivery]:checked').value === 'delivery'; $('#addrBox').hidden = !del;
  const pm = document.querySelector('[name=payment]:checked').value;
  $('#demoNote').textContent = pm === 'cash' ? '' : 'אחרי שליחת ההזמנה תקבל פרטים לתשלום ב' + PAY[pm] + '.';
  $('#oTotal').textContent = money(sum() + shipping()) + (shipping() ? ' (כולל משלוח)' : '');
}
$('#checkoutBtn').onclick = () => { $('#oDate').min = minDate; $('#oDate').max = maxDate; if ($('#oDate').value < minDate) $('#oDate').value = ''; $('#drawer').classList.remove('open'); if (!user) { setAuth('login'); $('#aErr').textContent = 'כדי להזמין צריך להתחבר או להירשם'; return $('#authDlg').showModal(); } if (user) { $('#oName').value ||= user.name; $('#oPhone').value ||= user.phone; } updTotal(); $('#checkout').showModal(); };
$('#orderForm').addEventListener('change', updTotal);
$('#orderForm').onsubmit = async e => {
  e.preventDefault(); $('#oErr').textContent = ''; $('#oSubmit').disabled = true;
  try {
    const r = await api('/orders', { method: 'POST', body: { items: cart, deliveryDate: $('#oDate').value, name: $('#oName').value, phone: $('#oPhone').value, address: $('#oAddr').value, notes: $('#oNotes').value,
      delivery: document.querySelector('[name=delivery]:checked').value, payment: document.querySelector('[name=payment]:checked').value } });
    cart = []; saveCart(); $('#checkout').close();
    showDone(r.order);
  } catch (err) { $('#oErr').textContent = err.message; } finally { $('#oSubmit').disabled = false; }
};
function showDone(o) {
  const when = `<br>אספקה: <b>${fmtDay(o.deliveryDate)}</b> · ${money(o.total)}`;
  const link = o.payment === 'bit' ? payInfo.bitLink : payInfo.payboxLink;
  const how = o.payment === 'bit'
    ? `שלם ${money(o.total)} בביט${payInfo.bitPhone ? ` למספר <b>${esc(payInfo.bitPhone)}</b>` : ''}${link ? ', בכפתור למטה' : ''}.`
    : `שלם ${money(o.total)} בפייבוקס${link ? ', בכפתור למטה' : ''}.`;
  $('#doneTitle').textContent = `הזמנה ${o.id}: נשאר לשלם`;
  $('#doneText').innerHTML = `<b>ההזמנה עדיין לא נשלחה.</b> היא תישלח למנהל רק אחרי שתשלם ותלחץ "שילמתי".<br>${how}<br>בהערת התשלום כתוב <b>${o.id}</b>.${when}`;
  const amount = String(o.total);
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
  const say = m => { const e = $('#copyMsg'); if (e) e.textContent = m; };
  const go = link ? `<a class="btn solid paybig" id="payGo" href="${esc(link)}" target="_blank" rel="noopener">לתשלום ב${PAY[o.payment]} · ${money(o.total)}</a><p class="note" style="margin:-4px 0 10px">הסכום יועתק אוטומטית. בביט, הדבק אותו בשדה הסכום.</p>` : '';
  const phoneBtn = o.payment === 'bit' && payInfo.bitPhone ? `<button class="btn small" id="cpPhone">העתק מספר</button>` : '';
  $('#doneActions').innerHTML = go + `<div class="imgrow" style="margin-bottom:6px"><button class="btn small" id="cpAmt">העתק סכום (${amount})</button>${phoneBtn}</div><p class="note" id="copyMsg" role="status"></p><button class="btn" style="width:100%" id="claimBtn">שילמתי</button>`;
  $('#cpAmt').onclick = async () => say(await copy(amount) ? `הסכום ${amount} הועתק` : 'לא הצלחתי להעתיק, הקלד ידנית: ' + amount);
  if ($('#cpPhone')) $('#cpPhone').onclick = async () => say(await copy(payInfo.bitPhone.replace(/\D/g, '')) ? 'המספר הועתק' : 'לא הצלחתי להעתיק');
  if ($('#payGo')) $('#payGo').addEventListener('click', () => { copy(amount); say(`הסכום ${amount} הועתק. הדבק אותו באפליקציה`); });
  $('#claimBtn').onclick = async e => {
    e.target.disabled = true;
    try { await api(`/orders/${o.id}/claim`, { method: 'POST' }); $('#doneTitle').textContent = `הזמנה ${o.id} נשלחה למנהל`; $('#doneText').innerHTML = `קיבלנו את הדיווח. המנהל יבדוק שהתשלום הגיע, ואז ההזמנה תאושר.${when}<br>את הסטטוס אפשר לראות ב"ההזמנות שלי".`; $('#doneActions').innerHTML = ''; }
    catch (er) { e.target.disabled = false; alert(er.message); }
  };
  $('#doneDlg').showModal();
}
function renderAuth() {
  $('#authArea').innerHTML = user ? `<button class="link" id="myBtn">${esc(user.name)}</button>${user.role === 'admin' ? '<a class="link" href="admin.html">ניהול</a>' : ''}<button class="link" id="outBtn">יציאה</button>`
    : '<button class="btn" id="inBtn">כניסה</button>';
  if (user) { $('#myBtn').onclick = openOrders; $('#outBtn').onclick = () => { localStorage.removeItem('token'); user = null; renderAuth(); }; }
  else $('#inBtn').onclick = () => { setAuth('login'); $('#authDlg').showModal(); };
}
function setAuth(m) {
  authMode = m; $('#regFields').hidden = m === 'login'; $('#regInvite').hidden = m === 'login' || !payInfo.inviteRequired; $('#authTitle').textContent = m === 'login' ? 'התחברות' : 'הרשמה';
  $('#aSubmit').textContent = m === 'login' ? 'כניסה' : 'יצירת חשבון'; $('#authSwitch').textContent = m === 'login' ? 'אין לך חשבון? הרשמה' : 'כבר רשום? כניסה'; $('#aErr').textContent = '';
}
function initGoogle() {
  if (!payInfo.googleClientId) return;
  if (!window.google || !google.accounts) return setTimeout(initGoogle, 400);
  $('#gWrap').hidden = false;
  google.accounts.id.initialize({ client_id: payInfo.googleClientId, callback: async resp => {
    try {
      const r = await api('/google', { method: 'POST', body: { credential: resp.credential, invite: $('#aInvite').value } });
      localStorage.setItem('token', r.token); user = r.user; $('#authDlg').close(); renderAuth(); toast('שלום ' + user.name);
    } catch (err) { $('#aErr').textContent = err.message; if (err.message.includes('קוד הזמנה')) $('#regInvite').hidden = false; }
  } });
  google.accounts.id.renderButton($('#gBtn'), { theme: 'outline', size: 'large', text: 'continue_with', locale: 'he', width: 280 });
}
// כניסה חברתית: שליחת הטוקן לשרת, ואותו טיפול בשגיאות כמו בגוגל
async function socialLogin(path, body) {
  try {
    const r = await api(path, { method: 'POST', body: { ...body, invite: $('#aInvite').value } });
    localStorage.setItem('token', r.token); user = r.user; $('#authDlg').close(); renderAuth(); toast('שלום ' + user.name);
  } catch (err) { $('#aErr').textContent = err.message; if (err.message.includes('קוד הזמנה') || err.data?.needInvite) $('#regInvite').hidden = false; }
}
function initFacebook() {
  if (!payInfo.facebookAppId) return;
  $('#gWrap').hidden = false; $('#fBtn').hidden = false;
  const boot = () => {
    if (!window.FB) return setTimeout(boot, 400);
    FB.init({ appId: payInfo.facebookAppId, cookie: false, xfbml: false, version: 'v21.0' });
    $('#fBtn').onclick = () => FB.login(resp => {
      if (resp.authResponse) socialLogin('/facebook', { accessToken: resp.authResponse.accessToken });
      else $('#aErr').textContent = 'ההתחברות עם פייסבוק בוטלה';
    }, { scope: 'email,public_profile' });
  };
  boot();
}
function initApple() {
  if (!payInfo.appleClientId) return;
  $('#gWrap').hidden = false; $('#aBtn').hidden = false;
  const boot = () => {
    if (!window.AppleID) return setTimeout(boot, 400);
    AppleID.auth.init({ clientId: payInfo.appleClientId, scope: 'name email', redirectURI: location.origin, usePopup: true });
    $('#aBtn').onclick = async () => {
      try {
        const r = await AppleID.auth.signIn();
        const n = r.user?.name; // Apple שולחת את השם רק בהתחברות הראשונה
        await socialLogin('/apple', { credential: r.authorization.id_token, name: n ? [n.firstName, n.lastName].filter(Boolean).join(' ') : '' });
      } catch (err) { if (err?.error !== 'popup_closed_by_user') $('#aErr').textContent = 'ההתחברות עם Apple נכשלה'; }
    };
  };
  boot();
}
$('#authSwitch').onclick = () => setAuth(authMode === 'login' ? 'register' : 'login');
$('#authForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const r = await api(authMode === 'login' ? '/login' : '/register', { method: 'POST', body: { invite: $('#aInvite').value, email: $('#aEmail').value, password: $('#aPass').value, name: $('#aName').value, phone: $('#aPhone').value } });
    localStorage.setItem('token', r.token); user = r.user; $('#authDlg').close(); renderAuth(); toast('שלום ' + user.name);
  } catch (err) { $('#aErr').textContent = err.message; }
};
const CUSTOMER_STATE = o => o.status === 'cancelled' ? 'בוטלה' : o.payStatus === 'unpaid' ? 'נשאר לשלם' : o.payStatus === 'claimed' ? 'התשלום בבדיקה' : STATUS[o.status] === 'התקבלה' ? 'אושרה' : STATUS[o.status];
async function openOrders() {
  const { orders } = await api('/orders'); window._mine = orders;
  $('#myOrders').innerHTML = orders.length ? orders.map(o => `<div class="line"><div><b>${o.id}</b> · אספקה ${fmtDay(o.deliveryDate)}<br><small>${o.items.map(i => `${esc(i.name)} (${MODE[i.mode]}) ×${i.qty}`).join(', ')}</small></div>
    <div style="text-align:end">${money(o.total)}<br><span class="badge s-${o.payStatus === 'unpaid' ? 'new' : o.status}">${CUSTOMER_STATE(o)}</span>${o.payStatus === 'unpaid' && o.status === 'draft' ? `<br><button class="btn small solid" data-pay="${o.id}" style="margin-top:6px">להמשך תשלום</button>` : ''}</div></div>`).join('') : '<p class="note">עוד לא הזמנת.</p>';
  $('#ordersDlg').showModal();
}
$('#myOrders').addEventListener('click', e => { const id = e.target.dataset.pay; if (!id) return; $('#ordersDlg').close(); showDone(window._mine.find(o => o.id === id)); });
init();
