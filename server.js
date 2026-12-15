// שרת ללא תלויות חיצוניות: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

// טעינת .env פשוטה
try { fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n').forEach(l => {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
}); } catch {}

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'db.json');
const PUB = path.join(__dirname, 'public');
const uid = () => crypto.randomBytes(5).toString('hex');

const seedProducts = [
  { id: 'classic',  name: 'בצק קלאסי', desc: 'התפחה של 24 שעות. אלסטי, קל לפתיחה, יוצא פריך מבחוץ ורך מבפנים.', grams: 250, active: true,
    variants: [{ label: 'כדור בודד', price: 9 }, { label: 'מגש 6 כדורים', price: 48 }, { label: 'קרטון 24', price: 168 }] },
  { id: 'sourdough', name: 'בצק מחמצת', desc: 'מחמצת חיה בת שלוש שנים. טעם עמוק, קרום מבעבע, מתאים לתנור ביתי חם.', grams: 270, active: true,
    variants: [{ label: 'כדור בודד', price: 13 }, { label: 'מגש 6 כדורים', price: 72 }, { label: 'קרטון 24', price: 252 }] },
  { id: 'pan', name: 'בצק עבה למגש', desc: 'בצק הידרציה גבוהה ליצירת פיצה מגש בסגנון דטרויט ורומאית.', grams: 400, active: true,
    variants: [{ label: 'יחידה', price: 15 }, { label: 'מגש 4', price: 54 }, { label: 'קרטון 12', price: 150 }] },
  { id: 'wholewheat', name: 'בצק מלא', desc: 'קמח מלא וקמח כוסמין. ארומטי, מזין, לאנשים שאוהבים טעם של חיטה.', grams: 250, active: true,
    variants: [{ label: 'כדור בודד', price: 11 }, { label: 'מגש 6 כדורים', price: 60 }] },
  { id: 'gf', name: 'בצק ללא גלוטן', desc: 'מיוצר בנפרד, בלי קמח חיטה. מתקבל בצק שאפשר למתוח ביד.', grams: 220, active: true,
    variants: [{ label: 'כדור בודד', price: 18 }, { label: 'מגש 4 כדורים', price: 64 }] },
  { id: 'frozen', name: 'בצק קפוא לאחסון', desc: 'נשמר חודשיים במקפיא. מפשירים ביום לפני האפייה. מושלם לעסקים קטנים.', grams: 250, active: true,
    variants: [{ label: 'שק 10 כדורים', price: 70 }, { label: 'שק 40 כדורים', price: 240 }] },
];

// אחסון: אם מוגדר DATABASE_URL (Postgres, למשל Neon) הנתונים נשמרים שם. אחרת בקובץ מקומי.
const pool = process.env.DATABASE_URL ? new (require('pg').Pool)({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 }) : null;

async function loadDb() {
  if (pool) {
    await pool.query('create table if not exists kv (k text primary key, v jsonb not null)');
    await pool.query('create table if not exists img (id text primary key, mime text not null, data bytea not null)');
    const r = await pool.query("select v from kv where k = 'db'");
    if (r.rows[0]) return r.rows[0].v;
  } else {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  }
  const db = { users: [], orders: [], products: seedProducts, sessions: {} };
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('hex');
  db.users.push({ id: uid(), name: 'מנהל', email: (process.env.ADMIN_EMAIL || 'admin@local').toLowerCase(), phone: '',
    role: 'admin', pass: hash(pw), created: Date.now(), disabled: false });
  console.log(`\n  משתמש מנהל נוצר:\n  אימייל: ${db.users[0].email}\n  סיסמה:  ${process.env.ADMIN_PASSWORD ? '(כפי שהוגדרה ב-ADMIN_PASSWORD)' : pw}\n`);
  await persist(db);
  return db;
}
// תמונות: ב-Postgres אם מוגדר, אחרת בקבצים. הדיסק בענן החינמי נמחק, לכן לא שומרים שם.
const IMG_DIR = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'img'), EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
async function saveImage(buf, mime) {
  const id = crypto.randomBytes(8).toString('hex');
  if (pool) await pool.query('insert into img (id, mime, data) values ($1, $2, $3)', [id, mime, buf]);
  else { fs.mkdirSync(IMG_DIR, { recursive: true }); fs.writeFileSync(path.join(IMG_DIR, `${id}.${EXT[mime]}`), buf); }
  return id;
}
async function loadImage(id) {
  if (!/^[a-f0-9]{16}$/.test(id)) return null;
  if (pool) { const r = await pool.query('select mime, data from img where id = $1', [id]); return r.rows[0] ? { mime: r.rows[0].mime, data: r.rows[0].data } : null; }
  for (const [mime, ext] of Object.entries(EXT)) { const f = path.join(IMG_DIR, `${id}.${ext}`); if (fs.existsSync(f)) return { mime, data: fs.readFileSync(f) }; }
  return null;
}
const goodImg = v => (typeof v === 'string' && /^\/img\/[a-f0-9]{16}$/.test(v)) ? v : '';
function migrate(d) { d.settings ||= { heroImage: '' }; d.seq ||= d.orders.reduce((m, o) => Math.max(m, +String(o.id).slice(1) || 0), 1000); d.products.forEach(p => { if (!p.modes) p.modes = p.id === 'frozen' ? ['frozen'] : ['fresh', 'frozen']; }); return d; }
let writing = Promise.resolve();
function persist(d) {
  if (!pool) return fs.writeFileSync(DB_FILE, JSON.stringify(d, null, 2));
  const json = JSON.stringify(d);
  writing = writing.then(() => pool.query("insert into kv (k, v) values ('db', $1) on conflict (k) do update set v = excluded.v", [json])).catch(e => console.error('שמירה נכשלה', e.message));
  return writing;
}
function hash(p) { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(p, s, 32).toString('hex'); }
function check(p, h) { if (!h) return false; const [s, k] = h.split(':'); const a = Buffer.from(k, 'hex'), b = crypto.scryptSync(p, s, 32); return a.length === b.length && crypto.timingSafeEqual(a, b); }
let db;
const save = () => persist(db);

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 3e6) { no(new Error('big')); req.destroy(); } }); req.on('end', () => ok(b)); });
const pubUser = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, created: u.created, disabled: u.disabled });
const authUser = req => { const t = (req.headers.authorization || '').replace('Bearer ', ''); const s = db.sessions[t]; const u = s && db.users.find(x => x.id === s); return u && !u.disabled ? u : null; };
const clean = (s, n = 200) => String(s ?? '').trim().slice(0, n);
// חלון הזמנה: אספקה לפחות LEAD_HOURS שעות מעכשיו, בשעת DELIVERY_HOUR (שעון ישראל)
const LEAD_HOURS = Number(process.env.LEAD_HOURS) || 72, DELIVERY_HOUR = Number(process.env.DELIVERY_HOUR) || 8, MAX_DAYS = 45;
const il = ts => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ts).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, mins: +p.hour * 60 + +p.minute }; };
function minDate(now = Date.now()) { const t = now + LEAD_HOURS * 3600e3, c = il(t); return c.mins <= DELIVERY_HOUR * 60 ? c.date : il(t + 24 * 3600e3).date; }
function maxDate(now = Date.now()) { return il(now + MAX_DAYS * 86400e3).date; }
const MODES = ['fresh', 'frozen'];
// התראות למנהל: אימייל (Resend) ווטסאפ (CallMeBot). כשלון בהתראה אף פעם לא חוסם הזמנה.
const siteUrl = req => process.env.SITE_URL || `https://${req.headers.host}`;
const htmlEsc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// שליחת מייל: Brevo (שולח = כתובת שאומתה ב-Brevo, בלי דומיין), או Resend אם הוגדר
async function sendMail(to, subject, html) {
  if (process.env.BREVO_API_KEY && process.env.MAIL_FROM_EMAIL) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json', 'api-key': process.env.BREVO_API_KEY },
      body: JSON.stringify({ sender: { name: process.env.MAIL_FROM_NAME || 'Pizza Dough', email: process.env.MAIL_FROM_EMAIL }, to: [{ email: to }], subject, htmlContent: html }) });
    if (!r.ok) throw new Error('Brevo ' + r.status + ' ' + await r.text());
    return;
  }
  if (process.env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.RESEND_API_KEY },
      body: JSON.stringify({ from: process.env.MAIL_FROM || 'Pizza Dough <onboarding@resend.dev>', to: [to], subject, html }) });
    if (!r.ok) throw new Error('Resend ' + r.status + ' ' + await r.text());
  }
}
async function notify(subject, text, link) {
  const jobs = [];
  if (process.env.NOTIFY_EMAIL) jobs.push(sendMail(process.env.NOTIFY_EMAIL, subject,
    `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>${htmlEsc(text).replace(/\n/g, '<br>')}</p><p><a href="${htmlEsc(link)}" style="background:#E40613;color:#fff;padding:10px 20px;text-decoration:none;border-radius:4px">פתיחת ההזמנה לאישור</a></p></div>`)
    .catch(e => console.error('אימייל נכשל', e.message)));
  if (process.env.WHATSAPP_PHONE && process.env.CALLMEBOT_KEY) jobs.push(fetch(`https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(process.env.WHATSAPP_PHONE)}&apikey=${encodeURIComponent(process.env.CALLMEBOT_KEY)}&text=${encodeURIComponent(subject + '\n' + text + '\n' + link)}`)
    .then(r => r.ok || console.error('וואטסאפ נכשל', r.status)));
  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) jobs.push(fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text: subject + '\n' + text + '\n' + link }) })
    .then(r => r.ok || r.text().then(t => console.error('טלגרם נכשל', r.status, t))));
  await Promise.allSettled(jobs.map(j => j.catch(e => console.error('התראה נכשלה', e.message))));
}
// עדכון ללקוח במייל על כל שינוי בהזמנה (סטטוס או תשלום). כשל במייל לא חוסם את הפעולה
const CUSTOMER_STATUS = { new: 'ההזמנה התקבלה', preparing: 'ההזמנה בהכנה', ready: 'ההזמנה מוכנה', delivered: 'ההזמנה נמסרה, תודה שהזמנתם!', cancelled: 'ההזמנה בוטלה' };
const CUSTOMER_PAY = { unpaid: 'ממתין לתשלום', claimed: 'קיבלנו את דיווח התשלום שלכם, ממתין לאישור', paid: 'התשלום אושר', cash: 'תשלום במזומן בעת הקבלה' };
async function notifyCustomer(o, what) {
  if (!process.env.BREVO_API_KEY && !process.env.RESEND_API_KEY) return;
  const u = db.users.find(x => x.id === o.userId); if (!u || !u.email) return;
  const extra = o.status === 'cancelled' && o.payStatus === 'paid' ? '<p>אם שילמתם, ניצור איתכם קשר בנוגע להחזר.</p>' : '';
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>שלום ${htmlEsc(o.name)},</p>
    <p>עדכון להזמנה <b>${htmlEsc(o.id)}</b>: <b>${htmlEsc(what)}</b></p>
    <p>אספקה: ${htmlEsc(o.deliveryDate)} · ${o.delivery ? 'משלוח' : 'איסוף'}<br>${o.items.map(i => `${htmlEsc(i.name)} ${i.mode === 'frozen' ? 'קפוא' : 'טרי'} ${htmlEsc(i.variant)} x${i.qty}`).join('<br>')}<br>סה"כ ${o.total} ₪</p>${extra}</div>`;
  await sendMail(u.email, `הזמנה ${o.id}: ${what}`, html);
}
const orderSummary = o => `${o.name} (${o.phone})\n${o.items.map(i => `${i.name} ${i.mode === 'frozen' ? 'קפוא' : 'טרי'} ${i.variant} x${i.qty}`).join(', ')}\nסה"כ ${o.total} ₪ · אספקה ${o.deliveryDate} · ${{ bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן' }[o.payment]}`;
// הזמנה נשמרת כטיוטה (draft) עד שהלקוח מדווח ששילם. טיוטות ישנות נמחקות.
const DRAFT_TTL = 24 * 3600e3;
const purgeDrafts = () => { const n = db.orders.length; db.orders = db.orders.filter(o => !(o.status === 'draft' && Date.now() - o.created > DRAFT_TTL)); if (db.orders.length !== n) save(); };
const fails = {};
const limited = req => { const k = req.socket.remoteAddress, f = fails[k]; return f && f.n >= 8 && Date.now() - f.t < 600000; };
const bump = req => { const k = req.socket.remoteAddress; fails[k] = { n: (fails[k]?.n || 0) + 1, t: Date.now() }; };
// דוחות: הכנסה נספרת כששולם (paid) או מזומן. עלות נלקחת מהמחיר שנשמר בהזמנה בזמן ההזמנה
const REVENUE_STATUSES = ['paid', 'cash'];
function orderCost(o) { let cost = 0, unknown = 0; for (const i of o.items) { if (i.cost == null) unknown += i.qty; else cost += i.cost * i.qty; } return { cost, unknown }; }
function buildStats() {
  const today = il(Date.now()).date, month = today.slice(0, 7);
  const days = {}, months = {}, customers = {};
  const tot = { orders: 0, revenue: 0, cost: 0, unknownCostItems: 0, pendingClaims: 0, today: 0, month: 0 };
  for (const o of db.orders) {
    if (o.status === 'draft' || o.status === 'cancelled') continue;
    if (o.payStatus === 'claimed') tot.pendingClaims++;
    if (!REVENUE_STATUSES.includes(o.payStatus)) continue;
    const { cost, unknown } = orderCost(o), date = il(o.paidAt || o.created).date, ym = date.slice(0, 7);
    tot.orders++; tot.revenue += o.total; tot.cost += cost; tot.unknownCostItems += unknown;
    if (date === today) tot.today += o.total;
    if (ym === month) tot.month += o.total;
    const d = days[date] ||= { date, orders: 0, revenue: 0, cost: 0 }; d.orders++; d.revenue += o.total; d.cost += cost;
    const m = months[ym] ||= { month: ym, orders: 0, revenue: 0, cost: 0 }; m.orders++; m.revenue += o.total; m.cost += cost;
    const c = customers[o.userId] ||= { userId: o.userId, name: o.name, phone: o.phone, orders: 0, revenue: 0 };
    c.name = o.name; c.phone = o.phone; c.orders++; c.revenue += o.total;
  }
  return { totals: { ...tot, profit: tot.revenue - tot.cost },
    days: Object.values(days).sort((a, b) => b.date.localeCompare(a.date)),
    months: Object.values(months).sort((a, b) => b.month.localeCompare(a.month)),
    customers: Object.values(customers).sort((a, b) => b.revenue - a.revenue) };
}
const STATUSES = ['new', 'preparing', 'ready', 'delivered', 'cancelled'];

// כניסה חברתית (גוגל / פייסבוק / Apple): מוצא או יוצר משתמש לפי אימייל מאומת, ומחזיר טוקן
async function socialUser(req, res, body, email, name) {
  email = String(email).toLowerCase();
  let u = db.users.find(x => x.email === email);
  if (u && u.disabled) return send(res, 403, { error: 'החשבון חסום' });
  if (!u) {
    if (process.env.INVITE_CODE && clean(body.invite) !== process.env.INVITE_CODE) { if (clean(body.invite)) bump(req); return send(res, 403, { error: clean(body.invite) ? 'קוד הזמנה שגוי' : 'משתמש חדש: הכניסו קוד הזמנה ולחצו שוב על ההתחברות', needInvite: true }); }
    u = { id: uid(), name: clean(name || email.split('@')[0], 80), email, phone: '', role: 'customer', pass: null, created: Date.now(), disabled: false };
    db.users.push(u);
  }
  const t = crypto.randomBytes(24).toString('hex'); db.sessions[t] = u.id; save();
  return send(res, 200, { token: t, user: pubUser(u) });
}

// Google: בודק את ה-ID token מול Google
async function verifyGoogle(credential) {
  try { const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(credential || ''))); const g = r.ok ? await r.json() : null;
    if (!g || g.aud !== process.env.GOOGLE_CLIENT_ID || String(g.email_verified) !== 'true' || !g.email) return null; return { email: g.email, name: g.name }; } catch { return null; }
}

// Facebook: בודק שה-access token שייך לאפליקציה שלנו, ומביא אימייל ושם
async function verifyFacebook(token) {
  const app = process.env.FACEBOOK_APP_ID, sec = process.env.FACEBOOK_APP_SECRET; if (!app || !sec || !token) return null;
  try {
    const d = await (await fetch(`https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(app + '|' + sec)}`)).json();
    if (!d.data || !d.data.is_valid || String(d.data.app_id) !== String(app)) return null;
    const me = await (await fetch(`https://graph.facebook.com/me?fields=id,name,email&access_token=${encodeURIComponent(token)}`)).json();
    return me.email ? { email: me.email, name: me.name } : null;
  } catch { return null; }
}

// Apple: בודק חתימה של ה-identity token מול המפתחות הציבוריים של Apple
let appleKeys = null, appleKeysAt = 0;
async function verifyApple(idToken) {
  try {
    const [h, p, sig] = String(idToken || '').split('.'); if (!sig) return null;
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    if (!appleKeys || Date.now() - appleKeysAt > 86400000) { appleKeys = (await (await fetch('https://appleid.apple.com/auth/keys')).json()).keys; appleKeysAt = Date.now(); }
    const jwk = appleKeys.find(k => k.kid === header.kid); if (!jwk || header.alg !== 'RS256') return null;
    const ok = crypto.verify('RSA-SHA256', Buffer.from(h + '.' + p), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(sig, 'base64url'));
    if (!ok) return null;
    const c = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (c.iss !== 'https://appleid.apple.com' || c.aud !== process.env.APPLE_CLIENT_ID || c.exp * 1000 < Date.now() || !c.email) return null;
    return { email: c.email, name: null };
  } catch { return null; }
}

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;
  const user = authUser(req);
  const need = role => { if (!user) { send(res, 401, { error: 'יש להתחבר' }); return false; } if (role && user.role !== role) { send(res, 403, { error: 'אין הרשאה' }); return false; } return true; };

  if (route === 'GET /api/menu') return send(res, 200, { products: db.products.filter(p => p.active), settings: db.settings, minDate: minDate(), maxDate: maxDate(), pay: { bitPhone: process.env.BIT_PHONE || '', bitLink: db.settings.bitLink || process.env.BIT_LINK || '', payboxLink: db.settings.payboxLink || process.env.PAYBOX_LINK || '', inviteRequired: !!process.env.INVITE_CODE, googleClientId: process.env.GOOGLE_CLIENT_ID || '', facebookAppId: process.env.FACEBOOK_APP_ID || '', appleClientId: process.env.APPLE_CLIENT_ID || '' } });

  const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? JSON.parse((await readBody(req)) || '{}') : {};

  if (route === 'POST /api/register') {
    if (process.env.INVITE_CODE && clean(body.invite) !== process.env.INVITE_CODE) { if (limited(req)) return send(res, 429, { error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' }); bump(req); return send(res, 403, { error: 'קוד הזמנה שגוי' }); }
    const email = clean(body.email).toLowerCase(), name = clean(body.name, 80);
    if (!name || !/^\S+@\S+\.\S+$/.test(email) || String(body.password || '').length < 6) return send(res, 400, { error: 'שם, אימייל וסיסמה (6 תווים ומעלה) נדרשים' });
    if (db.users.some(u => u.email === email)) return send(res, 409, { error: 'האימייל כבר רשום' });
    const u = { id: uid(), name, email, phone: clean(body.phone, 20), role: 'customer', pass: hash(body.password), created: Date.now(), disabled: false };
    db.users.push(u); const t = crypto.randomBytes(24).toString('hex'); db.sessions[t] = u.id; save();
    return send(res, 201, { token: t, user: pubUser(u) });
  }
  if (route === 'POST /api/google') {
    if (!process.env.GOOGLE_CLIENT_ID) return send(res, 400, { error: 'התחברות עם גוגל לא מוגדרת' });
    if (limited(req)) return send(res, 429, { error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' });
    const g = await verifyGoogle(body.credential);
    if (!g) { bump(req); return send(res, 401, { error: 'ההתחברות עם גוגל נכשלה' }); }
    return socialUser(req, res, body, g.email, g.name);
  }
  if (route === 'POST /api/facebook') {
    if (!process.env.FACEBOOK_APP_ID) return send(res, 400, { error: 'התחברות עם פייסבוק לא מוגדרת' });
    if (limited(req)) return send(res, 429, { error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' });
    const f = await verifyFacebook(body.accessToken);
    if (!f) { bump(req); return send(res, 401, { error: 'ההתחברות עם פייסבוק נכשלה (ייתכן שלא אישרתם גישה לאימייל)' }); }
    return socialUser(req, res, body, f.email, f.name);
  }
  if (route === 'POST /api/apple') {
    if (!process.env.APPLE_CLIENT_ID) return send(res, 400, { error: 'התחברות עם Apple לא מוגדרת' });
    if (limited(req)) return send(res, 429, { error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' });
    const a = await verifyApple(body.credential);
    if (!a) { bump(req); return send(res, 401, { error: 'ההתחברות עם Apple נכשלה' }); }
    // Apple שולחת את השם רק בהתחברות הראשונה, והלקוח מעביר אותו אם הגיע
    return socialUser(req, res, body, a.email, clean(body.name || '', 80) || null);
  }
  if (route === 'POST /api/login') {
    if (limited(req)) return send(res, 429, { error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' });
    const u = db.users.find(x => x.email === clean(body.email).toLowerCase());
    if (!u || u.disabled || !check(String(body.password || ''), u.pass)) { bump(req); return send(res, 401, { error: 'אימייל או סיסמה שגויים' }); }
    const t = crypto.randomBytes(24).toString('hex'); db.sessions[t] = u.id; save();
    return send(res, 200, { token: t, user: pubUser(u) });
  }
  if (route === 'GET /api/me') return need() && send(res, 200, { user: pubUser(user) });

  if (route === 'POST /api/orders') {
    if (!need()) return;
    const items = (Array.isArray(body.items) ? body.items : []).map(i => {
      const p = db.products.find(x => x.id === i.productId && x.active); const v = p && p.variants[i.variant];
      const qty = Math.max(1, Math.min(500, parseInt(i.qty) || 1));
      const mode = (p?.modes || MODES).includes(i.mode) ? i.mode : null;
      return v && mode && { productId: p.id, name: p.name, mode, variant: v.label, price: v.price, cost: v.cost ?? null, qty };
    }).filter(Boolean);
    if (!items.length) return send(res, 400, { error: 'הסל ריק' });
    const deliveryDate = clean(body.deliveryDate, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) || deliveryDate < minDate() || deliveryDate > maxDate())
      return send(res, 400, { error: `ההזמנה צריכה להיות לפחות ${LEAD_HOURS} שעות מראש. התאריך הראשון האפשרי: ${minDate()}` });
    const method = ['bit', 'paybox'].includes(body.payment) ? body.payment : 'bit';
    purgeDrafts();
    const delivery = body.delivery === 'delivery';
    const name = clean(body.name, 80), phone = clean(body.phone, 20), address = clean(body.address, 200);
    if (!name || !phone || (delivery && !address)) return send(res, 400, { error: 'נא למלא שם, טלפון וכתובת למשלוח' });
    const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
    const shipping = delivery && subtotal < 200 ? 25 : 0;
    const order = { id: 'B' + (++db.seq), userId: user.id, deliveryDate, name, phone, address: delivery ? address : '',
      delivery, notes: clean(body.notes, 300), items, subtotal, shipping, total: subtotal + shipping, payment: method, payStatus: 'unpaid', status: 'draft', created: Date.now() };
    db.orders.push(order); save();
    return send(res, 201, { order });
  }
  const claim = url.pathname.match(/^\/api\/orders\/(\w+)\/claim$/);
  if (claim && req.method === 'POST') {
    if (!need()) return; const o = db.orders.find(x => x.id === claim[1] && x.userId === user.id);
    if (!o) return send(res, 404, { error: 'לא נמצא' });
    if (o.payStatus === 'unpaid' && !(o.status === 'draft' && Date.now() - o.created > DRAFT_TTL)) { o.payStatus = 'claimed'; o.status = 'new'; o.claimedAt = Date.now(); save(); notifyCustomer(o, CUSTOMER_PAY.claimed).catch(e => console.error('מייל ללקוח נכשל', e.message)); notify(`הזמנה חדשה ${o.id}: תשלום ממתין לאישור`, orderSummary(o), `${siteUrl(req)}/admin.html?order=${o.id}`).catch(() => {}); }
    return send(res, 200, { order: o });
  }
  if (route === 'GET /api/orders') {
    if (!need()) return; purgeDrafts();
    return send(res, 200, { orders: db.orders.filter(o => user.role === 'admin' ? o.status !== 'draft' : o.userId === user.id).sort((a, b) => b.created - a.created) });
  }
  const ord = url.pathname.match(/^\/api\/orders\/(\w+)$/);
  if (ord && req.method === 'PATCH') {
    if (!need('admin')) return; const o = db.orders.find(x => x.id === ord[1]); if (!o) return send(res, 404, { error: 'לא נמצא' });
    const prevStatus = o.status, prevPay = o.payStatus;
    if (STATUSES.includes(body.status)) o.status = body.status;
    if (['unpaid', 'claimed', 'paid', 'cash'].includes(body.payStatus)) { o.payStatus = body.payStatus; o.paidAt = body.payStatus === 'paid' ? Date.now() : null; }
    save();
    const changes = [];
    if (o.status !== prevStatus) changes.push(CUSTOMER_STATUS[o.status]);
    if (o.payStatus !== prevPay) changes.push(CUSTOMER_PAY[o.payStatus]);
    if (changes.length && o.status !== 'draft') notifyCustomer(o, changes.join(' · ')).catch(e => console.error('מייל ללקוח נכשל', e.message));
    return send(res, 200, { order: o });
  }

  // ניהול מוצרים
  if (route === 'GET /api/admin/products') return need('admin') && send(res, 200, { products: db.products });
  if (route === 'POST /api/admin/products' || (req.method === 'PUT' && /^\/api\/admin\/products\//.test(url.pathname))) {
    if (!need('admin')) return;
    const variants = (Array.isArray(body.variants) ? body.variants : []).map(v => ({ label: clean(v.label, 40), price: Math.max(0, Number(v.price) || 0), cost: v.cost === '' || v.cost == null ? null : Math.max(0, Number(v.cost) || 0) })).filter(v => v.label);
    if (!clean(body.name) || !variants.length) return send(res, 400, { error: 'שם ולפחות גודל אחד נדרשים' });
    const fields = { name: clean(body.name, 60), desc: clean(body.desc, 300), grams: Number(body.grams) || 0, active: body.active !== false, image: goodImg(body.image), variants, modes: MODES.filter(m => (body.modes || []).includes(m)).length ? MODES.filter(m => body.modes.includes(m)) : ['fresh'] };
    if (req.method === 'POST') { const p = { id: uid(), ...fields }; db.products.push(p); save(); return send(res, 201, { product: p }); }
    const p = db.products.find(x => x.id === url.pathname.split('/').pop()); if (!p) return send(res, 404, { error: 'לא נמצא' });
    Object.assign(p, fields); save(); return send(res, 200, { product: p });
  }
  if (req.method === 'DELETE' && /^\/api\/admin\/products\//.test(url.pathname)) {
    if (!need('admin')) return; db.products = db.products.filter(x => x.id !== url.pathname.split('/').pop()); save(); return send(res, 200, { ok: true });
  }

  if (route === 'POST /api/admin/upload') {
    if (!need('admin')) return;
    const m = String(body.data || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return send(res, 400, { error: 'קובץ תמונה לא תקין' });
    const buf = Buffer.from(m[2], 'base64'); if (buf.length > 2e6) return send(res, 400, { error: 'התמונה גדולה מדי' });
    return send(res, 201, { url: '/img/' + await saveImage(buf, m[1]) });
  }
  if (route === 'PUT /api/admin/settings') {
    if (!need('admin')) return; for (const k of ['heroImage', 'menuBg', 'howBg', 'footBg']) if (k in body) db.settings[k] = goodImg(body[k]);
    for (const k of ['bitLink', 'payboxLink']) if (k in body) { const u = clean(body[k], 300); if (u && !/^https:\/\/[^\s]+$/.test(u)) return send(res, 400, { error: 'הקישור חייב להתחיל ב-https://' }); db.settings[k] = u; } save(); return send(res, 200, { settings: db.settings });
  }

  if (route === 'GET /api/admin/stats') return need('admin') && send(res, 200, buildStats());
  if (route === 'GET /api/admin/orders.csv') {
    if (!need('admin')) return;
    const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['מספר הזמנה', 'תאריך הזמנה', 'תאריך אספקה', 'שם', 'טלפון', 'כתובת', 'משלוח/איסוף', 'פריטים', 'משלוח (₪)', 'סכום כולל (₪)', 'עלות מזוהה (₪)', 'פריטים ללא עלות', 'אמצעי תשלום', 'סטטוס תשלום', 'סטטוס הזמנה'];
    const PAYM = { bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן' };
    const lines = db.orders.filter(o => o.status !== 'draft').sort((a, b) => a.created - b.created).map(o => {
      const { cost, unknown } = orderCost(o);
      return [o.id, il(o.created).date, o.deliveryDate, o.name, o.phone, o.address, o.delivery ? 'משלוח' : 'איסוף',
        o.items.map(i => `${i.name} ${i.variant} x${i.qty}`).join(' | '), o.shipping, o.total, cost, unknown, PAYM[o.payment] || o.payment, o.payStatus, o.status].map(cell).join(',');
    });
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="orders.csv"' });
    return res.end('﻿' + [head.map(cell).join(','), ...lines].join('\r\n'));
  }

  // ניהול משתמשים
  if (route === 'GET /api/admin/users') return need('admin') && send(res, 200, { users: db.users.map(u => ({ ...pubUser(u), orders: db.orders.filter(o => o.userId === u.id).length })) });
  const um = url.pathname.match(/^\/api\/admin\/users\/(\w+)$/);
  if (um && req.method === 'PATCH') {
    if (!need('admin')) return; const u = db.users.find(x => x.id === um[1]); if (!u) return send(res, 404, { error: 'לא נמצא' });
    if (u.id === user.id && (body.disabled || body.role === 'customer')) return send(res, 400, { error: 'אי אפשר לחסום או להוריד הרשאה לעצמך' });
    if (typeof body.disabled === 'boolean') u.disabled = body.disabled;
    if (['admin', 'customer'].includes(body.role)) u.role = body.role;
    save(); return send(res, 200, { user: pubUser(u) });
  }
  if (um && req.method === 'DELETE') {
    if (!need('admin')) return; if (um[1] === user.id) return send(res, 400, { error: 'אי אפשר למחוק את עצמך' });
    const u = db.users.find(x => x.id === um[1]); if (!u) return send(res, 404, { error: 'לא נמצא' });
    db.users = db.users.filter(x => x.id !== u.id);
    for (const t of Object.keys(db.sessions)) if (db.sessions[t] === u.id) delete db.sessions[t];
    save(); return send(res, 200, { ok: true }); // ההזמנות נשמרות לצורך דוחות
  }
  send(res, 404, { error: 'לא נמצא' });
}

(async () => {
  db = migrate(await loadDb());
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const im = url.pathname.match(/^\/img\/(\w+)$/);
    if (im) { const x = await loadImage(im[1]); if (!x) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': x.mime, 'Cache-Control': 'public, max-age=31536000, immutable' }); return res.end(x.data); }
    let f = path.normalize(path.join(PUB, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e); send(res, 500, { error: 'שגיאת שרת' }); }
}).listen(PORT, '0.0.0.0', () => console.log(`  אתר הבצקים רץ על http://localhost:${PORT}  (ניהול: /admin.html)`));
})().catch(e => { console.error(e); process.exit(1); });
