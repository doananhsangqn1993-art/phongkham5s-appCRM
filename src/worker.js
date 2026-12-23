// Máy chủ Phòng khám 5S CRM (Cloudflare Worker).
// - Trang quản trị:   /            (public/index.html) gọi /api/*
// - Khung chat web:   /widget.js   gọi /w/*
// - Trang Đặt lịch, Hỏi đáp của website: /api/site (cùng định dạng với Google Apps Script cũ)
// - Facebook, Zalo:   /webhook/fb, /webhook/zalo
// - Việc tự động:     cron mỗi 2 phút, và 9 giờ sáng mỗi ngày (giờ Việt Nam)
import { ensureSchema, getDoc, query, writeDocs, deleteDoc, loadState, persist, claimOnce, unclaim, lock, unlock, cleanup, retry } from "./store.js";
import { makeEngine, DAY, fmtDay } from "./engine.js";
import { DEF, DEFAULT_SCRIPTS } from "./defaults.js";
import { fbDiag, fbVerify, fbVerifyToken, fbPages, fbPageName, fbParse, fbName, zaloParse, zaloName, znsSend, deliver } from "./channels.js";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization", "access-control-max-age": "86400" };
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });
const cjson = (o, status = 200) => json(o, status, CORS);
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sign(env, msg) { const k = await crypto.subtle.importKey("raw", enc.encode((env.SESSION_SECRET || "") + "|" + (env.ADMIN_PASSWORD || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(msg))) }
const ROLE_OF = env => [["quan-ly", env.ADMIN_PASSWORD], ["le-tan", env.STAFF_PASSWORD], ["bac-si", env.DOCTOR_PASSWORD]].filter(x => x[1]);
// So sánh không lộ thời gian (chống dò mật khẩu/chữ ký theo thời gian phản hồi).
const safeEq = (a, b) => { a = String(a || ""); b = String(b || ""); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0 };
async function makeToken(env, role) { const exp = Date.now() + 30 * DAY, body = role + "." + exp; return body + "." + await sign(env, body) }
async function auth(req, env) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer /, ""); const [role, exp, sig] = t.split(".");
  if (!role || !exp || !sig || +exp < Date.now()) return null;
  return safeEq(sig, await sign(env, role + "." + exp)) ? role : null;
}
const ADMIN_COLLS = new Set(["chats", "appts", "camps", "scripts", "waitlist", "pages", "config"]);
const MANAGER_ONLY = (coll, id) => coll === "scripts" || coll === "pages" || coll === "camps" || (coll === "config" && id === "widget");

async function seed(db) {
  const w = await getDoc(db, "config", "widget");
  if (!w) await writeDocs(db, [["config", "widget", { ...DEF }]]);
  const sc = await db.prepare("SELECT COUNT(*) n FROM docs WHERE coll='scripts'").first();
  if (!sc || !sc.n) await writeDocs(db, DEFAULT_SCRIPTS.map(x => ["scripts", x.id, x]));
}

// Chạy một thao tác trên engine rồi lưu và gửi tin ra kênh.
async function withEngine(env, ctx, scope, fn, nowMs) {
  const S = await loadState(env.DB, scope); const E = makeEngine(S, nowMs ? { now: () => nowMs } : {}); const r = await fn(E);
  await persist(env.DB, E);
  if (E.outbox.length) ctx.waitUntil(deliver(env, E.outbox));
  return { r, E };
}

async function widgetChat(env, chatId, token) {
  if (!chatId || !token) return null; const c = await getDoc(env.DB, "chats", String(chatId));
  return c && c.token && c.token === token ? c : null;
}
async function widgetView(env, c) {
  const appts = await query(env.DB, "SELECT id, data FROM docs WHERE coll='appts' AND deleted=0 AND ref=?", c.id);
  const wait = await query(env.DB, "SELECT id, data FROM docs WHERE coll='waitlist' AND deleted=0 AND ref=?", c.id);
  return {
    v: c.updatedAt || 0, handoff: !!c.handoff, name: c.name, hasPhone: !!c.phone,
    messages: (c.messages || []).filter(m => m.from !== "sys").map(m => ({ at: m.at, from: m.from === "nv" ? "nv" : "khach", text: m.text, apptId: m.apptId, actions: m.actions, offerId: m.offerId })),
    appts: appts.map(a => ({ id: a.id, time: a.time, status: a.status, confirm: a.confirm, rating: a.rating || 0, svc: a.svc })),
    wait: wait.map(w => ({ id: w.id, status: w.status, offerAt: w.offer ? w.offer.at : 0 }))
  };
}

async function handleWidget(req, env, ctx, url) {
  const db = env.DB, p = url.pathname;
  if (p === "/w/config") {
    const w = { ...DEF, ...(await getDoc(db, "config", "widget") || {}) };
    const E = makeEngine({ settings: w });
    const days = [...Array(+w.daysAhead || 7)].map((_, i) => ({ i, label: i === 0 ? "Hôm nay" : i === 1 ? "Ngày mai" : fmtDay(Date.now() + i * DAY) }));
    return cjson({ title: w.title, color: w.color, greet: w.greet, book: !!w.a_book, askPhone: !!w.askPhone, hours: "T2–T6 " + w.open + "–" + w.close + (w.open2 ? " · T7, CN " + w.open2 + "–" + w.close2 : ""), services: E.services().map(x => x.name), doctors: E.docsFor("").map(d => ({ name: d.name })), days, zalo: w.zalo || "", review: /^https:\/\//i.test(String(w.a_review || "").trim()) ? String(w.a_review).trim() : "" });
  }
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : Object.fromEntries(url.searchParams);
  // Khung chat hỏi mỗi 3 giây "có gì mới không": chỉ đọc giờ cập nhật và mã khách, không đọc cả cuộc chat, cho nhẹ máy chủ.
  if (p === "/w/poll" && body.v && body.chatId && body.token) {
    const r = await retry(() => db.prepare("SELECT ts, json_extract(data, '$.token') tk FROM docs WHERE coll='chats' AND id=? AND deleted=0").bind(String(body.chatId)).first());
    if (r && r.tk && r.tk === body.token && +body.v === (r.ts || 0)) return cjson({ same: true });
  }
  if (p === "/w/start") {
    const { E } = await withEngine(env, ctx, { chatId: "_none_" }, E => E.startChat({ ...body, source: body.source || "Website" }));
    const c = E.S.chats[E.S.chats.length - 1];
    return cjson({ chatId: c.id, token: c.token });
  }
  const c = await widgetChat(env, body.chatId, body.token);
  if (!c) return cjson({ error: "chat" }, 403);
  if (p === "/w/poll") { if (body.v && +body.v === (c.updatedAt || 0)) return cjson({ same: true }); return cjson(await widgetView(env, c)) }
  if (p === "/w/slots") {
    const S = await loadState(db, { chatId: c.id }); const E = makeEngine(S);
    const appt = body.apptId ? S.appts.find(a => a.id === body.apptId && a.chatId === c.id) : null;
    const svc = appt ? appt.svc : body.svc || "";
    return cjson({ slots: E.freeSlots(+body.day || 0, svc, body.doctor || "", appt ? appt.id : null).map(x => ({ t: x.t, doctor: x.doctor })), doctors: E.docsFor(svc).map(d => d.name) });
  }
  let result = { ok: true };
  if (p === "/w/msg") await withEngine(env, ctx, { chatId: c.id }, E => E.inbound(c.id, body.text));
  else if (p === "/w/book") result = (await withEngine(env, ctx, { chatId: c.id }, E => E.book(c.id, body))).r;
  else if (p === "/w/act") {
    await withEngine(env, ctx, { chatId: c.id }, E => {
      const a = body.id && E.S.appts.find(x => x.id === body.id && x.chatId === c.id), w = body.id && E.S.wait.find(x => x.id === body.id && x.chatId === c.id);
      if (body.act === "human") E.handoff(c.id);
      else if (body.act === "confirm" && a) E.confirmAppt(a.id);
      else if (body.act === "rate" && a) E.rateAppt(a.id, +body.n);
      else if (body.act === "gmap" && a) E.gmapClick(a.id);
      else if (body.act === "take" && w) E.takeOffer(w.id);
      else if (body.act === "decline" && w) E.declineOffer(w.id);
      else if (body.act === "profile") E.saveChat(c.id, { ...(body.name ? { name: String(body.name).slice(0, 60) } : {}), ...(body.phone ? { phone: String(body.phone).slice(0, 20) } : {}) });
    });
  } else return cjson({ error: "not_found" }, 404);
  const fresh = await getDoc(db, "chats", c.id);
  return cjson({ ...result, view: await widgetView(env, fresh) });
}

async function handleSite(req, env, ctx, url) {
  if (req.method === "GET") {
    const days = Math.min(+url.searchParams.get("days") || 7, 31);
    const S = await loadState(env.DB, { chatId: "_none_" }); const E = makeEngine(S);
    return cjson({ ok: true, busy: E.siteBusy(days) });
  }
  const data = JSON.parse(await req.text() || "{}");
  if (data.website) return cjson({ ok: true }); // ô ẩn chống máy tự gửi
  if (data.loai === "cau_hoi") return cjson((await withEngine(env, ctx, { chatId: "_none_" }, E => E.siteQuestion(data))).r);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(data.ngay || ""))) {
    // cần mọi cuộc chat để gộp theo số điện thoại
    return cjson((await withEngine(env, ctx, "all", E => E.siteBook(data))).r);
  }
  return cjson({ ok: false, error: "bad_request" });
}

// Xử lý một tin khách gửi từ Facebook/Zalo: tạo hoặc tìm cuộc chat, trợ lý trả lời, lưu, rồi gửi trả lời ra kênh.
async function processInbound(env, channel, it) {
  const id = channel + "_" + it.uid; const existing = await getDoc(env.DB, "chats", id);
  const name = existing ? "" : channel === "fb" ? await fbName(env, it.uid, it.page) : await zaloName(env, it.uid);
  const pageName = !existing && channel === "fb" ? await fbPageName(env, it.page) : "";
  const S = await loadState(env.DB, { chatId: id }); if (!existing) S.chats = (await query(env.DB, "SELECT id, data FROM docs WHERE coll='chats' AND deleted=0 AND ts >= ?", Date.now() - 2 * DAY));
  const E = makeEngine(S); const c = E.channelChat(channel, it.uid, name, it.page, pageName); E.inbound(c.id, it.text);
  await persist(env.DB, E);
  if (E.outbox.length) await deliver(env, E.outbox).catch(e => console.log(channel, "gửi trả lời lỗi:", e && e.message));
}

async function handleWebhook(req, env, ctx, url, channel) {
  if (req.method === "GET") return channel === "fb" ? fbVerify(url, env) : new Response("ok");
  const raw = await req.text();
  const items = channel === "fb" ? await fbParse(req, env, raw) : await zaloParse(req, env, raw);
  // Ghi lại lần nhận gần nhất để quản lý xem ở trang Cài đặt khi tin không vào hộp thư.
  const diag = r => writeDocs(env.DB, [["secret", channel + "diag", { at: Date.now(), r }]]).catch(() => {});
  if (items === null) { console.log(channel, "webhook: sai chữ ký"); await diag(channel === "fb" ? "Sai chữ ký: FB_APP_SECRET không khớp với app Facebook" : "Sai chữ ký Zalo"); return new Response("bad signature", { status: 401 }) }
  console.log(channel, "webhook:", items.length, "tin");
  ctx.waitUntil((async () => {
    let n = 0, dup = 0, err = "";
    for (const it of items) {
      // Facebook/Zalo có thể gửi lại cùng một tin (mạng chậm, máy chủ trả lời muộn): mỗi mã tin chỉ xử lý một lần.
      const key = it.mid ? "mid:" + channel + ":" + it.mid : "";
      try { if (key && !(await claimOnce(env.DB, key))) { dup++; continue } } catch (e) {}
      try { await processInbound(env, channel, it); n++ }
      catch (e) {
        // Không để mất tin: cất vào hàng chờ, việc tự động 2 phút một lần sẽ xử lý lại.
        err = (e && e.message) || String(e); console.log(channel, "webhook lỗi:", err);
        const qid = "inq:" + channel + ":" + (it.mid || Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
        await writeDocs(env.DB, [["secret", qid, { channel, it, tries: 1, at: Date.now(), err }]]).catch(() => { if (key) return unclaim(env.DB, key) });
      }
    }
    await diag(err ? "Lỗi khi xử lý tin (đã cất vào hàng chờ, sẽ thử lại sau 2 phút): " + err
      : items.length ? "Nhận " + items.length + " tin, đã đưa vào hộp thư" + (dup ? " (" + dup + " tin trùng đã bỏ qua)" : "")
      : "Nhận sự kiện không có tin nhắn (đã xem, đã gửi...)");
  })());
  return new Response("ok");
}

// Xử lý lại các tin Facebook/Zalo bị lỗi lần đầu (chạy trong việc tự động).
async function retryInbound(env) {
  const rows = (await retry(() => env.DB.prepare("SELECT id, data FROM docs WHERE coll='secret' AND id LIKE 'inq:%' AND deleted=0 ORDER BY updated LIMIT 20").all())).results;
  for (const r of rows) {
    const q = JSON.parse(r.data || "{}");
    try { await processInbound(env, q.channel, q.it); await env.DB.prepare("DELETE FROM docs WHERE coll='secret' AND id=?").bind(r.id).run(); console.log("đã xử lý lại tin", r.id) }
    catch (e) {
      const tries = (q.tries || 1) + 1;
      // Sau khoảng 1 giờ thử lại không được: ghi tin thẳng vào hộp thư (không qua trợ lý) để nhân viên vẫn thấy.
      if (tries > 30) {
        const id = q.channel + "_" + q.it.uid, t = Date.now();
        await writeDocs(env.DB, [["chats", id, { channel: q.channel, uid: q.it.uid, ...(q.it.page ? { pageId: q.it.page } : {}), status: "wait", unread: true, alert: "Tin bị lỗi xử lý", messages: [{ from: "khach", text: q.it.text, at: q.at || t }], updatedAt: t }]]).catch(() => {});
        const c = await getDoc(env.DB, "chats", id).catch(() => null);
        if (c && !c.name) await writeDocs(env.DB, [["chats", id, { name: q.channel === "fb" ? "Khách Facebook" : "Khách Zalo", createdAt: t, phone: "", source: q.channel === "fb" ? "Facebook" : "Zalo" }]]).catch(() => {});
        await env.DB.prepare("DELETE FROM docs WHERE coll='secret' AND id=?").bind(r.id).run().catch(() => {});
      } else await writeDocs(env.DB, [["secret", r.id, { tries, err: (e && e.message) || String(e) }]]).catch(() => {});
    }
  }
}

async function handleApi(req, env, ctx, url) {
  const db = env.DB, p = url.pathname;
  if (p === "/api/login" && req.method === "POST") {
    const { password } = await req.json().catch(() => ({}));
    const roles = ROLE_OF(env);
    if (!roles.length) return json({ error: "Chưa cài mật khẩu. Vào Cloudflare, thêm biến bí mật ADMIN_PASSWORD (xem hướng dẫn)." }, 400);
    const hit = roles.find(r => safeEq(r[1], password));
    if (!hit) { await new Promise(r => setTimeout(r, 800)); return json({ error: "Sai mật khẩu" }, 401) }
    await seed(db);
    return json({ token: await makeToken(env, hit[0]), role: hit[0] });
  }
  const role = await auth(req, env);
  if (!role) return json({ error: "auth" }, 401);
  if (p === "/api/status") return json({ fb: !!env.FB_PAGE_TOKEN, fbSecret: !!env.FB_APP_SECRET, fbVerify: role === "quan-ly" ? await fbVerifyToken(env) : "", fbPages: env.FB_PAGE_TOKEN ? Object.values(await fbPages(env)).map(x => x.name) : [], fbTokenErr: role === "quan-ly" ? fbDiag.tokenErr : "", fbLast: role === "quan-ly" ? await getDoc(db, "secret", "fbdiag") : null, zalo: !!(env.ZALO_APP_ID && env.ZALO_APP_SECRET && env.ZALO_REFRESH_TOKEN), zaloSecret: !!env.ZALO_OA_SECRET, role });
  // Gửi thử tin ZNS ở chế độ development (không tính phí; chỉ tới số của quản trị viên OA/ứng dụng Zalo)
  if (p === "/api/zns-test" && req.method === "POST") {
    if (role !== "quan-ly") return json({ error: "Chỉ quản lý được gửi thử" }, 403);
    const b = await req.json().catch(() => ({})), d = String(b.phone || "").replace(/\D/g, ""), ph = d.startsWith("84") ? d : d.startsWith("0") ? "84" + d.slice(1) : "";
    if (!/^84\d{9}$/.test(ph) || !/^\d+$/.test(String(b.tpl || "").trim())) return json({ error: "Cần số điện thoại và mã mẫu ZNS (chỉ gồm số)" }, 400);
    const err = await znsSend(env, ph, String(b.tpl).trim(), { ten_khach: "Quý khách", thoi_gian: "16:30 Thứ 2, 15/12" }, "test-" + Date.now(), true);
    return json(err ? { error: err } : { ok: true });
  }
  if (p === "/api/sync") {
    const since = +url.searchParams.get("since") || 0;
    const rows = since ? (await db.prepare("SELECT coll, id, data, deleted, updated FROM docs WHERE updated > ? AND coll != 'secret' ORDER BY updated LIMIT 2000").bind(since - 1500).all()).results
      : (await db.prepare("SELECT coll, id, data, deleted, updated FROM docs WHERE deleted=0 AND coll != 'secret'").all()).results;
    const top = rows.reduce((m, r) => Math.max(m, r.updated), since);
    // Gửi nguyên chuỗi JSON đã lưu, không giải mã rồi mã hoá lại: đỡ tốn CPU khi dữ liệu nhiều (gói miễn phí chỉ cho 10 ms CPU mỗi yêu cầu).
    const docs = rows.map(r => '{"c":' + JSON.stringify(r.coll) + ',"id":' + JSON.stringify(r.id) + ',"d":' + (r.deleted ? "null" : r.data || "{}") + "}").join(",");
    return new Response('{"now":' + top + ',"role":' + JSON.stringify(role) + ',"docs":[' + docs + "]}", { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }
  const m = /^\/api\/doc\/([a-z]+)\/([^/]+)$/.exec(p);
  if (m) {
    const coll = m[1], id = decodeURIComponent(m[2]);
    if (!ADMIN_COLLS.has(coll)) return json({ error: "coll" }, 400);
    if (MANAGER_ONLY(coll, id) && role !== "quan-ly") return json({ error: "Chỉ quản lý được sửa mục này" }, 403);
    if (req.method === "DELETE") { await deleteDoc(db, coll, id); return json({ ok: true }) }
    if (req.method === "PUT") {
      const patch = await req.json();
      let before = null; if (coll === "chats") before = await getDoc(db, "chats", id);
      const [saved] = await writeDocs(db, [[coll, id, patch]]);
      // Tin nhân viên vừa gửi trong cuộc chat Facebook/Zalo: chuyển ra kênh
      if (coll === "chats" && (saved.data.channel === "fb" || saved.data.channel === "zalo") && patch.messages) {
        const had = new Set((before && before.messages || []).map(x => x.at + "|" + x.from + "|" + x.text));
        const E = makeEngine({ settings: (await getDoc(db, "config", "widget")) || {} });
        const outbox = patch.messages.filter(x => x.from === "nv" && !had.has(x.at + "|" + x.from + "|" + x.text)).map(x => ({ chatId: id, channel: saved.data.channel, uid: saved.data.uid, page: saved.data.pageId || "", text: E.channelText(x) }));
        if (outbox.length) ctx.waitUntil(deliver(env, outbox));
      }
      return json({ ok: true });
    }
  }
  return json({ error: "not_found" }, 404);
}

async function cron(env, ctx, daily, nowMs) {
  await ensureSchema(env.DB);
  // Khoá: không cho hai lượt chạy chồng nhau (sẽ gửi trùng tin nhắc). Lượt 9 giờ sáng và lượt chạy thử chờ tối đa 50 giây.
  const owner = await lock(env.DB, "cron", 110000, daily || nowMs ? 50000 : 0);
  if (!owner) { console.log("cron: lượt trước chưa xong, bỏ qua"); return 0 }
  try {
    await retryInbound(env).catch(e => console.log("xử lý lại tin lỗi:", e && e.message));
    if (daily) await cleanup(env.DB).catch(() => {});
    const camps = await query(env.DB, "SELECT id, data FROM docs WHERE coll='camps' AND deleted=0"), t = nowMs || Date.now();
    const needAll = daily || camps.some(c => (!c.sentAt && c.when && c.when <= t) || (c.sentAt && c.expires && !c.expiryAt && t < c.expires));
    const { E } = await withEngine(env, ctx, needAll ? "all" : "recent", E => E.runAuto({ daily }), nowMs);
    return E.dirty.size;
  } finally { await unlock(env.DB, "cron", owner) }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), p = url.pathname;
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    if (!env.DB) return json({ error: "Chưa gắn cơ sở dữ liệu D1 (binding DB)." }, 500);
    await ensureSchema(env.DB);
    try {
      if (p.startsWith("/w/")) return await handleWidget(req, env, ctx, url);
      if (p === "/api/site") return await handleSite(req, env, ctx, url);
      if (p === "/webhook/fb") return await handleWebhook(req, env, ctx, url, "fb");
      if (p === "/webhook/zalo") return await handleWebhook(req, env, ctx, url, "zalo");
      if (/^\/zalo_verifier[\w-]*\.html$/.test(p) && env.ZALO_SITE_VERIFY) return new Response(`<html><head><meta name="zalo-platform-site-verification" content="${env.ZALO_SITE_VERIFY.replace(/[^\w-]/g, "")}" /></head><body>There Is No Limit To What You Can Accomplish Using Zalo!</body></html>`, { headers: { "content-type": "text/html" } });
      if (p === "/api/health") return json({ ok: true, time: Date.now() });
      if (p === "/api/run-auto" && req.method === "POST" && await auth(req, env) === "quan-ly") return json({ ok: true, changed: await cron(env, ctx, url.searchParams.get("daily") === "1", env.ALLOW_TEST_TIME === "1" ? +req.headers.get("x-test-now") || 0 : 0) });
      if (p.startsWith("/api/")) return await handleApi(req, env, ctx, url);
    } catch (e) { console.error(e); return json({ error: "server", detail: String(e && e.message || e) }, 500, CORS) }
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("not found", { status: 404 });
  },
  async scheduled(event, env, ctx) {
    // 0 2 * * * là 9 giờ sáng giờ Việt Nam. Lúc 02:00 UTC cả hai lịch cùng chạy: bỏ lượt 2 phút, vì lượt 9 giờ đã làm hết việc của nó.
    const daily = event.cron === "0 2 * * *", at = new Date(event.scheduledTime || Date.now());
    if (!daily && at.getUTCHours() === 2 && at.getUTCMinutes() === 0) return;
    try { await cron(env, ctx, daily) } catch (e) { console.error("cron lỗi:", e && e.message || e) }
  }
};
