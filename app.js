'use strict';
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const P = n => `<svg class="art" viewBox="0 0 96 96" aria-hidden="true">${ART[n]}</svg>`;
const dayPart = () => { const h = new Date().getHours(); return h >= 4 && h < 7 ? 'dawn' : h >= 7 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night'; };
// ساحل الليث: السماء تتغير حسب الوقت
const scene = (inner, cls = '') => `<header class="scene ${dayPart()} ${cls}"><svg class="view" viewBox="0 0 390 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><g class="stars"><circle cx="40" cy="26" r="1.500"/><circle cx="92" cy="58" r="1"/><circle cx="150" cy="20" r="1.200"/><circle cx="214" cy="46" r="1.500"/><circle cx="262" cy="16" r="1"/><circle cx="330" cy="36" r="1.400"/><circle cx="366" cy="66" r="1"/></g><circle class="sun" cx="92" cy="92" r="25"/><path class="far" d="M0 116l34-20 28 12 40-26 34 22 44-14 40 22 52-30 38 22 36-14 44 24v26H0z"/><path class="near" d="M210 130c30-14 70-18 180-16v24H210z"/><g class="palm"><path d="M338 118c1-16 0-26-4-38M366 120c0-12 1-20 4-28" fill="none" stroke-width="3.500" stroke-linecap="round"/><path d="M334 80c-9-7-19-5-24 3 9-3 16-2 24-3zm0 0c-3-10-12-14-20-11 9 2 14 5 20 11zm0 0c3-10 13-13 20-9-9 1-14 4-20 9zm0 0c9-5 19-1 22 7-8-4-14-5-22-7zM370 92c-7-5-14-3-18 3 7-2 12-2 18-3zm0 0c-2-8-9-10-15-8 7 1 11 4 15 8zm0 0c2-7 10-10 15-7-7 1-11 3-15 7zm0 0c7-3 14 0 16 6-6-3-10-4-16-6z"/></g><path class="sea1" d="M0 126h390v44H0z"/><g class="glint"><path d="M70 133h44M80 140h24M62 147h18M100 147h26"/></g><svg class="dhow" x="150" y="68" width="72" height="72" viewBox="0 0 96 96">${ART.boat}</svg><path class="sea2" d="M0 142c33-10 65-10 98 0s65 10 98 0 65-10 98 0 65 10 98 0v28H0z"/><path class="shore" d="M0 158c33-9 65-9 98 0s65 9 98 0 65-9 98 0 65 9 98 0v14H0z"/></svg><div class="say">${inner}</div></header>`;
const sar = n => `<span class="price num">${Number(n).toLocaleString('en', { maximumFractionDigits: 2 })} ريال</span>`;
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const CAT = { market: ['سوبر ماركت وبقالات', 'سوبر ماركت'], restaurant: ['مطاعم', 'مطعم'], cafe: ['بوفيهات وكافتيريا', 'بوفيه'], laundry: ['مغاسل ملابس', 'مغسلة ملابس'], carwash: ['مغاسل سيارات', 'مغسلة سيارات'] };
const ST = { new: ['بانتظار المحل', 'warn'], quoted: ['بانتظار موافقة الزبون', 'warn'], waiting: ['بانتظار استلام الملابس', ''], collected: ['الملابس في الطريق للمغسلة', ''], preparing: ['قيد التجهيز', ''], ready: ['جاهز', 'ok'], onway: ['في الطريق', 'ok'], delivered: ['بانتظار تأكيد الاستلام', 'warn'], done: ['تم', 'ok'], rejected: ['اعتذر المحل', 'bad'], cancelled: ['ملغي', 'bad'] };
const DONE = ['done', 'rejected', 'cancelled'];
let token = store.get('token'), me = null, home = null, cart = store.get('cart') || { shop: null, items: {} }, last = 0, rev = 0, form = {}, cur = {}, timer, route = '';

async function api(p, b, m) {
  let r, j;
  try { r = await fetch('/api/' + p, { method: m || (b ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }), ...(store.get('as') && { 'X-As': 'customer' }) }, body: b ? JSON.stringify(b) : undefined }); j = await r.json(); }
  catch { throw new Error('ما قدرنا نوصل للسيرفر، تأكد من الإنترنت'); }
  if (r.status === 401 && token) { signOut(); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'حصل خطأ'), { code: r.status });
  return j;
}
function toast(t, body, order, err) {
  const e = document.createElement(order ? 'button' : 'div'); if (err) e.className = 'e';
  e.innerHTML = body ? `<b>${esc(t)}</b>${esc(body)}` : esc(t); if (order) e.onclick = () => { go('order/' + order); e.remove(); };
  $('#toast').append(e); setTimeout(() => e.remove(), order ? 6000 : 3000); while ($('#toast').children.length > 3) $('#toast').firstChild.remove();
}
const fail = e => toast(e.message, '', 0, 1);
const go = h => { if (location.hash === '#' + h) draw(); else location.hash = h; };
const watch = () => { try { if (window.Native && token) Native.watch(token); } catch {} };
function signIn(r) { store.set('as', null); token = r.token; store.set('token', token); me = r.user; last = 0; watch(); }
function signOut() { store.set('as', null); token = null; me = null; store.set('token', null); try { window.Native && Native.stop(); } catch {} go('login'); }

// ---- النافذة السفلية
const sheet = h => { $('#sheet').innerHTML = `<div role="dialog" aria-modal="true" class="stack">${h}</div>`; $('#sheet').hidden = false; };
const shut = () => { stopGps(); $('#sheet').hidden = true; $('#sheet').innerHTML = ''; };
let yes = null;
const ask = (t, p, ok, f, badBtn) => { yes = f; sheet(`<h2>${t}</h2><p class="mut">${p}</p><div class="btns"><button class="btn ${badBtn ? 'bad' : ''}" data-a="yes">${ok}</button><button class="btn sec" data-a="shut">رجوع</button></div>`); };
window.appBack = () => { if (!$('#sheet').hidden) { shut(); return true; } const root = ['', 'home', 'orders', 'me', 'pool', 'products', 'shops', 'drivers', 'more']; if (['', 'choose', start()].includes(route)) return false; if (root.includes(route)) go(start()); else history.length > 1 ? history.back() : go(start()); return true; };

const setAs = async v => { store.set('as', v ? 1 : null); try { me = await api('me'); } catch (e) { store.set('as', v ? null : 1); throw e; } };
const BACK = { admin: ['gear', 'الإدارة'], driver: ['truck', 'سائق'], shop: ['store', 'محلي'] };
const start = () => !me || me.role === 'customer' ? 'home' : me.role === 'driver' ? 'pool' : 'orders';
const NAV = { guest: [['home', 'home', 'الرئيسية'], ['cart', 'cart', 'السلة'], ['login', 'me', 'دخول']], customer: [['home', 'home', 'الرئيسية'], ['cart', 'cart', 'السلة'], ['orders', 'orders', 'طلباتي'], ['me', 'me', 'حسابي']],
  shop: [['orders', 'orders', 'الطلبات'], ['products', 'box', 'الأصناف'], ['me', 'store', 'محلي']], driver: [['pool', 'bell', 'المتاحة'], ['orders', 'truck', 'مشاويري'], ['me', 'me', 'حسابي']],
  admin: [['orders', 'orders', 'الطلبات'], ['shops', 'store', 'المحلات'], ['drivers', 'truck', 'السائقون'], ['more', 'gear', 'المزيد']] };
const cartN = () => Object.values(cart.items).reduce((a, b) => a + b, 0);
function nav() {
  $('#nav').hidden = route === 'choose';
  $('#nav').innerHTML = NAV[me ? me.role : 'guest'].map(([h, i, t]) => `<button data-go="${h}" class="${route === h ? 'on' : ''}" ${route === h ? 'aria-current="page"' : ''}>${I(i)}${t}${h === 'cart' && cartN() ? `<i>${cartN()}</i>` : ''}</button>`).join('') + (me?.as ? `<button data-a="asback">${I(BACK[me.as][0])}${BACK[me.as][1]}</button>` : me?.role === 'driver' ? `<button data-a="ascust">${I('cart')}زبون</button>` : '');
}
const bar = (t, back = true, extra = '') => `<header class="bar ${back ? '' : 'main'}">${back ? `<button class="ib" data-a="back" aria-label="رجوع">${I('back')}</button>` : ''}<h1>${t}</h1>${extra}</header>`;
const empty = (i, t, p, b = '') => `<div class="empty"><span class="isle">${P(ART[i] ? i : 'boat')}</span><h2>${t}</h2><p>${p}</p>${b}</div>`;
const pic = (img, cat, icon) => `<span class="t ${cat}">${img ? `<img src="/img/${esc(img)}" alt="" loading="lazy">` : icon ? I(icon) : P(cat)}</span>`;
const field = (l, n, v = '', o = '', small = '') => `<label class="f">${l} ${small && `<small>${small}</small>`}<input class="in" name="${n}" value="${esc(v)}" ${o}></label>`;
const areaSel = (v = '') => `<label class="f">الحي أو المركز<select class="in" name="area">${[...new Set([v, ...home.areas])].filter(Boolean).map(a => `<option ${a === v ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>`;
const PHONE = 'type="tel" inputmode="tel" dir="ltr" placeholder="05xxxxxxxx" autocomplete="tel" required';
const time = t => new Date(t).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

const shopCard = s => `<button class="card shop ${s.open ? '' : 'closed'}" data-go="shop/${s.id}">${pic(s.image_id, s.category)}<span class="sp"><h3>${esc(s.name)}</h3><span class="mut">${esc([CAT[s.category][1], s.area].filter(Boolean).join('، '))}</span>${s.hours ? `<span class="mut hrs">${I('clock')}${esc(s.hours)}</span>` : ''}</span><span class="tag ${s.open ? 'ok' : ''}">${s.open ? 'مفتوح' : 'مغلق'}</span></button>`;
const asking = o => o.ask && !o.ask.no;
const stopGps = () => { if (cur.gps != null) navigator.geolocation.clearWatch(cur.gps); clearTimeout(cur.gpsEnd); cur.gps = null; };
const canAsk = o => ['waiting', 'preparing', 'ready'].includes(o.status) && !(o.category === 'laundry' && o.delivery && o.status !== 'waiting') && !asking(o);
// بطاقة طلب الإلغاء أو حذف الأصناف
const askCard = o => {
  const r = me.role, a = o.ask, B = (v, t, c = '') => `<button class="btn ${c}" data-a="act" data-v="${v}">${t}</button>`;
  if (DONE.includes(o.status)) return '';
  if (asking(o)) {
    const what = a.type === 'cancel' ? 'إلغاء الطلب كامل' : a.type === 'note' ? `<span style="white-space:pre-wrap">${esc(a.note)}</span>${a.total != null ? `<br>السعر بعد التعديل ${sar(a.total)}` : ''}` : `${esc(a.text)}. المبلغ يصير ${sar(a.total)}`;
    const mine = r === 'customer', priced = a.type === 'note' && a.total != null;
    return `<div class="card note"><h2>${mine ? (priced ? 'وافق على سعر التعديل' : 'بانتظار رد المحل') : priced ? 'بانتظار موافقة الزبون' : a.type === 'cancel' ? 'الزبون يطلب الإلغاء' : 'الزبون يطلب تعديلًا'}</h2><p>${what}</p>${r === 'shop' && !priced ? `<div class="btns">${a.type === 'note' ? '<button class="btn" data-a="askprice">تحديد السعر</button>' : B('ask_ok', 'موافق')}<button class="btn sec" data-a="askno">ما يمكن</button></div>` : mine ? `<div class="btns">${priced ? B('ask_accept', 'موافق') : ''}${B('ask_undo', 'تراجعت، خلوه مثل ما هو', 'sec')}</div>` : ''}</div>`;
  }
  if (r !== 'customer') return '';
  const no = a?.no && canAsk(o) ? `<div class="card note"><h3>اعتذر المحل عن ${a.type === 'cancel' ? 'الإلغاء' : 'التعديل'}</h3><p>${esc(a.reason)}</p></div>` : '';
  if (o.status === 'onway' && o.delivery) return '<p class="mut" style="text-align:center">السائق استلم الطلب، وما يقبل أي تعديل الآن.</p>';
  if (['new', 'quoted'].includes(o.status)) return `<button class="btn sec w" data-a="edit">${I('edit')}تعديل الطلب، إضافة أو حذف</button>`;
  if (!canAsk(o)) return '';
  return `${no}<div class="btns" style="margin-top:12px"><button class="btn sec" data-a="edit">${I('edit')}تعديل الطلب</button><button class="btn bad" data-a="act" data-v="ask">${I('x')}إلغاء الطلب</button></div>`;
};
// عروض السائقين
const offersCard = o => {
  if (!['customer', 'admin'].includes(me.role) || !o.delivery || o.driver_name || !['waiting', 'preparing', 'ready'].includes(o.status)) return '';
  if (!o.offers.length) return me.role === 'admin' ? '' : `<div class="card row"><span class="t driver">${P('driver')}</span><span class="sp"><h3>وصل طلبك للسائقين</h3><span class="mut">عروضهم وأسعارهم بتظهر لك هنا.</span></span></div>`;
  return `<div class="card offers"><h2>${me.role === 'admin' ? 'عروض السائقين' : 'اختر السائق'}</h2>${o.offers.map((f, i) => `<div class="line"><span class="ava sm">${esc(f.name.trim()[0])}</span><div class="sp"><h3>${esc(f.name)}</h3><span class="mut num">${f.done ? f.done + ' مشوار مكتمل' : 'سائق جديد'}${i === 0 && o.offers.length > 1 && f.fee < o.offers[1].fee ? '، الأقل سعرًا' : ''}</span></div><b class="big num">${f.fee}<small> ريال</small></b><div class="btns">${me.role === 'customer' ? `<button class="btn sm" data-a="choose" data-id="${f.driver}">أختاره</button>` : ''}<a class="btn sec sm" href="tel:${f.phone}">${I('phone')}اتصال</a></div></div>`).join('')}</div>`;
};
// ---- الخريطة
const PIN = '<svg viewBox="0 0 32 42" width="38" height="50" aria-hidden="true"><path d="M16 41C16 41 30 26 30 15A14 14 0 0 0 2 15C2 26 16 41 16 41z" fill="#C4421B" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15" r="5.500" fill="#fff"/></svg>';
let lf; const leaflet = () => lf ||= new Promise((ok, no) => { const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = '/leaflet.css'; const s = document.createElement('script'); s.src = '/leaflet.js'; s.onload = ok; s.onerror = () => { lf = null; no(new Error('ما قدرنا نفتح الخريطة، تأكد من الإنترنت')); }; document.head.append(c, s); });
const newMap = (el, lat, lng, z, live) => { const m = L.map(el, { zoomControl: live, attributionControl: true, dragging: live, touchZoom: live, scrollWheelZoom: live, doubleClickZoom: live, boxZoom: false, keyboard: live }).setView([lat, lng], z); m.attributionControl.setPrefix(false); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' }).addTo(m); setTimeout(() => el.isConnected && m.invalidateSize(), 250); return m; };
// ---- تتبع السائق على الخريطة
const ago = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 50 ? 'الآن' : s < 90 ? 'قبل دقيقة' : s < 3600 ? `قبل ${Math.round(s / 60)} دقيقة` : 'قبل أكثر من ساعة'; };
const dist = d => d < 1 ? Math.max(50, Math.round(d * 20) * 50) + ' متر' : d.toFixed(d < 10 ? 1 : 0) + ' كم';
const trackBox = o => (me.role === 'customer' && o.status === 'onway') || (me.role === 'admin' && o.driver_name && ['onway', 'delivered', 'done'].includes(o.status)) ? `<div id="track" data-id="${o.id}"></div>`
  : me.role === 'driver' && o.status === 'onway' ? `<div class="card row" id="share" data-id="${o.id}">${I('pin')}<span class="sp"><h3>موقعك يظهر للزبون</h3><span class="mut">لين تسلّم الطلب، ثم يوقف لحاله</span></span></div>` : '';
async function trackTick() {
  clearTimeout(cur.tkTimer); const box = $('#track'), share = $('#share'), id = (box || share)?.dataset.id; if (!id) return; cur.tkTimer = setTimeout(trackTick, 10000); if (document.hidden) return;
  let r; try { r = await api('track/' + id); } catch { return; }
  if (share && share.isConnected) { const off = !r.now || r.server - r.now.t > 120000; share.className = 'card row ' + (off ? 'note' : ''); share.innerHTML = off ? `${I('pin')}<span class="sp"><h3>موقعك ما يوصل للزبون</h3><span class="mut">شغّل الموقع (GPS) ثم اضغط الزر</span></span><button class="btn sm" data-a="share">تشغيل</button>` : `${I('pin')}<span class="sp"><h3>موقعك يظهر للزبون</h3><span class="mut">لين تسلّم الطلب، ثم يوقف لحاله</span></span>`; return; }
  if (!box || !box.isConnected) return; const o = cur.order, k = cur.tk; if (!k || k.id !== id) return;
  if (!r.now) { k.el.hidden = !r.live; k.txt.textContent = 'ننتظر أول موقع من جوال السائق…'; k.box.hidden = true; return; }
  k.el.hidden = false; k.box.hidden = false; await leaflet(); const L_ = [r.now.lat, r.now.lng], left = r.dest ? km(r.now, r.dest) : null, old = r.server - r.now.t;
  if (!k.map) { k.map = newMap(k.box, ...L_, 15, true); k.line = L.polyline([], { color: '#C4421B', weight: 5, opacity: .8 }).addTo(k.map); if (r.dest) L.marker([r.dest.lat, r.dest.lng], { interactive: false, icon: L.divIcon({ className: 'mk', html: PIN, iconSize: [38, 50], iconAnchor: [19, 49] }) }).addTo(k.map); k.car = L.marker(L_, { interactive: false, zIndexOffset: 500, icon: L.divIcon({ className: 'mk', html: `<span class="car driver">${P('driver')}</span>`, iconSize: [48, 48], iconAnchor: [24, 24] }) }).addTo(k.map); k.map.on('dragstart', () => { k.free = true; }); }
  k.car.setLatLng(L_); k.line.setLatLngs(r.path.map(p => [p[0], p[1]]).concat(r.live ? [L_] : []));
  if (!k.free) { const b = L.latLngBounds([L_]); if (r.dest) b.extend([r.dest.lat, r.dest.lng]); if (!r.live) r.path.forEach(p => b.extend([p[0], p[1]])); k.map.fitBounds(b, { padding: [44, 56], maxZoom: 16, animate: false }); }
  k.ttl.textContent = r.live ? `السائق ${o.driver_name} في الطريق` : `مسار السائق ${o.driver_name}`;
  k.txt.textContent = !r.live ? 'المسار محفوظ 7 أيام، ثم ينحذف.' : `${left == null ? '' : `باقي ${dist(left)} تقريبًا خط مستقيم. `}آخر تحديث ${ago(old)}${old > 180000 ? '، ممكن شبكة السائق ضعيفة' : ''}`;
}
function mountTrack() {
  const box = $('#track'); if (!box) { if (cur.tk) { cur.tk.map?.remove(); cur.tk = null; } return trackTick(); }
  const id = box.dataset.id; if (!cur.tk || cur.tk.id !== id) { cur.tk?.map?.remove(); const el = document.createElement('div'); el.className = 'card'; el.innerHTML = `<h2></h2><p class="mut"></p><div class="mapwrap" style="margin-top:10px"><div class="map trackmap"></div></div>`; cur.tk = { id, el, ttl: el.querySelector('h2'), txt: el.querySelector('p'), box: el.querySelector('.map') }; cur.tk.ttl.textContent = 'تتبع السائق'; cur.tk.txt.textContent = 'لحظة…'; cur.tk.box.hidden = true; el.hidden = me.role === 'admin'; }
  box.append(cur.tk.el); cur.tk.map?.invalidateSize(); trackTick();
}
// جوال السائق يرسل موقعه: من التطبيق في الخلفية، ومن المتصفح ما دامت الصفحة مفتوحة
function shareStart() {
  try { if (window.Native?.track) return Native.track(); } catch {}
  if (cur.shareW != null || !navigator.geolocation) return; let at = 0;
  cur.shareW = navigator.geolocation.watchPosition(async p => { if (Date.now() - at < 10000) return; at = Date.now(); try { const r = await api('track', { points: [{ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() }] }); if (!r.active) { navigator.geolocation.clearWatch(cur.shareW); cur.shareW = null; } } catch {} }, e => { if (e.code === 1) { navigator.geolocation.clearWatch(cur.shareW); cur.shareW = null; toast('اسمح للتطبيق بالموقع عشان يتابعك الزبون'); } }, { enableHighAccuracy: true, maximumAge: 5000 });
}
async function mountMaps() { const all = [...document.querySelectorAll('.map[data-lat]:not([data-on])')]; if (!all.length) return; try { await leaflet(); } catch { return; } for (const el of all) { if (!el.isConnected || el.dataset.on) continue; el.dataset.on = 1; newMap(el, +el.dataset.lat, +el.dataset.lng, 16, false); } }
const mapView = (lat, lng) => `<div class="mapwrap"><div class="map" data-lat="${lat}" data-lng="${lng}" role="img" aria-label="موقع التوصيل على الخريطة"></div><span class="pinfix">${PIN}</span></div>`;
// بُعد الزبون عن السائق، خط مستقيم
const km = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const farText = o => { if (!cur.here || o.lat == null) return ''; const d = km(cur.here, o); return `${d < 1 ? Math.max(50, Math.round(d * 20) * 50) + ' متر' : d.toFixed(d < 10 ? 1 : 0) + ' كم'} عنك تقريبًا، والطريق أطول`; };
const locate = loud => { if (!navigator.geolocation || (cur.here && Date.now() - cur.here.t < 180000 && !loud)) return; if (cur.finding) return; cur.finding = true; navigator.geolocation.getCurrentPosition(p => { cur.finding = false; cur.here = { lat: p.coords.latitude, lng: p.coords.longitude, t: Date.now() }; if (['pool', 'order'].includes(route) && $('#sheet').hidden) draw(true); }, () => { cur.finding = false; if (loud) toast('شغّل الموقع واسمح للتطبيق عشان نحسب المسافة'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 120000 }); };
const farBtn = o => o.lat == null ? '<p class="mut">الزبون ما حدد موقعه على الخريطة.</p>' : farText(o) ? `<p style="margin-top:8px"><b>يبعد ${farText(o)}</b></p>` : `<button class="btn sec sm" style="margin-top:10px" data-a="far">${I('pin')}كم يبعد الزبون عني؟</button>`;
const spot = () => form.lat != null ? `<p class="mut" style="margin-bottom:6px">${form.spot ? 'مكان التوصيل' : 'هذا آخر مكان وصلنا له طلبك، غيّره إذا الطلب لمكان ثاني'}</p>${mapView(form.lat, form.lng)}<button type="button" class="btn sec w" style="margin-top:10px" data-a="pickmap">${I('edit')}تغيير المكان</button>` : `<button type="button" class="btn sec w" data-a="pickmap">${I('pin')}حدد المكان على الخريطة</button>`;
// خطوة المحل قبل تسليم الطلب: ملف الأصناف والأسعار على واتساب الزبون
const billCard = o => {
  if (me.role !== 'shop' || o.total == null || ['cancelled', 'rejected'].includes(o.status)) return '';
  const card = (t, p, b, red) => `<div class="card ${red ? '' : 'note'}" ${red ? 'style="background:#FBE6E4"' : ''}><h2>${t}</h2><p>${p}</p><button class="btn w" style="background:#1B7A4B;margin-top:12px" data-a="pdfnow">${I('chat')}${b}</button></div>`;
  if (o.bill_stale) return card('أرسل الملف المعدّل للزبون', 'الطلب تغيّر بعد ما أرسلت ملفه. ما يتسلّم الطلب قبل ما ترسل الملف الجديد.', 'إرسال الملف المعدّل', 1);
  const due = ['onway', 'delivered'].includes(o.status) || (o.status === 'done' && Date.now() - new Date(o.updated) < 864e5);
  if (!due) return '';
  return o.bill_sent ? `<div class="card row"><span class="tag ok">تم</span><span class="sp">فتحت واتساب لإرسال ملف الطلب للزبون</span><button class="btn sec sm" data-a="pdfnow">أعد الإرسال</button></div>`
    : card('أرسل ملف الطلب للزبون', `${o.delivery ? 'السائق استلم الطلب' : 'الزبون استلم طلبه'}. أرسل له ملف PDF بالأصناف والأسعار.`, 'أرسله على واتساب الزبون');
};
const flow = o => !o.delivery ? ['new', 'preparing', 'ready', 'delivered', 'done'] : o.category === 'laundry' ? ['new', 'waiting', 'collected', 'preparing', 'ready', 'onway', 'delivered', 'done'] : ['new', 'preparing', 'ready', 'onway', 'delivered', 'done'];
// رحلة الطلب: السنبوك يبحر من المحل إلى البيت
const voyage = o => { if (['rejected', 'cancelled'].includes(o.status)) return ''; const l = flow(o), i = o.status === 'quoted' ? .5 : l.indexOf(o.status), p = Math.round(i / (l.length - 1) * 100); return `<span class="voy" role="img" aria-label="${esc(ST[o.status][0])}">${I('store')}<span class="sail" style="--p:${p}%"><i></i><b></b>${P('boat')}</span>${I(o.delivery ? 'home' : 'check')}</span>`; };
const orderCard = o => { const n = me.role === 'customer' && o.offers?.length, s = o.problem ? ['بلاغ مشكلة', 'bad'] : asking(o) ? [o.ask.type === 'cancel' ? 'طلب إلغاء' : 'طلب تعديل', 'warn'] : n ? [n === 1 ? 'عرض توصيل' : n === 2 ? 'عرضين توصيل' : n + ' عروض توصيل', 'warn'] : ST[o.status], live = !DONE.includes(o.status); return `<button class="card ord ${live ? 'live' : ''}" data-go="order/${o.id}"><span class="row">${pic(o.shop_image, o.category)}<span class="sp"><h3>${esc(me.role === 'shop' ? o.customer_name : o.shop_name)}</h3><span class="mut num">رقم ${o.id}، ${time(o.created)}</span>${me.role === 'admin' ? `<span class="mut" style="display:block">${esc(o.customer_name)}${o.driver_name ? '، السائق ' + esc(o.driver_name) : ''}</span><span hidden>${esc([o.customer_phone, o.shop_phone, o.driver_phone].join(' '))}</span>` : ''}</span><span class="end"><span class="tag ${s[1]}">${s[0]}</span>${o.total != null ? sar(o.total) : ''}</span></span>${live ? voyage(o) : ''}</button>`; };
const secCard = (a, i, t, extra = '') => `<button class="card row" ${a} ${extra}>${I(i)}<span class="sp">${t}</span>${I('go')}</button>`;
const list = a => `<div class="stack">${a.join('')}</div>`;

// ---- الصفحات
// واجهة محل بمظلة قماش
const front = (c, t, p, img) => `<header class="front ${c}"><button class="ib" data-a="back" aria-label="رجوع">${I('back')}</button><div class="row"><div class="sp"><h1>${t}</h1>${p ? `<p>${p}</p>` : ''}</div>${img ? `<img src="/img/${esc(img)}" alt="">` : P(c)}</div><i class="awn"></i></header>`;
const V = {
  async choose() {
    if (!me || (me.as || me.role) !== 'driver') return go(start());
    const c = (a, cls, art, t, p) => `<button class="pick ${cls}" data-a="${a}"><span class="sp"><h2>${t}</h2><p>${p}</p></span>${P(art)}</button>`;
    return scene(`<h1>أهلًا ${esc(me.name.split(' ')[0])}</h1><p>كيف تبغى تدخل الآن؟</p>`) + `<div class="wrap stack">${c('asback', 'driver', 'driver', 'سائق', me.online ? 'أنت متصل وتوصلك المشاوير' : 'استقبل المشاوير ووصّل الطلبات')}${c('ascust', 'market', 'bag', 'زبون', 'اطلب لك أو لأهلك من محلات الليث')}<p class="mut" style="text-align:center">تقدر تبدّل بينهم في أي وقت من الشريط السفلي.</p></div>`;
  },
  async home() {
    const [h, os] = await Promise.all([api('home'), me?.role === 'customer' ? api('orders').catch(() => []) : []]); home = h;
    const on = os.filter(o => !DONE.includes(o.status)); cur.live = on.length;
    return scene(`<h1>${new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير'}${me ? ' يا ' + esc(me.name.split(' ')[0]) : ''}</h1><p>وش نجيب لك من محلات الليث؟</p>`, 'tall') + `<div class="wrap">${home.shops.length > 3 ? `<label class="find">${I('search')}<input type="search" data-find placeholder="ابحث عن محل" aria-label="ابحث عن محل"></label>` : ''}
    ${on.length ? `<div class="stack" style="margin-bottom:18px">${on.slice(0, 2).map(orderCard).join('')}</div>` : ''}
    <div class="cats">${Object.keys(CAT).map(c => `<button class="cat ${c}" data-go="cat/${c}"><span>${CAT[c][0]}</span>${P(c)}</button>`).join('')}</div>
    ${home.shops.length ? `<h2 class="gap">محلات الليث</h2>${list(home.shops.slice(0, 40).map(shopCard))}` : empty('market', 'المحلات في الطريق', 'أول ما تنضم محلات الليث بتشوفها هنا.')}</div>`;
  },
  async cat(c) {
    home = await api('home'); const s = home.shops.filter(x => x.category === c);
    return front(c, CAT[c][0], s.length ? `${s.filter(x => x.open).length} مفتوح من ${s.length}` : '') + `<div class="wrap stack">${s.length > 5 ? `<input class="in" type="search" data-find placeholder="ابحث باسم المحل أو الحي" aria-label="بحث">` : ''}${s.length ? list(s.map(shopCard)) : empty(c, 'لا يوجد محل بعد', 'ما انضم أي محل لهذا القسم للحين.')}</div>`;
  },
  async shop(id) {
    const s = cur.shop = await api('shop/' + id), secs = [...new Set(s.products.map(p => p.section))];
    const wa = s.phone.replace(/^0/, '966');
    const grid = s.products.filter(p => p.image_id).length * 2 > s.products.length;
    return front(s.category, esc(s.name), esc([CAT[s.category][1], s.area].filter(Boolean).join('، ')), s.image_id) + `<div class="wrap stack"><div class="card"><div class="row"><span class="sp">${s.about ? esc(s.about) : s.open ? 'يستقبل طلباتك الآن' : 'مغلق الآن، تقدر تتصفح أصنافه'}${s.hours ? `<span class="mut hrs">${I('clock')}${esc(s.hours)}</span>` : ''}</span><span class="tag ${s.open ? 'ok' : 'bad'}">${s.open ? 'مفتوح' : 'مغلق'}</span></div>
      <div class="btns"><a class="btn sec sm" href="tel:${s.phone}">${I('phone')}اتصال</a><a class="btn sec sm" href="https://wa.me/${wa}" target="_blank">${I('chat')}واتساب</a>${s.maps_url ? `<a class="btn sec sm" href="${esc(s.maps_url)}" target="_blank">${I('pin')}الموقع</a>` : ''}</div></div>
      ${s.open && s.mode !== 'items' ? `<button class="card tap row note" data-go="write/${s.id}"><span class="t ${s.category}">${I('note')}</span><span class="sp"><h3>اكتب طلبك بنفسك</h3><span class="mut">والمحل يرسل لك السعر قبل ما يبدأ</span></span>${I('go')}</button>` : ''}
      ${secs.length > 1 ? `<div class="chips"><button class="on" data-a="sec" data-v="*">الكل</button>${secs.map(x => `<button data-a="sec" data-v="${esc(x)}">${esc(x || 'أصناف أخرى')}</button>`).join('')}</div>` : ''}
      <div class="${grid ? 'grid' : 'stack'}">${s.products.map(p => `<div class="card tap row ${p.available ? '' : 'off'}" data-s="${esc(p.section)}">${pic(p.image_id, s.category)}<div class="sp"><h3>${esc(p.name)}</h3>${sar(p.price)}</div><div data-q="${p.id}">${qty(p)}</div></div>`).join('')}</div>
      ${!s.products.length && s.mode === 'items' ? empty('box', 'ما فيه أصناف بعد', 'المحل ما أضاف أصنافه للحين.') : ''}</div>` + floatCart();
  },
  async write(id) {
    if (!me || !me.verified) { cur.after = 'write/' + id; return go(me ? 'verify' : 'login'); }
    const s = cur.shop = await api('shop/' + id);
    return bar('طلب مكتوب') + `<form class="wrap stack" data-f="order" data-w="1"><p>من <b>${esc(s.name)}</b></p><label class="f">وش تبغى؟<textarea class="in" name="note" required maxlength="1000" rows="5" placeholder="${{ laundry: '5 ثياب غسيل وكوي، وبطانية كبيرة', carwash: 'غسيل كامل لسيارة جيب، اليوم بعد العصر', restaurant: 'نفر مندي دجاج وسلطة ولبن', cafe: '2 ساندويتش بيض و2 شاي كرك', market: 'كرتون موية، خبز بر، نص كيلو طماطم' }[s.category]}"></textarea></label>${place(s)}<button class="btn w">إرسال الطلب</button><p class="mut">المحل يرسل لك المبلغ، ولا يبدأ إلا بعد موافقتك.</p></form>`;
  },
  async cart() {
    if (!cart.shop || !cartN()) return bar('السلة', false) + empty('bag', 'سلتك فاضية', 'ادخل أي محل وأضف اللي تحتاجه.', '<button class="btn" data-go="home">تصفح المحلات</button>');
    const s = cur.shop = await api('shop/' + cart.shop).catch(() => null);
    if (!s) { clearCart(); return V.cart(); }
    for (const k in cart.items) if (!s.products.some(p => p.id == k && p.available)) delete cart.items[k];
    saveCart(); if (!cartN()) return V.cart();
    const it = s.products.filter(p => cart.items[p.id]);
    return bar('السلة', false) + `<form class="wrap stack" data-f="order"><div class="card bill"><div class="row" style="margin-bottom:8px">${pic(s.image_id, s.category)}<h2 class="sp">${esc(s.name)}</h2><button type="button" class="btn sec sm" data-go="shop/${s.id}">أضف أكثر</button></div>${it.map(p => `<div class="line" style="align-items:center"><div class="sp"><h3>${esc(p.name)}</h3>${sar(p.price)}</div><div data-q="${p.id}" class="row" style="gap:2px">${qty(p)}</div></div>`).join('')}<div class="line tot"><b class="sp">مجموع الأصناف</b><span id="sum">${sar(sum(s))}</span></div><button type="button" class="btn bad sm w" style="min-height:44px;font-size:15px;margin-top:8px" data-a="empty">${I('trash')}إفراغ السلة</button></div>
      ${me ? `<label class="f">ملاحظة للمحل <small>اختياري</small><textarea class="in" name="note" maxlength="1000" style="min-height:60px"></textarea></label>${place(s)}${me.verified ? `<button class="btn w" ${s.open ? '' : 'disabled'}>${s.open ? 'إرسال الطلب' : 'المحل مغلق الآن'}</button>` : '<button type="button" class="btn w" data-a="cartverify">أكّد رقم جوالك لإرسال الطلب</button>'}` : `<button type="button" class="btn w" data-a="cartlogin">سجّل دخولك لإرسال الطلب</button>`}</form>`;
  },
  async orders() {
    if (!me) return go('login');
    const a = await api('orders'), mine = me.role === 'driver' ? a.filter(o => o.driver_name) : a, on = mine.filter(o => !DONE.includes(o.status)), off = mine.filter(o => DONE.includes(o.status)), prob = me.role === 'admin' ? on.filter(o => o.problem) : [];
    let top = '';
    if (me.role === 'admin') { const s = await api('stats'); top = `<div class="stats num"><div><b>${s.today}</b><span class="mut">طلبات اليوم</span></div><div><b>${s.running}</b><span class="mut">جارية</span></div><div><b>${s.shops}</b><span class="mut">محلات</span></div><div><b>${s.online}<small class="mut">/${s.drivers}</small></b><span class="mut">سائق متصل</span></div><div><b>${s.customers}</b><span class="mut">زبائن</span></div></div>${s.codes ? `<button class="card row note" style="margin-top:14px" data-go="customers">${I('chat')}<span class="sp"><h3>زبائن ينتظرون كود التأكيد: ${s.codes}</h3><span class="mut">أرسل لهم الكود على واتساب</span></span>${I('go')}</button>` : ''}${a.length ? '<input class="in" style="margin-top:14px" type="search" data-find placeholder="ابحث برقم الطلب أو الاسم أو الجوال" aria-label="بحث في الطلبات">' : ''}`; }
    if (me.role === 'shop') { me = await api('me'); top = `<button class="card row duty ${me.shop.open ? 'on' : ''}" data-a="open"><span class="sp"><h3>${me.shop.open ? 'المحل مفتوح ويستقبل الطلبات' : 'المحل مغلق'}</h3><span class="mut">${me.shop.open ? 'اضغط للإغلاق' : 'اضغط للفتح'}</span></span><span class="sw ${me.shop.open ? 'on' : ''}"></span></button>`; }
    return bar({ customer: 'طلباتي', shop: 'طلبات ' + esc(me.shop?.name), driver: 'مشاويري', admin: 'لوحة الإدارة' }[me.role], false) + `<div class="wrap">${top}${prob.length ? `<h2 class="gap">بلاغات تحتاج متابعتك</h2>${list(prob.map(orderCard))}` : ''}${on.length > prob.length ? `<h2 class="gap">جارية</h2>${list(on.filter(o => !prob.includes(o)).map(orderCard))}` : ''}${off.length ? `<h2 class="gap">سابقة</h2>${list(off.map(orderCard))}` : ''}${!mine.length ? empty('orders', 'ما فيه طلبات', { customer: 'طلباتك بتظهر هنا.', shop: 'أول ما يطلب زبون بيوصلك تنبيه.', driver: 'خذ مشوارًا من صفحة المتاحة.', admin: 'أضف المحلات والسائقين، وبعدها تبدأ الطلبات.' }[me.role]) : ''}</div>`;
  },
  async pool() {
    if (me?.role !== 'driver') return go(start()); if (store.get('far')) locate();
    const [m, all] = await Promise.all([api('me'), api('orders')]); me = m; const a = all.filter(o => !o.driver_name);
    return bar('مشاوير متاحة', false) + `<div class="wrap stack"><button class="card row duty ${me.online ? 'on' : ''}" data-a="online"><span class="sp"><h3>${me.online ? 'أنت متصل، توصلك التنبيهات' : 'أنت غير متصل'}</h3><span class="mut">${me.online ? 'اضغط للتوقف' : 'اضغط لتستقبل مشاوير جديدة'}</span></span><span class="sw ${me.online ? 'on' : ''}"></span></button>
    ${a.map(o => `<div class="card trip"><div class="row">${pic(o.shop_image, o.category)}<div class="sp"><h3>${esc(o.shop_name)}</h3><p class="mut num">رقم ${o.id}، ${time(o.created)}</p></div><span class="tag ${ST[o.status][1]}">${o.status === 'ready' ? 'جاهز' : o.category === 'laundry' && o.status === 'waiting' ? 'ذهاب وعودة' : 'يتجهز'}</span></div>${o.my_fee != null ? `<p style="margin-top:10px">عرضك <b class="num">${o.my_fee} ريال</b>، بانتظار اختيار الزبون.</p>` : ''}<div class="road"><b>${esc(o.shop_area || 'الليث')}</b><i></i><b>${esc(o.area)}</b></div>${farBtn(o)}<div class="btns">${offerBtns(o)}<button class="btn sec sm" data-go="order/${o.id}">التفاصيل</button></div></div>`).join('')}
    ${a.length ? '' : empty('driver', 'ما فيه مشاوير الآن', 'خلك متصل، ويوصلك تنبيه أول ما ينزل مشوار.')}</div>`;
  },
  async order(id) {
    if (!me) return go('login'); let got;
    try { got = await api('orders/' + id); } catch (e) { if (e.code !== 404 || (!me.as && me.role === 'customer')) throw e; const was = !!me.as; await setAs(!was); try { got = await api('orders/' + id); } catch (x) { await setAs(was); throw x; } } // الطلب قد يكون في الصفة الثانية للحساب
    const o = cur.order = got, r = me.role, own = r !== 'driver' || o.driver_name;
    const call = (t, n, p) => p ? `<div class="line" style="align-items:center"><div class="sp"><span class="mut">${t}</span><h3>${esc(n)}</h3></div><a class="ib call" href="tel:${p}" aria-label="اتصال">${I('phone')}</a><a class="ib call" target="_blank" href="https://wa.me/${p.replace(/^0/, '966')}?text=${encodeURIComponent('بخصوص الطلب رقم ' + o.id + ' في مشاوير الليث')}" aria-label="واتساب">${I('chat')}</a></div>` : '';
    const map = o.lat != null ? `https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}` : '';
    return bar('الطلب رقم ' + o.id) + `<div class="wrap stack">${nowCard(o).replace('<div class="now">', '<div class="now">' + voyage(o))}${trackBox(o)}${billCard(o)}${askCard(o)}${offersCard(o)}
      <div class="card bill"><h2>فاتورة الطلب</h2>${o.items.map(i => `<div class="line"><b class="num">${i.qty}×</b><span class="sp">${esc(i.name)}</span>${sar(i.price * i.qty)}</div>`).join('')}${o.note ? `<div class="line" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(o.note)}</div>` : ''}
        <div class="line"><span class="sp">${esc(o.shop_name)}</span>${o.total == null ? '<span class="mut">بانتظار تسعير المحل</span>' : sar(o.total)}</div>${o.fee != null ? `<div class="line"><span class="sp">أجر السائق</span>${sar(o.fee)}</div>` : ''}
        ${o.total != null && (o.fee_status === 'agreed' || !o.delivery) ? `<div class="line tot"><b class="sp">الإجمالي نقدًا</b>${sar(o.total + (o.fee || 0))}</div>` : ''}${o.total != null && r !== 'driver' ? `<button class="btn sec w" style="margin-top:12px" data-a="pdf">${I('orders')}${r === 'customer' ? 'ملف PDF للطلب' : 'أرسل PDF للزبون'}</button>` : ''}</div>
      ${own ? `<div class="card">${call('المحل', o.shop_name, r !== 'shop' && o.shop_phone)}${call(o.customer_verified && r !== 'customer' ? 'الزبون، رقمه مؤكد' : 'الزبون', o.customer_name, r !== 'customer' && o.customer_phone)}${call('المستلم', 'الشخص اللي يستلم الطلب', r !== 'customer' && o.receiver)}${call('السائق', o.driver_name, r !== 'driver' && o.driver_phone)}</div>` : ''}
      ${o.delivery ? `<div class="card"><h2>التوصيل</h2>${o.shop_maps && r !== 'shop' ? `<div class="line"><a href="${esc(o.shop_maps)}" target="_blank">موقع ${esc(o.shop_name)}</a></div>` : ''}<div class="line"><span>${esc(o.area)}${o.address ? '، ' + esc(o.address) : ''}</span></div>${o.receiver && r === 'customer' ? `<div class="line"><span class="sp">جوال المستلم</span><span class="num">${esc(o.receiver)}</span></div>` : ''}${o.short_address ? `<div class="line" style="align-items:center"><span class="sp">العنوان المختصر<br><b class="num" dir="ltr" style="letter-spacing:1px">${esc(o.short_address)}</b></span><button class="btn sec sm" data-a="copy" data-v="${esc(o.short_address)}">نسخ</button></div>` : ''}${r === 'driver' ? farBtn(o) : ''}${map ? mapView(o.lat, o.lng) + `<a class="btn sec w" style="margin-top:10px" target="_blank" href="${map}">${I('pin')}${r === 'driver' && o.driver_name ? 'ابدأ التوجيه في خرائط قوقل' : r === 'driver' ? 'شوف الطريق في خرائط قوقل' : 'افتح في خرائط قوقل'}</a>` : ''}</div>` : `<div class="card row">${I('store')}<span>${o.category === 'carwash' ? 'الخدمة عند المغسلة' : 'الزبون يستلم من المحل'}</span></div>`}
      ${o.history ? `<div class="card">${steps(o)}</div>` : ''}
      ${r === 'admin' && !DONE.includes(o.status) ? `<div class="btns">${o.driver_name && ['waiting', 'preparing', 'ready'].includes(o.status) ? '<button class="btn sec" data-a="act" data-v="unassign">سحب السائق</button>' : ''}${o.status === 'delivered' ? '<button class="btn" data-a="act" data-v="admin_done">إنهاء كمكتمل</button>' : ''}<button class="btn bad" data-a="act" data-v="admin_cancel">إلغاء الطلب</button></div>` : ''}${r === 'admin' ? `<button class="btn bad w" data-a="erase">${I('trash')}حذف الطلب نهائيًا</button>` : ''}</div>`;
  },
  async login() { return scene('<h1>مشاوير الليث</h1><p>دخول الزبائن والمحلات والسائقين</p>') + `<form class="wrap stack" data-f="login">${field('رقم الجوال', 'phone', '', PHONE)}${field('كلمة المرور', 'password', '', 'type="password" dir="ltr" autocomplete="current-password" required')}<button class="btn w">دخول</button><button type="button" class="btn sec w" data-go="register">زبون جديد؟ أنشئ حسابًا</button><p class="mut">نسيت كلمة المرور؟ تواصل مع الإدارة من صفحة <a href="#about">عن التطبيق</a>.</p></form>`; },
  async register() { home ||= await api('home'); return bar('حساب جديد') + `<form class="wrap stack" data-f="register">${field('الاسم', 'name', '', 'autocomplete="name" required maxlength="60"')}${field('رقم الجوال', 'phone', '', PHONE)}${field('كلمة المرور', 'password', '', 'type="password" dir="ltr" autocomplete="new-password" required minlength="6"', '6 خانات أو أكثر')}${areaSel()}<button class="btn w">إنشاء الحساب</button><p class="mut">نستخدم اسمك وجوالك وعنوانك لتوصيل طلباتك فقط، ويشوفها المحل والسائق اللي ينفذ الطلب.</p></form>`; },
  async verify() {
    if (!me) return go('login'); const v = await api('verify'); if (v.verified) { me.verified = true; const a = cur.after; cur.after = null; return go(a && a !== 'verify' ? a : 'home'); }
    return bar('تأكيد رقم الجوال') + `<form class="wrap stack" data-f="verify"><div style="text-align:center"><span class="isle" style="width:120px;height:120px">${P('boat')}</span><h2>${v.old ? 'انتهت مدة الكود' : v.sent ? 'أرسلنا لك الكود على واتساب' : 'الكود في الطريق لك'}</h2><p class="mut">${v.old ? 'اطلب كودًا جديدًا من الزر تحت.' : v.sent ? 'افتح واتساب وانسخ الكود من الرسالة.' : 'ترسله لك الإدارة على واتساب، ويوصلك تنبيه إذا انرسل. تقدر تتصفح المحلات وترجع هنا.'}</p><p class="num" style="font-weight:600"><bdi dir="ltr">${esc(v.phone)}</bdi></p></div>
      <label class="f">كود التأكيد<input class="in code num" name="code" inputmode="numeric" autocomplete="one-time-code" dir="ltr" maxlength="6" required placeholder="000000"></label><button class="btn w">تأكيد</button><div class="btns"><button type="button" class="btn sec sm" data-a="resend">كود جديد</button><button type="button" class="btn sec sm" data-a="wrongphone">الرقم غلط؟</button></div><button type="button" class="btn sec w" data-go="home">أتصفح المحلات الآن</button></form>`;
  },
  async me() {
    if (!me) return go('login'); const [m, st] = await Promise.all([api('me'), api('mystats')]); me = m; home ||= await api('home');
    const big = n => Number(n).toLocaleString('en', { maximumFractionDigits: 0 }), nums = { customer: [['طلب مكتمل', st.done], ['طلب جاري', st.running]], driver: [['مشوار مكتمل', st.done], ['ريال مجموع أجورك', st.money]], shop: [['طلب مكتمل', st.done], ['ريال مبيعاتك', st.money]], admin: [] }[me.role];
    const alerts = window.Native && me.role !== 'admin' && me.role !== 'customer' ? `<button class="card row" data-a="battery">${I('bell')}<span class="sp"><h3>خل التنبيهات توصل والشاشة مقفلة</h3><span class="mut">اسمح للتطبيق يشتغل في الخلفية</span></span>${I('go')}</button>` : '';
    return scene(`<div class="row who"><span class="ava">${me.shop?.image_id ? `<img src="/img/${esc(me.shop.image_id)}" alt="">` : esc((me.shop?.name || me.name).trim()[0])}</span><div class="sp"><h1>${esc(me.shop?.name || me.name)}</h1><p class="num"><bdi dir="ltr">${esc(me.phone)}</bdi></p></div></div>`, 'low') + `<div class="wrap stack"><div class="tally num">${nums.map(([t, n]) => `<div><b>${big(n)}</b>${t}</div>`).join('')}</div>${alerts}${me.role === 'customer' && !me.verified ? `<button class="card row note" data-go="verify">${I('phone')}<span class="sp"><h3>أكّد رقم جوالك</h3><span class="mut">لازم قبل أول طلب</span></span>${I('go')}</button>` : ''}
    ${me.role === 'customer' ? `<form class="card stack" data-f="me">${field('الاسم', 'name', me.name, 'required maxlength="60"')}${areaSel(me.area)}${field('وصف البيت', 'address', me.address, 'maxlength="300"')}<button class="btn sec w">حفظ</button></form>` : ''}
    ${me.role === 'shop' ? `<button class="card row" data-a="ascust"><span class="t market">${P('bag')}</span><span class="sp"><h3>اطلب كزبون</h3><span class="mut">من نفس حسابك</span></span>${I('go')}</button><p class="mut">لتعديل اسم المحل أو جواله أو صورته، تواصل مع الإدارة.</p>` : ''}
    <button class="card row" data-a="pw">${I('gear')}<span class="sp">تغيير كلمة المرور</span>${I('go')}</button><button class="card row" data-go="about">${I('info')}<span class="sp">عن التطبيق</span>${I('go')}</button><button class="card row" data-a="logout">${I('out')}<span class="sp">تسجيل الخروج</span></button>
    ${me.role === 'customer' && !me.as ? '<button class="card row" style="color:var(--bad)" data-a="delme">' + I('trash') + '<span class="sp">حذف حسابي</span></button>' : ''}</div>`;
  },
  async about() { return scene(`<button class="ib" data-a="back" aria-label="رجوع">${I('back')}</button><h1>مشاوير الليث</h1><p>محلات المحافظة وسائقوها في مكان واحد</p>`, 'tall') + `<div class="wrap stack"><div class="card"><div class="line"><span class="sp mut">إعداد</span><b>محمد فايز المهداوي</b></div><div class="line"><span class="sp mut">للتواصل</span><a href="mailto:binfaiz@gmail.com">binfaiz@gmail.com</a></div><div class="line"><span class="sp mut">الإصدار</span><span class="num">1.9</span></div></div></div>`; },
  // المحل
  async products(id) {
    const sid = me?.role === 'shop' ? me.shop.id : id; if (!sid) return go(start());
    const a = cur.products = await api('products?shop=' + sid); cur.sid = sid;
    return bar('الأصناف', me.role === 'admin', `<button class="ib" data-a="prod" aria-label="إضافة صنف">${I('plus')}</button>`) + `<div class="wrap stack">${a.length > 8 ? '<input class="in" type="search" data-find placeholder="ابحث عن صنف" aria-label="بحث">' : ''}${a.map(p => `<div class="card tap row ${p.available ? '' : 'off'}">${pic(p.image_id, me.role === 'shop' ? me.shop.category : 'market', 'box')}<button class="sp" style="text-align:start" data-a="prod" data-id="${p.id}"><h3>${esc(p.name)}</h3>${sar(p.price)} <span class="mut">${esc(p.section)}</span></button><button class="sw ${p.available ? 'on' : ''}" data-a="ptog" data-id="${p.id}" role="switch" aria-checked="${p.available}" aria-label="متوفر"></button></div>`).join('')}${a.length ? '' : empty('box', 'أضف أول صنف', 'الاسم والسعر يكفون، والصورة اختيارية.', '<button class="btn" data-a="prod">إضافة صنف</button>')}</div>`;
  },
  // الإدارة
  async shops() {
    if (me?.role !== 'admin') return go(start()); const a = cur.shops = await api('shops');
    return bar('المحلات', false, `<button class="ib" data-go="shopedit/new" aria-label="إضافة محل">${I('plus')}</button>`) + `<div class="wrap stack">${a.length > 6 ? '<input class="in" type="search" data-find placeholder="ابحث باسم المحل" aria-label="بحث">' : ''}${a.map(s => `<div class="card ${s.active ? '' : 'off'}"><div class="row">${pic(s.image_id, s.category)}<div class="sp"><h3>${esc(s.name)}</h3><p class="mut">${CAT[s.category][1]}، <span class="num">${esc(s.phone)}</span></p></div><span class="tag ${!s.active ? 'bad' : s.open ? 'ok' : ''}">${!s.active ? 'موقوف' : s.open ? 'مفتوح' : 'مغلق'}</span></div><div class="btns"><button class="btn sec sm" data-go="shopedit/${s.id}">تعديل</button>${s.mode === 'text' ? '' : `<button class="btn sec sm" data-go="products/${s.id}">الأصناف</button>`}</div></div>`).join('')}${a.length ? '' : empty('market', 'أضف أول محل', 'سوبر ماركت أو مطعم أو بوفيه أو مغسلة.', '<button class="btn" data-go="shopedit/new">إضافة محل</button>')}</div>`;
  },
  async shopedit(id) {
    if (me?.role !== 'admin') return go(start()); home = await api('home');
    const s = id === 'new' ? { category: '', mode: 'both', active: true } : (await api('shops')).find(x => x.id == id); if (!s) return go('shops');
    const sel = (l, n, o, v) => `<label class="f">${l}<select class="in" name="${n}" required>${o.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    return bar(s.id ? 'تعديل المحل' : 'محل جديد') + `<form class="wrap stack" data-f="shop" data-id="${s.id || ''}">${field('اسم المحل', 'name', s.name, 'required maxlength="80"')}${sel('النوع', 'category', [['', 'اختر النوع'], ...Object.keys(CAT).map(k => [k, CAT[k][1]])], s.category)}${sel('طريقة الطلب', 'mode', [['both', 'أصناف بأسعار أو طلب مكتوب'], ['items', 'أصناف بأسعار فقط'], ['text', 'طلب مكتوب فقط']], s.mode)}${areaSel(s.area)}
    ${photo(s.image_id)}${field('وصف قصير', 'about', s.about, 'maxlength="200"', 'اختياري')}${field('أوقات الدوام', 'hours', s.hours, 'maxlength="80" placeholder="8 صباحًا إلى 12 ليلًا"', 'اختياري')}${field('رابط الموقع من خرائط قوقل', 'maps_url', s.maps_url, 'type="url" dir="ltr"', 'اختياري')}
    <h2 class="gap">حساب دخول المحل</h2>${field('اسم المسؤول', 'person', s.person, 'maxlength="60"', 'اختياري')}${field('رقم الجوال', 'phone', s.phone, PHONE.replace('autocomplete="tel"', 'autocomplete="off"'))}${field('كلمة المرور', 'password', '', `dir="ltr" autocomplete="off" minlength="6" ${s.id ? '' : 'required'}`, s.id ? 'اتركها فاضية إذا ما تبغى تغييرها' : 'أعطها لصاحب المحل')}
    ${s.id ? `<label class="card row"><span class="sp"><h3>ظاهر في التطبيق</h3><span class="mut">إذا طفيته يختفي المحل ويتوقف حسابه</span></span><input type="checkbox" name="active" style="width:26px;height:26px" ${s.active ? 'checked' : ''}></label>` : ''}<button class="btn w">${s.id ? 'حفظ' : 'إضافة المحل'}</button></form>`;
  },
  async drivers() { return people('driver'); }, async customers() { return people('customer'); },
  async more() { if (me?.role !== 'admin') return go(start()); me = await api('me'); return bar('المزيد', false) + `<div class="wrap stack"><button class="card row" data-a="ascust"><span class="t market">${P('bag')}</span><span class="sp"><h3>تصفح كزبون</h3><span class="mut">شوف التطبيق واطلب منه بدون ما تخرج من حسابك</span></span>${I('go')}</button><button class="card row" data-a="alerts">${I('bell')}<span class="sp"><h3>نبهني بكل طلب جديد</h3><span class="mut">حتى والتطبيق مغلق</span></span><span class="sw ${me.online ? 'on' : ''}"></span></button>${[['customers', 'users', 'الزبائن'], ['areas', 'pin', 'الأحياء والمراكز'], ['about', 'info', 'عن التطبيق']].map(([h, i, t]) => `<button class="card row" data-go="${h}">${I(i)}<span class="sp">${t}</span>${I('go')}</button>`).join('')}<button class="card row" style="color:var(--bad)" data-a="wipe">${I('trash')}<span class="sp"><h3>حذف كل الطلبات</h3><span class="mut">للتجارب، وما يحذف المحلات والسائقين والزبائن</span></span>${I('go')}</button><button class="card row" data-a="logout">${I('out')}<span class="sp">تسجيل الخروج</span></button></div>`; },
  async areas() { if (me?.role !== 'admin') return go(start()); home = await api('home'); return bar('الأحياء والمراكز') + `<form class="wrap stack" data-f="areas"><label class="f">كل حي أو مركز في سطر<textarea class="in" name="areas" rows="12" required>${esc(home.areas.join('\n'))}</textarea></label><p class="mut">الزبون يختار منها عند الطلب، والسائق يقدّر أجره عليها.</p><button class="btn w">حفظ</button></form>`; },
};
async function people(role) {
  if (me?.role !== 'admin') return go(start()); const d = role === 'driver', a = cur.people = await api('users?role=' + role), wait = a.filter(x => x.code && !x.code_auto);
  return bar(d ? 'السائقون' : 'الزبائن', !d, d ? `<button class="ib" data-a="newdriver" aria-label="إضافة سائق">${I('plus')}</button>` : '') + `<div class="wrap stack">${wait.length ? `<div class="card note"><h2>ينتظرون كود التأكيد</h2>${wait.map(x => `<div class="line" style="flex-wrap:wrap;align-items:center"><div class="sp"><h3>${esc(x.name)}</h3><span class="num">${esc(x.phone)}، الكود <b>${x.code}</b></span></div><a class="btn sm ${x.code_sent ? 'sec' : ''}" target="_blank" data-a="codesent" data-id="${x.id}" href="https://wa.me/${x.phone.replace(/^0/, '966')}?text=${encodeURIComponent(`كود تأكيد رقمك في مشاوير الليث: ${x.code}\nاكتبه في التطبيق ولا تعطيه أحدًا.`)}">${I('chat')}${x.code_sent ? 'أرسله ثانية' : 'أرسل الكود'}</a></div>`).join('')}</div>` : ''}${a.length > 6 ? '<input class="in" type="search" data-find placeholder="ابحث بالاسم أو الجوال" aria-label="بحث">' : ''}${a.map(x => `<button class="card tap row ${x.active ? '' : 'off'}" data-a="person" data-id="${x.id}"><span class="t driver">${d ? P('driver') : I('me')}</span><span class="sp"><h3>${esc(x.name)}</h3><span class="mut num">${esc(x.phone)}، ${x.done} طلب مكتمل</span></span>${!x.active ? '<span class="tag bad">موقوف</span>' : d ? `<span class="tag ${x.online ? 'ok' : ''}">${x.online ? 'متصل' : 'غير متصل'}</span>` : `<span class="tag ${x.verified ? 'ok' : 'warn'}">${x.verified ? 'رقم مؤكد' : 'غير مؤكد'}</span>`}</button>`).join('')}${a.length ? '' : empty(d ? 'driver' : 'bag', d ? 'أضف أول سائق' : 'ما فيه زبائن بعد', d ? 'أدخل اسمه وجواله وكلمة مرور تعطيها له.' : 'الزبائن يسجلون بأنفسهم.', d ? '<button class="btn" data-a="newdriver">إضافة سائق</button>' : '')}</div>`;
}
const photo = img => `<label class="card row"><span class="t market" id="ph">${img ? `<img src="/img/${esc(img)}" alt="">` : I('image')}</span><span class="sp"><h3>الصورة</h3><span class="mut">${img ? 'اضغط للتغيير' : 'اضغط للاختيار، اختياري'}</span></span><input type="file" accept="image/*" data-photo style="position:absolute;opacity:0;width:1px;height:1px"></label>`;
function place(s) {
  if (s.category === 'carwash') return '<p class="mut">الخدمة عند المغسلة. اكتب الوقت اللي يناسبك مع الطلب.</p>';
  form.delivery ??= true; if (form.lat === undefined) { form.lat = me.lat; form.lng = me.lng; } const d = form.delivery;
  return `<div class="way" id="seg"><button type="button" data-a="deliv" data-v="1" class="${d ? 'on' : ''}"><span class="t driver">${P('driver')}</span>سائق يوصلها لي</button><button type="button" data-a="deliv" data-v="" class="${d ? '' : 'on'}"><span class="t market">${P('bag')}</span>أستلم بنفسي</button></div><div id="addr" class="stack" ${d ? '' : 'hidden'}>${areaSel(me.area)}${field('وصف البيت', 'address', me.address, `maxlength="300" placeholder="خلف جامع الحي، باب بني" ${d ? 'required' : ''}`)}<div id="spot">${spot()}</div>${field('العنوان الوطني المختصر', 'short', me.short_address, 'dir="ltr" maxlength="9" placeholder="ABCD1234" autocapitalize="characters" autocomplete="off"', 'اختياري، تلقاه في تطبيق سبل')}${field('جوال المستلم', 'receiver', '', 'type="tel" inputmode="tel" dir="ltr" placeholder="05xxxxxxxx" autocomplete="off"', 'إذا الطلب لأهلك أو لشخص غيرك')}${s.category === 'laundry' ? '<p class="mut">السائق يأخذ الملابس من عندك للمغسلة ويرجعها لك.</p>' : ''}<p class="mut">بعد قبول المحل توصلك عروض السائقين بأسعارهم وتختار منها، والدفع نقدًا عند الاستلام.</p></div>`;
}
const sum = s => s.products.reduce((a, p) => a + p.price * (cart.items[p.id] || 0), 0);
const qty = p => { if (!p.available) return '<span class="tag">غير متوفر</span>'; if (route === 'shop' && !cur.shop?.open) return ''; const n = cart.shop == cur.shop?.id ? cart.items[p.id] || 0 : 0; return n ? `<span class="qty"><button type="button" class="ib" data-a="q" data-id="${p.id}" data-v="1" aria-label="زيادة">${I('plus')}</button><b class="num">${n}</b><button type="button" class="ib" data-a="q" data-id="${p.id}" data-v="-1" aria-label="إنقاص">${I('minus')}</button></span>${route === 'cart' ? `<button type="button" class="ib" style="color:var(--bad)" data-a="q" data-id="${p.id}" data-v="-${n}" aria-label="حذف ${esc(p.name)}">${I('trash')}</button>` : ''}` : `<button type="button" class="btn sec sm" data-a="q" data-id="${p.id}" data-v="1">إضافة</button>`; };
const floatCart = () => `<div class="float" id="float">${cart.shop == cur.shop?.id && cartN() ? `<button class="btn w" data-go="cart"><span>السلة (${cartN()})</span>${sar(sum(cur.shop))}</button>` : ''}</div>`;
const saveCart = () => store.set('cart', cart), clearCart = () => { cart = { shop: null, items: {} }; saveCart(); };

function steps(o) {
  const L = { new: 'أُرسل الطلب', quoted: 'المحل حدد السعر', waiting: 'وافق المحل، السائق يستلم الملابس', collected: 'الملابس في الطريق للمغسلة', preparing: 'قيد التجهيز', ready: 'جاهز', onway: 'السائق استلمه وفي الطريق', delivered: o.delivery ? 'السائق سلّم الطلب' : 'المحل سلّم الطلب', done: 'الزبون يؤكد الاستلام', rejected: 'اعتذر المحل', cancelled: 'أُلغي' };
  const h = o.history, l = flow(o);
  const rest = DONE.includes(o.status) ? [] : l.slice(o.status === 'quoted' ? 1 : l.indexOf(o.status) + 1);
  return `<ul class="steps">${h.map((x, i) => `<li class="d ${i === h.length - 1 && !DONE.includes(o.status) ? 'c' : ''}">${x.s === 'done' ? { customer: 'الزبون أكد الاستلام', admin: 'أنهته الإدارة', auto: 'اكتمل تلقائيًا بعد 12 ساعة' }[x.by] || 'تم التسليم' : L[x.s]}<time class="num">${time(x.t)}</time></li>`).join('')}${rest.map(x => `<li>${L[x]}</li>`).join('')}</ul>`;
}
const offerBtns = o => `<button class="btn sm" data-a="claim" data-id="${o.id}" data-v="${o.my_fee ?? ''}">${o.my_fee != null ? 'تعديل السعر' : 'قدّم سعرك'}</button>${o.my_fee != null ? `<button class="btn sec sm" data-a="unclaim" data-id="${o.id}">سحب العرض</button>` : ''}`;
function nowCard(o) {
  const r = me.role, s = o.status, B = (v, t, c = '') => `<button class="btn ${c}" data-a="act" data-v="${v}">${t}</button>`;
  const C = (t, p = '', b = '') => `<div class="now"><h2>${t}</h2>${p ? `<p>${p}</p>` : ''}${b ? `<div class="btns">${b}</div>` : ''}</div>`;
  if (s === 'rejected' || s === 'cancelled') return C(ST[s][0], esc(o.reason)); if (s === 'done') return C('تم الطلب', 'بالعافية');
  if (s === 'delivered') {
    const who = o.delivery ? esc(o.driver_name) : esc(o.shop_name);
    if (r === 'customer') return o.problem ? C('وصل بلاغك للإدارة', esc(o.reason), B('confirm', 'انحلت، استلمت طلبي')) : C('استلمت طلبك؟', `${who} يقول إنه سلّمك الطلب.`, B('confirm', 'نعم، استلمته') + '<button class="btn sec" data-a="problem">عندي مشكلة</button>');
    return o.problem ? C('بلاغ من الزبون', esc(o.reason) + (r === 'admin' ? '' : '<br>الإدارة تتابع البلاغ.')) : C('بانتظار تأكيد الزبون', 'إذا ما رد خلال 12 ساعة يكتمل الطلب تلقائيًا.');
  }
  if (r === 'customer') {
    if (s === 'new') return C('بانتظار رد المحل', 'يوصلك تنبيه أول ما يقبل الطلب.', B('cancel', 'إلغاء الطلب', 'sec'));
    if (s === 'quoted') return `<div class="now"><h2>سعر طلبك من ${esc(o.shop_name)}</h2><p class="fee num">${o.total} ريال</p>${o.delivery ? '<p>من غير أجر التوصيل</p>' : ''}<div class="btns">${B('approve', 'موافق، ابدؤوا')}${B('cancel', 'إلغاء الطلب', 'sec')}</div></div>`;
    if (s === 'ready' && !o.delivery) return C('طلبك جاهز', `تفضل استلمه من ${esc(o.shop_name)}.`);
    if (s === 'onway') return C('طلبك في الطريق', `جهّز ${sar(o.total + o.fee)} نقدًا. اضغط الزر بعد ما يوصلك.`, B('confirm', 'استلمت الطلب'));
    return C(ST[s][0], o.delivery && !o.driver_name ? (o.offers.length ? 'عندك عروض توصيل، اختر منها.' : 'السائقون يشوفون طلبك الآن.') : '');
  }
  if (r === 'shop') {
    if (s === 'new') return C('طلب جديد', o.total == null ? 'راجع الطلب وأرسل المبلغ للزبون.' : 'راجع الأصناف واقبل الطلب.', (o.total == null ? '<button class="btn" data-a="quote">تحديد المبلغ</button>' : B('accept', 'قبول الطلب')) + '<button class="btn sec" data-a="reject">اعتذار</button>');
    if (s === 'quoted') return C('بانتظار موافقة الزبون', 'لا تبدأ إلا بعد ما يوافق على المبلغ.');
    if (s === 'waiting') return C('السائق يجيب الملابس', o.driver_name ? esc(o.driver_name) + ' ماسك الطلب.' : 'بانتظار سائق يأخذ المشوار.');
    if (s === 'collected') return C('الملابس في الطريق لك', '', B('received', 'وصلتني الملابس'));
    if (s === 'preparing') return C('جهّز الطلب', '', B('ready', 'الطلب جاهز'));
    if (s === 'ready') return o.delivery ? C('بانتظار السائق', o.driver_name ? esc(o.driver_name) + ' يستلمه منك.' : 'ما أخذه سائق للحين.') : C('بانتظار الزبون', '', B('handover', 'سلّمته للزبون'));
    return C('مع السائق', esc(o.driver_name) + ' يوصله للزبون.');
  }
  if (r === 'driver') {
    if (!o.driver_name) return C(o.my_fee != null ? `عرضك ${o.my_fee} ريال` : 'مشوار متاح', `${o.my_fee != null ? 'بانتظار اختيار الزبون. ' : ''}من ${esc(o.shop_area || 'الليث')} إلى ${esc(o.area)}`, `${offerBtns(o)}`);
    const rel = o.category !== 'laundry' || s === 'waiting' ? B('release', 'أعتذر', 'sec') : '';
    if (s === 'waiting') return C('خذ الملابس من الزبون', 'وودّها للمغسلة.', B('collect', 'استلمت الملابس') + rel);
    if (s === 'collected') return C('وصّل الملابس للمغسلة', 'المغسلة تأكد الاستلام من عندها.');
    if (s === 'preparing') return C('الطلب يتجهز', 'يوصلك تنبيه إذا جهز.', rel);
    if (s === 'ready') return C('الطلب جاهز', `استلمه من ${esc(o.shop_name)}. قيمته ${sar(o.total)}.`, B('pick', 'استلمت الطلب') + rel);
    return C('وصّله للزبون', `استلم منه ${sar(o.total + o.fee)} نقدًا.`, B('deliver', 'سلّمته للزبون'));
  }
  return C(ST[s][0], o.delivery && !o.driver_name ? 'بدون سائق حتى الآن.' : '');
}

// ---- ملخص الطلب PDF: نرسمه صورة عربية سليمة ثم نضعها في ملف PDF
async function makePdf(o) {
  const W = 1240, R = W - 90, L = 90, c = document.createElement('canvas'); c.width = W; c.height = 10;
  let x = c.getContext('2d'), y = 0;
  await Promise.all(['400 40px Lalezar', '400 30px Readex', '600 30px Readex'].flatMap(f => [document.fonts.load(f, 'طلب'), document.fonts.load(f, '123')])).catch(() => {});
  const boat = new Image(); boat.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="230" height="230" viewBox="0 0 96 96">${ART.boat}</svg>`); await boat.decode().catch(() => {});
  const T = (t, px, py, size, o2 = {}) => { x.font = `${o2.w || 400} ${size}px ${o2.f || 'Readex'}, sans-serif`; x.fillStyle = o2.c || '#10282E'; x.textAlign = o2.a || 'right'; x.direction = 'rtl'; x.fillText(t, px, py); };
  const wrap = (t, w, size) => { x.font = `400 ${size}px Readex, sans-serif`; const out = []; for (const para of String(t).split('\n')) { let l = ''; for (let word of para.split(/\s+/)) { while (x.measureText(word).width > w) { let n = word.length; while (n > 1 && x.measureText(word.slice(0, n)).width > w) n--; if (l) { out.push(l); l = ''; } out.push(word.slice(0, n)); word = word.slice(n); } const k = l ? l + ' ' + word : word; if (x.measureText(k).width > w) { out.push(l); l = word; } else l = k; } out.push(l); } return out; };
  const n2 = n => Number(n).toLocaleString('en', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }), rule = (col, h) => { x.fillStyle = col; x.fillRect(L, y, W - 180, h); };
  const paint = () => {
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, c.height); x.fillStyle = '#0A4D5C'; x.fillRect(0, 0, W, 270);
    x.beginPath(); x.moveTo(0, 262); for (let i = 0; i < W; i += 155) x.bezierCurveTo(i + 50, 225, i + 105, 299, i + 155, 262); x.lineTo(W, 300); x.lineTo(0, 300); x.fillStyle = '#fff'; x.fill();
    try { x.drawImage(boat, 80, 22, 200, 200); } catch {}
    T('مشاوير الليث', R, 118, 84, { f: 'Lalezar', c: '#fff' }); T('ملخص الطلب رقم ' + o.id, R, 188, 38, { c: '#fff' }); y = 360;
    const info = (l, v) => { if (!v) return; T(l, R, y, 28, { c: '#51686E' }); for (const line of wrap(v, 760, 32)) { T(line, R - 210, y, 32); y += 50; } y += 4; };
    info('التاريخ', new Date(o.created).toLocaleString('ar-SA-u-ca-gregory-nu-latn', { dateStyle: 'long', timeStyle: 'short' }));
    info('المحل', o.shop_name); info('الزبون', o.customer_name);
    info('الاستلام', o.delivery ? 'توصيل إلى ' + o.area : o.category === 'carwash' ? 'الخدمة عند المغسلة' : 'من المحل'); if (['cancelled', 'rejected'].includes(o.status)) info('الحالة', ST[o.status][0]);
    y += 16;
    if (o.items.length) {
      x.fillStyle = '#E3EEEF'; x.fillRect(L, y, W - 180, 68); const h = y + 45; T('الصنف', R - 20, h, 28, { w: 600 }); T('الكمية', 560, h, 28, { w: 600, a: 'center' }); T('السعر', 380, h, 28, { w: 600, a: 'center' }); T('المجموع', 190, h, 28, { w: 600, a: 'center' }); y += 68;
      for (const i of o.items) { const ls = wrap(i.name, 500, 32), t = y; for (const l of ls) { T(l, R - 20, y + 50, 32); y += 46; } y += 28; T(String(i.qty), 560, t + 50, 32, { a: 'center' }); T(n2(i.price), 380, t + 50, 32, { a: 'center' }); T(n2(Math.round(i.price * i.qty * 100) / 100), 190, t + 50, 32, { a: 'center' }); rule('#D5E1E2', 2); }
    }
    if (o.note) { y += 50; T(o.items.length ? 'ملاحظة' : 'الطلب', R, y, 28, { c: '#51686E' }); y += 50; for (const l of wrap(o.note, W - 220, 32)) { T(l, R, y, 32); y += 48; } y -= 20; }
    y += 40; const fee = o.fee != null && o.fee_status === 'agreed', row = (l, v, big) => { y += big ? 74 : 54; T(l, R, y, big ? 50 : 32, big ? { f: 'Lalezar' } : {}); T(v, L, y, big ? 58 : 32, { a: 'left', w: big ? 400 : 600, ...(big ? { f: 'Lalezar', c: '#C4421B' } : {}) }); };
    rule('#10282E', 4); row('قيمة الطلب', n2(o.total) + ' ريال'); if (o.delivery) row('أجر التوصيل', fee ? n2(o.fee) + ' ريال' : 'حسب السائق المختار');
    y += 14; row(fee || !o.delivery ? 'الإجمالي' : 'المبلغ بدون التوصيل', n2(o.total + (fee ? o.fee : 0)) + ' ريال', true);
    y += 90; T('هذا ملخص للطلب وليس فاتورة ضريبية. المبلغ يتغير إذا عُدّل الطلب بعد إصداره.', R, y, 26, { c: '#51686E' }); y += 70;
  };
  paint(); c.height = Math.max(1754, Math.ceil(y)); x = c.getContext('2d'); paint();
  const jpg = atob(c.toDataURL('image/jpeg', .88).split(',')[1]), pw = 595, ph = Math.round(c.height * 595 / W), draw = `q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`;
  const obj = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph}]/Resources<</XObject<</I 5 0 R>>>>/Contents 4 0 R>>`, `<</Length ${draw.length}>>stream\n${draw}\nendstream`, `<</Type/XObject/Subtype/Image/Width ${W}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n${jpg}\nendstream`];
  let pdf = '%PDF-1.4\n'; const at = []; obj.forEach((b, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xr = pdf.length; pdf += `xref\n0 6\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`;
  return btoa(pdf);
}
const pdfText = o => `مشاوير الليث، الطلب رقم ${o.id} من ${o.shop_name}\n${o.items.map(i => `${i.qty}× ${i.name}: ${Math.round(i.price * i.qty * 100) / 100} ريال`).join('\n') || o.note}\nقيمة الطلب: ${o.total} ريال${o.fee_status === 'agreed' ? `\nأجر التوصيل: ${o.fee} ريال\nالإجمالي: ${o.total + o.fee} ريال` : ''}`;
const pdfSheet = fresh => {
  const o = cur.order, mine = me.role === 'customer'; cur.pdf = makePdf(o); cur.pdf.catch(() => {});
  sheet(`<div style="text-align:center"><span class="isle" style="width:112px;height:112px;margin-bottom:8px">${P('bag')}</span><h2>${fresh ? 'وصل طلبك للمحل' : me.role === 'shop' ? 'أرسل ملف الطلب للزبون' : 'ملخص الطلب PDF'}</h2><p class="mut">${mine ? 'جهزنا لك ملف PDF بأصنافك وأسعارها.' : `ملف PDF بأصناف ${esc(o.customer_name)} وأسعارها.`}</p></div><button class="btn w" style="background:#1B7A4B" data-a="pdfsend" data-v="wa">${I('chat')}${mine ? 'أرسله على واتساب' : 'أرسله لواتساب الزبون'}</button><button class="btn sec w" data-a="pdfsend" data-v="any">${window.Native || navigator.share ? 'مشاركة أو حفظ' : 'تنزيل الملف'}</button><button class="btn sec w" data-a="shut">إغلاق</button>`);
};

// ---- الأوامر
const feeSheet = (id, act, v = '') => sheet(`<form class="stack" data-f="fee" data-id="${id}" data-act="${act}"><h2>كم أجر التوصيل؟</h2>${field('المبلغ بالريال', 'fee', v, 'inputmode="decimal" required')}<p class="mut">يوصل عرضك للزبون مع عروض بقية السائقين، وهو يختار.</p><button class="btn w">إرسال للزبون</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`);
const act = async (v, b = {}) => { const o = await api(`orders/${cur.order.id}/${v}`, b); shut(); watch(); if (v === 'approve') cur.offer = o.id; if (v === 'pick') shareStart(); if (o.gone) go(start()); else draw(true); };
const A = {
  back: () => window.appBack(), shut, yes: async () => { const f = yes; shut(); await f(); }, logout: async () => { try { await api('logout', {}); } catch {} signOut(); },
  q: async e => {
    const id = e.dataset.id, d = +e.dataset.v;
    const add = () => { cart.shop = cur.shop.id; cart.items[id] = Math.min(99, (cart.items[id] || 0) + d); if (cart.items[id] <= 0) delete cart.items[id]; saveCart(); nav(); if (route === 'cart' && !cartN()) return draw(); const c = $(`[data-q="${id}"]`); if (c) c.innerHTML = qty(cur.shop.products.find(p => p.id == id)); if ($('#float')) $('#float').outerHTML = floatCart(); if ($('#sum')) $('#sum').innerHTML = sar(sum(cur.shop)); };
    if (cart.shop && cart.shop != cur.shop.id && cartN()) ask('تبدأ سلة جديدة؟', 'في سلتك أصناف من محل ثاني، والطلب يكون من محل واحد.', 'سلة جديدة', () => { clearCart(); add(); }); else add();
  },
  sec: e => { document.querySelectorAll('.chips button').forEach(b => b.classList.toggle('on', b === e)); document.querySelectorAll('[data-s]').forEach(c => c.hidden = e.dataset.v !== '*' && c.dataset.s !== e.dataset.v); },
  deliv: e => { form.delivery = !!e.dataset.v; document.querySelectorAll('#seg button').forEach(b => b.classList.toggle('on', b === e)); $('#addr').hidden = !form.delivery; $('#addr [name=address]').required = form.delivery; },
  pickmap: async () => {
    sheet(`<h2>حدد مكان التوصيل</h2><p class="mut" id="acc">حرّك الخريطة لين يصير رأس الدبوس فوق البيت بالضبط.</p><div class="mapwrap"><div class="map big" id="picker"></div><span class="pinfix">${PIN}</span></div><div class="btns"><button class="btn sec sm" data-a="gps">${I('pin')}<span>موقعي الآن</span></button><button class="btn sec sm" data-a="gmap">تأكد في خرائط قوقل</button></div><button class="btn w" data-a="mapok">هذا هو المكان</button><button class="btn sec w" data-a="shut">رجوع</button>`);
    await leaflet(); if (!$('#picker')) return;
    const has = form.lat != null; cur.map = newMap($('#picker'), has ? form.lat : 20.1497, has ? form.lng : 40.2728, has ? 17 : 13, true); cur.placed = has;
    cur.map.on('dragstart zoomstart', e => { if (!cur.auto) { cur.placed = true; stopGps(); } }); if (!has) A.gps();
  },
  // نقرأ الموقع عدة مرات ونأخذ الأدق، لأن أول قراءة من الجوال تكون غالبًا تقريبية
  gps: () => {
    const t = $('#sheet [data-a=gps] span'), say = m => { if ($('#acc')) $('#acc').textContent = m; }; if (!t) return; stopGps();
    if (!navigator.geolocation) return say('تحديد الموقع غير متاح في هذا الجهاز، حرّك الخريطة بنفسك.');
    const map = cur.map; let best = null; t.textContent = 'نحدد موقعك…'; say('نحدد موقعك بدقة، انتظر ثواني…');
    const end = () => { stopGps(); if (!t.isConnected) return; t.textContent = 'موقعي الآن'; if (best == null) say('ما قدرنا نحدد موقعك. شغّل الموقع (GPS) أو حرّك الخريطة بنفسك.'); else if (best > 100) say(`الموقع تقريبي، ممكن يبعد ${best >= 1000 ? (best / 1000).toFixed(1) + ' كم' : Math.round(best) + ' متر'}. حرّك الخريطة لين يصير الدبوس فوق البيت.`); else say(`حددنا موقعك بدقة ${Math.round(best)} متر تقريبًا. تأكد أن الدبوس فوق البيت.`); };
    cur.gps = navigator.geolocation.watchPosition(p => { const a = p.coords.accuracy ?? 9999; if (!t.isConnected) return stopGps(); if (best != null && a >= best) return; best = a; cur.auto = true; map.setView([p.coords.latitude, p.coords.longitude], a > 500 ? 14 : 17, { animate: false }); cur.auto = false; if (a <= 100) cur.placed = true; if (a <= 20) end(); }, e => { if (e.code === 1 || best == null) end(); }, { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
    cur.gpsEnd = setTimeout(end, 15000);
  },
  gmap: () => { const c = cur.map.getCenter(); window.open(`https://www.google.com/maps/search/?api=1&query=${c.lat.toFixed(6)},${c.lng.toFixed(6)}`, '_blank'); },
  mapok: async () => {
    if (!cur.placed) throw new Error('حرّك الخريطة لين يصير الدبوس فوق البيت، ثم أكّد');
    stopGps(); const c = cur.map.getCenter(); form.lat = +c.lat.toFixed(6); form.lng = +c.lng.toFixed(6); form.spot = true; shut(); $('#spot').innerHTML = spot(); mountMaps();
    const r = await api(`short?lat=${form.lat}&lng=${form.lng}`).catch(() => ({})), i = $('[name=short]'); if (i && r.short) { i.value = r.short; toast('عنوانك المختصر ' + r.short); }
  },
  share: () => { shareStart(); toast('شغّلنا مشاركة موقعك'); setTimeout(trackTick, 6000); },
  wipe: () => sheet(`<form class="stack" data-f="wipe"><h2>حذف كل الطلبات نهائيًا</h2><p>تنحذف الطلبات الجارية والسابقة عند الجميع، مع العروض ومسارات السائقين، ويبدأ الترقيم من 1. <b>ما يمكن استرجاعها.</b></p>${field('كلمة مرور الإدارة', 'password', '', 'type="password" dir="ltr" autocomplete="current-password" required')}<button class="btn bad w">حذف كل الطلبات</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  erase: () => { const id = cur.order.id; ask(`تحذف الطلب رقم ${id} نهائيًا؟`, 'يختفي عند الزبون والمحل والسائق، وما يمكن استرجاعه.', 'حذف الطلب', async () => { await api('orders/' + id, null, 'DELETE'); toast('انحذف الطلب'); go('orders'); }, 1); },
  far: () => { store.set('far', 1); locate(true); },
  copy: async e => { try { await navigator.clipboard.writeText(e.dataset.v); toast('انتسخ'); } catch { toast(e.dataset.v); } },
  choose: e => { const f = cur.order.offers.find(x => x.driver == e.dataset.id); ask(`تختار ${esc(f.name)}؟`, `أجر التوصيل ${f.fee} ريال، تدفعه نقدًا عند الاستلام.`, 'أختاره', () => act('choose', { driver: f.driver, fee: f.fee })); },
  unclaim: e => { const id = e.dataset.id; ask('تسحب عرضك؟', 'تقدر تقدم عرضًا جديدًا إذا ما اختار الزبون سائقًا.', 'سحب العرض', async () => { await api(`orders/${id}/unclaim`, {}); watch(); draw(true); }, 1); },
  resend: async () => { await api('resend', {}); toast('طلبنا لك كودًا جديدًا'); draw(true); },
  wrongphone: () => sheet(`<form class="stack" data-f="phone"><h2>تعديل رقم الجوال</h2>${field('الرقم الصحيح', 'phone', '', PHONE)}<button class="btn w">حفظ وإرسال كود جديد</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  codesent: async e => { await api('codesent/' + e.dataset.id, {}); draw(true); },
  ascust: async () => { await setAs(1); go('home'); }, asback: async () => { await setAs(0); go(start()); },
  cartverify: () => { cur.after = 'cart'; go('verify'); },
  cartlogin: () => { cur.after = 'cart'; go('login'); },
  online: async () => { me = await api('online', { online: !me.online }); watch(); draw(true); }, open: async () => { me = await api('open', { open: !me.shop.open }); watch(); draw(true); },
  claim: e => feeSheet(e.dataset.id, 'claim', e.dataset.v || ''),
  quote: () => sheet(`<form class="stack" data-f="quote"><h2>كم مبلغ الطلب؟</h2>${field('المبلغ بالريال', 'total', '', 'inputmode="decimal" required')}<p class="mut">من غير أجر التوصيل.</p><button class="btn w">إرسال للزبون</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  reject: () => sheet(`<form class="stack" data-f="reject"><h2>سبب الاعتذار</h2>${field('يوصل للزبون', 'reason', '', 'maxlength="200" placeholder="الصنف غير متوفر"', 'اختياري')}<button class="btn bad w">إرسال الاعتذار</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  empty: () => ask('تفرّغ السلة؟', 'تنحذف كل الأصناف اللي أضفتها.', 'إفراغ السلة', () => { clearCart(); draw(); }, 1),
  askno: () => sheet(`<form class="stack" data-f="askno"><h2>ليش ما يمكن؟</h2>${field('يوصل للزبون', 'reason', '', 'maxlength="200" placeholder="الطلب تجهّز"', 'اختياري')}<button class="btn w">إرسال الرد</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  edit: async () => {
    const o = cur.order;
    if (!o.items.length) return sheet(`<form class="stack" data-f="editnote"><h2>تعديل الطلب</h2><label class="f">أضف أو احذف أو غيّر اللي تبغاه<textarea class="in" name="note" required maxlength="1000" rows="6">${esc(o.note)}</textarea></label>${o.status === 'new' ? '' : '<p class="mut">المحل بيرسل لك سعرًا جديدًا، ويتعدل الطلب بعد موافقتك عليه.</p>'}<button class="btn w">حفظ التعديل</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`);
    const s = await api('shop/' + o.shop_id).catch(() => ({ products: [] })), live = s.products.filter(p => p.available);
    form.edit = Object.fromEntries(o.items.map(i => [i.id, i.qty])); form.all = [...o.items.map(i => ({ ...i, was: i.qty, max: live.some(p => p.id === i.id) ? 99 : i.qty })), ...live.filter(p => !o.items.some(i => i.id === p.id)).map(p => ({ id: p.id, name: p.name, price: p.price, was: 0, max: 99 }))]; A.editq();
  },
  editq: e => {
    const o = cur.order, m = form.edit, all = form.all, now = ['new', 'quoted'].includes(o.status), top = $('#sheet>div')?.scrollTop || 0, find = $('[data-efind]')?.value || '';
    if (e) { const i = all.find(x => x.id == e.dataset.id); m[i.id] = Math.max(0, Math.min(i.max, (m[i.id] || 0) + +e.dataset.v)); }
    const b = (i, v, ic, l, off) => `<button type="button" class="ib" data-a="editq" data-id="${i.id}" data-v="${v}" aria-label="${l} ${esc(i.name)}" ${off ? 'disabled style="opacity:.3"' : ''}>${I(ic)}</button>`;
    const row = i => `<div class="line" data-n="${esc(i.name)}" style="align-items:center"><div class="sp" ${i.was && !m[i.id] ? 'style="opacity:.5;text-decoration:line-through"' : ''}><h3>${esc(i.name)}</h3>${sar(i.price)}</div>${m[i.id] ? `<span class="qty">${b(i, 1, 'plus', 'زيادة', m[i.id] >= i.max)}<b class="num">${m[i.id]}</b>${b(i, -1, 'minus', 'إنقاص')}</span><button type="button" class="ib" style="color:var(--bad)" data-a="editq" data-id="${i.id}" data-v="-99" aria-label="حذف ${esc(i.name)}">${I('trash')}</button>` : `<button type="button" class="btn sec sm" data-a="editq" data-id="${i.id}" data-v="${i.was || 1}">${i.was ? 'رجّعه' : 'إضافة'}</button>`}</div>`;
    const inOrder = all.filter(i => i.was || m[i.id]), more = all.filter(i => !i.was && !m[i.id]), left = all.filter(i => m[i.id]), same = all.every(i => (m[i.id] || 0) === i.was);
    sheet(`<h2>تعديل الطلب</h2><div class="card">${inOrder.map(row).join('')}<div class="line tot"><b class="sp">المجموع بعد التعديل</b>${sar(left.reduce((a, i) => a + i.price * m[i.id], 0))}</div></div>
      ${more.length ? `<h3>أضف من ${esc(o.shop_name)}</h3>${more.length > 6 ? '<input class="in" type="search" data-efind placeholder="ابحث عن صنف" aria-label="ابحث عن صنف">' : ''}<div class="card" id="emore">${more.map(row).join('')}</div>` : ''}
      <p class="mut">${!left.length ? 'إذا ما تبغى شيئًا من الطلب، ارجع واضغط «إلغاء الطلب».' : now ? 'المحل ما قبل الطلب للحين، والتعديل يتم مباشرة.' : 'المحل بدأ في الطلب، فيوصله تعديلك ويوافق عليه.'}</p><button class="btn w" data-a="editsend" ${same || !left.length ? 'disabled' : ''}>${now ? 'حفظ التعديل' : 'إرسال التعديل للمحل'}</button><button class="btn sec w" data-a="shut">رجوع</button>`);
    if (find && $('[data-efind]')) { $('[data-efind]').value = find; $('[data-efind]').dispatchEvent(new Event('input', { bubbles: true })); } $('#sheet>div').scrollTop = top;
  },
  editsend: async () => { const o = cur.order, now = ['new', 'quoted'].includes(o.status), items = Object.entries(form.edit).filter(([, q]) => q).map(([id, qty]) => ({ id: +id, qty })); await act(now ? 'edit' : 'ask', { type: 'items', items }); toast(now ? 'تعدّل طلبك' : 'وصل تعديلك للمحل'); },
  askprice: () => sheet(`<form class="stack" data-f="askprice"><h2>كم المبلغ بعد التعديل؟</h2><p style="white-space:pre-wrap">${esc(cur.order.ask.note)}</p>${field('المبلغ الكامل بالريال', 'total', cur.order.total, 'inputmode="decimal" required')}<button class="btn w">إرسال للزبون</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  pdf: () => pdfSheet(),
  pdfnow: async () => { cur.pdf = makePdf(cur.order); await A.pdfsend({ dataset: { v: 'wa' } }); },
  pdfsend: async e => {
    const o = cur.order, wa = e.dataset.v === 'wa', to = me.role === 'customer' ? '' : o.customer_phone.replace(/^0/, '966'), b64 = await cur.pdf, name = `mashaweer-order-${o.id}.pdf`;
    if (me.role === 'shop') api(`orders/${o.id}/billed`, {}).then(() => route === 'order' && draw(true)).catch(() => {});
    const link = () => window.open(`https://wa.me/${to}?text=${encodeURIComponent(pdfText(o))}`, '_blank');
    if (window.Native) {
      if (Native.share) Native.share(b64, o.id, wa, to);
      else { toast('إرسال ملف PDF يحتاج نسخة التطبيق الجديدة، نرسل لك الملخص مكتوبًا'); location.href = `https://wa.me/${to}?text=${encodeURIComponent(pdfText(o))}`; }
      return shut();
    }
    const f = new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (x) { if (x.name !== 'AbortError') throw new Error('ما قدرنا نفتح المشاركة، جرب مرة ثانية'); } return shut(); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); if (wa) link(); shut(); toast(wa ? 'نزل الملف، أرفقه في محادثة واتساب' : 'نزل الملف في جهازك');
  },
  problem: () => sheet(`<form class="stack" data-f="problem"><h2>وش المشكلة؟</h2><label class="f">توصل للإدارة والمحل والسائق<textarea class="in" name="reason" required maxlength="300" placeholder="ما وصلني الطلب، أو ناقص صنف"></textarea></label><button class="btn w">إرسال البلاغ</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  act: async e => {
    const v = e.dataset.v, Q = { pick: ['استلمت الطلب من المحل؟', 'يشوف الزبون موقعك على الخريطة من الآن لين تسلّم الطلب، ثم يوقف لحاله.', 'نعم، استلمته'], ask: ['تطلب إلغاء الطلب؟', 'المحل بدأ فيه، فلازم يوافق على الإلغاء.', 'طلب الإلغاء'], cancel: ['تلغي الطلب؟', 'ما تقدر ترجعه بعد الإلغاء.', 'إلغاء الطلب'], confirm: ['استلمت طلبك كامل؟', 'بعد التأكيد يكتمل الطلب وما تقدر ترسل بلاغًا عنه.', 'نعم، استلمته'], admin_done: ['تنهي الطلب كمكتمل؟', 'ينقفل البلاغ إن وُجد، ويوصل تنبيه للجميع.', 'إنهاء الطلب'], release: ['تعتذر عن المشوار؟', 'الزبون يختار سائقًا غيرك، وما يظهر لك مرة ثانية.', 'أعتذر'], admin_cancel: ['تلغي الطلب؟', 'يوصل تنبيه للزبون والمحل والسائق.', 'إلغاء الطلب'], unassign: ['تسحب الطلب من السائق؟', 'يرجع لبقية السائقين.', 'سحب'] }[v];
    if (Q) ask(...Q, () => act(v, v === 'ask' ? { type: 'cancel' } : {}), !['confirm', 'admin_done', 'pick'].includes(v)); else await act(v, v === 'accept' ? { seen: cur.order.total } : v === 'ask_ok' ? { type: cur.order.ask.type } : v === 'ask_accept' ? { total: cur.order.ask.total } : {});
  },
  pw: () => sheet(`<form class="stack" data-f="pw"><h2>تغيير كلمة المرور</h2>${field('الحالية', 'old', '', 'type="password" dir="ltr" required')}${field('الجديدة', 'password', '', 'type="password" dir="ltr" minlength="6" required', '6 خانات أو أكثر')}<button class="btn w">حفظ</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  delme: () => ask('تحذف حسابك؟', 'يُحذف اسمك وجوالك وعنوانك نهائيًا.', 'حذف الحساب', async () => { await api('me', null, 'DELETE'); signOut(); toast('انحذف حسابك'); }, 1),
  alerts: async () => { me = await api('online', { online: !me.online }); watch(); draw(true); if (me.online && window.Native) Native.battery(); },
  battery: () => Native.battery(),
  prod: e => { const p = cur.products.find(x => x.id == e.dataset.id) || {}; form.image = null; const secs = [...new Set(cur.products.map(x => x.section).filter(Boolean))]; sheet(`<form class="stack" data-f="prod" data-id="${p.id || ''}"><h2>${p.id ? 'تعديل الصنف' : 'صنف جديد'}</h2>${field('الاسم', 'name', p.name, 'required maxlength="80"')}${field('السعر بالريال', 'price', p.price, 'inputmode="decimal" required')}${field('القسم', 'section', p.section, 'maxlength="40" list="secs" placeholder="مشروبات"', 'اختياري')}<datalist id="secs">${secs.map(x => `<option value="${esc(x)}">`).join('')}</datalist>${photo(p.image_id)}<button class="btn w">حفظ</button><div class="btns">${p.id ? `<button type="button" class="btn bad" data-a="pdel" data-id="${p.id}">حذف</button>` : ''}<button type="button" class="btn sec" data-a="shut">رجوع</button></div></form>`); },
  ptog: async e => { await api(`products/${e.dataset.id}?shop=${cur.sid}`, { toggle: 1 }); draw(true); },
  pdel: e => { const id = e.dataset.id; ask('تحذف الصنف؟', 'إذا كان ناقصًا مؤقتًا، يكفي تطفي زر التوفر.', 'حذف', async () => { await api(`products/${id}?shop=${cur.sid}`, null, 'DELETE'); draw(true); }, 1); },
  newdriver: () => sheet(`<form class="stack" data-f="driver"><h2>سائق جديد</h2>${field('الاسم', 'name', '', 'required maxlength="60"')}${field('رقم الجوال', 'phone', '', PHONE.replace('autocomplete="tel"', 'autocomplete="off"'))}${field('كلمة المرور', 'password', '', 'dir="ltr" required minlength="6" autocomplete="off"', 'أعطها للسائق')}<button class="btn w">إضافة السائق</button><button type="button" class="btn sec w" data-a="shut">رجوع</button></form>`),
  person: e => { const x = cur.people.find(p => p.id == e.dataset.id); sheet(`<h2>${esc(x.name)}</h2><p class="mut num">${esc(x.phone)}${x.area ? '، ' + esc(x.area) : ''}</p><a class="btn sec w" href="tel:${esc(x.phone)}">${I('phone')}اتصال</a><form class="card stack" data-f="resetpw" data-id="${x.id}">${field('كلمة مرور جديدة', 'password', '', 'dir="ltr" minlength="6" required autocomplete="off"')}<button class="btn sec w">تغيير كلمة المرور</button></form><div class="btns"><button class="btn ${x.active ? 'bad' : ''}" data-a="block" data-id="${x.id}" data-v="${x.active ? '' : 1}">${x.active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</button><button class="btn sec" data-a="shut">رجوع</button></div>`); },
  block: async e => { await api('users/' + e.dataset.id, { active: !!e.dataset.v }); shut(); draw(true); },
};
const F = {
  login: async b => { signIn(await api('login', b)); const a = me.role === 'customer' && cur.after; cur.after = null; go(a || (me.role === 'driver' ? 'choose' : start())); }, register: async b => { signIn(await api('register', b)); const a = cur.after; go('verify'); if (!a) cur.after = null; },
  order: async (b, f) => { if (cur.shop.category !== 'carwash' && form.delivery && form.lat == null) { A.pickmap(); throw new Error('حدد مكان التوصيل على الخريطة أولًا'); } const w = !!f.dataset.w, r = await api('orders', { shop: cur.shop.id, written: w, items: w ? [] : Object.entries(cart.items).map(([id, qty]) => ({ id: +id, qty })), note: b.note, delivery: cur.shop.category !== 'carwash' && form.delivery, area: b.area, address: b.address, receiver: b.receiver, short: b.short, lat: form.lat, lng: form.lng }); if (!w) clearCart(); if (form.delivery && b.area) Object.assign(me, { area: b.area, address: b.address, lat: form.lat, lng: form.lng, short_address: (b.short || '').toUpperCase() }); watch(); history.replaceState(null, '', '#orders'); cur.offer = r.id; go('order/' + r.id); },
  verify: async b => { await api('verify', b); me.verified = true; toast('تأكد رقمك، شكرًا لك'); const a = cur.after; cur.after = null; go(a || 'home'); }, phone: async b => { await api('phone', b); me = await api('me'); shut(); toast('تعدّل الرقم'); draw(true); },
  me: async b => { me = await api('me', b); toast('انحفظت بياناتك'); }, pw: async b => { await api('me', b); shut(); toast('تغيرت كلمة المرور'); },
  fee: async (b, f) => { await api(`orders/${f.dataset.id}/${f.dataset.act}`, b); shut(); watch(); go('order/' + f.dataset.id); }, quote: b => act('accept', b), reject: b => act('reject', b), askno: b => act('ask_no', b), editnote: async b => { const now = ['new', 'quoted'].includes(cur.order.status); await act(now ? 'edit' : 'ask', { ...b, type: 'note' }); toast(now ? 'تعدّل طلبك' : 'وصل تعديلك للمحل'); }, askprice: b => act('ask_price', { ...b, note: cur.order.ask.note }), problem: async b => { await act('problem', b); toast('وصل بلاغك للإدارة'); },
  prod: async (b, f) => { await api('products' + (f.dataset.id ? '/' + f.dataset.id : ''), { ...b, shop: cur.sid, image: form.image }); shut(); draw(true); },
  shop: async (b, f) => { await api('shops' + (f.dataset.id ? '/' + f.dataset.id : ''), { ...b, image: form.image, active: f.dataset.id ? !!b.active : true }); toast(f.dataset.id ? 'انحفظ التعديل' : 'انضاف المحل'); go('shops'); },
  driver: async b => { await api('drivers', b); shut(); toast('انضاف السائق'); draw(true); }, resetpw: async (b, f) => { await api('users/' + f.dataset.id, b); shut(); toast('تغيرت كلمة المرور'); },
  wipe: async b => { const r = await api('wipe', b); shut(); toast(`انحذفت كل الطلبات، وعددها ${r.n}`); go('orders'); },
  areas: async b => { await api('areas', { areas: b.areas.split('\n') }); toast('انحفظت القائمة'); go('more'); },
};
document.addEventListener('click', async e => {
  if (e.target.id === 'sheet') return shut();
  const b = e.target.closest('[data-go],[data-a]'); if (!b) return; if (b.dataset.go) return go(b.dataset.go);
  if (b.dataset.busy) return; b.dataset.busy = 1; try { await A[b.dataset.a](b); } catch (x) { fail(x); if (x.code === 409) { shut(); draw(true); } } delete b.dataset.busy;
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, b = f.querySelector('.btn:not([type=button])'); if (b.disabled) return; b.disabled = true;
  try { await F[f.dataset.f](Object.fromEntries([...new FormData(f)].filter(([, v]) => typeof v === 'string')), f); } catch (x) { fail(x); if (x.code === 409) { shut(); draw(true); } } b.disabled = false;
});
document.addEventListener('input', e => { if (e.target.matches('[data-efind]')) document.querySelectorAll('#emore .line').forEach(l => l.hidden = !l.dataset.n.includes(e.target.value.trim())); if (e.target.matches('[data-find]')) { const s = e.target.value.trim(); app.querySelectorAll('.wrap .card').forEach(c => c.hidden = !c.textContent.includes(s)); } });
document.addEventListener('change', async e => {
  if (!e.target.matches('[data-photo]') || !e.target.files[0]) return;
  try { const u = URL.createObjectURL(e.target.files[0]), im = new Image(); im.src = u; await im.decode(); const k = Math.min(1, 700 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); form.image = c.toDataURL('image/jpeg', .78); URL.revokeObjectURL(u); $('#ph').innerHTML = `<img src="${form.image}" alt="">`; } catch { fail(new Error('ما قدرنا نقرأ الصورة')); }
});

let seq = 0;
async function draw(quiet) {
  const [r, a] = (location.hash.slice(1) || start()).split('/'), n = ++seq; const page = Object.hasOwn(V, r) ? r : start();
  if (!quiet) { form = {}; shut(); } route = page; nav();
  if (!quiet && page !== cur.page) app.innerHTML = '<p class="load">لحظة…</p>';
  try { const h = await V[page](a); if (n !== seq || h == null) return; const f = quiet && $('[data-find]')?.value, foc = f && document.activeElement?.matches('[data-find]'); app.innerHTML = h; mountMaps(); mountTrack(); if (page === 'order' && me?.role === 'driver' && cur.order?.status === 'onway' && !quiet) shareStart(); if (page === 'order' && cur.offer && cur.offer === cur.order.id) { cur.offer = null; if (cur.order.total != null) setTimeout(() => route === 'order' && pdfSheet(cur.order.status === 'new')); } if (f && $('[data-find]')) { const i = $('[data-find]'); i.value = f; i.dispatchEvent(new Event('input', { bubbles: true })); if (foc) i.focus(); } cur.page = page; if (!quiet) scrollTo(0, 0); nav(); }
  catch (e) { if (n !== seq) return; if (quiet && e.code === 404) { fail(e); return go(start()); } if (quiet) return; app.innerHTML = bar('', page !== start()) + empty('info', esc(e.message), '', '<button class="btn" data-a="retry">حاول مرة ثانية</button>'); }
}
A.retry = () => draw();
const LIVE = ['orders', 'order', 'pool', 'customers'], isLive = () => LIVE.includes(route) || (route === 'home' && cur.live) || (route === 'verify' && !$('[name=code]')?.value);
async function poll() {
  clearTimeout(timer);
  if (token && !document.hidden) try {
    const r = await api('notify?since=' + last); if (last) r.events.forEach(e => toast(e.title, e.body, e.order)); last = Math.max(r.last, last);
    if (r.rev !== rev && $('#sheet').hidden) { rev = r.rev; if (isLive()) draw(true); } // النافذة مفتوحة: نحدّث بعد إغلاقها
  } catch {}
  timer = setTimeout(poll, 5000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
addEventListener('hashchange', () => draw());
(async () => { if (token) { for (;;) { try { me = await api('me'); break; } catch (e) { if (!token) break; app.innerHTML = empty('info', esc(e.message), 'نحاول مرة ثانية تلقائيًا'); await new Promise(r => setTimeout(r, 4000)); } } watch(); } if (!location.hash && me && (me.as || me.role) === 'driver') history.replaceState(null, '', '#choose'); await draw(); poll(); })();
