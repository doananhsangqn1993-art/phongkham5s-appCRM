// Bộ não của app: trợ lý trả lời, đặt lịch, khảo sát, và các việc tự động.
// Làm việc trên S = {chats, appts, camps, wait, scripts, settings, log} đã nạp từ D1.
// Mọi thay đổi đi qua saveDoc/pushMsgs để biết tài liệu nào cần ghi lại (dirty) và tin nào cần gửi ra Facebook/Zalo (outbox).
import { DEF, DEFAULT_SCRIPTS } from "./defaults.js";

export const DAY = 86400000;
const TZ = 7 * 3600000; // giờ Việt Nam, không đổi giờ theo mùa
const pad = n => String(n).padStart(2, "0");
const vn = t => new Date(t + TZ);
export const hm = s => { const [h, m] = String(s || "0:0").split(":"); return (+h || 0) * 60 + (+m || 0) };
export const dayStartVN = t => { const d = vn(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - TZ };
export const hhmm = t => { const d = vn(t); return pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) };
export const fmtFull = t => { const d = vn(t), w = d.getUTCDay(); return hhmm(t) + " " + (w === 0 ? "Chủ nhật" : "Thứ " + (w + 1)) + ", " + pad(d.getUTCDate()) + "/" + pad(d.getUTCMonth() + 1) };
export const fmtDay = t => { const d = vn(t), w = d.getUTCDay(); return (w === 0 ? "CN" : "T" + (w + 1)) + " " + pad(d.getUTCDate()) + "/" + pad(d.getUTCMonth() + 1) };
export const vnParts = t => { const d = vn(t); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() } };
export const fromVN = (y, m, d, minutes) => Date.UTC(y, m - 1, d) - TZ + minutes * 60000;
export const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const normPhone = p => { const d = String(p || "").replace(/\D/g, ""); return d.startsWith("84") ? "0" + d.slice(2) : d };
const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").trim();
const normWords = s => norm(s).replace(/[^a-z0-9]+/g, " ").trim();
const vnWords = s => String(s).toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const AUTO_BY = ["Trợ lý tự động", "Nhắc lịch", "Chăm sóc sau hẹn", "Khảo sát", "Gọi lại khách cũ", "Chúc mừng sinh nhật", "Khuyến mãi", "Nhắc ưu đãi", "Danh sách chờ", "Bám đuổi khách", "Đánh giá Google"];
const isAutoMsg = m => m.from === "nv" && AUTO_BY.includes(m.by);
const CTA = "Anh/chị bấm \"Đặt lịch hẹn\" ngay trong khung chat để chọn giờ khám nhé.";
const CTA_TEXT = "Anh/chị nhắn ngày giờ muốn khám, em giữ chỗ giúp mình nhé.";
const PHONE_TEXT = "Anh/chị để lại số điện thoại để nhân viên gọi lại tư vấn kỹ hơn nhé.";
const safeUrl = u => /^https:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "";

export function makeEngine(S, opts = {}) {
  const now = () => opts.now ? opts.now() : Date.now();
  S.settings = { ...DEF, ...(S.settings || {}) };
  for (const k of ["chats", "appts", "camps", "wait", "scripts", "log"]) S[k] = S[k] || [];
  const s = () => S.settings;
  // dirty: tài liệu nào đổi và những trường nào đổi (chỉ ghi các trường này); created: tài liệu mới tạo trong lượt này.
  const dirty = new Map(), created = new Set(), outbox = [];
  const touch = (coll, id, keys) => { const k = coll + "/" + id, e = dirty.get(k) || [coll, id, new Set()]; (keys || []).forEach(x => e[2].add(x)); dirty.set(k, e) };
  const arr = coll => ({ chats: S.chats, appts: S.appts, camps: S.camps, waitlist: S.wait, scripts: S.scripts })[coll];

  function saveDoc(coll, id, data) { const a = arr(coll); let x = a.find(d => d.id === id); if (!x) { x = { id }; a.push(x); created.add(coll + "/" + id) } Object.assign(x, data, { id }); touch(coll, id, Object.keys(data).filter(k => k !== "id")); return x }
  const saveChat = (id, d) => saveDoc("chats", id, d);
  const chat = id => S.chats.find(c => c.id === id);
  function pushMsgs(chatId, list) {
    const c = chat(chatId); if (!c) return false; const at = now();
    const msgs = list.map((m, i) => ({ at: at + i, ...m }));
    c.messages = [...(c.messages || []), ...msgs].slice(-300); c.updatedAt = at; touch("chats", chatId, ["messages", "updatedAt"]);
    msgs.forEach(m => { if (m.from === "nv" && (c.channel === "fb" || c.channel === "zalo")) outbox.push({ chatId, channel: c.channel, uid: c.uid, page: c.pageId || "", text: channelText(m) }) });
    return true
  }
  const pushNv = (id, text, by, extra) => pushMsgs(id, [{ from: "nv", text, by: by || "", ...(extra || {}) }]);
  function addKhach(id, text) { const c = chat(id); if (!c) return; pushMsgs(id, [{ from: "khach", text }]); saveChat(id, { status: "wait", unread: true }) }
  function logAuto(text) { S.log = [{ at: now(), text }, ...S.log].slice(0, 200); touch("config", "log") }

  // Tin gửi qua Facebook/Zalo không có nút bấm, nên thêm lời dặn trả lời bằng chữ.
  function channelText(m) {
    let t = m.text;
    if (m.actions && m.actions.includes("ok")) t += " Anh/chị nhắn \"OK\" để xác nhận, hoặc nhắn \"DỜI\" nếu cần đổi giờ ạ.";
    if (m.actions && m.actions.includes("rate")) t += " Anh/chị trả lời bằng một số từ 1 đến 5 giúp em nhé.";
    if (m.actions && m.actions.includes("gmap") && safeUrl(s().a_review)) t += " " + safeUrl(s().a_review);
    if (m.offerId) t += " Anh/chị nhắn \"NHẬN\" để lấy lịch này ạ.";
    if (t.includes(CTA)) t = t.replace(CTA, CTA_TEXT);
    return t
  }

  /* ---- giờ làm việc, dịch vụ, bác sĩ ---- */
  const hoursOn = t => { const w = vnParts(t).w; const wk = String(s().weekend || "").split(",").filter(x => x !== "").map(Number).includes(w) && s().open2 && s().close2; return wk ? [hm(s().open2), hm(s().close2)] : [hm(s().open), hm(s().close)] };
  const isOpenAt = t => { const [o, c] = hoursOn(t), m = vnParts(t).min; return m >= o && m < c };
  const services = () => String(s().services || "").split("\n").map(l => { const [n, d] = l.split("|"); return { name: (n || "").trim(), days: String(d || "").split(",").map(Number).filter(x => x > 0) } }).filter(x => x.name);
  const doctors = () => String(s().doctors || "").split("\n").map(l => { const [n, x] = l.split("|"); return { name: (n || "").trim(), svcs: String(x || "").split(",").map(y => y.trim()).filter(Boolean) } }).filter(d => d.name);
  const docsFor = svc => doctors().filter(d => !svc || !d.svcs.length || d.svcs.some(x => x.toLowerCase() === String(svc).toLowerCase()));
  const step = () => (+s().slotMin || 30) * 60000;
  const busy = (doc, t, exceptId) => S.appts.some(a => a.status === "sap" && a.id !== exceptId && (!doc || !a.doctor || a.doctor === doc) && Math.abs(a.time - t) < step());
  function freeDoctor(svc, t, pref, exceptId) {
    if (pref) return busy(pref, t, exceptId) ? null : pref;
    const ds = docsFor(svc); if (!ds.length) return busy("", t, exceptId) ? null : "";
    const d = ds.find(d => !busy(d.name, t, exceptId)); return d ? d.name : null
  }
  function freeSlots(day, svc, doc, exceptId) {
    const base = dayStartVN(now()) + day * DAY + 12 * 3600000; // trưa ngày đó, để lấy đúng ngày
    const p = vnParts(base), [o, c] = hoursOn(base), st = +s().slotMin || 30, out = [];
    for (let m = o; m + st <= c; m += st) { const t = fromVN(p.y, p.m, p.d, m); if (t < now() + 30 * 60000) continue; const dr = freeDoctor(svc, t, doc, exceptId); if (dr !== null) out.push({ t, doctor: dr }) }
    return out
  }

  /* ---- bệnh nhân, giai đoạn ---- */
  const pkey = c => normPhone(c.phone) || ("c:" + c.id);
  const apptsOfKey = k => S.appts.filter(a => { const c = chat(a.chatId); return (c && pkey(c) === k) || (!!normPhone(a.phone) && normPhone(a.phone) === k) });
  const promoOK = c => !s().a_needConsent || S.chats.some(x => pkey(x) === pkey(c) && x.consent === true);
  const visits = c => apptsOfKey(pkey(c)).filter(a => a.status === "done").length;
  const seg = c => c.vip || visits(c) >= (+s().a_vipMin || 5) ? "vip" : visits(c) >= 2 ? "quen" : "moi";
  function stage(c) { const ap = apptsOfKey(pkey(c)), live = ap.some(a => a.status === "sap"), d = ap.filter(a => a.status === "done").length; if (c.lost && !live && !d) return "mat"; if (d >= 2) return "lai"; if (d) return "den"; if (live || ap.some(a => a.status === "vang")) return "hen"; return normPhone(c.phone) ? "sdt" : "moi" }
  const staffList = () => String(s().staff || "").split(",").map(x => x.trim()).filter(Boolean);
  function pickStaff() { const st = staffList(); if (!st.length) return ""; const load = n => S.chats.filter(c => c.staff === n && c.status !== "done").length; return st.slice().sort((a, b) => load(a) - load(b))[0] }
  const fillVars = (t, c) => String(t || "").replace(/\{mo\}/g, s().open).replace(/\{dong\}/g, s().close).replace(/\{gia_kham\}/g, s().gia_kham).replace(/\{dia_chi\}/g, s().dia_chi)
    .replace(/\{bao_hiem\}/g, s().bao_hiem).replace(/\{bac_si\}/g, s().bac_si).replace(/\{ten\}/g, (c && c.name && c.name !== "Khách" ? c.name : "anh/chị"));
  const fillTpl = (tpl, a) => String(tpl || "").replace(/\{ten\}/g, a.name && a.name !== "Khách" ? a.name : "anh/chị").replace(/\{gio\}/g, a.time ? fmtFull(a.time) : "").replace(/\{dichvu\}/g, a.svc || "");
  const lastKh = c => (c.messages || []).filter(m => m.from === "khach").slice(-1)[0];
  const lastAny = c => (c.messages || []).filter(m => m.from !== "sys").slice(-1)[0];
  const humanAfter = (c, t) => (c.messages || []).some(m => m.from === "nv" && !isAutoMsg(m) && m.at > t);
  const repliedAfter = (c, t) => (c.messages || []).some(m => m.from === "nv" && m.at > t);
  const followOpen = c => !!c.followAt && !c.followDone;

  /* ---- trợ lý trả lời theo kịch bản ---- */
  const scripts = () => (S.scripts.length ? S.scripts : DEFAULT_SCRIPTS).filter(x => x.enabled !== false).sort((a, b) => (a.order || 50) - (b.order || 50));
  function matchScript(text) {
    const list = scripts();
    // Khách gõ có dấu thì chỉ so có dấu ("bị tiểu" khác "bí tiểu"); gõ không dấu mới so không dấu.
    const typedAccents = norm(text) !== String(text).toLowerCase().trim();
    const passes = [[vnWords, " " + vnWords(text) + " "]]; if (!typedAccents) passes.push([normWords, " " + normWords(text) + " "]);
    const hit = (f, n, x) => (x.keys || []).reduce((sum, k) => { const nk = f(k); return sum + (nk && n.includes(" " + nk + " ") ? nk.split(" ").length : 0) }, 0);
    for (const [f, n] of passes) { const u = list.find(x => x.urgent && hit(f, n, x) > 0); if (u) return u }
    for (const [f, n] of passes) { let best = null, bs = 0; list.filter(x => !x.urgent && !x.low && !x.fallback).forEach(x => { const h = hit(f, n, x); if (h > bs) { bs = h; best = x } }); if (best) return best }
    for (const [f, n] of passes) { const l = list.find(x => x.low && hit(f, n, x) > 0); if (l) return l }
    return list.find(x => x.fallback) || null
  }
  function composeReply(sc, c, open) {
    const rs = (sc.replies || []).filter(Boolean); let t = rs.length ? rs[Math.floor(Math.random() * rs.length)] : "";
    if (sc.fallback && !open) t = "Dạ hiện bên em đang ngoài giờ làm việc. Em đã ghi nhận câu hỏi, nhân viên sẽ trả lời anh/chị khi vào ca ạ.";
    t = fillVars(t, c); if (sc.cta && s().a_book) t += " " + CTA; if (sc.askPhone && c && !c.phone) t += " " + PHONE_TEXT;
    if (c && !c.botIntro && !sc.urgent) t = "Em là trợ lý tự động của phòng khám ạ. " + t; return t
  }
  function botReply(chatId, text) {
    if (s().a_bot === "tat") return; const c = chat(chatId); if (!c) return;
    const open = isOpenAt(now()), sc = matchScript(text); if (!sc) return;
    const staffActive = (c.messages || []).some(m => m.from === "nv" && !isAutoMsg(m) && now() - m.at < 30 * 60000);
    const ph = !sc.urgent && text.replace(/[.\s-]/g, "").match(/(\+84|0)\d{9,10}/);
    if (!sc.urgent) { if (c.handoff || staffActive) { if (ph && !c.phone) saveChat(chatId, { phone: ph[0] }); return } if (s().a_bot === "ngoai-gio" && open && !ph) return }
    let reply;
    if (ph && !c.phone) { saveChat(chatId, { phone: ph[0] }); reply = "Dạ em đã lưu số " + ph[0] + " rồi ạ. Nhân viên sẽ gọi lại cho anh/chị sớm nhất, khi gọi bên em không nhắc tên bệnh ạ."; logAuto("Trợ lý lưu số điện thoại của " + c.name) }
    else reply = composeReply(sc, c, open);
    if (sc.alert) saveChat(chatId, { alert: sc.alert, status: "wait", unread: true });
    if (sc.urgent) logAuto("KHẨN CẤP: " + c.name + " nhắn \"" + text.slice(0, 60) + "\". Cần gọi ngay.");
    pushNv(chatId, reply, "Trợ lý tự động", { scriptId: sc.id || "" }); if (!c.botIntro) saveChat(chatId, { botIntro: true })
  }

  /* ---- tin khách gửi vào (website, Facebook, Zalo) ---- */
  function inbound(chatId, text) {
    text = String(text || "").trim().slice(0, 1500); if (!text) return; const c = chat(chatId); if (!c) return;
    addKhach(chatId, text);
    if (captureFeedback(chatId, text)) return;
    const t = norm(text).replace(/[.!\s]+$/g, "");
    const mine = S.appts.filter(a => a.chatId === chatId);
    const rateWait = mine.filter(a => a.careSentAt && !a.rating && s().a_survey).sort((a, b) => b.careSentAt - a.careSentAt)[0];
    if (rateWait && /^[1-5]( sao)?$/.test(t)) return rateAppt(rateWait.id, +t[0], true);
    const pend = mine.filter(a => a.status === "sap" && a.time > now()).sort((a, b) => a.time - b.time)[0];
    if (pend && /^(ok|oke|okay|xac nhan|co|dong y|vang|da|u)$/.test(t) && pend.confirm !== "ok" && pend.remindedAt) return confirmAppt(pend.id, true);
    if (pend && /^(doi|doi lich|doi gio|dời)/.test(t)) { saveChat(chatId, { alert: "Muốn dời lịch", status: "wait", unread: true }); pushNv(chatId, "Dạ anh/chị muốn dời sang ngày giờ nào ạ? Anh/chị nhắn em, em xếp lại ngay nhé.", "Trợ lý tự động"); return }
    const offer = S.wait.find(w => w.chatId === chatId && w.status === "moi" && w.offer);
    if (offer && /^(nhan|nhan lich|lay|ok|co)$/.test(t)) return takeOffer(offer.id, true);
    botReply(chatId, text)
  }

  /* ---- khung chat website ---- */
  function startChat(d) {
    const id = genId(), t = now(), consent = !!d.consent, name = String(d.name || "").trim().slice(0, 60) || "Khách";
    const staff = s().a_assign && isOpenAt(t) ? pickStaff() : "";
    saveChat(id, { channel: "web", name, phone: String(d.phone || "").trim().slice(0, 20), page: String(d.page || "").slice(0, 200), source: String(d.source || "Trực tiếp").slice(0, 80), status: "wait", unread: true, createdAt: t, updatedAt: t, staff, consent, consentAt: consent ? t : null, token: genId() + genId(), messages: [{ from: "sys", text: "Khách bắt đầu cuộc trò chuyện" + (consent ? " (đồng ý nhận tin ưu đãi)" : ""), at: t }] });
    if (staff) logAuto("Giao khách " + name + " cho " + staff);
    return chat(id)
  }
  function handoff(chatId) {
    const open = isOpenAt(now()); saveChat(chatId, { handoff: true, alert: "Muốn gặp nhân viên", status: "wait", unread: true });
    pushMsgs(chatId, [{ from: "khach", text: "Tôi muốn nói chuyện với nhân viên" }, { from: "nv", text: open ? "Dạ em đã báo nhân viên, anh/chị chờ em một chút nhé ạ." : "Dạ hiện đang ngoài giờ làm việc, em đã báo nhân viên. Khi vào ca sẽ có người nhắn lại anh/chị sớm nhất ạ.", by: "Trợ lý tự động" }]); logAuto("Khách xin gặp nhân viên")
  }
  function book(chatId, d) {
    const c = chat(chatId); if (!c) return { ok: false, error: "chat" };
    const t = +d.t, when = fmtFull(t); if (!(t > now())) return { ok: false, error: "time" };
    if (d.apptId) {
      const a = S.appts.find(x => x.id === d.apptId && x.chatId === chatId); if (!a) return { ok: false, error: "appt" };
      const doc = freeDoctor(a.svc, t, d.doctor || "", a.id); if (doc === null) return { ok: false, error: "taken" };
      const oldT = a.time, oldDoc = a.doctor;
      saveDoc("appts", a.id, { time: t, doctor: doc || a.doctor || "", confirm: "ok", confirmAt: now(), remindedAt: null, remind2At: null, remindVia: "" });
      pushMsgs(chatId, [{ from: "khach", text: "Tôi muốn dời lịch sang " + when }, { from: "nv", text: "Dạ em đã dời lịch của anh/chị sang " + when + (doc ? " với " + doc : "") + ". Hẹn gặp anh/chị ạ!", by: "Trợ lý tự động" }]);
      saveChat(chatId, { alert: c.alert === "Muốn dời lịch" ? "" : c.alert || "" });
      logAuto(c.name + " tự dời lịch sang " + when); onSlotFreed(oldT, oldDoc, a.svc); return { ok: true }
    }
    const svc = String(d.svc || "").slice(0, 80) || (services()[0] || {}).name || "Khám";
    const doc = freeDoctor(svc, t, d.doctor || "", null); if (doc === null) return { ok: false, error: "taken" };
    const id = genId();
    saveDoc("appts", id, { chatId, name: c.name, phone: c.phone || "", channel: c.channel || "web", type: "hen", time: t, svc, doctor: doc || "", remindMin: t - now() > DAY ? (+s().a_r1 || 1440) : 60, note: "Khách tự đặt qua chat", status: "sap", confirm: "ok", remindedAt: null, remindVia: "", source: "chat", createdAt: now() });
    pushMsgs(chatId, [{ from: "khach", text: "Tôi muốn đặt lịch " + svc + " lúc " + when }, { from: "nv", text: "Dạ em đã đặt lịch lúc " + when + (doc ? " với " + doc : "") + " cho anh/chị. Bên em sẽ nhắn nhắc trước giờ hẹn ạ." + (c.phone ? "" : " Anh/chị để lại số điện thoại giúp em để tiện liên hệ nhé."), by: "Trợ lý tự động" }]);
    logAuto(c.name + " tự đặt lịch " + svc + " lúc " + when); return { ok: true, id }
  }
  function confirmAppt(id, byText) {
    const a = S.appts.find(x => x.id === id); if (!a) return; saveDoc("appts", id, { confirm: "ok", confirmAt: now() });
    const msgs = [{ from: "nv", text: "Dạ cảm ơn anh/chị, hẹn gặp anh/chị lúc " + fmtFull(a.time) + " ạ!", by: "Trợ lý tự động" }];
    if (!byText) msgs.unshift({ from: "khach", text: "Tôi xác nhận lịch hẹn " + fmtFull(a.time) });
    if (a.chatId) pushMsgs(a.chatId, msgs); logAuto(a.name + " đã xác nhận lịch " + fmtFull(a.time))
  }

  /* ---- khảo sát và đánh giá Google ---- */
  function rateAppt(id, n, byText) {
    const a = S.appts.find(x => x.id === id); if (!a || a.rating || !(n >= 1 && n <= 5)) return; const good = n >= (+s().rv_min || 4), t = now();
    const patch = { rating: n, ratedAt: t }; const msgs = byText ? [] : [{ from: "khach", text: "Tôi chấm " + n + "/5" }];
    if (good) {
      msgs.push({ from: "nv", text: "Dạ em cảm ơn anh/chị nhiều ạ! Cả phòng khám rất vui khi mình hài lòng.", by: "Khảo sát" });
      if (safeUrl(s().a_review)) { msgs.push({ from: "nv", text: "Nếu tiện, anh/chị dành 1 phút chia sẻ cảm nhận trên Google Maps giúp bên em nhé. Đánh giá của mình giúp nhiều người bệnh khác yên tâm hơn khi chọn nơi khám ạ.", by: "Đánh giá Google", apptId: id, actions: ["gmap"] }); patch.gmapSentAt = t }
    } else {
      msgs.push({ from: "nv", text: "Dạ em thành thật xin lỗi vì lần khám chưa làm anh/chị hài lòng. Anh/chị cho em biết điều gì chưa tốt được không ạ? Em chuyển ngay cho quản lý phòng khám để xử lý và gọi lại cho mình.", by: "Khảo sát" });
      patch.issue = { status: "mo", at: t, feedback: "", note: "" }
    }
    saveDoc("appts", id, patch); if (a.chatId) pushMsgs(a.chatId, msgs);
    if (!good && a.chatId) saveChat(a.chatId, { alert: "Đánh giá thấp", status: "wait", unread: true, fbWait: id });
    logAuto(a.name + " chấm " + n + "/5" + (good ? (patch.gmapSentAt ? ", đã mời đánh giá Google Maps" : "") : ", đã chuyển quản lý xử lý"))
  }
  function captureFeedback(chatId, text) {
    const c = chat(chatId); if (!c || !c.fbWait) return false; const a = S.appts.find(x => x.id === c.fbWait);
    saveChat(chatId, { fbWait: null }); if (!a) return false;
    saveDoc("appts", a.id, { issue: { ...(a.issue || { status: "mo", at: now() }), feedback: text } });
    pushNv(chatId, "Dạ em đã ghi lại góp ý của anh/chị và chuyển quản lý rồi ạ. Quản lý sẽ liên hệ lại mình sớm nhất, chậm nhất trong 24 giờ. Em cảm ơn anh/chị đã thẳng thắn chia sẻ.", "Khảo sát");
    logAuto("Góp ý của " + a.name + ": " + text.slice(0, 80)); return true
  }
  function gmapClick(id) { const a = S.appts.find(x => x.id === id); if (a && !a.gmapClickAt) { saveDoc("appts", id, { gmapClickAt: now() }); logAuto(a.name + " đã mở trang đánh giá Google Maps") } }

  /* ---- danh sách chờ ---- */
  const offerText = (w, o) => "Dạ " + (w.name && w.name !== "Khách" ? w.name : "anh/chị") + " ơi, vừa có lịch trống " + fmtFull(o.time) + (o.doctor ? " với " + o.doctor : "") + ". Anh/chị có muốn lấy lịch này không ạ? Em giữ chỗ trong 2 tiếng nhé.";
  function onSlotFreed(time, doctor, svc) {
    if (!s().a_waitlist || time < now() + 60 * 60000) return;
    const w = S.wait.filter(w => w.status === "cho" && (!w.svc || !svc || w.svc === svc) && (!w.doctor || !doctor || w.doctor === doctor)).sort((a, b) => a.createdAt - b.createdAt)[0]; if (!w) return;
    const o = { time, doctor: doctor || "", svc: svc || w.svc || "", at: now() }; saveDoc("waitlist", w.id, { status: "moi", offer: o });
    if (w.chatId) pushNv(w.chatId, offerText(w, o), "Danh sách chờ", { offerId: w.id });
    logAuto("Có lịch trống " + fmtFull(time) + ", mời " + w.name + " trong danh sách chờ" + (w.chatId ? "" : " (không có kênh chat, cần gọi điện)"))
  }
  function takeOffer(wid, byText) {
    const w = S.wait.find(x => x.id === wid); if (!w || w.status !== "moi" || !w.offer) return; const o = w.offer;
    const doc = freeDoctor(o.svc, o.time, o.doctor || "", null);
    if (doc === null) { saveDoc("waitlist", wid, { status: "cho", offer: null }); if (w.chatId) pushNv(w.chatId, "Dạ em xin lỗi, lịch này vừa có người nhận mất rồi. Em vẫn giữ anh/chị trong danh sách chờ và báo ngay khi có lịch mới ạ.", "Danh sách chờ"); return }
    const c = chat(w.chatId) || {}; const id = genId();
    saveDoc("appts", id, { chatId: w.chatId || "", name: w.name, phone: w.phone || c.phone || "", channel: c.channel || "web", type: "hen", time: o.time, svc: o.svc, doctor: doc, remindMin: +s().a_r1 || 1440, note: "Nhận lịch từ danh sách chờ", status: "sap", confirm: "ok", remindedAt: null, remindVia: "", source: "cho", createdAt: now() });
    saveDoc("waitlist", wid, { status: "xong", apptId: id });
    if (w.chatId) pushMsgs(w.chatId, [...(byText ? [] : [{ from: "khach", text: "Tôi nhận lịch " + fmtFull(o.time) }]), { from: "nv", text: "Dạ em đã đặt lịch " + fmtFull(o.time) + (doc ? " với " + doc : "") + " cho anh/chị rồi ạ.", by: "Danh sách chờ" }]);
    logAuto(w.name + " nhận lịch trống " + fmtFull(o.time))
  }
  function declineOffer(wid) {
    const w = S.wait.find(x => x.id === wid); if (!w || !w.offer) return; const o = w.offer;
    saveDoc("waitlist", wid, { status: "cho", offer: null, skipped: [...(w.skipped || []), o.time] });
    if (w.chatId) pushMsgs(w.chatId, [{ from: "khach", text: "Không, cảm ơn" }, { from: "nv", text: "Dạ vâng ạ, em vẫn giữ anh/chị trong danh sách chờ nhé.", by: "Danh sách chờ" }]);
    passOffer(o, wid)
  }
  function passOffer(o, skipId) {
    if (!s().a_waitlist || o.time < now() + 60 * 60000) return;
    const w = S.wait.filter(x => x.status === "cho" && x.id !== skipId && !(x.skipped || []).includes(o.time) && (!x.svc || !o.svc || x.svc === o.svc)).sort((a, b) => a.createdAt - b.createdAt)[0]; if (!w) return;
    saveDoc("waitlist", w.id, { status: "moi", offer: { ...o, at: now() } });
    if (w.chatId) pushNv(w.chatId, offerText(w, o), "Danh sách chờ", { offerId: w.id }); logAuto("Mời người kế tiếp trong danh sách chờ: " + w.name)
  }

  /* ---- nhắc lịch ---- */
  const remindAt = a => a.time - (a.remindMin || 0) * 60000;
  const isDue = a => a.status === "sap" && a.remindMin > 0 && !a.remindedAt && now() >= remindAt(a) && now() < a.time;
  const canMsg = a => { const c = a.chatId && chat(a.chatId); return !!c && c.channel !== "phone" };
  // Khách không có kênh chat (đặt qua trang web, gọi điện) nhưng có số điện thoại: nhắc bằng Zalo ZNS (tin mẫu đã được Zalo duyệt, tính phí theo tin).
  // Mẫu tin có 2 tham số: ten_khach, thoi_gian. Không ghi tên bệnh hay dịch vụ. Zalo chỉ cho gửi từ 6:00 đến 22:00.
  const znsPhone = p => { const d = normPhone(p); return /^0\d{9}$/.test(d) ? "84" + d.slice(1) : "" };
  const znsReady = a => !!(s().zns_on && String(s().zns_tpl || "").trim() && znsPhone(a.phone || (chat(a.chatId) || {}).phone));
  const znsHours = () => { const m = vnParts(now()).min; return m >= 6 * 60 && m < 22 * 60 };
  function sendZns(a) {
    const phone = znsPhone(a.phone || (chat(a.chatId) || {}).phone);
    outbox.push({ chatId: a.chatId || "", channel: "zns", phone, tpl: String(s().zns_tpl).trim(), data: { ten_khach: a.name && a.name !== "Khách" ? String(a.name).slice(0, 30) : "Quý khách", thoi_gian: fmtFull(a.time) }, track: a.id });
    if (a.chatId && chat(a.chatId)) pushMsgs(a.chatId, [{ from: "sys", text: "Đã gửi tin nhắc lịch Zalo ZNS tới số " + a.phone + " (lịch " + fmtFull(a.time) + ")" }]);
  }
  function sendRemind(a) {
    if (!canMsg(a) && znsReady(a)) {
      if (!znsHours()) return; // chờ đến 6:00 sáng rồi gửi
      sendZns(a);
      saveDoc("appts", a.id, { remindedAt: now(), remindVia: "Zalo ZNS", confirm: a.confirm || "cho" });
      logAuto("Tự gửi nhắc lịch Zalo ZNS cho " + a.name + " (" + fmtFull(a.time) + ")"); return
    }
    const ok = canMsg(a) && pushNv(a.chatId, fillTpl(a.type === "tai-kham" ? s().ftpl : s().rtpl, a), "Nhắc lịch", { apptId: a.id, actions: ["ok", "doi"] });
    saveDoc("appts", a.id, { remindedAt: now(), remindVia: ok ? (chat(a.chatId).channel || "web") : "gọi điện", confirm: ok ? "cho" : (a.confirm || "cho") });
    logAuto("Tự gửi nhắc lịch cho " + a.name + " (" + fmtFull(a.time) + ")" + (ok ? "" : ", không có kênh nhắn tin, cần gọi điện"))
  }
  function sendRemind2(a) {
    const t = "Dạ em nhắc lại, anh/chị có lịch hẹn tại phòng khám lúc " + fmtFull(a.time) + " ạ. Hẹn gặp anh/chị!";
    const ok = canMsg(a) && pushNv(a.chatId, t, "Nhắc lịch", a.confirm !== "ok" ? { apptId: a.id, actions: ["ok", "doi"] } : {});
    saveDoc("appts", a.id, { remind2At: now() }); if (ok) logAuto("Nhắc lần 2 cho " + a.name)
  }
  function createFollow(a, time, extra) {
    const nid = genId();
    saveDoc("appts", nid, { chatId: a.chatId || "", name: a.name, phone: a.phone || "", channel: a.channel || "web", type: "tai-kham", time, svc: a.svc || "", doctor: a.doctor || "", remindMin: +s().a_r1 || 1440, status: "sap", remindedAt: null, remindVia: "", createdAt: now(), ...extra });
    saveDoc("appts", a.id, { followId: nid }); return nid
  }

  /* ---- khuyến mãi ---- */
  function audience(k) {
    const seen = new Set();
    return S.chats.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).filter(c => c.channel !== "phone" && (k === "all" ? true : k === "phone" ? !!c.phone : k.startsWith("seg-") ? seg(c) === k.slice(4) : k.startsWith("tag:") ? apptsOfKey(pkey(c)).some(a => a.status === "done" && a.svc === k.slice(4)) : (c.channel || "web") === k))
      .filter(promoOK).filter(c => { const x = pkey(c); if (seen.has(x)) return false; seen.add(x); return true })
  }
  function sendCampNow(cp) { const list = audience(cp.aud); list.forEach(ch => pushNv(ch.id, fillTpl(cp.msg, { name: ch.name }), "Khuyến mãi")); saveDoc("camps", cp.id, { sentAt: now(), sentCount: list.length }); logAuto("Tự gửi khuyến mãi \"" + cp.name + "\" tới " + list.length + " khách (đúng giờ hẹn)") }

  /* ---- việc tự động, chạy theo lịch (cron) ---- */
  function runAuto({ daily = false } = {}) {
    const st = s(), t = now(), open = isOpenAt(t);
    if (st.a_remind) {
      S.appts.filter(isDue).forEach(sendRemind);
      if (+st.a_r2 > 0) S.appts.filter(a => a.status === "sap" && !a.remind2At && t < a.time && t >= a.time - (+st.a_r2) * 60000 && (!a.remindedAt || t - a.remindedAt > 60 * 60000)).forEach(sendRemind2)
    }
    if (st.a_care) S.appts.filter(a => a.status === "done" && a.doneAt && !a.careSentAt && t - a.doneAt >= (+st.a_careH || 24) * 3600000 && t - a.doneAt < 7 * DAY).forEach(a => {
      let msg = fillTpl(st.a_careMsg, a); if (safeUrl(st.a_review) && !st.a_survey) msg += " Nếu tiện, anh/chị chia sẻ cảm nhận trên Google Maps giúp bên em tại: " + safeUrl(st.a_review);
      if (canMsg(a)) { pushNv(a.chatId, msg, "Chăm sóc sau hẹn"); if (st.a_survey) pushNv(a.chatId, "Anh/chị chấm giúp em mức độ hài lòng với lần khám vừa rồi nhé (1 là chưa hài lòng, 5 là rất hài lòng).", "Khảo sát", { apptId: a.id, actions: ["rate"] }) }
      saveDoc("appts", a.id, { careSentAt: t }); logAuto("Hỏi thăm sau khám" + (st.a_survey ? " và gửi khảo sát" : "") + ": " + a.name + (canMsg(a) ? "" : " (không có kênh nhắn tin, nên gọi hỏi thăm)"))
    });
    if (daily) {
      const seen = new Set(), once = c => { const k = pkey(c); if (seen.has(k)) return false; seen.add(k); return true };
      const lastSeen = c => Math.max(c.updatedAt || 0, ...S.appts.filter(a => a.chatId === c.id && a.status === "done").map(a => a.time));
      const wd = (+st.a_winbackDays || 180) * DAY;
      if (st.a_winback) S.chats.filter(c => t - lastSeen(c) > wd && (!c.winbackAt || t - c.winbackAt > wd) && promoOK(c) && c.channel !== "phone" && c.channel !== "web").filter(once).forEach(c => { pushNv(c.id, fillTpl(st.a_winbackMsg, { name: c.name }), "Gọi lại khách cũ"); saveChat(c.id, { winbackAt: t }); logAuto("Nhắn gọi lại khách cũ: " + c.name) });
      const p = vnParts(t), today = p.d + "/" + p.m;
      if (st.a_bday) S.chats.filter(c => { if (!c.birthday) return false; const [d, m] = c.birthday.split("/").map(Number); return d + "/" + m === today && c.bdayYear !== p.y }).filter(c => promoOK(c) && c.channel !== "phone").forEach(c => { pushNv(c.id, fillTpl(st.a_bdayMsg, { name: c.name }), "Chúc mừng sinh nhật"); saveChat(c.id, { bdayYear: p.y }); logAuto("Chúc sinh nhật " + c.name) })
    }
    S.camps.filter(c => !c.sentAt && c.when && c.when <= t).forEach(sendCampNow);
    if (st.a_expiry) S.camps.filter(c => c.sentAt && c.expires && !c.expiryAt && t < c.expires && t >= c.expires - (+st.a_expiryDays || 3) * DAY).forEach(c => {
      const list = audience(c.aud); list.forEach(ch => pushNv(ch.id, "Dạ " + (ch.name || "anh/chị") + " ơi, ưu đãi \"" + c.name + "\" sẽ hết hạn vào " + fmtFull(c.expires) + ". Anh/chị nhắn em để giữ ưu đãi nhé!", "Nhắc ưu đãi"));
      saveDoc("camps", c.id, { expiryAt: t }); logAuto("Nhắc ưu đãi sắp hết hạn \"" + c.name + "\" tới " + list.length + " khách")
    });
    S.wait.filter(w => w.status === "moi" && w.offer && t - w.offer.at > 2 * 3600000).forEach(w => { saveDoc("waitlist", w.id, { status: "het" }); logAuto("Lời mời lịch trống cho " + w.name + " hết hạn"); passOffer(w.offer, w.id) });
    const sla1 = +st.sla1 || 3, sla2 = +st.sla2 || 10;
    // không sót tin
    S.chats.filter(c => c.status === "wait" && c.channel !== "phone").forEach(c => {
      const lk = lastKh(c); if (!lk || humanAfter(c, lk.at)) return; const w = (t - lk.at) / 60000;
      if (open && st.a_assign && !c.staff) { const sf = pickStaff(); if (sf) { saveChat(c.id, { staff: sf }); logAuto("Giao khách " + c.name + " cho " + sf) } }
      if (open && st.a_hold && w >= sla1 && w <= 120 && c.holdFor !== lk.at && !repliedAfter(c, lk.at)) { pushNv(c.id, fillVars(st.holdMsg, c), "Trợ lý tự động"); saveChat(c.id, { holdFor: lk.at }); logAuto("Gửi tin giữ chân cho " + c.name + " (chờ " + Math.round(w) + " phút)") }
      if (open && w >= sla2 && c.escFor !== lk.at) { saveChat(c.id, { escFor: lk.at, alert: c.alert || "Quá hạn trả lời", unread: true }); logAuto("Báo quản lý: " + c.name + " chờ " + Math.round(w) + " phút chưa có người trả lời" + (c.staff ? " (đang giao " + c.staff + ")" : "")) }
    });
    // bám đuổi khách chưa đặt lịch
    if (st.a_nudge && open) S.chats.forEach(c => {
      if (c.channel === "phone" || c.lost || c.handoff) return; const sg = stage(c); if (sg !== "moi" && sg !== "sdt") return; const lk = lastKh(c), la = lastAny(c); if (!lk || !la) return;
      if (!c.nudge1At) {
        if (la.from === "nv" && t - la.at >= (+st.nudge1H || 2) * 3600000 && t - lk.at < 23 * 3600000) {
          let msg = fillVars(st.nudgeMsg, c); const sl = freeSlots(0, "", "", null).slice(0, 3), sl2 = sl.length ? sl : freeSlots(1, "", "", null).slice(0, 3);
          if (sl2.length) msg += " Bên em còn trống " + (sl.length ? "hôm nay" : "ngày mai") + " lúc " + sl2.map(x => hhmm(x.t)).join(", ") + " ạ.";
          pushNv(c.id, msg + (st.a_book ? " " + CTA : ""), "Bám đuổi khách"); saveChat(c.id, { nudge1At: t }); logAuto("Nhắn mời đặt lịch lần 1: " + c.name)
        }
      } else if (!c.nudge2At && lk.at < c.nudge1At && t - c.nudge1At >= (+st.nudge2H || 24) * 3600000) { saveChat(c.id, { nudge2At: t, followAt: t, followDone: false, followAuto: true, followNote: c.phone ? "Khách đã hỏi nhưng chưa đặt lịch, gọi tư vấn" : "Khách đã hỏi nhưng chưa đặt lịch, chưa có SĐT" }); logAuto("Tạo việc gọi lại khách chưa đặt lịch: " + c.name) }
    });
    S.chats.filter(c => followOpen(c) && c.followAuto && !["moi", "sdt"].includes(stage(c))).forEach(c => { saveChat(c.id, { followAt: null, followDone: true, followAuto: false }); logAuto("Tự đóng việc gọi lại " + c.name + " vì khách đã đặt lịch") });
    // khách lỡ hẹn
    if (st.a_noshow) S.appts.filter(a => a.status === "vang" && !a.noshowAt && t - a.time < 3 * DAY).forEach(a => {
      const c = a.chatId && chat(a.chatId); const msgable = c && c.channel !== "phone";
      if (msgable) pushNv(c.id, fillTpl(st.noshowMsg, a) + (st.a_book ? " " + CTA : ""), "Bám đuổi khách");
      saveDoc("appts", a.id, { noshowAt: t }); if (c && !followOpen(c)) saveChat(c.id, { followAt: t + (msgable ? DAY : 0), followDone: false, followNote: "Khách lỡ hẹn " + fmtFull(a.time) + ", gọi dời lịch" });
      logAuto("Khách lỡ hẹn: " + a.name + (msgable ? ", đã nhắn mời dời lịch" : ", cần gọi"))
    });
    // phản hồi chưa hài lòng quá 24 giờ
    S.appts.filter(a => a.issue && a.issue.status === "mo" && !a.issue.escAt && t - a.issue.at > DAY).forEach(a => { saveDoc("appts", a.id, { issue: { ...a.issue, escAt: t } }); logAuto("Phản hồi chưa hài lòng của " + a.name + " đã quá 24 giờ chưa xử lý") });
  }

  /* ---- website: trang Đặt lịch và Hỏi đáp (thay cho Google Apps Script) ---- */
  function siteBusy(days) {
    const t = now(), end = t + (days + 1) * DAY, out = [];
    S.appts.filter(a => a.status === "sap" && a.time >= t - step() && a.time < end).forEach(a => { if (freeDoctor("", a.time, "", null) === null) out.push([a.time, a.time + step()]) });
    return out
  }
  function findOrCreateChat(phone, name, extra) {
    const k = normPhone(phone); let c = k && S.chats.filter(x => normPhone(x.phone) === k).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if (!c) { const id = genId(), t = now(); c = saveChat(id, { channel: "phone", name: name || "Khách", phone: phone || "", status: "open", unread: true, createdAt: t, updatedAt: t, consent: false, messages: [], ...extra }) }
    return c
  }
  function siteBook(d) {
    const phone = String(d.so_dien_thoai || "").replace(/[^\d+]/g, ""); if (phone.replace(/\D/g, "").length < 8) return { ok: false, error: "phone" };
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d.ngay || "")), g = /^(\d{1,2}):(\d{2})$/.exec(String(d.gio || ""));
    if (!m || !g) return { ok: false, error: "time" };
    const t = fromVN(+m[1], +m[2], +m[3], (+g[1]) * 60 + (+g[2]));
    if (t < now() || t > now() + 31 * DAY) return { ok: false, error: "time" };
    const svc = String(d.dich_vu || "").slice(0, 80) || "Khám";
    const doc = freeDoctor("", t, "", null); if (doc === null) return { ok: false, error: "taken" };
    const name = String(d.ten_goi || "").slice(0, 60) || "Khách";
    const nguon = String(d.nguon || "").replace(/[<>]/g, "").trim().slice(0, 80);
    const c = findOrCreateChat(phone, name, { source: "Trang đặt lịch" + (nguon ? " · " + nguon : "") });
    const note = [d.goi ? "Gói: " + String(d.goi).slice(0, 80) : "", "Tin nhắn không ghi tên bệnh: " + (d.tin_nhan_kin || "Có")].filter(Boolean).join(" · ");
    const id = genId();
    saveDoc("appts", id, { chatId: c.id, name, phone, channel: c.channel || "phone", type: "hen", time: t, svc, doctor: doc || "", remindMin: t - now() > DAY ? (+s().a_r1 || 1440) : 60, note, status: "sap", confirm: "cho", remindedAt: null, remindVia: "", source: "web", ...(nguon ? { nguon } : {}), createdAt: now() });
    pushMsgs(c.id, [{ from: "sys", text: "Đặt lịch qua website: " + svc + " lúc " + fmtFull(t) + (note ? " (" + note + ")" : "") + (nguon ? " · Nguồn: " + nguon : "") }]);
    saveChat(c.id, { unread: true, followAt: now(), followDone: false, followAuto: false, followNote: "Gọi xác nhận lịch đặt từ website " + fmtFull(t) });
    logAuto(name + " đặt lịch qua website lúc " + fmtFull(t)); return { ok: true }
  }
  function siteQuestion(d) {
    const q = String(d.cau_hoi || "").trim().slice(0, 1500); if (!q) return { ok: false, error: "empty" };
    const zalo = String(d.zalo || "").replace(/[^\d+]/g, "").slice(0, 15), t = now(), id = genId();
    saveChat(id, { channel: "phone", name: "Câu hỏi ẩn danh", phone: zalo, source: "Hỏi đáp website" + (d.chuyen_khoa ? " · " + String(d.chuyen_khoa).slice(0, 60) : "") + (d.nguon ? " · " + String(d.nguon).replace(/[<>]/g, "").trim().slice(0, 80) : ""), status: "wait", unread: true, createdAt: t, updatedAt: t, consent: false, alert: zalo ? "Trả lời qua Zalo " + zalo : "Câu hỏi ẩn danh", messages: [{ from: "khach", text: q, at: t }] });
    logAuto("Câu hỏi ẩn danh mới từ website"); return { ok: true }
  }

  /* ---- Facebook / Zalo: tìm hoặc tạo cuộc chat theo người gửi ---- */
  function channelChat(channel, uid, name, pageId, pageName) {
    let c = S.chats.find(x => x.channel === channel && x.uid === uid);
    if (!c) { const id = channel + "_" + uid, t = now(); c = saveChat(id, { channel, uid, name: name || (channel === "fb" ? "Khách Facebook" : "Khách Zalo"), phone: "", status: "wait", unread: true, createdAt: t, updatedAt: t, consent: false, staff: s().a_assign && isOpenAt(t) ? pickStaff() : "", source: channel === "fb" ? "Facebook" + (pageName ? " · " + pageName : "") : "Zalo", ...(pageId ? { pageId } : {}), messages: [] }) }
    return c
  }

  // Tin nhân viên gửi từ trang quản trị: chỉ cần chuyển ra kênh, không ghi lại.
  return {
    S, dirty, created, outbox, settings: s, logAuto, saveDoc, saveChat, pushNv, chat, isOpenAt, freeSlots, services, docsFor, fmtFull,
    inbound, startChat, handoff, book, confirmAppt, rateAppt, gmapClick, takeOffer, declineOffer, runAuto,
    siteBusy, siteBook, siteQuestion, channelChat, channelText, matchScript, composeReply, stage
  }
}
