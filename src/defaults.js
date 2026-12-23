// Cài đặt mặc định khi app chạy lần đầu. Sau đó mọi thứ sửa trong trang quản trị (lưu ở config/widget).
import SCRIPTS from "./scripts.json";
export const DEFAULT_SCRIPTS = SCRIPTS;

export const DEF = {
  title: "Phòng khám 5S · Tư vấn kín",
  color: "#2E4824",
  greet: "Xin chào! Em là trợ lý của Phòng khám 5S. Anh/chị cứ hỏi, mọi thông tin đều được giữ kín ạ.",
  staff: "Lễ tân",
  quick: "Dạ em chào {ten}, em là nhân viên tư vấn của Phòng khám 5S, em hỗ trợ mình ngay ạ.\nDạ em xin lỗi đã để anh/chị chờ, em hỗ trợ mình ngay đây ạ.\nDạ anh/chị cho em xin số điện thoại để bác sĩ tư vấn kỹ hơn nhé. Bên em gọi kín đáo, không nhắc tên bệnh ạ.\nDạ trường hợp này mình nên để bác sĩ khám trực tiếp mới biết chính xác ạ. Hôm nay hoặc ngày mai anh/chị tiện giờ nào để em giữ chỗ ạ?\nDạ em đã giữ lịch cho anh/chị rồi ạ, trước giờ hẹn em sẽ nhắn nhắc mình nhé.\nDạ em cảm ơn {ten}, có gì cần thêm anh/chị cứ nhắn em nhé.",
  zalo: "0343 063 063", fb: "", askPhone: true,
  rtpl: "Dạ em chào {ten}, Phòng khám 5S xin nhắc lịch hẹn của mình lúc {gio} ạ. Nếu cần đổi giờ, anh/chị cứ nhắn em nhé.",
  ftpl: "Dạ em chào {ten}, đã đến lịch tái khám của mình lúc {gio} ạ. Anh/chị nhớ ghé để bác sĩ kiểm tra lại nhé.",
  open: "16:30", close: "21:00", open2: "08:00", close2: "20:00", weekend: "0,6", closedDates: "01/01/2027, 02/01/2027", slotMin: 30, daysAhead: 7,
  services: "Khám Tiết niệu|0\nKhám Nam khoa|0\nKhám Niệu nữ|0\nTầm soát tuyến tiền liệt|0\nSỏi thận, chức năng thận|0\nBệnh lây qua đường tình dục|0\nTư vấn|0",
  doctors: "ThS.BS CKII Đoàn Anh Sang|",
  a_book: true, a_remind: true, a_callH: 3, a_bot: "luon", a_assign: true, a_waitMin: 5,
  a_care: true, a_careH: 24,
  a_careMsg: "Dạ em chào {ten}, em là Phòng khám 5S. Sau lần khám vừa rồi anh/chị thấy trong người thế nào ạ? Có gì chưa ổn cứ nhắn em nhé.",
  a_review: "", a_follow: true,
  a_winback: false, a_winbackDays: 180,
  a_winbackMsg: "Dạ lâu rồi chưa gặp {ten}. Nếu cần kiểm tra lại sức khoẻ, anh/chị nhắn em để giữ lịch khám nhé.",
  a_bday: false, a_bdayMsg: "Chúc mừng sinh nhật {ten}! Phòng khám 5S chúc anh/chị luôn khoẻ ạ.",
  a_expiry: true, a_expiryDays: 3, a_vipMin: 5,
  a_r1: 1440, a_r2: 120, a_waitlist: true, a_survey: true, a_needConsent: true,
  sla1: 3, sla2: 10, a_hold: true, sound: true,
  holdMsg: "Dạ em đã nhận được tin của {ten} rồi ạ. Nhân viên đang hỗ trợ khách trước, anh/chị chờ em 1-2 phút, em trả lời mình ngay nhé.",
  a_nudge: true, nudge1H: 2, nudge2H: 24,
  nudgeMsg: "Dạ {ten} ơi, mình còn băn khoăn gì không ạ? Em giữ chỗ khám giúp mình để bác sĩ xem trực tiếp cho yên tâm nhé.",
  a_noshow: true,
  noshowMsg: "Dạ em chào {ten}, lịch hẹn lúc {gio} anh/chị chưa ghé được. Mình có ổn không ạ? Em dời lịch giúp anh/chị sang giờ khác tiện hơn nhé.",
  rv_min: 4, rv_mode: "sau-xu-ly",
  gia_kham: "150.000đ (khám kèm siêu âm 200.000đ)",
  dia_chi: "128 đường 29, Phường An Lạc, TP Hồ Chí Minh",
  bao_hiem: "anh/chị mang theo thẻ bảo hiểm, lễ tân sẽ kiểm tra giúp mình có áp dụng được không",
  bac_si: "ThS.BS CKII Đoàn Anh Sang trực tiếp khám, khám riêng một bác sĩ một người bệnh"
};
