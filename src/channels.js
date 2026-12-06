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
const fbTokens = env => Object.keys(env).filter(k => /^FB_PAGE_TOKEN(_\d+)?$/.test(k)).sort((a, b) => (+a.split("_")[3] || 1) - (+b.split("_")[3] || 1)).map(k => env[k]).filter(Boolean);
let pageCache = null;
export const fbDiag = { tokenErr: "" };
export async function fbPages(env) {
  if (pageCache) return pageCache;
  const m = {}; fbDiag.tokenErr = "";
  for (const t of fbTokens(env)) {
    try {
      const j = await (await fetch(`${GRAPH}/me?fields=id,name&access_token=${encodeURIComponent(t)}`)).json();
      if (j.id) m[j.id] = { token: t, name: j.name || "" }; else fbDiag.tokenErr = (j.error && j.error.message) || "Mã Fanpage không dùng được";
    } catch (e) { fbDiag.tokenErr = "Không gọi được Facebook" }
  }
  if (Object.keys(m).length === fbTokens(env).length) pageCache = m;
  return m;
}
async function fbToken(env, page) {
  const toks = fbTokens(env);
  if (toks.length <= 1 || !page) return toks[0] || "";
  const m = await fbPages(env); return (m[page] && m[page].token) || toks[0];
}
export async function fbPageName(env, page) {
  if (!page || fbTokens(env).length <= 1) return "";
  const m = await fbPages(env); return (m[page] && m[page].name) || "";
}
export async function fbVerify(url, env) {
  const p = url.searchParams, want = await fbVerifyToken(env);
  if (p.get("hub.mode") === "subscribe" && want && p.get("hub.verify_token") === want) return new Response(p.get("hub.challenge") || "");
  return new Response("forbidden", { status: 403 });
}
// Trả về danh sách {uid, text}
export async function fbParse(req, env, raw) {
  if (env.FB_APP_SECRET) {
    const sig = (req.headers.get("x-hub-signature-256") || "").replace("sha256=", "");
    if (!eq(sig, await hmacHex(env.FB_APP_SECRET, raw))) return null;
  }
  const body = JSON.parse(raw || "{}"), out = [];
  for (const e of body.entry || []) for (const m of e.messaging || []) {
    if (!m.sender || !m.message || m.message.is_echo) continue;
    const text = m.message.text || (m.message.attachments ? "[Khách gửi tệp đính kèm, mở Messenger để xem]" : "");
    if (text) out.push({ uid: String(m.sender.id), text, page: String(e.id || (m.recipient && m.recipient.id) || "") });
  }
  return out;
}
export async function fbName(env, uid, page) {
  const tk = await fbToken(env, page); if (!tk) return "";
  try { const r = await fetch(`${GRAPH}/${uid}?fields=first_name,last_name&access_token=${encodeURIComponent(tk)}`); const j = await r.json(); return [j.last_name, j.first_name].filter(Boolean).join(" ") } catch (e) { return "" }
}
async function fbSend(env, uid, text, page) {
  const tk = await fbToken(env, page); if (!tk) return "Chưa cài FB_PAGE_TOKEN";
  const r = await fetch(GRAPH + "/me/messages?access_token=" + encodeURIComponent(tk), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipient: { id: uid }, messaging_type: "RESPONSE", message: { text: text.slice(0, 1990) } })
  });
  if (r.ok) return "";
  const j = await r.json().catch(() => ({}));
  const code = j.error && j.error.code;
  return code === 10 || (j.error && j.error.error_subcode === 2018278) ? "Facebook chặn vì khách nhắn đã quá 24 giờ" : "Facebook báo lỗi: " + ((j.error && j.error.message) || r.status);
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
  const b = JSON.parse(raw || "{}");
  if (b.event_name === "user_send_text" && b.sender && b.message) return [{ uid: String(b.sender.id), text: String(b.message.text || "") }];
  if (/^user_send_(image|file|sticker|gif|link|audio|video|location)$/.test(b.event_name || "") && b.sender) return [{ uid: String(b.sender.id), text: "[Khách gửi " + b.event_name.replace("user_send_", "") + ", mở Zalo OA để xem]" }];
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
  if (!j.access_token) return "";
  await writeDocs(db, [["secret", "zalo", { access: j.access_token, refresh: j.refresh_token || refresh, exp: Date.now() + (+j.expires_in || 90000) * 1000 }]]);
  return j.access_token;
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
