// Lưu trữ: một bảng D1 duy nhất, mỗi dòng là một tài liệu JSON (giống cách trang quản trị làm việc).
// coll: chats | appts | camps | scripts | waitlist | pages | config | secret
// ref: chatId của tài liệu (để tìm nhanh lịch hẹn của một cuộc chat), ts: giờ hẹn (appts) hoặc giờ cập nhật (chats).
let ready = false;
export async function ensureSchema(db) {
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS docs (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, ref TEXT, ts INTEGER, PRIMARY KEY (coll, id))"),
    db.prepare("CREATE INDEX IF NOT EXISTS docs_updated ON docs (updated)"),
    db.prepare("CREATE INDEX IF NOT EXISTS docs_ref ON docs (coll, ref)"),
    db.prepare("CREATE INDEX IF NOT EXISTS docs_ts ON docs (coll, ts)")
  ]);
  ready = true;
}

const rowToDoc = r => ({ id: r.id, ...JSON.parse(r.data || "{}") });
const tsOf = (coll, d) => coll === "appts" ? (d.time || null) : coll === "chats" ? (d.updatedAt || null) : null;

// D1 đôi khi báo lỗi tạm thời (mất kết nối, máy chủ khởi động lại). Thử lại vài lần thay vì làm hỏng cả yêu cầu.
const TRANSIENT = /network connection lost|object to be reset|reset because its code was updated|transient|internal error|timed? ?out|overloaded|too many requests/i;
export async function retry(fn, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn() } catch (e) {
      if (i >= tries || !TRANSIENT.test(String(e && e.message || e))) throw e;
      await new Promise(r => setTimeout(r, 120 * i * i));
    }
  }
}

export async function getDoc(db, coll, id) {
  const r = await retry(() => db.prepare("SELECT id, data FROM docs WHERE coll=? AND id=? AND deleted=0").bind(coll, id).first());
  return r ? rowToDoc(r) : null;
}
export async function query(db, sql, ...args) {
  const { results } = await retry(() => db.prepare(sql).bind(...args).all());
  return results.map(rowToDoc);
}

// Gộp thay vì ghi đè: tin nhắn trong cuộc chat và nhật ký được hợp lại, để hai nơi cùng ghi không làm mất tin của nhau.
const msgKey = m => m.at + "|" + m.from + "|" + m.text;
export function mergeDoc(coll, id, old, patch) {
  if (!old) return { ...patch };
  const out = { ...old, ...patch };
  if (coll === "chats" && (old.messages || patch.messages)) {
    const map = new Map();
    (old.messages || []).forEach(m => map.set(msgKey(m), m));
    (patch.messages || []).forEach(m => map.set(msgKey(m), { ...map.get(msgKey(m)), ...m }));
    out.messages = [...map.values()].sort((a, b) => a.at - b.at).slice(-300);
    if (patch.messages) {
      const seen = Math.max(0, ...patch.messages.map(m => m.at));
      const newer = out.messages.filter(m => m.from === "khach" && m.at > seen);
      if (newer.length) { out.status = "wait"; out.unread = true }
    }
    out.updatedAt = Math.max(old.updatedAt || 0, patch.updatedAt || 0, ...out.messages.slice(-1).map(m => m.at));
  }
  if (coll === "config" && (id === "log" || id === "access") && (old.items || patch.items)) {
    const map = new Map();
    [...(old.items || []), ...(patch.items || [])].forEach(x => map.set(x.at + "|" + (x.text || x.action || ""), x));
    out.items = [...map.values()].sort((a, b) => b.at - a.at).slice(0, id === "log" ? 300 : 500);
  }
  return out;
}

let lastStamp = 0;
const stamp = () => { const t = Date.now(); lastStamp = t > lastStamp ? t : lastStamp + 1; return lastStamp };

// Ghi nhiều tài liệu: đọc bản hiện tại, gộp, rồi ghi một lượt.
// opts.onlyExisting(coll, id): true thì bỏ qua tài liệu đã bị xoá hoặc chưa có (để việc tự động không làm sống lại thứ quản lý vừa xoá).
export async function writeDocs(db, items, opts = {}) {
  if (!items.length) return [];
  const olds = await retry(() => db.batch(items.map(([coll, id]) => db.prepare("SELECT id, data, deleted FROM docs WHERE coll=? AND id=?").bind(coll, id))));
  const out = [], stmts = [];
  items.forEach(([coll, id, data], i) => {
    const r = olds[i].results[0];
    const old = r && !r.deleted ? JSON.parse(r.data || "{}") : null;
    if (!old && opts.onlyExisting && opts.onlyExisting(coll, id)) return;
    const { id: _, ...patch } = data;
    const merged = mergeDoc(coll, id, old, patch);
    out.push({ coll, id, data: merged });
    stmts.push(db.prepare("INSERT INTO docs (coll, id, data, updated, deleted, ref, ts) VALUES (?,?,?,?,0,?,?) ON CONFLICT(coll, id) DO UPDATE SET data=excluded.data, updated=excluded.updated, deleted=0, ref=excluded.ref, ts=excluded.ts")
      .bind(coll, id, JSON.stringify(merged), stamp(), merged.chatId || null, tsOf(coll, merged)));
  });
  if (stmts.length) await retry(() => db.batch(stmts));
  return out;
}
export async function deleteDoc(db, coll, id) {
  await retry(() => db.prepare("UPDATE docs SET deleted=1, data=NULL, updated=? WHERE coll=? AND id=?").bind(stamp(), coll, id).run());
}

// Nạp dữ liệu cho bộ não (engine). scope: "all" | "recent" (việc tự động mỗi 2 phút) | {chatId} (một cuộc chat)
export async function loadState(db, scope = "all") {
  const S = { chats: [], appts: [], camps: [], wait: [], scripts: [], settings: {}, log: [] };
  const DAY = 86400000, now = Date.now();
  const cfg = await query(db, "SELECT id, data FROM docs WHERE coll='config' AND id IN ('widget','log') AND deleted=0");
  cfg.forEach(d => { if (d.id === "widget") { const { id, ...x } = d; S.settings = x } if (d.id === "log") S.log = d.items || [] });
  S.scripts = await query(db, "SELECT id, data FROM docs WHERE coll='scripts' AND deleted=0");
  if (scope === "all") {
    S.chats = await query(db, "SELECT id, data FROM docs WHERE coll='chats' AND deleted=0");
    S.appts = await query(db, "SELECT id, data FROM docs WHERE coll='appts' AND deleted=0");
    S.camps = await query(db, "SELECT id, data FROM docs WHERE coll='camps' AND deleted=0");
    S.wait = await query(db, "SELECT id, data FROM docs WHERE coll='waitlist' AND deleted=0");
  } else if (scope === "recent") {
    S.chats = await query(db, "SELECT id, data FROM docs WHERE coll='chats' AND deleted=0 AND ts >= ?", now - 4 * DAY);
    S.appts = await query(db, "SELECT id, data FROM docs WHERE coll='appts' AND deleted=0 AND ts >= ? AND ts <= ?", now - 40 * DAY, now + 40 * DAY);
    S.camps = await query(db, "SELECT id, data FROM docs WHERE coll='camps' AND deleted=0");
    S.wait = await query(db, "SELECT id, data FROM docs WHERE coll='waitlist' AND deleted=0");
    // chat của các lịch hẹn đã nạp (để gửi nhắc lịch cho khách nhắn từ lâu)
    const have = new Set(S.chats.map(c => c.id)), need = [...new Set(S.appts.map(a => a.chatId).filter(id => id && !have.has(id)))];
    for (let i = 0; i < need.length; i += 50) {
      const part = need.slice(i, i + 50);
      S.chats.push(...await query(db, `SELECT id, data FROM docs WHERE coll='chats' AND deleted=0 AND id IN (${part.map(() => "?").join(",")})`, ...part));
    }
  } else if (scope.chatId) {
    const c = await getDoc(db, "chats", scope.chatId); if (c) S.chats = [c];
    S.appts = await query(db, "SELECT id, data FROM docs WHERE coll='appts' AND deleted=0 AND ts >= ? AND ts <= ?", now - 40 * DAY, now + 40 * DAY);
    S.wait = await query(db, "SELECT id, data FROM docs WHERE coll='waitlist' AND deleted=0 AND ref=?", scope.chatId);
  }
  return S;
}

// Ghi lại những gì engine đã đổi. Chỉ ghi những trường engine thực sự sửa (không ghi lại cả tài liệu đã nạp),
// để lúc việc tự động chạy cùng lúc nhân viên sửa thì không ghi đè thay đổi của nhân viên bằng bản cũ.
export async function persist(db, E) {
  const items = [];
  for (const [coll, id, keys] of E.dirty.values()) {
    if (coll === "config" && id === "log") { items.push(["config", "log", { items: E.S.log }]); continue }
    const list = { chats: E.S.chats, appts: E.S.appts, camps: E.S.camps, waitlist: E.S.wait, scripts: E.S.scripts }[coll];
    const d = list && list.find(x => x.id === id); if (!d) continue;
    if (E.created && E.created.has(coll + "/" + id) || !keys) { items.push([coll, id, d]); continue }
    const patch = {}; for (const k of keys) patch[k] = d[k] === undefined ? null : d[k];
    items.push([coll, id, patch]);
  }
  return writeDocs(db, items, { onlyExisting: (coll, id) => !(E.created && E.created.has(coll + "/" + id)) && coll !== "config" });
}

// Đánh dấu "đã làm" một lần duy nhất (ví dụ một tin Facebook theo mã tin): trả về false nếu đã có ai đánh dấu trước.
// Dùng INSERT OR IGNORE nên an toàn cả khi hai yêu cầu đến cùng lúc.
export async function claimOnce(db, key) {
  const r = await retry(() => db.prepare("INSERT OR IGNORE INTO docs (coll, id, data, updated, deleted) VALUES ('secret', ?, '{}', ?, 0)").bind(key, Date.now()).run());
  return !!(r.meta && r.meta.changes);
}
export async function unclaim(db, key) {
  await retry(() => db.prepare("DELETE FROM docs WHERE coll='secret' AND id=?").bind(key).run()).catch(() => {});
}

// Khoá ngắn hạn để hai lượt việc tự động không chạy chồng nhau (gửi trùng tin nhắc). Hết hạn tự mở sau ms.
export async function lock(db, name, ms, waitMs = 0) {
  const owner = Math.random().toString(36).slice(2), until = () => Date.now() + ms, end = Date.now() + waitMs;
  for (;;) {
    const r = await retry(() => db.prepare("INSERT INTO docs (coll, id, data, updated, deleted) VALUES ('secret', ?, ?, ?, 0) ON CONFLICT(coll, id) DO UPDATE SET data=excluded.data, updated=excluded.updated WHERE COALESCE(json_extract(docs.data, '$.until'), 0) < ?")
      .bind("lock:" + name, JSON.stringify({ owner, until: until() }), Date.now(), Date.now()).run());
    if (r.meta && r.meta.changes) return owner;
    if (Date.now() >= end) return null;
    await new Promise(res => setTimeout(res, 1000));
  }
}
export async function unlock(db, name, owner) {
  if (!owner) return;
  await retry(() => db.prepare("UPDATE docs SET data=? WHERE coll='secret' AND id=? AND json_extract(data, '$.owner')=?").bind(JSON.stringify({ until: 0 }), "lock:" + name, owner).run()).catch(() => {});
}

// Dọn các dấu "đã nhận tin" cũ (Facebook chỉ gửi lại một tin trong vài giờ).
export async function cleanup(db) {
  await retry(() => db.prepare("DELETE FROM docs WHERE coll='secret' AND id LIKE 'mid:%' AND updated < ?").bind(Date.now() - 3 * 86400000).run());
}
