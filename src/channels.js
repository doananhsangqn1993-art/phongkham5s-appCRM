// Facebook Messenger và Zalo OA: nhận tin (webhook) và gửi tin.
// Mã bí mật đặt trong Cloudflare (Settings > Variables and Secrets), không bao giờ ghi vào mã nguồn.
import { getDoc, writeDocs } from "./store.js";

const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
async function hmacHex(key, msg, algo = "SHA-256") {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: algo }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const sha256 = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const eq = (a, b) => a.length === b.length && [...a].every((c, i) => c === b[i]);

/* ---------- Facebook ---------- */
const GRAPH = "https://graph.facebook.com/v26.0";
// Mã xác minh webhook: dùng FB_VERIFY_TOKEN nếu có, nếu không thì tự tạo từ SESSION_SECRET và ADMIN_PASSWORD (hiện ở trang Cài đặt cho quản lý).
export async function fbVerifyToken(env) {
  if (env.FB_VERIFY_TOKEN) return env.FB_VERIFY_TOKEN;
  const key = (env.SESSION_SECRET || "") + "|" + (env.ADMIN_PASSWORD || "");
  return key !== "|" ? "pk5s-" + (await hmacHex(key, "fb-verify")).slice(0, 20) : "";
}
// Nhiều Fanpage: FB_PAGE_TOKEN, FB_PAGE_TOKEN_2, FB_PAGE_TOKEN_3... Mỗi tin nhắn đến mang mã Fanpage (entry.id), gửi lại bằng đúng mã của Fanpage đó.
const fbKeys = env => Object.keys(env).filter(k => /^FB_PAGE_TOKEN(_\d+)?$/.test(k) && env[k]).sort((a, b) => (+a.split("_")[3] || 1) - (+b.split("_")[3] || 1));
const fbTokens = env => fbKeys(env).map(k => env[k]);
// Fanpage nào dùng mã nào: học từ lần gọi thành công (mã người gửi PSID chỉ dùng được với mã của đúng Fanpage), lưu tên biến (không lưu mã) vào secret/fbmap.
let pageMap = null;
async function loadMap(env) {
  if (pageMap) return pageMap;
  pageMap = {};
  try { const d = await getDoc(env.DB, "secret", "fbmap"); if (d) for (const [k, v] of Object.entries(d)) if (/^\d+$/.test(k)) pageMap[k] = v } catch (e) {}
  return pageMap;
}
async function remember(env, page, key) {
  if (!page) return; const m = await loadMap(env); if (m[page] === key) return;
  m[page] = key; await writeDocs(env.DB, [["secret", "fbmap", { [page]: key }]]).catch(() => {});
}
async function fbCandidates(env, page) {
  const keys = fbKeys(env); if (keys.length <= 1 || !page) return keys;
  const k = (await loadMap(env))[page];
  return k && keys.includes(k) ? [k, ...keys.filter(x => x !== k)] : keys;
}
let pageCache = null;
export const fbDiag = { tokenErr: "" };
// Tên các Fanpage để hiện ở trang Cài đặt (cần quyền đọc Trang; thiếu quyền thì bỏ qua, nhận và gửi tin vẫn chạy).
export async function fbPages(env) {
  if (pageCache) return pageCache;
  const m = {}; fbDiag.tokenErr = ""; let ok = 0;
  for (const key of fbKeys(env)) {
    try {
      const j = await (await fetch(`${GRAPH}/me?fields=id,name&access_token=${encodeURIComponent(env[key])}`)).json();
      if (j.id) { ok++; m[j.id] = { name: j.name || "" }; await remember(env, j.id, key) }
      else fbDiag.tokenErr = (j.error && j.error.message) || "Mã Fanpage không dùng được";
    } catch (e) { fbDiag.tokenErr = "Không gọi được Facebook" }
  }
  if (ok === fbKeys(env).length) pageCache = m;
  return m;
}
export async function fbPageName(env, page) {
  if (!page || fbKeys(env).length <= 1) return "";
  const m = await fbPages(env); return (m[page] && m[page].name) || "";
}
export async function fbVerify(url, env) {
  const p = url.searchParams, want = await fbVerifyToken(env);
  if (p.get("hub.mode") === "subscribe" && want && p.get("hub.verify_token") === want) return new Response(p.get("hub.challenge") || "");
  return new Response("forbidden", { status: 403 });
}
// Trả về danh sách {uid, text, page, mid}. mid là mã tin của Facebook: Facebook có thể gửi lại cùng một tin nhiều lần, dùng mid để bỏ tin trùng.
export async function fbParse(req, env, raw) {
  if (env.FB_APP_SECRET) {
    const sig = (req.headers.get("x-hub-signature-256") || "").replace("sha256=", "");
    if (!eq(sig, await hmacHex(env.FB_APP_SECRET, raw))) return null;
  }
  let body; try { body = JSON.parse(raw || "{}") } catch (e) { return [] }
  const out = [];
  for (const e of body.entry || []) for (const m of e.messaging || []) {
    if (!m.sender) continue;
    const page = String(e.id || (m.recipient && m.recipient.id) || "");
    // Khách bấm nút (Bắt đầu, menu cố định): coi như khách nhắn tiêu đề nút.
    if (m.postback && (m.postback.title || m.postback.payload)) { out.push({ uid: String(m.sender.id), text: String(m.postback.title || m.postback.payload), page, mid: m.postback.mid || "" }); continue }
    if (!m.message || m.message.is_echo) continue;
    const text = m.message.text || (m.message.attachments ? "[Khách gửi tệp đính kèm, mở Messenger để xem]" : "");
    if (text) out.push({ uid: String(m.sender.id), text, page, mid: m.message.mid || "" });
  }
  return out;
}
export async function fbName(env, uid, page) {
  for (const key of await fbCandidates(env, page)) {
    try {
      const j = await (await fetch(`${GRAPH}/${uid}?fields=first_name,last_name&access_token=${encodeURIComponent(env[key])}`)).json();
      if (j.error) continue;
      await remember(env, page, key);
      return [j.last_name, j.first_name].filter(Boolean).join(" ");
    } catch (e) {}
  }
  return "";
}
async function fbSend(env, uid, text, page) {
  const keys = await fbCandidates(env, page); if (!keys.length) return "Chưa cài FB_PAGE_TOKEN";
  let err = "";
  // Lỗi mạng hoặc Facebook quá tải (5xx): chờ một chút rồi gửi lại một lần.
  const post = async key => {
    const go = () => fetch(GRAPH + "/me/messages?access_token=" + encodeURIComponent(env[key]), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ recipient: { id: uid }, messaging_type: "RESPONSE", message: { text: text.slice(0, 1990) } })
    });
    try { const r = await go(); if (r.status < 500) return r } catch (e) {}
    await new Promise(res => setTimeout(res, 800));
    return go();
  };
  for (const key of keys) {
    const r = await post(key);
    if (r.ok) { await remember(env, page, key); return "" }
    const j = await r.json().catch(() => ({}));
    if ((j.error && j.error.code) === 10 || (j.error && j.error.error_subcode === 2018278)) return "Facebook chặn vì khách nhắn đã quá 24 giờ";
    err = "Facebook báo lỗi: " + ((j.error && j.error.message) || r.status);
  }
  return err;
}

/* ---------- Zalo OA ---------- */
// Chữ ký: sha256(appId + nội dung + timestamp + OA secret key)
export async function zaloParse(req, env, raw) {
  if (env.ZALO_OA_SECRET && env.ZALO_APP_ID) {
    const body0 = JSON.parse(raw || "{}");
    const sig = (req.headers.get("x-zevent-signature") || "").replace(/^mac=/, "");
    const want = await sha256(env.ZALO_APP_ID + raw + (body0.timestamp || "") + env.ZALO_OA_SECRET);
    if (!eq(sig, want)) return null;
  }
  let b; try { b = JSON.parse(raw || "{}") } catch (e) { return [] }
  const mid = String((b.message && b.message.msg_id) || "");
  if (b.event_name === "user_send_text" && b.sender && b.message) return [{ uid: String(b.sender.id), text: String(b.message.text || ""), mid }];
  if (/^user_send_(image|file|sticker|gif|link|audio|video|location)$/.test(b.event_name || "") && b.sender) return [{ uid: String(b.sender.id), text: "[Khách gửi " + b.event_name.replace("user_send_", "") + ", mở Zalo OA để xem]", mid }];
  return [];
}
// Access token Zalo hết hạn sau khoảng 25 giờ; dùng refresh token để lấy mới và lưu lại (refresh token cũng đổi mỗi lần).
async function zaloToken(env, force) {
  const db = env.DB;
  const saved = await getDoc(db, "secret", "zalo") || {};
  if (!force && saved.access && saved.exp > Date.now() + 60000) return saved.access;
  const refresh = saved.refresh || env.ZALO_REFRESH_TOKEN;
  if (!refresh || !env.ZALO_APP_ID || !env.ZALO_APP_SECRET) return "";
  const r = await fetch("https://oauth.zaloapp.com/v4/oa/access_token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", secret_key: env.ZALO_APP_SECRET },
    body: new URLSearchParams({ refresh_token: refresh, app_id: env.ZALO_APP_ID, grant_type: "refresh_token" })
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) { await writeDocs(db, [["secret", "zalo", { err: "Không làm mới được mã Zalo: " + (j.error_description || j.error_name || j.error || r.status) + ". Bấm Kết nối Zalo OA lại.", errAt: Date.now() }]]); return "" }
  await writeDocs(db, [["secret", "zalo", { access: j.access_token, refresh: j.refresh_token || refresh, exp: Date.now() + (+j.expires_in || 90000) * 1000, err: "" }]]);
  return j.access_token;
}

// Nút "Kết nối Zalo OA" trong Cài đặt: quản lý bấm, đăng nhập Zalo và đồng ý cấp quyền cho app; Zalo quay về /zalo/callback,
// máy chủ đổi mã lấy refresh token và tự lưu (không cần chép mã vào Cloudflare). Dùng PKCE theo tài liệu OA API v4.
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
export async function zaloStart(env, origin) {
  if (!env.ZALO_APP_ID || !env.ZALO_APP_SECRET) return { error: "Chưa có ZALO_APP_ID và ZALO_APP_SECRET trong Cloudflare." };
  const verifier = rand(32), state = rand(16);
  const challenge = b64u(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
  await writeDocs(env.DB, [["secret", "zalo_oauth", { state, verifier, at: Date.now() }]]);
  return { url: "https://oauth.zaloapp.com/v4/oa/permission?" + new URLSearchParams({ app_id: env.ZALO_APP_ID, redirect_uri: origin + "/zalo/callback", code_challenge: challenge, state }) };
}
export async function zaloCallback(env, url) {
  const page = (ok, msg) => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font:16px system-ui;padding:32px;max-width:520px;margin:auto"><h2>' + (ok ? "Đã kết nối Zalo OA" : "Chưa kết nối được Zalo") + "</h2><p>" + msg.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + '</p><p><a href="/">Về trang quản lý</a></p>', { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8" } });
  const o = await getDoc(env.DB, "secret", "zalo_oauth");
  const code = url.searchParams.get("code"), state = url.searchParams.get("state") || "";
  if (!o || !o.state || !eq(state, o.state) || Date.now() - o.at > 15 * 60000) return page(false, "Liên kết đã hết hạn. Vào Cài đặt > Kênh kết nối và bấm Kết nối Zalo OA lại.");
  if (!code) return page(false, "Zalo không trả về mã cấp quyền (có thể bạn đã bấm Hủy).");
  const r = await fetch("https://oauth.zaloapp.com/v4/oa/access_token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", secret_key: env.ZALO_APP_SECRET },
    body: new URLSearchParams({ code, app_id: env.ZALO_APP_ID, grant_type: "authorization_code", code_verifier: o.verifier })
  });
  const j = await r.json().catch(() => ({}));
  await writeDocs(env.DB, [["secret", "zalo_oauth", { state: "", verifier: "" }]]);
  if (!j.access_token) return page(false, "Zalo báo lỗi: " + (j.error_description || j.error_name || j.error || r.status));
  const oa = String(url.searchParams.get("oa_id") || "");
  await writeDocs(env.DB, [["secret", "zalo", { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (+j.expires_in || 90000) * 1000, oa, connectedAt: Date.now(), err: "" }]]);
  let name = ""; try { const g = await (await fetch("https://openapi.zalo.me/v2.0/oa/getoa", { headers: { access_token: j.access_token } })).json(); name = (g.data && g.data.name) || "" } catch (e) {}
  if (name) await writeDocs(env.DB, [["secret", "zalo", { oaName: name }]]);
  return page(true, "Tin nhắn gửi tới " + (name || "Zalo OA") + " sẽ về hộp thư Tư vấn của CRM.");
}
export async function zaloStatus(env) {
  const d = await getDoc(env.DB, "secret", "zalo") || {};
  return { app: !!(env.ZALO_APP_ID && env.ZALO_APP_SECRET), linked: !!(d.refresh || env.ZALO_REFRESH_TOKEN), oaName: d.oaName || "", err: d.err || "", sig: !!env.ZALO_OA_SECRET };
}
export async function zaloName(env, uid) {
  try { const tk = await zaloToken(env); if (!tk) return ""; const r = await fetch("https://openapi.zalo.me/v3.0/oa/user/detail?data=" + encodeURIComponent(JSON.stringify({ user_id: uid })), { headers: { access_token: tk } }); const j = await r.json(); return (j.data && j.data.display_name) || "" } catch (e) { return "" }
}
async function zaloSend(env, uid, text, retry) {
  const tk = await zaloToken(env, retry); if (!tk) return "Chưa cài Zalo OA (ZALO_APP_ID, ZALO_APP_SECRET, ZALO_REFRESH_TOKEN)";
  const r = await fetch("https://openapi.zalo.me/v3.0/oa/message/cs", {
    method: "POST", headers: { "content-type": "application/json", access_token: tk },
    body: JSON.stringify({ recipient: { user_id: uid }, message: { text: text.slice(0, 2000) } })
  });
  const j = await r.json().catch(() => ({}));
  if (j.error === 0) return "";
  if (!retry && (j.error === -216 || j.error === -124)) return zaloSend(env, uid, text, true);
  return "Zalo báo lỗi: " + (j.message || j.error);
}

// Gửi các tin trong hàng chờ; lỗi được ghi vào cuộc chat dưới dạng tin hệ thống để nhân viên biết mà gọi.
export async function deliver(env, outbox) {
  const fails = [];
  for (const o of outbox) {
    if (!o.uid) continue;
    let err = "";
    try { err = o.channel === "fb" ? await fbSend(env, o.uid, o.text, o.page) : o.channel === "zalo" ? await zaloSend(env, o.uid, o.text) : "" } catch (e) { err = "Lỗi mạng khi gửi" }
    if (err) fails.push({ chatId: o.chatId, err });
  }
  if (fails.length) {
    const at = Date.now();
    await writeDocs(env.DB, fails.map((f, i) => ["chats", f.chatId, { messages: [{ from: "sys", text: "Không gửi được tin: " + f.err, at: at + i }] }]));
  }
}
