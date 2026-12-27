// مشاوير الليث - السيرفر
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { promisify } = require('util');
const { Pool, types } = require('pg');
types.setTypeParser(1700, parseFloat); // numeric -> number
const scrypt = promisify(crypto.scrypt);
const env = process.env;

if (!env.DATABASE_URL) { console.error('ينقص المتغير DATABASE_URL (رابط قاعدة البيانات من Neon)'); process.exit(1); }
const local = /@(localhost|127\.0\.0\.1)/.test(env.DATABASE_URL);
const db = new Pool({ connectionString: env.DATABASE_URL, max: 5, idleTimeoutMillis: 10000, ssl: local ? false : true });
db.on('error', e => console.error('db', e.message));
const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];

const SCHEMA = `
create table if not exists users(id serial primary key, role text not null, name text not null, phone text unique not null, pass text not null,
  area text default '', address text default '', active bool default true, online bool default false, created timestamptz default now());
create table if not exists shops(id serial primary key, owner_id int unique references users(id), name text not null, category text not null, area text default '',
  maps_url text default '', about text default '', hours text default '', image_id text, mode text default 'both', open bool default true, active bool default true, created timestamptz default now());
create table if not exists products(id serial primary key, shop_id int not null references shops(id) on delete cascade, name text not null, price numeric(8,2) not null,
  section text default '', image_id text, available bool default true);
create table if not exists orders(id serial primary key, customer_id int not null references users(id), shop_id int not null references shops(id), driver_id int references users(id),
  status text not null default 'new', delivery bool not null, items jsonb not null default '[]', note text default '', total numeric(9,2),
  area text default '', address text default '', lat float8, lng float8, fee numeric(7,2), fee_status text, declined int[] default '{}', reason text default '',
  history jsonb not null default '[]', created timestamptz default now(), updated timestamptz default now());
alter table orders add column if not exists problem bool not null default false;
alter table orders add column if not exists ask jsonb;
alter table orders add column if not exists receiver text not null default '';
alter table users add column if not exists verified bool not null default false;
alter table users add column if not exists lat float8; alter table users add column if not exists lng float8; alter table users add column if not exists short_address text not null default '';
alter table orders add column if not exists bill_sent timestamptz; alter table orders add column if not exists bill_stale bool not null default false;
alter table orders add column if not exists short_address text not null default '';
create table if not exists tracks(order_id int primary key references orders(id) on delete cascade, data jsonb not null, updated timestamptz not null default now());
create table if not exists codes(user_id int primary key references users(id) on delete cascade, code text not null, expires timestamptz not null, tries int not null default 0, sent bool not null default false, auto bool not null default false, created timestamptz default now());
create table if not exists offers(order_id int not null references orders(id) on delete cascade, driver_id int not null references users(id) on delete cascade, fee numeric(7,2) not null, created timestamptz default now(), primary key(order_id,driver_id));
insert into offers(order_id,driver_id,fee) select id,driver_id,fee from orders where fee_status='offered' and driver_id is not null on conflict do nothing;
update orders set driver_id=null,fee=null,fee_status=null where fee_status='offered';
create index if not exists orders_c on orders(customer_id); create index if not exists orders_s on orders(shop_id);
create index if not exists orders_d on orders(driver_id); create index if not exists orders_st on orders(status);
create index if not exists products_s on products(shop_id);
create table if not exists sessions(hash text primary key, user_id int not null references users(id) on delete cascade, created timestamptz default now());
create table if not exists images(id text primary key, data bytea not null);
create table if not exists settings(key text primary key, value jsonb not null);
insert into settings values('areas','["مدينة الليث"]') on conflict do nothing;
`;

const KIND = { market: 'السوبر ماركت', restaurant: 'المطعم', cafe: 'البوفيه', laundry: 'المغسلة', carwash: 'المغسلة' };
const CATS = ['market', 'restaurant', 'cafe', 'laundry', 'carwash'];
const DONE = ['done', 'rejected', 'cancelled'];
const POOL = ['waiting', 'preparing', 'ready'];

class Err extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const bad = (m, c = 400) => { throw new Err(c, m); };
const latin = s => String(s ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.');
const txt = (v, max, label, req) => { const s = String(v ?? '').trim().slice(0, max); if (req && !s) bad('اكتب ' + label); return s; };
const phoneOf = v => {
  let s = latin(v).replace(/\D/g, '').replace(/^00/, '').replace(/^966/, '');
  if (s.length === 9) s = '0' + s;
  if (!/^05\d{8}$/.test(s)) bad('رقم الجوال لازم يكون 10 أرقام ويبدأ بـ 05');
  return s;
};
const money = (v, label) => { const n = Number(latin(v).trim() || NaN); if (!(n >= 0 && n <= 50000)) bad('اكتب ' + label + ' بالأرقام'); return Math.round(n * 100) / 100; };
const passOf = v => { const s = latin(v); if (s.length < 6 || s.length > 100) bad('كلمة المرور لازم تكون 6 خانات أو أكثر'); return s; };
const hashPass = async p => { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + (await scrypt(p, s, 32)).toString('hex'); };
const checkPass = async (p, h) => { const [s, k] = h.split(':'); return crypto.timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex'), 32), Buffer.from(k, 'hex')); };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

// ---- ذاكرة مؤقتة: التنبيهات تُقرأ من الذاكرة حتى لا تبقى قاعدة البيانات شغالة طول الوقت
let rev = Date.now(), lastEv = Date.now(), dummy;
const events = new Map(), sess = new Map(), busy = new Map(), imgs = new Map();
let imgBytes = 0;
const touch = () => { rev++; busy.clear(); };
const notify = (uid, title, body, order) => {
  if (!uid) return;
  lastEv = Math.max(lastEv + 1, Date.now());
  const a = events.get(uid) || []; a.push({ id: lastEv, title, body, order }); if (a.length > 30) a.shift(); events.set(uid, a);
};
// تنبيه المسؤول
let admins = null;
const tellAdmin = async (title, body, order) => { admins ||= (await q(`select id from users where role='admin' and active`)).map(a => a.id); for (const id of admins) notify(id, title, body, order); };
// الطلب المسلَّم الذي لم يؤكده الزبون ولم يبلّغ عنه يكتمل بعد 12 ساعة
let swept = 0;
const sweep = async () => {
  if (Date.now() - swept < 6e5) return; swept = Date.now();
  const r = await q(`update orders set status='done', updated=now(), history=history||$1::jsonb where status='delivered' and not problem and updated < now()-interval '12 hours' returning id`, [JSON.stringify([{ s: 'done', by: 'auto', t: new Date().toISOString() }])]);
  if (r.length) touch();
  await q(`delete from tracks where updated < now()-interval '7 days'`);
};
// ---- تتبع السائق: من استلام الطلب حتى تسليمه فقط
// الموقع الحي في الذاكرة، والمسار يُحفظ كل دقيقة ويُحذف بعد 7 أيام
const live = new Map();
const meters = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(h)); };
const trackStart = o => live.set(o.id, { id: o.id, driver: o.driver_id, customer: o.customer_id, name: o.driver_name, shop: o.shop_name, dest: o.lat == null ? null : { lat: o.lat, lng: o.lng }, now: null, path: [], near: false, saved: 0 });
const trackSave = async t => { t.saved = Date.now(); await q('insert into tracks(order_id,data) values($1,$2) on conflict(order_id) do update set data=$2,updated=now()', [t.id, JSON.stringify({ now: t.now, path: t.path, near: t.near })]); };
const trackEnd = async id => { const t = live.get(id); live.delete(id); if (t && t.path.length) await trackSave(t); };
// بعد إعادة تشغيل السيرفر نرجع المشاوير الجارية من قاعدة البيانات
const trackLoad = async () => { for (const o of await q(`select o.id,o.driver_id,o.customer_id,o.lat,o.lng,s.name shop_name,d.name driver_name,t.data from orders o join shops s on s.id=o.shop_id join users d on d.id=o.driver_id left join tracks t on t.order_id=o.id where o.status='onway'`)) { trackStart(o); if (o.data) Object.assign(live.get(o.id), o.data); } };
async function trackAdd(driver, points) {
  const mine = [...live.values()].filter(t => t.driver === driver); if (!mine.length) return false;
  const good = (Array.isArray(points) ? points : []).slice(-200).map(p => ({ lat: Number(p?.lat), lng: Number(p?.lng), acc: Number(p?.acc), t: Number(p?.t) })).filter(p => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && p.acc >= 0 && p.acc <= 300 && p.t > Date.now() - 36e5 && p.t < Date.now() + 12e4).sort((a, b) => a.t - b.t);
  for (const t of mine) {
    for (const p of good) {
      if (t.now && p.t <= t.now.t) continue; t.now = { lat: p.lat, lng: p.lng, acc: Math.round(p.acc), t: Math.min(p.t, Date.now()) };
      const last = t.path[t.path.length - 1]; if (p.acc <= 80 && t.path.length < 2000 && (!last || meters({ lat: last[0], lng: last[1] }, p) > 25)) t.path.push([+p.lat.toFixed(5), +p.lng.toFixed(5), t.now.t]);
    }
    if (t.dest && t.now && !t.near && t.now.acc <= 150 && meters(t.now, t.dest) < 500) { t.near = true; notify(t.customer, `السائق ${t.name} قريب منك`, `طلبك رقم ${t.id} من ${t.shop} على وصول، جهّز المبلغ`, t.id); }
    if (good.length && Date.now() - t.saved > 60000) await trackSave(t);
  }
  return true;
}
const dropSessions = async uid => { await q('delete from sessions where user_id=$1', [uid]); sess.clear(); };

const hits = new Map();
const limit = (key, max, mins) => {
  const now = Date.now(), h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + mins * 6e4 }); return; }
  if (++h.n > max) bad('محاولات كثيرة، انتظر شوي وجرب مرة ثانية', 429);
};
setInterval(() => { const n = Date.now(); for (const [k, h] of hits) if (h.until < n) hits.delete(k); }, 6e5).unref();

async function login(user) {
  const token = crypto.randomBytes(32).toString('hex');
  await q('insert into sessions(hash,user_id) values($1,$2)', [sha(token), user.id]);
  return { token, user: await me(user.id) };
}
async function me(id) {
  const u = await one('select id,role,name,phone,area,address,online,verified,lat,lng,short_address from users where id=$1', [id]);
  if (u.role !== 'customer') u.verified = true;
  if (u.role === 'shop') u.shop = await one('select * from shops where owner_id=$1', [id]);
  return u;
}
// المسؤول والسائق وصاحب المحل يقدرون يطلبون كزبائن من نفس الحساب
async function auth(req) {
  const u = await session(req);
  return u && u.role !== 'customer' && req.headers['x-as'] === 'customer' ? { ...u, role: 'customer', as: u.role } : u;
}
async function session(req) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!t) return null;
  const h = sha(t);
  if (sess.has(h)) return sess.get(h);
  const u = await one(`select u.id,u.role,u.name,s.id as shop_id from sessions x join users u on u.id=x.user_id left join shops s on s.owner_id=u.id where x.hash=$1 and u.active`, [h]);
  if (u) { u.hash = h; if (sess.size > 5000) sess.clear(); sess.set(h, u); }
  return u || null;
}

// ---- الطلبات
const OSEL = `select o.*, s.name shop_name, s.category, s.area shop_area, s.maps_url shop_maps, s.image_id shop_image, s.owner_id, su.phone shop_phone,
  c.name customer_name, c.phone customer_phone, d.name driver_name, d.phone driver_phone, (c.verified or c.role<>'customer') customer_verified,
  case when o.driver_id is null then (select coalesce(json_agg(json_build_object('driver',f.driver_id,'name',fu.name,'phone',fu.phone,'fee',f.fee,'done',(select count(*) from orders z where z.driver_id=f.driver_id and z.status='done')) order by f.fee,f.created),'[]') from offers f join users fu on fu.id=f.driver_id and fu.active and fu.role='driver' where f.order_id=o.id) else '[]' end offers
  from orders o join shops s on s.id=o.shop_id join users su on su.id=s.owner_id join users c on c.id=o.customer_id left join users d on d.id=o.driver_id `;
function view(o, u) {
  const r = { ...o }; delete r.declined; delete r.owner_id;
  if (u.role === 'driver') r.my_fee = o.offers.find(f => f.driver === u.id)?.fee ?? null;
  if (!['customer', 'admin'].includes(u.role)) delete r.offers;
  if (u.role === 'driver' && o.driver_id !== u.id) for (const k of ['customer_name', 'customer_phone', 'receiver', 'short_address', 'address', 'driver_name', 'driver_phone', 'history', 'fee', 'fee_status']) delete r[k];
  if (u.role === 'shop') for (const k of ['lat', 'lng', 'address', 'receiver', 'short_address']) delete r[k];
  return r;
}
const canSee = (o, u) => u.role === 'admin' || (u.role === 'customer' && o.customer_id === u.id) || (u.role === 'shop' && o.shop_id === u.shop_id) ||
  (u.role === 'driver' && (o.driver_id === u.id || inPool(o, u)));
const inPool = (o, u) => o.delivery && !o.driver_id && POOL.includes(o.status) && !o.declined.includes(u.id) && o.customer_id !== u.id;

async function toDrivers(o) {
  for (const d of await q(`select id from users where role='driver' and active and online and id<>$2 and not (id = any($1))`, [o.declined || [], o.customer_id]))
    notify(d.id, 'مشوار جديد', `من ${o.shop_name} إلى ${o.area || 'الزبون'}`, o.id);
}
// تغيير الحالة بشرط أن الطلب ما تغيّر من شخص ثاني في نفس اللحظة
async function move(o, set, cond = 'true', extra = [], by) {
  const keys = Object.keys(set), vals = Object.values(set);
  const log = set.status && set.status !== o.status ? JSON.stringify([{ s: set.status, by, t: new Date().toISOString() }]) : '[]';
  const n = keys.length;
  const row = await one(`update orders set ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')}, updated=now(), history=history||$${n + 1}::jsonb
    where id=$${n + 2} and status=$${n + 3} and ${cond.replace(/\?/g, () => '$' + (n + 4))} returning id`, [...vals, log, o.id, o.status, ...extra]);
  if (!row) bad('الطلب تغيّر قبل لحظات، حدّث الصفحة', 409);
  touch();
}
// التعديل بعد الإرسال: إضافة أو حذف أو تغيير كمية، بسعر الصنف وقت الطلب للموجود وبالسعر الحالي للجديد
async function newItems(o, list) {
  if (!Array.isArray(list) || list.length > 60) bad('الأصناف غير صحيحة');
  const items = [], seen = new Set();
  for (const i of list) {
    const id = int(i.id), n = Number(i.qty), was = o.items.find(x => x.id === id); if (seen.has(id)) bad('الصنف مكرر'); seen.add(id);
    if (!Number.isInteger(n) || n < 1 || n > 99) bad('الكمية غير صحيحة');
    if (was && n <= was.qty) { items.push({ ...was, qty: n }); continue; }
    const pr = await one('select id,name,price from products where id=$1 and shop_id=$2 and available', [id, o.shop_id]); if (!pr) bad(`${was ? was.name : 'الصنف'} غير متوفر الآن`);
    items.push({ ...(was || pr), qty: n });
  }
  if (!items.length) bad('إذا تبغى تحذف كل الأصناف، ألغِ الطلب');
  const [add, cut] = [diff(items, o.items), diff(o.items, items)]; if (!add && !cut) bad('ما غيّرت شيئًا في الطلب');
  return { items, total: Math.round(items.reduce((a, i) => a + i.price * i.qty, 0) * 100) / 100, added: !!add, text: [add && 'إضافة ' + add, cut && 'حذف ' + cut].filter(Boolean).join('، و') };
}
const diff = (a, b) => a.map(i => [i.qty - (b.find(x => x.id === i.id)?.qty || 0), i.name]).filter(x => x[0] > 0).map(x => `${x[0]}× ${x[1]}`).join('، ');
const pending = o => o.ask && !o.ask.no;
const canAsk = o => ['waiting', 'preparing', 'ready'].includes(o.status) && !(o.category === 'laundry' && o.delivery && o.status !== 'waiting');
// بعد أي تعديل: إذا سبق إرسال ملف PDF للزبون يلزم المحل إرسال الملف المعدّل قبل التسليم
const applyEdit = async (o, set, more) => {
  await move(o, { ...set, ask: null, bill_stale: o.bill_sent != null, ...(more && o.status === 'ready' ? { status: 'preparing' } : {}) }, 'ask is not null');
  if (o.bill_sent) notify(o.owner_id, 'أرسل الملف المعدّل للزبون', `تغيّر الطلب رقم ${o.id} بعد ما أرسلت ملفه، ولازم ترسل الجديد قبل التسليم`, o.id);
  notify(o.driver_id, 'تعدّل الطلب', `الطلب رقم ${o.id}، قيمته صارت ${set.total} ريال`, o.id);
};
const ACTIONS = {
  edit: ['customer', async (o, u, b) => {
    if (!['new', 'quoted'].includes(o.status)) bad('المحل قبل الطلب، أرسل له طلب تعديل', 409);
    if (o.items.length) {
      const n = await newItems(o, b.items); await move(o, { items: JSON.stringify(n.items), total: o.total == null ? null : n.total });
      notify(o.owner_id, 'الزبون عدّل الطلب', `الطلب رقم ${o.id}: ${n.text}`, o.id);
    } else {
      const note = txt(b.note, 1000, 'طلبك', true); await move(o, { note, status: 'new', total: null });
      notify(o.owner_id, 'الزبون عدّل الطلب', `الطلب رقم ${o.id}، راجعه وحدد المبلغ`, o.id);
    }
  }],
  ask: ['customer', async (o, u, b) => {
    if (['onway', 'delivered', 'done', 'collected'].includes(o.status)) bad('السائق استلم الطلب، وما يقبل أي تعديل الآن', 409);
    if (!canAsk(o)) bad('ما يمكن التعديل في هذه المرحلة، تواصل مع المحل');
    if (pending(o)) bad('أرسلت طلبًا من قبل، انتظر رد المحل');
    let ask = { type: 'cancel' };
    if (b.type === 'items') { if (!o.items.length) bad('اكتب التعديل'); ask = { type: 'items', ...await newItems(o, b.items) }; }
    else if (b.type === 'note') { const note = txt(b.note, 1000, 'طلبك', true); if (o.items.length || note === o.note) bad('ما غيّرت شيئًا في الطلب'); ask = { type: 'note', note }; }
    else if (b.type !== 'cancel') bad('غير معروف');
    await move(o, { ask: JSON.stringify(ask) });
    notify(o.owner_id, ask.type === 'cancel' ? 'الزبون يطلب إلغاء الطلب' : 'الزبون يطلب تعديل الطلب', `الطلب رقم ${o.id}${ask.text ? ': ' + ask.text : ''}، افتحه ورد عليه`, o.id);
  }],
  // طلب مكتوب: المحل يسعّر التعديل ثم يوافق الزبون على السعر
  ask_price: ['shop', async (o, u, b) => {
    if (!pending(o) || o.ask.type !== 'note' || o.ask.note !== b.note) bad('الزبون غيّر طلبه، حدّث الصفحة', 409);
    const total = money(b.total, 'المبلغ'); await move(o, { ask: JSON.stringify({ ...o.ask, total }) }, 'ask is not null');
    notify(o.customer_id, 'سعر طلبك بعد التعديل', `${o.shop_name}: ${total} ريال، وافق عشان يتعدل`, o.id);
  }],
  ask_accept: ['customer', async (o, u, b) => {
    if (!pending(o) || o.ask.type !== 'note' || o.ask.total == null || o.ask.total !== Number(b.total)) bad('السعر تغيّر، حدّث الصفحة', 409);
    await applyEdit(o, { note: o.ask.note, total: o.ask.total }, true); notify(o.owner_id, 'وافق الزبون على سعر التعديل', `الطلب رقم ${o.id}، قيمته ${o.ask.total} ريال`, o.id);
  }],
  ask_undo: ['customer', async o => {
    if (!pending(o)) bad('المحل رد على طلبك، حدّث الصفحة', 409);
    await move(o, { ask: null }, 'ask is not null'); notify(o.owner_id, 'الزبون تراجع', `كمّل الطلب رقم ${o.id} مثل ما هو`, o.id);
  }],
  ask_ok: ['shop', async (o, u, b) => {
    if (!pending(o) || b.type !== o.ask.type) bad('الزبون غيّر طلبه، حدّث الصفحة', 409);
    if (o.ask.type === 'cancel') {
      await move(o, { status: 'cancelled', reason: 'ألغاه الزبون بموافقة المحل', ask: null }, 'ask is not null');
      notify(o.customer_id, 'أُلغي طلبك', `وافق ${o.shop_name} على الإلغاء`, o.id); notify(o.driver_id, 'أُلغي الطلب', `الطلب رقم ${o.id} من ${o.shop_name}، لا تتحرك له`, o.id);
    } else {
      if (o.ask.type !== 'items') bad('حدد مبلغ الطلب بعد التعديل');
      await applyEdit(o, { items: JSON.stringify(o.ask.items), total: o.ask.total }, o.ask.added);
      notify(o.customer_id, 'تعدّل طلبك', `${o.ask.text}. المبلغ صار ${o.ask.total} ريال`, o.id);
    }
  }],
  ask_no: ['shop', async (o, u, b) => {
    if (!pending(o)) bad('الزبون تراجع عن طلبه، حدّث الصفحة', 409);
    const reason = txt(b.reason, 200) || 'الطلب تجهّز';
    await move(o, { ask: JSON.stringify({ no: true, type: o.ask.type, reason }) }, 'ask is not null');
    notify(o.customer_id, o.ask.type === 'cancel' ? 'اعتذر المحل عن الإلغاء' : 'اعتذر المحل عن التعديل', `${o.shop_name}: ${reason}`, o.id);
  }],
  // الزبون
  cancel: ['customer', async (o, u) => {
    if (!['new', 'quoted'].includes(o.status)) bad('المحل بدأ في الطلب، تواصل معه للإلغاء');
    await move(o, { status: 'cancelled', reason: 'ألغاه الزبون' }); notify(o.owner_id, 'أُلغي الطلب', `ألغى الزبون الطلب رقم ${o.id}`, o.id);
  }],
  approve: ['customer', async o => {
    if (o.status !== 'quoted') bad('الطلب ليس بانتظار موافقتك');
    await start(o); notify(o.owner_id, 'وافق الزبون على السعر', `الطلب رقم ${o.id}، ابدأ التجهيز`, o.id); notify(o.customer_id, `${KIND[o.category]} استلم طلبك`, `${o.shop_name} استلم الطلب رقم ${o.id} وبدأ تجهيزه`, o.id);
  }],
  confirm: ['customer', async o => {
    if (!['onway', 'delivered'].includes(o.status)) bad('الطلب ما تسلّم بعد');
    await move(o, { status: 'done', problem: false }, 'true', [], 'customer');
    for (const id of [o.driver_id, o.owner_id]) notify(id, `العميل ${o.customer_name} أكد الاستلام`, `الطلب رقم ${o.id} اكتمل`, o.id); await trackEnd(o.id);
    if (o.problem) await tellAdmin('انحلت المشكلة', `الزبون أكد استلام الطلب رقم ${o.id}`, o.id);
  }],
  problem: ['customer', async (o, u, b) => {
    if (o.status !== 'delivered') bad('ما يمكن البلاغ في هذه المرحلة');
    const reason = txt(b.reason, 300, 'المشكلة', true);
    await move(o, { problem: true, reason });
    await tellAdmin('مشكلة في طلب', `الطلب رقم ${o.id}، ${o.customer_name}: ${reason}`, o.id);
    notify(o.driver_id, 'الزبون بلّغ عن مشكلة', `الطلب رقم ${o.id}: ${reason}`, o.id); notify(o.owner_id, 'الزبون بلّغ عن مشكلة', `الطلب رقم ${o.id}: ${reason}`, o.id);
  }],
  // المحل
  accept: ['shop', async (o, u, b) => {
    if (o.status !== 'new') bad('الطلب مقبول من قبل');
    if (b.seen != null && Number(b.seen) !== o.total) bad('الزبون عدّل الطلب قبل لحظات، راجعه ثم اقبله', 409);
    if (o.total == null) {
      const total = money(b.total, 'المبلغ');
      await move(o, { status: 'quoted', total }); notify(o.customer_id, 'وصلك سعر الطلب', `${o.shop_name}: ${total} ريال، وافق عشان يبدأ التجهيز`, o.id);
    } else { await start(o); notify(o.customer_id, `${KIND[o.category]} استلم طلبك`, `${o.shop_name} استلم الطلب رقم ${o.id} وبدأ تجهيزه`, o.id); }
  }],
  reject: ['shop', async (o, u, b) => {
    if (!['new', 'quoted'].includes(o.status)) bad('ما ينرفض الطلب بعد قبوله، تواصل مع الإدارة');
    const reason = txt(b.reason, 200, 'السبب') || 'اعتذر المحل';
    await move(o, { status: 'rejected', reason }); notify(o.customer_id, 'اعتذر المحل عن الطلب', `${o.shop_name}: ${reason}`, o.id); await tellAdmin('محل اعتذر عن طلب', `${o.shop_name}، الطلب رقم ${o.id}: ${reason}`, o.id);
  }],
  received: ['shop', async o => {
    if (o.status !== 'collected') bad('الملابس ما وصلت بعد');
    await move(o, { status: 'preparing' }); notify(o.customer_id, 'وصلت ملابسك المغسلة', o.shop_name, o.id);
  }],
  ready: ['shop', async o => {
    if (o.bill_stale) bad('أرسل للزبون ملف الطلب المعدّل أولًا');
    if (o.status !== 'preparing') bad('الطلب ليس قيد التجهيز'); if (pending(o)) bad('رد على طلب الزبون أولًا');
    await move(o, { status: 'ready' }); notify(o.customer_id, 'طلبك جاهز', (o.delivery ? 'بانتظار السائق يستلمه' : `تفضل عند ${o.shop_name}`) + `. قيمته ${o.total} ريال`, o.id);
    notify(o.driver_id, 'الطلب جاهز للاستلام', `${o.shop_name}، الطلب رقم ${o.id}`, o.id);
  }],
  // المحل فتح واتساب لإرسال ملف الطلب للزبون
  billed: ['shop', async o => { if (o.total == null) bad('حدد مبلغ الطلب أولًا'); await q('update orders set bill_sent=now(),bill_stale=false where id=$1', [o.id]); touch(); }],
  handover: ['shop', async o => {
    if (o.delivery || o.status !== 'ready') bad('ما يمكن تسليمه الآن'); if (o.bill_stale) bad('أرسل للزبون ملف الطلب المعدّل أولًا'); if (pending(o)) bad('رد على طلب الزبون أولًا');
    await move(o, { status: 'delivered' }); notify(o.customer_id, 'تم تسليم الطلب لك', `سلّمك ${o.shop_name} الطلب رقم ${o.id}. افتحه وأكّد الاستلام`, o.id); notify(o.owner_id, `تم تسليم الطلب للعميل ${o.customer_name}`, `الطلب رقم ${o.id}`, o.id);
  }],
  // السائق
  // عرض سعر من السائق، والزبون يختار من بين العروض
  claim: ['driver', async (o, u, b) => {
    if (!inPool(o, u)) bad('الزبون اختار سائقًا ثانيًا لهذا الطلب', 409);
    const fee = money(b.fee, 'أجر التوصيل'), old = o.offers.find(f => f.driver === u.id);
    await q('insert into offers(order_id,driver_id,fee) values($1,$2,$3) on conflict(order_id,driver_id) do update set fee=$3', [o.id, u.id, fee]); touch();
    notify(o.customer_id, old ? 'سائق عدّل عرضه' : 'عرض توصيل جديد', `${u.name} يوصل طلبك رقم ${o.id} بـ ${fee} ريال`, o.id);
  }],
  unclaim: ['driver', async (o, u) => {
    if (o.driver_id) bad('الزبون اختار السائق، حدّث الصفحة', 409);
    await q('delete from offers where order_id=$1 and driver_id=$2', [o.id, u.id]); touch();
  }],
  choose: ['customer', async (o, u, b) => {
    if (o.driver_id || !POOL.includes(o.status)) bad('ما يمكن اختيار سائق الآن', 409);
    const f = o.offers.find(x => x.driver === Number(b.driver)); if (!f) bad('السائق سحب عرضه، اختر غيره', 409); if (f.fee !== Number(b.fee)) bad('السائق عدّل سعره، راجعه ثم اختر', 409);
    await move(o, { driver_id: f.driver, fee: f.fee, fee_status: 'agreed' }, 'driver_id is null');
    notify(o.customer_id, `تم قبول طلبك من السائق ${f.name}`, `يوصل الطلب رقم ${o.id} من ${o.shop_name} بـ ${f.fee} ريال`, o.id); notify(o.owner_id, `السائق ${f.name} بيستلم الطلب`, `الطلب رقم ${o.id} للزبون ${o.customer_name}`, o.id);
    notify(f.driver, 'الزبون اختارك', `الطلب رقم ${o.id} من ${o.shop_name}، أجرك ${f.fee} ريال`, o.id);
    for (const x of o.offers) if (x.driver !== f.driver) notify(x.driver, 'الزبون اختار سائقًا ثانيًا', `الطلب رقم ${o.id} من ${o.shop_name}`);
  }],
  release: ['driver', async (o, u) => {
    if (o.driver_id !== u.id || !POOL.includes(o.status) || (o.category === 'laundry' && o.status !== 'waiting')) bad('ما يمكن الاعتذار الآن، تواصل مع الإدارة');
    await move(o, { driver_id: null, fee: null, fee_status: null, declined: [...o.declined, u.id] }, 'driver_id=?', [u.id]); await q('delete from offers where order_id=$1 and driver_id=$2', [o.id, u.id]);
    notify(o.customer_id, 'اعتذر السائق', 'اختر سائقًا ثانيًا من العروض', o.id); o.declined.push(u.id); await toDrivers(o);
  }],
  collect: ['driver', async (o, u) => {
    if (o.driver_id !== u.id || o.status !== 'waiting') bad('ما يمكن الآن'); if (pending(o)) bad('الزبون طلب تعديلًا، انتظر رد المحل');
    if (o.fee_status !== 'agreed') bad('انتظر موافقة الزبون على الأجر');
    await move(o, { status: 'collected' }); notify(o.owner_id, 'ملابس في الطريق', `السائق ${u.name} استلم ملابس الطلب رقم ${o.id}`, o.id); notify(o.customer_id, `السائق ${u.name} استلم الملابس`, `في الطريق إلى ${o.shop_name}`, o.id);
  }],
  pick: ['driver', async (o, u) => {
    if (o.driver_id === u.id && o.bill_stale) bad('الطلب تعدّل، والمحل لازم يرسل للزبون الملف المعدّل قبل ما تستلمه');
    if (o.driver_id !== u.id || o.status !== 'ready') bad('الطلب ما جهز بعد'); if (pending(o)) bad('الزبون طلب تعديلًا، انتظر رد المحل');
    if (o.fee_status !== 'agreed') bad('انتظر موافقة الزبون على الأجر');
    await move(o, { status: 'onway' }); trackStart(o); notify(o.customer_id, `السائق ${u.name} استلم طلبك`, `استلمه من ${o.shop_name} وهو في الطريق لك. تابعه على الخريطة`, o.id); notify(o.owner_id, `السائق ${u.name} استلم الطلب`, `أرسل الآن ملف الطلب رقم ${o.id} للزبون على واتساب`, o.id);
  }],
  deliver: ['driver', async (o, u) => {
    if (o.driver_id !== u.id || o.status !== 'onway') bad('ما يمكن الآن');
    await move(o, { status: 'delivered' }); await trackEnd(o.id); notify(o.customer_id, 'تم تسليم الطلب لك', `سلّمك السائق ${u.name} الطلب رقم ${o.id} من ${o.shop_name}. افتحه وأكّد الاستلام`, o.id); notify(o.owner_id, `تم تسليم الطلب للعميل ${o.customer_name}`, `سلّمه السائق ${u.name}، الطلب رقم ${o.id}`, o.id);
  }],
  // الإدارة
  admin_cancel: ['admin', async o => {
    if (DONE.includes(o.status)) bad('الطلب منتهي');
    await move(o, { status: 'cancelled', reason: 'ألغته الإدارة' }); await trackEnd(o.id); for (const id of [o.customer_id, o.owner_id, o.driver_id]) notify(id, 'ألغت الإدارة الطلب', `الطلب رقم ${o.id}`, o.id);
  }],
  admin_done: ['admin', async o => {
    if (o.status !== 'delivered') bad('ما يمكن إنهاء الطلب قبل تسليمه');
    await move(o, { status: 'done', problem: false }, 'true', [], 'admin'); for (const id of [o.customer_id, o.owner_id, o.driver_id]) notify(id, 'أنهت الإدارة الطلب', `الطلب رقم ${o.id}`, o.id);
  }],
  unassign: ['admin', async o => {
    if (!o.driver_id || !POOL.includes(o.status)) bad('ما يمكن سحب السائق في هذه المرحلة');
    await move(o, { driver_id: null, fee: null, fee_status: null, declined: [...o.declined, o.driver_id] }, 'driver_id=?', [o.driver_id]); await q('delete from offers where order_id=$1 and driver_id=$2', [o.id, o.driver_id]);
    notify(o.driver_id, 'سحبت الإدارة الطلب', `الطلب رقم ${o.id}`, o.id); notify(o.customer_id, 'اختر سائقًا ثانيًا', `الطلب رقم ${o.id}`, o.id); o.declined.push(o.driver_id); await toDrivers(o);
  }],
};
async function start(o) {
  await move(o, { status: o.delivery && o.category === 'laundry' ? 'waiting' : 'preparing' });
  if (o.delivery) await toDrivers(o);
}

const saveImage = async b64 => {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b64 || ''); if (!m) bad('الصورة غير صالحة');
  const d = Buffer.from(m[1], 'base64'); if (d.length > 400000 || d[0] !== 0xff || d[1] !== 0xd8) bad('الصورة كبيرة أو غير صالحة');
  const id = crypto.randomBytes(9).toString('hex'); await q('insert into images values($1,$2)', [id, d]); return id;
};
const swapImage = async (b, old) => {
  if (!b.image) return old;
  const id = await saveImage(b.image); if (old) await q('delete from images where id=$1', [old]); return id;
};
// ---- تأكيد رقم الجوال بكود واتساب
// إذا وُضعت مفاتيح واتساب للأعمال يُرسل الكود تلقائيًا، وإلا ترسله الإدارة بضغطة من لوحتها
const WA = env.WA_TOKEN && env.WA_PHONE_ID && env.WA_TEMPLATE;
async function waSend(phone, code) {
  const r = await fetch(`${env.WA_API || 'https://graph.facebook.com/v23.0'}/${env.WA_PHONE_ID}/messages`, { method: 'POST', signal: AbortSignal.timeout(12000), headers: { Authorization: 'Bearer ' + env.WA_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: phone.replace(/^0/, '966'), type: 'template', template: { name: env.WA_TEMPLATE, language: { code: env.WA_LANG || 'ar' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: code }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }] } }) });
  if (!r.ok) throw new Error('WhatsApp ' + r.status + ' ' + (await r.text()).slice(0, 300));
}
async function newCode(id) {
  const x = await one('select name,phone from users where id=$1', [id]), code = String(crypto.randomInt(100000, 1000000)); let auto = false;
  if (WA) try { await waSend(x.phone, code); auto = true; } catch (e) { console.error(e.message); }
  await q(`insert into codes(user_id,code,expires,sent,auto) values($1,$2,now()+$3::interval,$4,$4) on conflict(user_id) do update set code=$2,expires=now()+$3::interval,sent=$4,auto=$4,tries=0,created=now()`, [id, code, auto ? '10 minutes' : '24 hours', auto]);
  touch(); if (!auto) await tellAdmin('زبون ينتظر كود التأكيد', `${x.name}، ${x.phone}. أرسل له الكود من صفحة الزبائن`);
}
const shortOf = v => { const s = latin(v).toUpperCase().replace(/[\s-]/g, ''); if (s && !/^[A-Z]{4}\d{4}$/.test(s)) bad('العنوان المختصر 4 حروف إنجليزية ثم 4 أرقام، مثل ABCD1234'); return s; };
const need = (u, ...roles) => { if (!u) bad('سجّل دخولك أولًا', 401); if (roles.length && !roles.includes(u.role)) bad('هذه الصفحة ليست لحسابك', 403); };
const int = v => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 2147483647) bad('غير موجود', 404); return n; };
// إنشاء حساب محل أو سائق: لو الرقم مسجل كزبون يتحول حسابه
async function staff(c, role, b) {
  const name = txt(b.person || b.name, 60, 'الاسم', true), phone = phoneOf(b.phone), pass = await hashPass(passOf(b.password));
  const old = (await c.query('select id,role from users where phone=$1', [phone])).rows[0];
  if (old && old.role !== 'customer') bad('هذا الجوال مسجل من قبل لمحل أو سائق أو إدارة');
  if (old) { await c.query('delete from sessions where user_id=$1', [old.id]); await c.query('update users set role=$1,name=$2,pass=$3,active=true where id=$4', [role, name, pass, old.id]); sess.clear(); return old.id; }
  return (await c.query('insert into users(role,name,phone,pass,area) values($1,$2,$3,$4,$5) returning id', [role, name, phone, pass, txt(b.area, 60)])).rows[0].id;
}
async function tx(f) { const c = await db.connect(); try { await c.query('begin'); const r = await f(c); await c.query('commit'); return r; } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); } }
const safeUrl = v => { const s = txt(v, 500); if (s && !/^https:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.[a-z.]+)\//.test(s)) bad('الصق رابط الموقع من خرائط قوقل'); return s; };

async function api(req, url, b) {
  const u = await auth(req), M = req.method, p = url.pathname.slice(5).split('/'), k = M + ' ' + p[0], ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  if (k === 'POST login') {
    const phone = phoneOf(b.phone); limit('l' + ip + phone, 8, 10); limit('p' + phone, 30, 10);
    const x = await one('select id,pass,active from users where phone=$1', [phone]);
    const ok = await checkPass(latin(b.password).slice(0, 100), x ? x.pass : dummy);
    if (!x || !ok) bad('رقم الجوال أو كلمة المرور غير صحيحة'); if (!x.active) bad('حسابك موقوف، تواصل مع الإدارة'); return login(x);
  }
  if (k === 'POST register') {
    limit('r' + ip, 40, 60);
    const name = txt(b.name, 60, 'اسمك', true), phone = phoneOf(b.phone), pass = await hashPass(passOf(b.password));
    const x = await one('insert into users(role,name,phone,pass,area,address) values($1,$2,$3,$4,$5,$6) on conflict(phone) do nothing returning id', ['customer', name, phone, pass, txt(b.area, 60), txt(b.address, 300)]);
    if (x) { await newCode(x.id); return login(x); }
    // رقم سُجّل ولم يؤكده أحد ولا عليه طلبات: يأخذه من يملك الجوال فعلًا
    const o = await one(`select id from users u where phone=$1 and role='customer' and active and not verified and not exists(select 1 from orders where customer_id=u.id)`, [phone]);
    if (!o) bad('هذا الجوال مسجل من قبل، سجّل دخولك');
    limit('g' + phone, 5, 60); await dropSessions(o.id); await q('update users set name=$1,pass=$2,area=$3 where id=$4', [name, pass, txt(b.area, 60), o.id]); await newCode(o.id); return login(o);
  }
  if (k === 'GET home') {
    const [a, shops] = await Promise.all([one(`select value from settings where key='areas'`),
      q(`select id,name,category,area,about,hours,image_id,mode,open from shops where active order by open desc, id`)]);
    return { areas: a.value, shops };
  }
  if (k === 'GET shop') {
    const s = await one(`select s.id,s.name,s.category,s.area,s.about,s.hours,s.image_id,s.mode,s.open,s.maps_url,u.phone from shops s join users u on u.id=s.owner_id where s.id=$1 and s.active`, [int(p[1])]);
    if (!s) bad('المحل غير موجود', 404); s.products = s.mode === 'text' ? [] : await q('select id,name,price,section,image_id,available from products where shop_id=$1 order by section,id', [s.id]); return s;
  }

  need(u);
  const mine = async () => { const x = await me(u.id); if (u.as) { x.role = 'customer'; x.as = u.as; delete x.shop; } return x; };
  if (k === 'GET notify') {
    const since = Number(url.searchParams.get('since') || 0);
    if (!busy.has(u.id)) busy.set(u.id, !!(await one(`select 1 where exists(select 1 from orders where customer_id=$1 and not status = any($2)) or ` + ({
      driver: `exists(select 1 from users where id=$1 and online) or exists(select 1 from orders where driver_id=$1 and not status = any($2)) or exists(select 1 from offers f join orders o on o.id=f.order_id where f.driver_id=$1 and o.driver_id is null and not o.status = any($2))`,
      shop: `exists(select 1 from shops where owner_id=$1 and (open or exists(select 1 from orders where shop_id=shops.id and not status = any($2))))`,
      admin: `exists(select 1 from users where id=$1 and online) or exists(select 1 from orders where not status = any($2))` }[u.as || u.role] || 'false'), [u.id, DONE])));
    return { rev, last: lastEv, active: busy.get(u.id), events: since ? (events.get(u.id) || []).filter(e => e.id > since) : [] };
  }
  if (k === 'GET me') return mine();
  if (k === 'POST track') { if ((u.as || u.role) !== 'driver') bad('هذه الصفحة ليست لحسابك', 403); return { active: await trackAdd(u.id, b.points) }; }
  if (k === 'GET track') {
    const id = int(p[1]), t = live.get(id);
    if (t) { if (!(u.role === 'admin' || (u.role === 'customer' && t.customer === u.id) || (u.role === 'driver' && t.driver === u.id))) bad('غير موجود', 404); return { live: true, now: t.now, dest: t.dest, path: u.role === 'admin' || [...live.values()].filter(x => x.driver === t.driver).length < 2 ? t.path : [], server: Date.now() }; }
    if (u.role !== 'admin') return { live: false };
    const x = await one('select t.data,o.lat,o.lng from tracks t join orders o on o.id=t.order_id where t.order_id=$1', [id]); return x ? { live: false, now: x.data.now, dest: x.lat == null ? null : { lat: x.lat, lng: x.lng }, path: x.data.path, server: Date.now() } : { live: false };
  }
  if (['verify', 'resend', 'phone'].includes(p[0])) {
    need(u, 'customer'); const x = await one('select u.verified,u.phone,c.code,c.sent,c.auto,c.tries,c.expires<now() old from users u left join codes c on c.user_id=u.id where u.id=$1', [u.id]);
    if (u.as || x.verified) return { verified: true };
    if (M === 'GET') { if (!x.code) { await newCode(u.id); return { phone: x.phone, sent: !!(await one('select sent from codes where user_id=$1', [u.id])).sent }; } return { phone: x.phone, sent: x.sent, old: x.old }; }
    if (k === 'POST resend') { limit('c' + u.id, 4, 60); await newCode(u.id); return {}; }
    if (k === 'POST phone') { limit('c' + u.id, 4, 60); const ph = phoneOf(b.phone); if (await one('select 1 from users where phone=$1 and id<>$2', [ph, u.id])) bad('هذا الجوال مسجل لحساب ثاني'); await q('update users set phone=$1 where id=$2', [ph, u.id]); await newCode(u.id); return {}; }
    if (k === 'POST verify') {
      const c = latin(b.code).replace(/\D/g, ''); if (c.length !== 6) bad('الكود 6 أرقام');
      const t = await one('update codes set tries=tries+1 where user_id=$1 and tries<5 and expires>now() returning code', [u.id]); if (!t) bad('انتهى الكود، اطلب كودًا جديدًا');
      if (!crypto.timingSafeEqual(Buffer.from(t.code), Buffer.from(c))) bad('الكود غير صحيح، تأكد منه');
      await q('update users set verified=true where id=$1', [u.id]); await q('delete from codes where user_id=$1', [u.id]); touch(); return { verified: true };
    }
  }
  // العنوان الوطني من الموقع، يعمل إذا وُضع مفتاح NA_KEY من api.address.gov.sa
  if (k === 'GET short') {
    if (!env.NA_KEY) return {}; const la = Number(url.searchParams.get('lat')), ln = Number(url.searchParams.get('lng')); if (!(Math.abs(la) <= 90 && Math.abs(ln) <= 180)) bad('الموقع غير صحيح'); limit('n' + u.id, 10, 60);
    try {
      const r = await fetch(`${env.NA_API || 'https://apina.address.gov.sa/NationalAddress/v3.1'}/address/address-geocode?language=A&format=JSON&encode=utf8&lat=${la}&long=${ln}&api_key=${encodeURIComponent(env.NA_KEY)}`, { signal: AbortSignal.timeout(9000) }), a = (await r.json()).Addresses?.[0] || {};
      const s = String(a.ShortAddress || a.shortAddress || '').toUpperCase(); return { short: /^[A-Z]{4}\d{4}$/.test(s) ? s : '', text: [a.BuildingNumber, a.Street, a.District].filter(Boolean).join('، ').slice(0, 200) };
    } catch (e) { console.error('NA', e.message); return {}; }
  }
  if (k === 'GET mystats') {
    const [w, sum, id] = u.role === 'driver' ? ['driver_id', 'fee', u.id] : u.role === 'shop' ? ['shop_id', 'total', u.shop_id] : ['customer_id', 'total', u.id];
    return one(`select count(*) filter (where status='done')::int done, count(*) filter (where not status = any($2))::int running, coalesce(sum(${sum}) filter (where status='done'),0)::float8 money from orders where ${w}=$1`, [id, DONE]);
  }
  if (k === 'POST logout') { await q('delete from sessions where hash=$1', [u.hash]); sess.delete(u.hash); return {}; }
  if (k === 'POST me') {
    if (b.password) { limit('w' + u.id, 8, 10); const x = await one('select pass from users where id=$1', [u.id]); if (!await checkPass(latin(b.old), x.pass)) bad('كلمة المرور الحالية غير صحيحة');
      await q('update users set pass=$1 where id=$2', [await hashPass(passOf(b.password)), u.id]); await q('delete from sessions where user_id=$1 and hash<>$2', [u.id, u.hash]); }
    else await q('update users set name=$1,area=$2,address=$3 where id=$4', [txt(b.name, 60, 'اسمك', true), txt(b.area, 60), txt(b.address, 300), u.id]);
    sess.clear(); return mine();
  }
  if (k === 'DELETE me') {
    need(u, 'customer'); if (u.as) bad('حذف هذا الحساب يكون عن طريق الإدارة'); if (await one('select 1 from orders where customer_id=$1 and not status = any($2)', [u.id, DONE])) bad('عندك طلب جاري، احذف الحساب بعد ما ينتهي');
    await dropSessions(u.id); await q('delete from tracks where order_id in (select id from orders where customer_id=$1)', [u.id]); await q(`update orders set address='',receiver='',short_address='',lat=null,lng=null,note='' where customer_id=$1`, [u.id]);
    await q(`update users set name='حساب محذوف',phone=$1,pass=$2,area='',address='',lat=null,lng=null,short_address='',active=false where id=$3`, ['x' + u.id, dummy, u.id]); return {};
  }
  if (k === 'POST online') { need(u, 'driver', 'admin'); await q('update users set online=$1 where id=$2', [!!b.online, u.id]); touch(); return me(u.id); }
  if (k === 'POST open') { need(u, 'shop'); await q('update shops set open=$1 where owner_id=$2', [!!b.open, u.id]); touch(); return me(u.id); }

  if (k === 'POST orders' && !p[1]) {
    need(u, 'customer');
    if (!u.as && !(await one('select verified from users where id=$1', [u.id])).verified) bad('أكّد رقم جوالك أولًا', 403);
    const s = await one('select * from shops where id=$1 and active', [int(b.shop)]);
    if (!s) bad('المحل غير موجود', 404); if (!s.open) bad('المحل مغلق الآن');
    if ((await one(`select count(*)::int n from orders where customer_id=$1 and status='new'`, [u.id])).n >= 5) bad('عندك طلبات كثيرة بانتظار الرد');
    const note = txt(b.note, 1000), items = []; let total = 0;
    if (Array.isArray(b.items) && b.items.length && s.mode !== 'text') {
      if (b.items.length > 60) bad('السلة كبيرة جدًا');
      for (const i of b.items) {
        const n = Number(i.qty); if (!Number.isInteger(n) || n < 1 || n > 99) bad('الكمية غير صحيحة');
        const pr = await one('select id,name,price from products where id=$1 and shop_id=$2 and available', [int(i.id), s.id]); if (!pr) bad('صنف في السلة لم يعد متوفرًا، حدّث السلة');
        items.push({ ...pr, qty: n }); total += pr.price * n;
      }
    } else if (s.mode === 'items') bad('اختر صنفًا واحدًا على الأقل');
    const written = b.written && s.mode !== 'items'; // طلب مكتوب: المحل يحدد المبلغ
    if (!items.length && !note) bad('اكتب طلبك');
    const priced = items.length && !written;
    const delivery = s.category !== 'carwash' && !!b.delivery;
    const area = txt(b.area, 60, 'الحي', delivery), address = txt(b.address, 300, 'وصف البيت', delivery);
    const short = delivery ? shortOf(b.short) : '';
    const receiver = delivery && String(b.receiver || '').trim() ? phoneOf(b.receiver) : '';
    const num = (v, m) => typeof v === 'number' && Math.abs(v) <= m ? v : null, lat = delivery ? num(b.lat, 90) : null, lng = delivery ? num(b.lng, 180) : null; if (delivery && (lat == null || lng == null)) bad('حدد مكان التوصيل على الخريطة');
    const o = await one(`insert into orders(customer_id,shop_id,delivery,items,note,total,area,address,lat,lng,history,receiver,short_address) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
      [u.id, s.id, delivery, JSON.stringify(items), note, priced ? Math.round(total * 100) / 100 : null, delivery ? area : '', delivery ? address : '', lat, lng, JSON.stringify([{ s: 'new', t: new Date().toISOString() }]), receiver, short]);
    if (delivery) await q('update users set area=$1,address=$2,lat=$3,lng=$4,short_address=$5 where id=$6', [area, address, lat, lng, short, u.id]);
    touch(); notify(s.owner_id, 'طلب جديد', `الطلب رقم ${o.id} من ${u.name}`, o.id); await tellAdmin('طلب جديد في التطبيق', `الطلب رقم ${o.id}: ${u.name} من ${s.name}`, o.id); return o;
  }
  if (k === 'GET orders' && !p[1]) {
    await sweep();
    let w, a;
    if (u.role === 'customer') [w, a] = ['o.customer_id=$1', [u.id]]; else if (u.role === 'shop') [w, a] = ['o.shop_id=$1', [u.shop_id]];
    else if (u.role === 'driver') [w, a] = [`(o.driver_id=$1 or (o.delivery and o.driver_id is null and o.status = any('{${POOL}}') and not $1 = any(o.declined) and o.customer_id<>$1))`, [u.id]]; else [w, a] = ['true', []];
    return (await q(OSEL + `where ${w} order by o.id desc limit ${u.role === 'admin' ? 500 : 150}`, a)).map(o => view(o, u));
  }
  if (p[0] === 'orders' && p[1]) {
    const get = async () => { const o = await one(OSEL + 'where o.id=$1', [int(p[1])]); return o; };
    const o = await get(); if (!o || !canSee(o, u)) bad('الطلب غير موجود أو أخذه سائق ثاني', 404);
    if (M === 'DELETE') { need(u, 'admin'); await q('delete from orders where id=$1', [o.id]); live.delete(o.id); for (const [k, a] of events) events.set(k, a.filter(e => e.order !== o.id)); touch(); return {}; }
    if (M === 'POST') { const act = Object.hasOwn(ACTIONS, p[2] || '') && ACTIONS[p[2]]; if (!act) bad('غير معروف', 404); need(u, act[0]); await act[1](o, u, b); const n = await get(); return canSee(n, u) ? view(n, u) : { gone: true }; }
    return view(o, u);
  }

  // المحل والإدارة: الأصناف
  if (p[0] === 'products') {
    need(u, 'shop', 'admin');
    const sid = u.role === 'shop' ? u.shop_id : int(url.searchParams.get('shop') || b.shop);
    if (M === 'GET') return q('select * from products where shop_id=$1 order by section,id', [sid]);
    const old = p[1] ? await one('select * from products where id=$1 and shop_id=$2', [int(p[1]), sid]) : null; if (p[1] && !old) bad('الصنف غير موجود', 404);
    if (M === 'DELETE') { await q('delete from products where id=$1', [old.id]); if (old.image_id) await q('delete from images where id=$1', [old.image_id]); return {}; }
    if ('toggle' in b) { await q('update products set available=not available where id=$1', [old.id]); return {}; }
    if (!old && (await one('select count(*)::int n from products where shop_id=$1', [sid])).n >= 500) bad('وصلت الحد الأعلى للأصناف');
    const v = [txt(b.name, 80, 'اسم الصنف', true), money(b.price, 'السعر'), txt(b.section, 40), await swapImage(b, old?.image_id || null)];
    if (old) await q('update products set name=$1,price=$2,section=$3,image_id=$4 where id=$5', [...v, old.id]); else await q('insert into products(name,price,section,image_id,shop_id) values($1,$2,$3,$4,$5)', [...v, sid]);
    return {};
  }

  // الإدارة
  need(u, 'admin');
  if (k === 'GET stats') return one(`select (select count(*)::int from orders where (created at time zone 'Asia/Riyadh')::date=(now() at time zone 'Asia/Riyadh')::date) today,
    (select count(*)::int from orders where not status = any($1)) running, (select count(*)::int from orders where problem) problems, (select count(*)::int from codes c join users cu on cu.id=c.user_id where not cu.verified and not c.sent and c.expires>now()) codes, (select count(*)::int from shops where active) shops,
    (select count(*)::int from users where role='driver' and active) drivers, (select count(*)::int from users where role='driver' and active and online) online, (select count(*)::int from users where role='customer' and active) customers`, [DONE]);
  if (k === 'GET shops') return q('select s.*,u.phone,u.name person from shops s join users u on u.id=s.owner_id order by s.id desc');
  if (k === 'POST shops') {
    if (!CATS.includes(b.category)) bad('اختر نوع المحل'); if (!['items', 'text', 'both'].includes(b.mode)) bad('اختر طريقة الطلب');
    const v = [txt(b.name, 80, 'اسم المحل', true), b.category, txt(b.area, 60), safeUrl(b.maps_url), txt(b.about, 200), txt(b.hours, 80), b.mode];
    if (p[1]) {
      const s = await one('select * from shops where id=$1', [int(p[1])]); if (!s) bad('المحل غير موجود', 404);
      const phone = phoneOf(b.phone); if (await one('select 1 from users where phone=$1 and id<>$2', [phone, s.owner_id])) bad('هذا الجوال مسجل لحساب ثاني');
      const pw = b.password ? await hashPass(passOf(b.password)) : null;
      await q('update shops set name=$1,category=$2,area=$3,maps_url=$4,about=$5,hours=$6,mode=$7,image_id=$8,active=$9 where id=$10', [...v, await swapImage(b, s.image_id), b.active !== false, s.id]);
      await q('update users set phone=$1,name=$2,active=$3,pass=coalesce($4,pass) where id=$5', [phone, txt(b.person || b.name, 60), b.active !== false, pw, s.owner_id]);
      if (pw || b.active === false) await dropSessions(s.owner_id); sess.clear(); touch(); return { id: s.id };
    }
    const img = await swapImage(b, null);
    const r = await tx(async c => { const uid = await staff(c, 'shop', b); return (await c.query('insert into shops(name,category,area,maps_url,about,hours,mode,image_id,owner_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id', [...v, img, uid])).rows[0]; });
    touch(); return r;
  }
  if (k === 'GET users') return q(`select u.id,u.role,u.name,u.phone,u.area,u.active,u.online,u.verified,c.code,c.sent code_sent,c.auto code_auto,(select count(*)::int from orders o where (case when u.role='driver' then o.driver_id else o.customer_id end)=u.id and o.status='done') done
    from users u left join codes c on c.user_id=u.id and c.expires>now() and not u.verified where role=$1 and phone not like 'x%' order by id desc limit 500`, [url.searchParams.get('role') === 'driver' ? 'driver' : 'customer']);
  // حذف كل الطلبات أثناء التجارب: يبقى المحلات والأصناف والسائقون والزبائن
  if (k === 'POST wipe') {
    limit('x' + u.id, 8, 10); const x = await one('select pass from users where id=$1', [u.id]); if (!await checkPass(latin(b.password).slice(0, 100), x.pass)) bad('كلمة المرور غير صحيحة');
    const n = (await one('select count(*)::int n from orders')).n; await q('truncate orders restart identity cascade'); live.clear(); events.clear(); touch(); return { n };
  }
  if (k === 'POST codesent') { const x = await one('update codes set sent=true where user_id=$1 returning user_id', [int(p[1])]); if (!x) bad('الزبون أكّد رقمه أو انتهى الكود', 409); touch(); notify(x.user_id, 'وصلك كود التأكيد', 'افتح واتساب وانسخ الكود من رسالة الإدارة'); return {}; }
  if (k === 'POST drivers') { const id = await tx(c => staff(c, 'driver', b)); return { id }; }
  if (k === 'POST users') {
    const x = await one(`select * from users where id=$1 and role in ('driver','customer')`, [int(p[1])]); if (!x) bad('الحساب غير موجود', 404);
    if (b.password) await q('update users set pass=$1 where id=$2', [await hashPass(passOf(b.password)), x.id]);
    if ('active' in b) await q('update users set active=$1,online=false where id=$2', [!!b.active, x.id]);
    await dropSessions(x.id); touch(); return {};
  }
  if (k === 'POST areas') {
    const a = [...new Set((Array.isArray(b.areas) ? b.areas : []).map(x => txt(x, 60)).filter(Boolean))].slice(0, 100); if (!a.length) bad('اكتب حيًا واحدًا على الأقل');
    await q(`update settings set value=$1 where key='areas'`, [JSON.stringify(a)]); return a;
  }
  bad('غير موجود', 404);
}

// ---- الملفات
const FILES = {};
for (const [f, t] of Object.entries({ 'index.html': 'text/html; charset=utf-8', 'app.js': 'text/javascript; charset=utf-8', 'icons.js': 'text/javascript; charset=utf-8', 'style.css': 'text/css; charset=utf-8', 'font-ar.woff2': 'font/woff2', 'font-lat.woff2': 'font/woff2', 'font-title.woff2': 'font/woff2', 'leaflet.js': 'text/javascript; charset=utf-8', 'leaflet.css': 'text/css; charset=utf-8', 'icon.png': 'image/png', 'manifest.json': 'application/manifest+json' })) {
  if (!fs.existsSync(path.join(__dirname, f))) { console.warn('ملف ناقص في المستودع:', f); continue; }
  const d = fs.readFileSync(path.join(__dirname, f)); FILES['/' + (f === 'index.html' ? '' : f)] = { d, t, tag: '"' + sha(d).slice(0, 16) + '"', gz: /text|json/.test(t) ? zlib.gzipSync(d) : null };
}
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" };
const body = req => new Promise((ok, no) => { let n = 0; const c = []; req.on('data', d => { n += d.length; if (n > 700000) { no(new Err(413, 'الملف كبير')); req.destroy(); } else c.push(d); }); req.on('end', () => { try { const j = c.length ? JSON.parse(Buffer.concat(c)) : {}; ok(j && typeof j === 'object' ? j : {}); } catch { no(new Err(400, 'بيانات غير صالحة')); } }); req.on('error', no); });

http.createServer(async (req, res) => {
  const send = (code, d, h) => { res.writeHead(code, { ...HEAD, ...h }); res.end(d); };
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') return send(200, 'ok');
    if (url.pathname.startsWith('/api/')) {
      const b = req.method === 'POST' || req.method === 'DELETE' ? await body(req) : {};
      const s = Buffer.from(JSON.stringify(await api(req, url, b) ?? {})), gz = s.length > 1500 && /gzip/.test(req.headers['accept-encoding'] || '');
      return send(200, gz ? zlib.gzipSync(s) : s, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(gz && { 'Content-Encoding': 'gzip' }) });
    }
    const im = /^\/img\/([0-9a-f]{18})$/.exec(url.pathname);
    if (im) {
      let d = imgs.get(im[1]);
      if (!d) { d = (await one('select data from images where id=$1', [im[1]]))?.data; if (!d) return send(404, ''); if (imgBytes > 6e7) { imgs.clear(); imgBytes = 0; } imgs.set(im[1], d); imgBytes += d.length; }
      return send(200, d, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' });
    }
    const f = Object.hasOwn(FILES, url.pathname) && FILES[url.pathname]; if (!f) return send(404, 'غير موجود', { 'Content-Type': 'text/plain; charset=utf-8' });
    if (req.headers['if-none-match'] === f.tag) return send(304, '');
    const gz = f.gz && /gzip/.test(req.headers['accept-encoding'] || '');
    send(200, gz ? f.gz : f.d, { 'Content-Type': f.t, ETag: f.tag, 'Cache-Control': 'no-cache', ...(gz && { 'Content-Encoding': 'gzip' }) });
  } catch (e) {
    if (!(e instanceof Err)) console.error(e);
    if (!res.headersSent) send(e instanceof Err ? e.code : 500, JSON.stringify({ error: e instanceof Err ? e.message : 'حصل خطأ في السيرفر، جرب مرة ثانية' }), { 'Content-Type': 'application/json; charset=utf-8' });
  }
}).listen(env.PORT || 3000, async () => {
  try {
    dummy = await hashPass(crypto.randomBytes(12).toString('hex'));
    await db.query(SCHEMA); await trackLoad();
    if (env.ADMIN_PHONE && env.ADMIN_PASSWORD) await q(`insert into users(role,name,phone,pass) values('admin','الإدارة',$1,$2) on conflict(phone) do update set role='admin',pass=$2,active=true`, [phoneOf(env.ADMIN_PHONE), await hashPass(passOf(env.ADMIN_PASSWORD))]);
    else console.warn('ضع ADMIN_PHONE و ADMIN_PASSWORD لإنشاء حساب الإدارة');
    console.log('مشاوير الليث شغال');
  } catch (e) { console.error('تعذر التشغيل:', e.message); process.exit(1); }
});
