/* Khung chat Phòng khám 5S. Gắn vào website bằng:
   <script src="https://<địa-chỉ-app>/widget.js" defer></script>
   Tin nhắn lưu ở máy chủ của phòng khám, không gửi cho bên thứ ba. */
(function () {
  if (window.__pk5chat) return; window.__pk5chat = true;
  var me = document.currentScript || [].slice.call(document.scripts).filter(function (s) { return /widget\.js/.test(s.src) }).pop();
  var API = (me && me.getAttribute("data-api")) || (me ? new URL(me.src).origin : location.origin);
  var KEY = "pk5-chat";
  var st = { cfg: null, chat: null, view: null, open: false, typing: false, book: null, seen: 0 };
  try { st.chat = JSON.parse(localStorage.getItem(KEY) || "null") } catch (e) {}
  try { st.seen = +localStorage.getItem(KEY + "-seen") || 0 } catch (e) {}
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] }) };
  var hhmm = function (t) { var d = new Date(t); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2) };
  function req(path, body) {
    var opt = body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {};
    return fetch(API + path, opt).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j }) });
  }
  function source() {
    var q = new URLSearchParams(location.search);
    if (q.get("utm_source")) return [q.get("utm_source"), q.get("utm_campaign")].filter(Boolean).join(" / ");
    if (q.get("fbclid")) return "Quảng cáo Facebook"; if (q.get("gclid")) return "Quảng cáo Google";
    try { var r = document.referrer && new URL(document.referrer).hostname; if (r && r !== location.hostname) return /google/.test(r) ? "Google" : /facebook|fb\./.test(r) ? "Facebook" : /zalo/.test(r) ? "Zalo" : r } catch (e) {}
    // Nguồn lúc khách mới vào website (website tietnieu5s.com lưu trong 30 ngày), khi khách mở chat ở trang thứ hai trở đi
    try { var k = JSON.parse(localStorage.getItem("pk5_nguon") || "null"); if (k && k.v && Date.now() - k.at < 30 * 864e5) return String(k.v).slice(0, 80) } catch (e) {}
    return "Website";
  }

  var css = ".pk5,.pk5 *{box-sizing:border-box;font-family:inherit}.pk5[hidden],.pk5 [hidden]{display:none!important}.pk5-btn{position:fixed;left:16px;bottom:16px;z-index:2147483000;display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:12px 18px;background:var(--pk5,#2E4824);color:#fff;font:600 15px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2);cursor:pointer}"
    + ".pk5-btn b{position:absolute;top:-4px;right:-4px;min-width:20px;height:20px;border-radius:10px;background:#c62828;font-size:12px;display:flex;align-items:center;justify-content:center;padding:0 5px}"
    + ".pk5-box{position:fixed;left:16px;bottom:80px;z-index:2147483001;width:370px;max-width:calc(100vw - 32px);height:min(600px,calc(100vh - 110px));background:#fff;color:#1E3117;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden;font:15px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif}"
    + ".pk5-hd{background:var(--pk5,#2E4824);color:#fff;padding:12px 14px;display:flex;align-items:center;gap:10px}.pk5-hd div{flex:1;min-width:0}.pk5-hd b{display:block;font-size:15px}.pk5-hd small{opacity:.85;font-size:12px}.pk5-x{background:none;border:0;color:#fff;font-size:24px;line-height:1;cursor:pointer;padding:4px 8px}"
    + ".pk5-msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#F2F1EA}.pk5-m{max-width:85%;padding:8px 11px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word}.pk5-m small{display:block;font-size:11px;opacity:.6;margin-top:3px}"
    + ".pk5-nv{background:#fff;align-self:flex-start;border-bottom-left-radius:4px}.pk5-kh{background:var(--pk5,#2E4824);color:#fff;align-self:flex-end;border-bottom-right-radius:4px}"
    + ".pk5-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.pk5-acts button,.pk5-acts a,.pk5-chip{border:1px solid #c9d0c0;background:#fff;color:#1E3117;border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer;text-decoration:none}.pk5-acts .pri,.pk5-chip[aria-pressed=true]{background:var(--pk5,#2E4824);color:#fff;border-color:transparent}"
    + ".pk5-bar{display:flex;gap:6px;flex-wrap:wrap;padding:8px 10px;border-top:1px solid #e3e5dc}.pk5-bar button,.pk5-bar a{border:1px solid #c9d0c0;background:#fff;border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;color:#1E3117;cursor:pointer;text-decoration:none}.pk5-bar .pri{background:#D8F06B;border-color:#D8F06B;font-weight:600}"
    + ".pk5-in{display:flex;gap:8px;padding:10px;border-top:1px solid #e3e5dc}.pk5-in textarea{flex:1;resize:none;height:44px;border:1px solid #c9d0c0;border-radius:10px;padding:10px;font:inherit}.pk5-in button{border:0;border-radius:10px;padding:0 16px;background:var(--pk5,#2E4824);color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer}"
    + ".pk5-form{padding:16px;display:grid;gap:10px;overflow-y:auto}.pk5-form label{font-size:13px;font-weight:600}.pk5-form input[type=text],.pk5-form input[type=tel],.pk5-form select{width:100%;border:1px solid #c9d0c0;border-radius:10px;padding:10px;font:inherit;background:#fff;color:inherit}.pk5-form .chk{display:flex;gap:8px;align-items:flex-start;font-weight:400}.pk5-form .go{border:0;border-radius:10px;padding:12px;background:var(--pk5,#2E4824);color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer}.pk5-note{font-size:12px;color:#6B7564}"
    + ".pk5-book{padding:12px;border-top:1px solid #e3e5dc;display:grid;gap:8px;max-height:55%;overflow-y:auto;background:#fff}.pk5-row{display:flex;gap:6px;flex-wrap:wrap}"
    + "@media (max-width:520px){.pk5-btn{bottom:76px;left:12px;padding:11px 15px}.pk5-box{left:0;right:0;bottom:0;width:100%;max-width:100%;height:85vh;border-radius:16px 16px 0 0}}";
  var style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);

  var btn = document.createElement("button"); btn.className = "pk5 pk5-btn"; btn.type = "button"; btn.setAttribute("aria-label", "Mở khung chat tư vấn");
  btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A1.5 1.5 0 0 1 4 14.5z"/></svg><span>Hỏi kín bác sĩ</span><b hidden></b>';
  var box = document.createElement("div"); box.className = "pk5 pk5-box"; box.hidden = true; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Khung chat tư vấn");
  document.body.appendChild(btn); document.body.appendChild(box);
  btn.onclick = function () { st.open = !st.open; box.hidden = !st.open; if (st.open) { render(); poll(true) } };

  function header() { var c = st.cfg || {}; return '<div class="pk5-hd"><div><b>' + esc(c.title || "Tư vấn") + '</b><small>' + esc(c.hours || "") + '</small></div><button class="pk5-x" type="button" data-x aria-label="Đóng">×</button></div>' }
  function actsFor(m) {
    var v = st.view || {}, a = m.apptId && (v.appts || []).filter(function (x) { return x.id === m.apptId })[0];
    if (m.offerId) { var w = (v.wait || []).filter(function (x) { return x.id === m.offerId })[0]; if (!w) return ""; if (w.status === "xong") return "<small>✓ Đã nhận lịch</small>"; if (w.status !== "moi" || Math.abs(w.offerAt - m.at) > 1500) return ""; return '<div class="pk5-acts"><button class="pri" data-act="take" data-id="' + esc(w.id) + '">Nhận lịch này</button><button data-act="decline" data-id="' + esc(w.id) + '">Không, cảm ơn</button></div>' }
    if (!a || !m.actions) return "";
    if (m.actions.indexOf("gmap") >= 0) return st.cfg && st.cfg.review ? '<div class="pk5-acts"><a class="pri" href="' + esc(st.cfg.review) + '" target="_blank" rel="noopener" data-act="gmap" data-id="' + esc(a.id) + '">Đánh giá trên Google Maps ★</a></div>' : "";
    if (m.actions.indexOf("rate") >= 0) { if (a.rating) return "<small>Bạn đã chấm " + a.rating + "/5. Cảm ơn bạn!</small>"; return '<div class="pk5-acts">' + [1, 2, 3, 4, 5].map(function (n) { return '<button data-act="rate" data-id="' + esc(a.id) + '" data-n="' + n + '" aria-label="' + n + ' sao">' + n + ' ★</button>' }).join("") + "</div>" }
    if (a.confirm === "ok") return "<small>✓ Đã xác nhận</small>"; if (a.status !== "sap") return "";
    return '<div class="pk5-acts"><button class="pri" data-act="confirm" data-id="' + esc(a.id) + '">Xác nhận</button><button data-resched="' + esc(a.id) + '">Dời lịch</button></div>';
  }
  function bookHtml() {
    var c = st.cfg || {}, b = st.book; if (!b) return "";
    return '<div class="pk5-book"><div style="display:flex;justify-content:space-between;align-items:center"><b>' + (b.apptId ? "Dời lịch hẹn" : "Đặt lịch khám") + '</b><button class="pk5-chip" data-bclose>Đóng</button></div>'
      + (b.apptId ? "" : '<div class="pk5-form" style="padding:0"><select data-bsvc aria-label="Dịch vụ">' + (c.services || []).map(function (s) { return "<option" + (s === b.svc ? " selected" : "") + ">" + esc(s) + "</option>" }).join("") + "</select></div>")
      + ((b.doctors || []).length > 1 ? '<div class="pk5-form" style="padding:0"><select data-bdoc aria-label="Bác sĩ"><option value="">Bác sĩ nào cũng được</option>' + b.doctors.map(function (d) { return "<option" + (d === b.doctor ? " selected" : "") + ">" + esc(d) + "</option>" }).join("") + "</select></div>" : "")
      + '<div class="pk5-note">Chọn ngày</div><div class="pk5-row">' + (c.days || []).map(function (d) { return '<button class="pk5-chip" data-bday="' + d.i + '" aria-pressed="' + (d.i === b.day) + '">' + esc(d.label) + "</button>" }).join("") + "</div>"
      + '<div class="pk5-note">Chọn giờ còn trống</div><div class="pk5-row">' + (b.slots == null ? '<span class="pk5-note">Đang tải…</span>' : b.slots.length ? b.slots.map(function (s) { return '<button class="pk5-chip" data-bslot="' + s.t + '" data-bd="' + esc(s.doctor) + '">' + hhmm(s.t) + "</button>" }).join("") : '<span class="pk5-note">Ngày này đã kín, anh/chị chọn ngày khác nhé.</span>') + "</div>"
      + (b.err ? '<div class="pk5-note" style="color:#c62828">' + esc(b.err) + "</div>" : "") + "</div>";
  }
  function render() {
    if (!st.open) return;
    var c = st.cfg || {};
    if (!st.chat) {
      box.innerHTML = header() + '<form class="pk5-form" data-start><div class="pk5-m pk5-nv" style="max-width:100%">' + esc(c.greet || "Xin chào!") + '</div>'
        + '<label for="pk5-name">Tên gọi (không bắt buộc)</label><input type="text" id="pk5-name" autocomplete="given-name" maxlength="60">'
        + (c.askPhone ? '<label for="pk5-phone">Số điện thoại (để bác sĩ gọi lại nếu cần)</label><input type="tel" id="pk5-phone" inputmode="tel" autocomplete="tel" maxlength="20">' : "")
        + '<label class="chk"><input type="checkbox" id="pk5-consent"> Tôi muốn nhận tin ưu đãi và nhắc khám định kỳ</label>'
        + '<button class="go" type="submit">Bắt đầu trò chuyện</button><div class="pk5-note">Thông tin chỉ dùng để tư vấn và đặt lịch, được giữ kín. Tin nhắn không ghi tên bệnh.</div></form>';
      return;
    }
    var v = st.view || { messages: [] }, msgs = [{ from: "nv", text: c.greet || "", at: 0 }].concat(v.messages || []);
    var list = box.querySelector(".pk5-msgs"), keepScroll = list && list.scrollHeight - list.scrollTop - list.clientHeight > 60, top = list ? list.scrollTop : 0;
    var draft = box.querySelector("textarea") ? box.querySelector("textarea").value : "";
    box.innerHTML = header() + '<div class="pk5-msgs" aria-live="polite">' + msgs.map(function (m) { return '<div class="pk5-m ' + (m.from === "nv" ? "pk5-nv" : "pk5-kh") + '">' + esc(m.text) + actsFor(m) + (m.at ? "<small>" + hhmm(m.at) + "</small>" : "") + "</div>" }).join("") + (st.typing ? '<div class="pk5-m pk5-nv" style="opacity:.7">Đang soạn tin…</div>' : "") + "</div>"
      + bookHtml()
      + '<div class="pk5-bar">' + (c.book ? '<button class="pri" data-bopen>Đặt lịch khám</button>' : "") + (v.handoff ? "" : '<button data-act="human">Gặp nhân viên</button>') + (c.zalo ? '<a href="https://zalo.me/' + esc(String(c.zalo).replace(/\D/g, "")) + '" target="_blank" rel="noopener">Zalo</a>' : "") + "</div>"
      + '<form class="pk5-in" data-send><textarea aria-label="Nhập tin nhắn" placeholder="Nhập câu hỏi…"></textarea><button type="submit">Gửi</button></form>';
    var ta = box.querySelector("textarea"); ta.value = draft;
    ta.onkeydown = function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send() } };
    list = box.querySelector(".pk5-msgs"); list.scrollTop = keepScroll ? top : list.scrollHeight;
  }
  function badge() { var v = st.view; var n = v ? (v.messages || []).filter(function (m) { return m.from === "nv" && m.at > st.seen }).length : 0; var b = btn.querySelector("b"); b.hidden = !n || st.open; b.textContent = n }
  function setView(v) { if (!v) return; st.view = v; if (st.typing && (v.messages || []).slice(-1)[0] && v.messages.slice(-1)[0].from === "nv") st.typing = false; if (st.open) { var last = (v.messages || []).slice(-1)[0]; if (last) { st.seen = last.at; try { localStorage.setItem(KEY + "-seen", st.seen) } catch (e) {} } } render(); badge() }
  var timer = null;
  function poll(now) {
    clearTimeout(timer);
    var go = function () {
      if (!st.chat) return;
      req("/w/poll?chatId=" + encodeURIComponent(st.chat.chatId) + "&token=" + encodeURIComponent(st.chat.token) + "&v=" + ((st.view && st.view.v) || 0)).then(function (j) { if (!j.same) setView(j) })
        .catch(function (e) { if (e && e.error === "chat") { st.chat = null; st.view = null; try { localStorage.removeItem(KEY) } catch (x) {} render() } })
        .then(function () { timer = setTimeout(go, st.open ? (st.typing ? 1500 : 3000) : 20000) });
    };
    if (now) go(); else timer = setTimeout(go, 3000);
  }
  function send() {
    var ta = box.querySelector("textarea"), t = ta.value.trim(); if (!t || !st.chat) return; ta.value = "";
    st.view = st.view || { messages: [] }; st.view.messages = (st.view.messages || []).concat([{ from: "khach", text: t, at: Date.now() }]); st.typing = true; render();
    req("/w/msg", { chatId: st.chat.chatId, token: st.chat.token, text: t }).then(function (j) { setTimeout(function () { st.typing = false; setView(j.view) }, 700) }).catch(function () { st.typing = false; render() });
  }
  function act(a, id, n) { return req("/w/act", { chatId: st.chat.chatId, token: st.chat.token, act: a, id: id, n: n }).then(function (j) { setView(j.view) }) }
  function loadSlots() {
    var b = st.book; b.slots = null; render();
    req("/w/slots?chatId=" + encodeURIComponent(st.chat.chatId) + "&token=" + encodeURIComponent(st.chat.token) + "&day=" + b.day + "&svc=" + encodeURIComponent(b.svc || "") + "&doctor=" + encodeURIComponent(b.doctor || "") + "&apptId=" + encodeURIComponent(b.apptId || ""))
      .then(function (j) { if (st.book !== b) return; b.slots = j.slots; b.doctors = j.doctors; render() }).catch(function () { b.slots = []; render() });
  }
  box.addEventListener("submit", function (e) {
    e.preventDefault();
    if (e.target.hasAttribute("data-start")) {
      var go = e.target.querySelector(".go"); go.disabled = true; go.textContent = "Đang kết nối…";
      var ph = box.querySelector("#pk5-phone");
      req("/w/start", { name: box.querySelector("#pk5-name").value, phone: ph ? ph.value : "", consent: box.querySelector("#pk5-consent").checked, page: location.pathname, source: source() })
        .then(function (j) { st.chat = j; try { localStorage.setItem(KEY, JSON.stringify(j)) } catch (x) {} st.view = { messages: [] }; render(); poll(true); var ta = box.querySelector("textarea"); if (ta) ta.focus() })
        .catch(function () { go.disabled = false; go.textContent = "Thử lại" });
    } else if (e.target.hasAttribute("data-send")) send();
  });
  box.addEventListener("change", function (e) {
    if (e.target.hasAttribute("data-bsvc")) { st.book.svc = e.target.value; st.book.doctor = ""; loadSlots() }
    if (e.target.hasAttribute("data-bdoc")) { st.book.doctor = e.target.value; loadSlots() }
  });
  box.addEventListener("click", function (e) {
    var t = e.target.closest("button,a"); if (!t) return;
    if (t.hasAttribute("data-x")) { st.open = false; box.hidden = true; badge(); return }
    if (t.hasAttribute("data-bopen")) { st.book = { day: 0, svc: (st.cfg.services || [])[0] || "", doctor: "", apptId: "" }; loadSlots(); return }
    if (t.hasAttribute("data-resched")) { st.book = { day: 0, apptId: t.getAttribute("data-resched"), doctor: "" }; loadSlots(); return }
    if (t.hasAttribute("data-bclose")) { st.book = null; render(); return }
    if (t.hasAttribute("data-bday")) { st.book.day = +t.getAttribute("data-bday"); loadSlots(); return }
    if (t.hasAttribute("data-bslot")) {
      var b = st.book; t.disabled = true;
      req("/w/book", { chatId: st.chat.chatId, token: st.chat.token, t: +t.getAttribute("data-bslot"), doctor: t.getAttribute("data-bd") || b.doctor, svc: b.svc, apptId: b.apptId })
        .then(function (j) { if (j.ok) { st.book = null; setView(j.view) } else { b.err = j.error === "taken" ? "Giờ này vừa có người đặt, anh/chị chọn giờ khác nhé." : "Chưa đặt được, anh/chị thử lại nhé."; loadSlots() } });
      return;
    }
    var a = t.getAttribute("data-act"); if (!a) return;
    if (a !== "gmap") e.preventDefault();
    act(a, t.getAttribute("data-id"), t.getAttribute("data-n") ? +t.getAttribute("data-n") : undefined);
  });

  req("/w/config").then(function (c) { st.cfg = c; document.documentElement.style.setProperty("--pk5", /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#2E4824"); render(); if (st.chat) poll(true) }).catch(function () { btn.hidden = true });
})();
