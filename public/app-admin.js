const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => n.toLocaleString('he-IL') + ' ₪';
const STATUS = { new: 'התקבלה', preparing: 'בהכנה', ready: 'מוכנה', delivered: 'נמסרה', cancelled: 'בוטלה' };
const MODE = { fresh: 'טרי', frozen: 'קפוא' };
const fmtDay = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric' }) : '-';
const PAYST = { unpaid: 'ממתין לתשלום', claimed: 'הלקוח אומר ששילם: לבדוק באפליקציה', paid: 'שולם ✓', cash: 'מזומן' };
const fmt = t => new Date(t).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
const PAY = { bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן' };
async function api(path, opts = {}) {
  const t = localStorage.getItem('token');
  const r = await fetch('/api' + path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', ...(t && { Authorization: 'Bearer ' + t }) }, body: opts.body && JSON.stringify(opts.body) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error || 'שגיאה'), { status: r.status }); return d;
}
document.addEventListener('click', e => { if (e.target.matches('[data-close]')) e.target.closest('dialog').close(); });
let tab = 'orders', editing = null;

async function boot() {
  try { const { user } = await api('/me'); if (user.role !== 'admin') throw 0; $('#who').textContent = user.name; $('#gate').hidden = true; $('#panel').hidden = false; show(); }
  catch { $('#gate').hidden = false; $('#panel').hidden = true; }
}
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  try { const r = await api('/login', { method: 'POST', body: { email: $('#e').value, password: $('#p').value } }); localStorage.setItem('token', r.token); boot(); }
  catch (er) { $('#err').textContent = er.message; }
};
document.querySelector('.tabs').onclick = e => { const t = e.target.dataset.tab; if (!t) return; tab = t; document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t)); show(); };
const show = () => ({ orders, products, users, stats }[tab])();

async function orders() {
  const { orders: os } = await api('/orders');
  const open = os.filter(o => !['delivered', 'cancelled'].includes(o.status)), unpaid = os.filter(o => ['unpaid', 'claimed'].includes(o.payStatus) && o.status !== 'cancelled');
  $('#view').innerHTML = `<p style="margin-bottom:12px"><button class="btn small" data-csv="1">ייצוא כל ההזמנות (Excel / CSV)</button></p><div class="stats"><div>${open.length}<small>הזמנות פתוחות</small></div><div>${unpaid.length}<small>ממתינות לתשלום/אישור</small></div>
    <div>${money(os.filter(o => o.payStatus === 'paid').reduce((s, o) => s + o.total, 0))}<small>שולם עד היום</small></div></div>
    <div class="tbl"><table><tr><th>הזמנה</th><th>לקוח</th><th>פריטים</th><th>סכום</th><th>תשלום</th><th>סטטוס</th></tr>${os.map(o => `<tr data-oid="${o.id}"${o.id === new URLSearchParams(location.search).get('order') ? ' class="hl"' : ''}>
      <td><b>${o.id}</b><br><small>הוזמן ${fmt(o.created)}</small><br><b>אספקה ${fmtDay(o.deliveryDate)}</b></td>
      <td>${esc(o.name)}<br><small><a href="tel:${esc(o.phone)}">${esc(o.phone)}</a><br>${o.delivery ? 'משלוח: ' + esc(o.address) : 'איסוף'}</small>${o.notes ? `<br><small>הערה: ${esc(o.notes)}</small>` : ''}</td>
      <td>${o.items.map(i => `${esc(i.name)} ${MODE[i.mode] || ''} (${esc(i.variant)}) ×${i.qty}`).join('<br>')}</td>
      <td>${money(o.total)}</td>
      <td>${PAY[o.payment]}<br><b>${PAYST[o.payStatus]}</b>${o.claimedAt ? `<br><small>דווח ${fmt(o.claimedAt)}</small>` : ''}${o.paidAt ? `<br><small>אושר ${fmt(o.paidAt)}</small>` : ''}<br>
        ${o.payment === 'cash' ? '' : o.payStatus === 'paid' ? `<button class="btn small" data-ps="${o.id}" data-v="unpaid">ביטול אישור</button>` : `<button class="btn small solid" data-ps="${o.id}" data-v="paid">אשר תשלום והזמנה</button>`}</td>
      <td><select data-st="${o.id}" aria-label="סטטוס">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        ${o.status === 'cancelled' ? `<br><button class="btn small" data-restore="${o.id}">שחזור ההזמנה</button>` : `<br><button class="btn small danger" data-cancel="${o.id}" data-paid="${o.payStatus === 'paid'}">ביטול הזמנה</button>`}</td></tr>`).join('') || '<tr><td colspan=6>אין הזמנות עדיין.</td></tr>'}</table></div>`;
  focusOrder();
}
function focusOrder() { const r = document.querySelector('tr.hl'); if (r) r.scrollIntoView({ block: 'center' }); }
async function pickImage(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return (await api('/admin/upload', { method: 'POST', body: { data: c.toDataURL('image/jpeg', 0.82) } })).url;
}
async function products() {
  const { products: ps } = await api('/admin/products'); window._ps = ps; const hero = (await api('/menu')).settings?.heroImage || '';
  const st = (await api('/menu')).settings || {};
  const SLOTS = [['heroImage', 'תמונת פתיחה', 'ליד הכותרת הראשית'], ['menuBg', 'רקע התפריט', 'מאחורי כרטיסי המוצרים'], ['howBg', 'רקע "איך מזמינים"', 'הפס הכהה'], ['footBg', 'רקע תחתית', 'בתחתית הדף']];
  const slots = SLOTS.map(([k, t, d]) => `<div class="slot"><div><b>${t}</b><br><small>${d}</small></div>${st[k] ? `<img src="${esc(st[k])}" alt="">` : '<div class="none">אין</div>'}<div class="acts"><input type="file" accept="image/*" data-slot="${k}" aria-label="${t}">${st[k] ? `<button class="btn small danger" data-clr="${k}">הסרה</button>` : ''}</div></div>`).join('');
  $('#view').innerHTML = `<h3 style="margin-bottom:6px">קישורי תשלום</h3><form id="payForm" style="max-width:560px;margin-bottom:26px"><label for="sBit">קישור תשלום של ביט</label><input id="sBit" type="url" placeholder="https://www.bitpay.co.il/..." value="${esc(st.bitLink || '')}"><label for="sPbx">קישור תשלום של פייבוקס</label><input id="sPbx" type="url" placeholder="https://..." value="${esc(st.payboxLink || '')}"><p class="note">הלקוח ילחץ על הקישור אחרי ההזמנה ויעבור ישר לאפליקציה לתשלום.</p><button class="btn solid" style="margin-top:10px">שמירה</button> <span id="paySaved"></span></form>
    <h3 style="margin-bottom:6px">תמונות האתר</h3><div style="margin-bottom:26px">${slots}</div>
    <h3 style="margin-bottom:10px">מוצרים</h3>
    <button class="btn solid" data-edit="">+ מוצר חדש</button><div class="tbl" style="margin-top:14px"><table><tr><th>שם</th><th>גדלים</th><th>מצב</th><th></th></tr>${ps.map(p => `<tr>
    <td>${p.image ? `<img class="thumb" src="${esc(p.image)}" alt="">` : ''}<b>${esc(p.name)}</b><br><small>${p.grams} גרם · ${(p.modes || ['fresh']).map(m => MODE[m]).join(' + ')}</small></td><td>${p.variants.map(v => `${esc(v.label)} ${money(v.price)}`).join('<br>')}</td>
    <td>${p.active ? 'מוצג' : 'מוסתר'}</td><td><label class="btn small" style="margin:0">${p.image ? 'החלפת תמונה' : 'העלאת תמונה'}<input type="file" accept="image/*" data-pimg="${p.id}" hidden></label> <button class="btn small" data-edit="${p.id}">עריכה</button> <button class="btn small danger" data-del="${p.id}">מחיקה</button></td></tr>`).join('')}</table></div>`;
}
async function users() {
  const { users: us } = await api('/admin/users');
  $('#view').innerHTML = `<div class="tbl"><table><tr><th>שם</th><th>קשר</th><th>הזמנות</th><th>תפקיד</th><th></th></tr>${us.map(u => `<tr>
    <td>${esc(u.name)}<br><small>נרשם ${new Date(u.created).toLocaleDateString('he-IL')}</small></td><td>${esc(u.email)}<br><small>${esc(u.phone)}</small></td><td>${u.orders}</td>
    <td>${u.role === 'admin' ? 'מנהל' : 'לקוח'}</td><td><button class="btn small" data-role="${u.id}" data-v="${u.role === 'admin' ? 'customer' : 'admin'}">${u.role === 'admin' ? 'הסר ניהול' : 'הפוך למנהל'}</button>
    <button class="btn small ${u.disabled ? '' : 'danger'}" data-block="${u.id}" data-v="${!u.disabled}">${u.disabled ? 'שחרור' : 'חסימה'}</button>
    <button class="btn small danger" data-udel="${u.id}" data-name="${esc(u.name)}">מחיקה</button></td></tr>`).join('')}</table></div>`;
}
$('#view').addEventListener('click', async e => {
  const d = e.target.dataset; try {
    if (d.ps) await api('/orders/' + d.ps, { method: 'PATCH', body: { payStatus: d.v } });
    else if (d.role) await api('/admin/users/' + d.role, { method: 'PATCH', body: { role: d.v } });
    else if (d.block) await api('/admin/users/' + d.block, { method: 'PATCH', body: { disabled: d.v === 'true' } });
    else if (d.udel) { if (confirm(`למחוק את ${d.name}? ההזמנות שלו יישמרו בדוחות, והחשבון לא יוכל להתחבר.`)) await api('/admin/users/' + d.udel, { method: 'DELETE' }); else return; }
    else if (d.del) { if (confirm('למחוק את המוצר?')) await api('/admin/products/' + d.del, { method: 'DELETE' }); else return; }
    else if (d.cancel) {
      const msg = d.paid === 'true' ? 'ההזמנה כבר שולמה. הביטול לא מחזיר כסף אוטומטית, צריך להחזיר ללקוח ידנית. לבטל את ההזמנה?' : 'לבטל את ההזמנה? היא תיספר כבוטלה בדוחות.';
      if (!confirm(msg)) return; await api('/orders/' + d.cancel, { method: 'PATCH', body: { status: 'cancelled' } });
    }
    else if (d.restore) { if (!confirm('לשחזר את ההזמנה לסטטוס "התקבלה"?')) return; await api('/orders/' + d.restore, { method: 'PATCH', body: { status: 'new' } }); }
    else if (d.edit !== undefined) return openProduct(d.edit);
    else if (d.csv) { const r = await fetch('/api/admin/orders.csv', { headers: { Authorization: 'Bearer ' + localStorage.getItem('token') } }); if (!r.ok) throw new Error('הייצוא נכשל'); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'orders.csv'; a.click(); return; }
    else return; show();
  } catch (er) { alert(er.message); }
});
$('#view').addEventListener('change', async e => { if (e.target.dataset.st) { try { await api('/orders/' + e.target.dataset.st, { method: 'PATCH', body: { status: e.target.value } }); show(); } catch (er) { alert(er.message); } } });

const vRow = (v = { label: '', price: '', cost: '' }) => `<div class="vrow"><input placeholder="למשל: מגש 6" value="${esc(v.label)}" aria-label="שם גודל"><input type="number" min="0" placeholder="מחיר" value="${esc(v.price)}" aria-label="מחיר"><input type="number" min="0" placeholder="עלות" value="${esc(v.cost ?? '')}" aria-label="עלות"><button type="button" class="btn small danger" data-rm aria-label="הסרה">×</button></div>`;
function openProduct(id) {
  const p = window._ps.find(x => x.id === id) || { name: '', desc: '', grams: 250, active: true, variants: [{ label: '', price: '' }] }; editing = id || null;
  $('#pTitle').textContent = id ? 'עריכת מוצר' : 'מוצר חדש'; $('#pName').value = p.name; $('#pDesc').value = p.desc; $('#pGrams').value = p.grams; $('#pActive').checked = p.active; $('#pImage').value = p.image || ''; $('#pPrev').src = p.image || ''; $('#pPrev').hidden = !p.image; $('#pFile').value = ''; document.querySelectorAll('[name=pmode]').forEach(c => c.checked = (p.modes || ['fresh', 'frozen']).includes(c.value));
  $('#vRows').innerHTML = p.variants.map(vRow).join(''); $('#pErr').textContent = ''; $('#pDlg').showModal();
}
$('#addV').onclick = () => $('#vRows').insertAdjacentHTML('beforeend', vRow());
$('#vRows').onclick = e => e.target.dataset.rm !== undefined && e.target.closest('.vrow').remove();
$('#pForm').onsubmit = async e => {
  e.preventDefault();
  const variants = [...document.querySelectorAll('.vrow')].map(r => ({ label: r.children[0].value, price: r.children[1].value, cost: r.children[2].value }));
  try { await api(editing ? '/admin/products/' + editing : '/admin/products', { method: editing ? 'PUT' : 'POST', body: { name: $('#pName').value, desc: $('#pDesc').value, grams: $('#pGrams').value, active: $('#pActive').checked, image: $('#pImage').value, variants, modes: [...document.querySelectorAll('[name=pmode]:checked')].map(c => c.value) } });
    $('#pDlg').close(); show(); } catch (er) { $('#pErr').textContent = er.message; }
};
$('#pFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const u = await pickImage(f); $('#pImage').value = u; $('#pPrev').src = u; $('#pPrev').hidden = false; } catch (er) { $('#pErr').textContent = er.message; } };
$('#pClearImg').onclick = () => { $('#pImage').value = ''; $('#pPrev').hidden = true; $('#pFile').value = ''; };
$('#view').addEventListener('submit', async e => {
  if (e.target.id !== 'payForm') return; e.preventDefault();
  try { await api('/admin/settings', { method: 'PUT', body: { bitLink: $('#sBit').value, payboxLink: $('#sPbx').value } }); $('#paySaved').textContent = 'נשמר ✓'; } catch (er) { alert(er.message); }
});
$('#view').addEventListener('change', async e => {
  const f = e.target.files?.[0]; if (!f) return; const d = e.target.dataset;
  try {
    if (d.slot) { await api('/admin/settings', { method: 'PUT', body: { [d.slot]: await pickImage(f) } }); show(); }
    else if (d.pimg) { const p = window._ps.find(x => x.id === d.pimg); await api('/admin/products/' + p.id, { method: 'PUT', body: { ...p, image: await pickImage(f) } }); show(); }
  } catch (er) { alert(er.message); }
});
$('#view').addEventListener('click', async e => { const k = e.target.dataset.clr; if (k) { await api('/admin/settings', { method: 'PUT', body: { [k]: '' } }); show(); } });
async function stats() {
  const { totals: t, days, months, customers } = await api('/admin/stats');
  const unk = t.unknownCostItems ? `<br><small>${t.unknownCostItems} פריטים ללא עלות מוגדרת (הזמנות ישנות או מחיר עלות חסר)</small>` : '';
  const row = (cols) => `<tr>${cols.map(c => `<td>${c}</td>`).join('')}</tr>`;
  $('#view').innerHTML = `
    <div class="stats">
      <div>${money(t.today)}<small>הכנסות היום</small></div>
      <div>${money(t.month)}<small>הכנסות החודש</small></div>
      <div>${money(t.revenue)}<small>הכנסות כוללות</small></div>
      <div>${money(t.cost)}<small>עלויות מוזהות${unk}</small></div>
      <div>${money(t.profit)}<small>רווח (הכנסות פחות עלויות)</small></div>
      <div>${t.orders}<small>הזמנות ששולמו</small></div>
      <div>${t.pendingClaims}<small>ממתינות לאישור תשלום (לא נספרו)</small></div>
    </div>
    <h3 style="margin:18px 0 8px">לפי חודש</h3>
    <div class="tbl"><table><tr><th>חודש</th><th>הזמנות</th><th>הכנסות</th><th>עלויות</th><th>רווח</th></tr>
      ${months.map(m => row([m.month, m.orders, money(m.revenue), money(m.cost), money(m.revenue - m.cost)])).join('') || '<tr><td colspan=5>אין נתונים עדיין.</td></tr>'}</table></div>
    <h3 style="margin:18px 0 8px">לפי יום</h3>
    <div class="tbl"><table><tr><th>יום</th><th>הזמנות</th><th>הכנסות</th><th>עלויות</th><th>רווח</th></tr>
      ${days.map(d => row([fmtDay(d.date), d.orders, money(d.revenue), money(d.cost), money(d.revenue - d.cost)])).join('') || '<tr><td colspan=5>אין נתונים עדיין.</td></tr>'}</table></div>
    <h3 style="margin:18px 0 8px">לפי לקוח</h3>
    <div class="tbl"><table><tr><th>לקוח</th><th>טלפון</th><th>הזמנות</th><th>סך הכנסות</th></tr>
      ${customers.map(c => row([esc(c.name), esc(c.phone), c.orders, money(c.revenue)])).join('') || '<tr><td colspan=4>אין נתונים עדיין.</td></tr>'}</table></div>`;
}
boot();
