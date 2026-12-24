// Chạy thử toàn bộ: cần `npx wrangler dev --test-scheduled` đang chạy với .dev.vars có ADMIN_PASSWORD và ALLOW_TEST_TIME=1.
// Dùng: BASE=http://localhost:8787 PW=test123 node test/e2e.mjs
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:8787", PW = process.env.PW || "test123";
const errs = [], log = (...a) => console.log(...a);
let fails = 0; const check = (ok, what) => { log((ok ? "  ✓ " : "  ✗ ") + what); if (!ok) fails++ };
const b = await chromium.launch();
const admin = await b.newPage({ viewport: { width: 1280, height: 900 } });
const site = await b.newPage({ viewport: { width: 400, height: 800 } });
for (const p of [admin, site]) { p.on("pageerror", e => errs.push(e.message)); p.on("console", m => { if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errs.push(m.text()) }) }
const name = "Khách thử " + Date.now().toString(36).slice(-4);

log("1. Đăng nhập quản trị, mở giờ làm việc cả ngày để thử, gắn link Google Maps");
await admin.goto(BASE + "/"); await admin.fill("#lg-pw", PW); await admin.click("#login button");
await admin.waitForSelector("#login", { state: "detached" }).catch(() => {}); await admin.waitForTimeout(1500);
check(!(await admin.$("#login")), "đăng nhập được");
await admin.click("[data-tab=tu-dong]");
for (const [id, v] of [["#a_open", "00:00"], ["#a_close", "23:59"], ["#a_open2", "00:00"], ["#a_close2", "23:59"], ["#a_review", "https://g.page/r/demo/review"]]) await admin.fill(id, v);
await admin.click("#auto-form button[type=submit]"); await admin.waitForTimeout(800);
const token = await admin.evaluate(() => localStorage.getItem("crm-token"));
const api = (path, opt = {}) => fetch(BASE + path, { ...opt, headers: { "content-type": "application/json", authorization: "Bearer " + token, ...(opt.headers || {}) } }).then(r => r.json());
const runAuto = at => api("/api/run-auto", { method: "POST", headers: { "x-test-now": String(at) } });

log("2. Người bệnh chat trên website");
await site.goto(BASE + "/demo.html"); await site.waitForSelector(".pk5-btn"); await site.click(".pk5-btn");
await site.fill("#pk5-name", name); await site.fill("#pk5-phone", "0909 123 456"); await site.click("[data-start] .go");
await site.waitForSelector(".pk5-in textarea"); await site.fill(".pk5-in textarea", "giá khám bao nhiêu ạ"); await site.click(".pk5-in button");
await site.waitForFunction(() => /150\.000/.test(document.querySelector(".pk5-msgs").textContent), null, { timeout: 8000 }).catch(() => {});
check(/150\.000/.test(await site.textContent(".pk5-msgs")), "trợ lý trả lời giá khám");
await site.fill(".pk5-in textarea", "em bị tiểu buốt mấy hôm nay"); await site.click(".pk5-in button"); await site.waitForTimeout(1500);
const t2 = await site.textContent(".pk5-msgs");
check(/trực tiếp/.test(t2) && !/115/.test(t2), "triệu chứng thường không bị coi là khẩn cấp, mời khám trực tiếp");
await site.fill(".pk5-in textarea", "bên mình có nhận BHYT không"); await site.click(".pk5-in button"); await site.waitForTimeout(1500);
const t3 = await site.textContent(".pk5-msgs");
check(/không áp dụng BHYT/.test(t3) && !/thẻ bảo hiểm/.test(t3), "hỏi bảo hiểm: báo không áp dụng BHYT, không dặn mang thẻ");
await site.click("[data-bopen]"); await site.click("[data-bday='1']"); await site.waitForSelector("[data-bslot]");
await site.locator("[data-bslot]").first().click(); await site.waitForTimeout(1200);
check(/đã đặt lịch/.test(await site.textContent(".pk5-msgs")), "tự đặt lịch trong khung chat");

log("3. Nhân viên trả lời từ trang quản trị");
await admin.click("[data-tab=tu-van]"); await admin.waitForTimeout(3500);
await admin.locator("#conv-list .conv", { hasText: name }).first().click();
await admin.fill("#reply", "Dạ em là lễ tân, em đã ghi nhận lịch của anh ạ"); await admin.click("#send");
await site.waitForFunction(() => /em là lễ tân/.test(document.querySelector(".pk5-msgs").textContent), null, { timeout: 9000 }).catch(() => {});
check(/em là lễ tân/.test(await site.textContent(".pk5-msgs")), "khách nhận được tin nhân viên");

log("4. Nhắc lịch, xác nhận, khám xong, khảo sát, Google Maps");
let sync = await api("/api/sync"); const myChat = sync.docs.find(d => d.c === "chats" && d.d.name === name);
let appt = sync.docs.find(d => d.c === "appts" && d.d.chatId === myChat.id && d.d.status === "sap");
await runAuto(appt.d.time - 30 * 60000);
await site.waitForSelector("[data-act=confirm]", { timeout: 9000 }).catch(() => {});
check(!!(await site.$("[data-act=confirm]")), "tin nhắc lịch có nút Xác nhận");
if (await site.$("[data-act=confirm]")) { await site.click("[data-act=confirm]"); await site.waitForTimeout(800) }
await admin.click("[data-tab=lich-hen]"); await admin.waitForTimeout(3500);
const doneBtn = admin.locator(`[data-adone="${appt.id}"]`); if (await doneBtn.count()) await doneBtn.first().click(); await admin.waitForTimeout(1500);
await runAuto(Date.now() + 25 * 3600000);
await site.waitForSelector("[data-act=rate]", { timeout: 9000 }).catch(() => {});
check(!!(await site.$("[data-act=rate]")), "khảo sát hài lòng sau khám");
if (await site.$("[data-act=rate]")) { await site.click("[data-act=rate][data-n='5']"); await site.waitForTimeout(1000) }
check(!!(await site.$("[data-act=gmap]")), "khách 5 sao được mời đánh giá Google Maps");

log("5. Trang Đặt lịch và Hỏi đáp của website");
const day = new Date(Date.now() + (2 + Math.floor(Math.random() * 5)) * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
const gio = ["16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00"][Math.floor(Math.random() * 8)];
const r1 = await fetch(BASE + "/api/site", { method: "POST", body: JSON.stringify({ ngay: day, gio, ten_goi: "Chú Tư", so_dien_thoai: "0912 000 111", dich_vu: "Tiết niệu", tin_nhan_kin: "Có" }) }).then(r => r.json());
const r2 = await fetch(BASE + "/api/site", { method: "POST", body: JSON.stringify({ ngay: day, gio, ten_goi: "Người khác", so_dien_thoai: "0912 000 222" }) }).then(r => r.json());
const busy = await fetch(BASE + "/api/site?days=7").then(r => r.json());
check(r1.ok && r2.error === "taken" && busy.busy.length > 0, "đặt lịch từ website, không trùng giờ, giờ bận hiện trên web");
const q = await fetch(BASE + "/api/site", { method: "POST", body: JSON.stringify({ loai: "cau_hoi", cau_hoi: "Xuất tinh sớm có chữa được không", chuyen_khoa: "Nam khoa" }) }).then(r => r.json());
check(q.ok, "câu hỏi ẩn danh vào hộp thư");

log("6. Không sót tin: tin giữ chân và báo quá hạn");
const s2 = await b.newPage(); await s2.goto(BASE + "/demo.html"); await s2.click(".pk5-btn"); await s2.fill("#pk5-name", name + " B"); await s2.click("[data-start] .go");
await s2.waitForSelector(".pk5-in textarea"); await s2.fill(".pk5-in textarea", "cho em hỏi chút"); await s2.click(".pk5-in button"); await s2.waitForTimeout(1200);
await runAuto(Date.now() + 4 * 60000);
await s2.waitForFunction(() => /chờ em 1-2 phút|ghi nhận câu hỏi/.test(document.querySelector(".pk5-msgs").textContent), null, { timeout: 9000 }).catch(() => {});
check(/chờ em 1-2 phút|ghi nhận câu hỏi/.test(await s2.textContent(".pk5-msgs")), "khách luôn có phản hồi trong vài phút (trợ lý hoặc tin giữ chân)");
await runAuto(Date.now() + 11 * 60000);
sync = await api("/api/sync"); const late = sync.docs.find(d => d.c === "chats" && d.d.name === name + " B");
check(late && late.d.alert === "Quá hạn trả lời", "báo quá hạn sau 10 phút");

log("7. Trang quản trị hiển thị đủ");
await admin.click("[data-tab=tong-quan]"); await admin.waitForTimeout(3500);
check(/Quá hạn trả lời|Hẹn theo dõi/.test(await admin.textContent("#ov-todo")), "Việc cần làm có việc tồn đọng");
await admin.click("[data-tab=phieu]"); check((await admin.textContent("#sat-box")).includes("5 ★"), "tab Phễu & chăm sóc có số liệu hài lòng");
await admin.setViewportSize({ width: 400, height: 800 });
check(await admin.evaluate(() => document.documentElement.scrollWidth) <= 400, "không tràn ngang trên điện thoại");
log("8. Bản điện thoại");
check(await admin.isVisible(".nav .more-btn") && await admin.isVisible(".nav [data-tab=tu-van]"), "thanh mục ở đáy màn hình có nút Thêm");
await admin.click(".nav .more-btn"); await admin.click("[data-mtab=khach-hang]"); await admin.waitForTimeout(400);
check(await admin.evaluate(() => document.body.dataset.tab) === "khach-hang", "bảng Thêm mở được mục phụ");
await admin.click(".nav [data-tab=tu-van]"); await admin.waitForTimeout(500);
if (await admin.isVisible("#back")) { await admin.click("#back"); await admin.waitForTimeout(300) }
await admin.locator("#conv-list .conv").first().click(); await admin.waitForTimeout(500);
check(await admin.isVisible("#reply") && !(await admin.isVisible("#conv-list")), "mở chat: khung chat chiếm cả màn hình");
await admin.click("#info-btn"); await admin.waitForTimeout(300); check(await admin.isVisible("#cinfo .ci-dl"), "xem thông tin khách");
await admin.goBack(); await admin.waitForTimeout(400); check(!(await admin.isVisible("#cinfo .ci-dl")) && await admin.isVisible("#reply"), "nút quay lại của điện thoại đóng thông tin khách");
await admin.goBack(); await admin.waitForTimeout(400); check(await admin.isVisible("#conv-list .conv"), "quay lại lần nữa về danh sách chat");
const man = await fetch(BASE + "/manifest.webmanifest").then(r => r.json()).catch(() => ({}));
check(man.display === "standalone" && (await fetch(BASE + "/icons/icon-512.png")).ok && (await fetch(BASE + "/sw.js")).ok, "cài lên màn hình chính được (manifest, biểu tượng, service worker)");

log("9. Tin Facebook không bị trùng, việc tự động không gửi trùng");
const uid = "t" + Date.now(), mid = "m_" + uid;
const fbEvt = (m, text) => fetch(BASE + "/webhook/fb", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ object: "page", entry: [{ id: "123", messaging: [{ sender: { id: uid }, recipient: { id: "123" }, message: { mid: m, text } }] }] }) });
await Promise.all([fbEvt(mid, "giá khám bao nhiêu"), fbEvt(mid, "giá khám bao nhiêu")]); await new Promise(r => setTimeout(r, 1500));
await fbEvt(mid, "giá khám bao nhiêu"); await fetch(BASE + "/webhook/fb", { method: "POST", body: JSON.stringify({ object: "page", entry: [{ id: "123", messaging: [{ sender: { id: uid }, recipient: { id: "123" }, postback: { mid: "pb_" + uid, title: "Bắt đầu", payload: "GET_STARTED" } }] }] }) });
await new Promise(r => setTimeout(r, 1500));
sync = await api("/api/sync"); let fbc = sync.docs.find(d => d.c === "chats" && d.id === "fb_" + uid);
check(fbc && fbc.d.messages.filter(m => m.from === "khach" && m.text === "giá khám bao nhiêu").length === 1, "Facebook gửi lại cùng một tin 3 lần: hộp thư chỉ có 1 tin");
check(fbc && fbc.d.messages.some(m => m.from === "khach" && m.text === "Bắt đầu"), "khách bấm nút Bắt đầu trên Messenger: tin vào hộp thư");
const aid = "ap" + uid, atime = Date.now() + 3 * 3600000;
await api("/api/doc/appts/" + aid, { method: "PUT", body: JSON.stringify({ chatId: "fb_" + uid, name: "Khách FB", type: "hen", time: atime, svc: "Khám", status: "sap", remindMin: 60, remindedAt: null, createdAt: Date.now() }) });
await Promise.all([runAuto(atime - 30 * 60000), runAuto(atime - 30 * 60000)]);
sync = await api("/api/sync"); fbc = sync.docs.find(d => d.c === "chats" && d.id === "fb_" + uid);
check(fbc && fbc.d.messages.filter(m => m.by === "Nhắc lịch").length === 1, "hai lượt tự động chạy cùng lúc: chỉ gửi 1 tin nhắc lịch");
await api("/api/doc/appts/" + aid, { method: "PUT", body: JSON.stringify({ note: "nhân viên ghi chú" }) });
await runAuto(atime - 10 * 60000);
sync = await api("/api/sync"); const ap = sync.docs.find(d => d.c === "appts" && d.id === aid);
check(ap && ap.d.note === "nhân viên ghi chú" && ap.d.remindedAt, "việc tự động không ghi đè ghi chú của nhân viên");
await api("/api/doc/appts/" + aid, { method: "DELETE" }); await runAuto(atime + 25 * 3600000);
sync = await api("/api/sync"); check(!sync.docs.some(d => d.c === "appts" && d.id === aid), "lịch hẹn đã xoá không bị việc tự động làm sống lại");
log("10. Ngày nghỉ: không nhận lịch");
const tmr = new Date(Date.now() + 7 * 3600000 + 864e5), [ty, tm, td] = tmr.toISOString().slice(0, 10).split("-");
const wst = await api("/w/start", { method: "POST", body: JSON.stringify({ name: "Khách ngày nghỉ", phone: "0909000111" }) });
const slotsOf = day => api("/w/slots", { method: "POST", body: JSON.stringify({ chatId: wst.chatId, token: wst.token, day }) }).then(r => r.slots || []);
const bookWeb = gio => api("/api/site", { method: "POST", body: JSON.stringify({ loai: "dat-lich", so_dien_thoai: "0909000111", ten_goi: "Khách ngày nghỉ", ngay: ty + "-" + tm + "-" + td, gio, dich_vu: "Khám" }) });
const before = await slotsOf(1), setClosed = v => api("/api/doc/config/widget", { method: "PUT", body: JSON.stringify({ closedDates: v }) });
await setClosed("25/12/2020, " + td + "/" + tm + "/" + ty);
check(before.length > 0 && (await slotsOf(1)).length === 0 && (await slotsOf(2)).length > 0, "ngày nghỉ không còn giờ trống, ngày sau vẫn đặt được");
check((await api("/w/book", { method: "POST", body: JSON.stringify({ chatId: wst.chatId, token: wst.token, t: before[before.length - 1].t }) })).ok === false, "đặt qua chat vào ngày nghỉ bị từ chối");
check((await bookWeb("19:00")).ok === false, "đặt qua website vào ngày nghỉ bị từ chối");
await setClosed(""); check((await bookWeb("19:00")).ok === true, "xoá ngày nghỉ thì đặt lại được");
await setClosed("01/01/2027, 02/01/2027");
await admin.screenshot({ path: "test/admin.png" }); await site.screenshot({ path: "test/widget.png" });

log("10. Chỉnh cỡ chữ (lưu trên máy)");
await admin.setViewportSize({ width: 1280, height: 900 }); await admin.waitForTimeout(300);
await admin.click(".top .fz [data-fz='1']"); await admin.click(".top .fz [data-fz='1']");
check(await admin.evaluate(() => localStorage.getItem("pk5-fz") === "1.2" && getComputedStyle(document.documentElement).zoom === "1.2"), "bấm A+ hai lần: chữ 120%, lưu lại");
check((await admin.textContent(".top .fz [data-fz='0']")).trim() === "120%", "hiện 120% trên nút");
await admin.reload(); await admin.waitForTimeout(1500);
check(await admin.evaluate(() => getComputedStyle(document.documentElement).zoom === "1.2"), "mở lại trang vẫn giữ cỡ chữ");
await admin.click("[data-tab=tu-van]"); await admin.waitForTimeout(500);
check(await admin.evaluate(() => { const r = document.querySelector(".inbox").getBoundingClientRect(); return r.bottom <= innerHeight + 2 }), "khung Tư vấn vẫn vừa màn hình khi chữ to");
await admin.click(".top .fz [data-fz='0']");
check(await admin.evaluate(() => localStorage.getItem("pk5-fz") === null && getComputedStyle(document.documentElement).zoom === "1"), "bấm 100% về cỡ chuẩn");

log(errs.length ? "Lỗi trình duyệt:\n" + errs.join("\n") : "Không có lỗi trình duyệt.");
await b.close();
log(fails ? fails + " kiểm tra không đạt" : "Tất cả kiểm tra đều đạt"); process.exit(fails || errs.length ? 1 : 0);
