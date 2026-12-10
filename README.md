# Phòng khám 5S · CRM

App quản lý tư vấn và chăm sóc người bệnh cho Phòng khám 5S:

- **Hộp thư chung**: khung chat trên website, Facebook Messenger, Zalo OA đổ về một chỗ.
- **Trợ lý trả lời tự động** theo kịch bản (thận trọng, không chẩn đoán, không kê đơn, luôn mời khám trực tiếp; tin có dấu hiệu nguy hiểm được báo ngay).
- **Không sót tin**: tự giao nhân viên, tin giữ chân sau 3 phút, báo quản lý khi khách chờ quá 10 phút, danh sách "Việc cần làm".
- **Đặt lịch**: người bệnh tự đặt trong khung chat hoặc trang Đặt lịch của website, không trùng giờ; nhắc lịch 1 ngày và 2 giờ trước, có nút xác nhận; danh sách chờ.
- **Tăng khách đến khám**: phễu khách, tự nhắn mời đặt lịch khách đã hỏi mà chưa đặt, nhắn lại khách lỡ hẹn.
- **Sau khám**: hỏi thăm, khảo sát 1 đến 5 sao; khách hài lòng được mời đánh giá Google Maps, khách chưa hài lòng chuyển quản lý xử lý.
- Tái khám theo phác đồ, khuyến mãi có đồng ý nhận tin (Nghị định 13/2023), phân quyền quản lý / lễ tân / bác sĩ, báo cáo.

Chạy miễn phí trên **Cloudflare Workers** (gói Free: 100.000 lượt gọi mỗi ngày, cơ sở dữ liệu D1 5 GB), các việc tự động chạy 24/7 mỗi 2 phút.

---

## Bật app lần đầu (khoảng 15 phút)

### Bước 1. Tạo tài khoản Cloudflare
Vào **https://dash.cloudflare.com/sign-up**, đăng ký bằng email (miễn phí, không cần thẻ). Xác nhận email.

### Bước 2. Nối repo GitHub này với Cloudflare
1. Trong Cloudflare, ở cột trái chọn **Compute (Workers)** > **Workers & Pages**, bấm **Create**.
2. Chọn **Import a repository** (hoặc **Continue with GitHub**). Đăng nhập GitHub, cho phép Cloudflare truy cập repo **phongkham5s-appCRM**.
3. Chọn repo **phongkham5s-appCRM**. Để nguyên mọi ô (Build command để trống, Deploy command là `npx wrangler deploy`). Bấm **Create and deploy** (hoặc **Deploy**).
4. Chờ 1 đến 2 phút. Lần đầu Cloudflare tự tạo cơ sở dữ liệu D1 tên `phongkham5s-crm`.

Từ nay, mỗi lần mã trong repo được cập nhật, Cloudflare tự triển khai bản mới.

### Bước 3. Đặt mật khẩu
1. Mở Worker **phongkham5s-appcrm** vừa tạo, vào **Settings** > **Variables and Secrets**, bấm **Add**.
2. Thêm từng dòng, chọn loại **Secret**:

| Tên | Giá trị |
| --- | --- |
| `ADMIN_PASSWORD` | Mật khẩu quản lý (dài, khó đoán) |
| `STAFF_PASSWORD` | Mật khẩu lễ tân (không bắt buộc) |
| `DOCTOR_PASSWORD` | Mật khẩu bác sĩ (không bắt buộc) |
| `SESSION_SECRET` | Một chuỗi ngẫu nhiên dài bất kỳ, ví dụ gõ bừa 40 ký tự |

3. Bấm **Deploy** (hoặc **Save and deploy**).

### Bước 4. Mở app
Địa chỉ app hiện ở trang Worker, dạng **https://phongkham5s-appcrm.<tên-tài-khoản>.workers.dev**. Mở địa chỉ đó, nhập mật khẩu quản lý. Bấm **Thử khung chat** ở thanh trên để chat thử như người bệnh.

Muốn dùng tên miền riêng (ví dụ `crm.tietnieu5s.com`): Worker > **Settings** > **Domains & Routes** > **Add** > **Custom domain** (tên miền phải đang dùng DNS của Cloudflare).

### Bước 5. Gắn vào website
Trong repo website `phongkham5s-website`, mở `_nguon/thong-tin.json` và điền:

- `crm_url`: địa chỉ app ở bước 4, ví dụ `https://phongkham5s-appcrm.abc.workers.dev`. Mọi trang sẽ có nút **Hỏi kín bác sĩ**.
- `google_calendar_url`: địa chỉ app cộng `/api/site`, ví dụ `https://phongkham5s-appcrm.abc.workers.dev/api/site`. Lịch đặt ở trang Đặt lịch và câu hỏi ở trang Hỏi đáp sẽ vào thẳng app, giờ đã có người đặt tự gạch trên web.

Rồi chạy `python3 _nguon/build.py` và đưa lên GitHub. (Hoặc nhắn Claude trong project: "gắn app vào website, địa chỉ là ...".)

> Nếu đang dùng Google Calendar cho trang Đặt lịch: sau khi đổi `google_calendar_url`, lịch mới vào app thay vì Google Calendar. Lịch cũ trong Google Calendar vẫn còn, nên nhập lại các lịch sắp tới vào app (Lịch hẹn > Thêm lịch hẹn) để không bị trùng giờ.

### Bước 6. Link đánh giá Google Maps
1. Vào **https://business.google.com**, chọn hồ sơ Phòng khám 5S.
2. Bấm **Nhận thêm bài đánh giá** (Ask for reviews), bấm **Sao chép đường liên kết**.
3. Trong app, vào **Tự động hoá** > mục **5. Chăm sóc sau hẹn**, dán vào ô **Link đánh giá Google Maps**, bấm **Lưu cài đặt tự động**.

---

## Dùng trên điện thoại

Trang quản trị tự đổi sang bố cục điện thoại khi màn hình hẹp: thanh mục ở đáy (Tổng quan, Tư vấn, Lịch hẹn, Chăm sóc, Thêm), Tư vấn đi từng bước danh sách → chat → thông tin khách, nút quay lại của điện thoại đóng từng bước.

Cài như ứng dụng (biểu tượng "CRM 5S" trên màn hình chính, mở toàn màn hình):
- iPhone: mở địa chỉ app bằng Safari, bấm nút Chia sẻ, chọn "Thêm vào MH chính".
- Android: mở bằng Chrome, bấm ⋮, chọn "Cài đặt ứng dụng" (hoặc "Thêm vào màn hình chính").

Lần đầu mở từ biểu tượng cần đăng nhập lại một lần. Service worker (`public/sw.js`) không lưu dữ liệu khách vào máy.

## Nối Facebook Messenger (không bắt buộc)

Cần Fanpage (Trang) và quyền quản trị Fanpage. Trang cá nhân (tài khoản Facebook của một người) không nối được, Facebook không cho phần mềm đọc tin nhắn của trang cá nhân. Nối được nhiều Fanpage vào cùng hộp thư.

1. Vào **https://developers.facebook.com**, bấm **My Apps** > **Create App**. Đặt tên (ví dụ `CRM Phong kham 5S`), chọn trường hợp dùng **Engage with customers on Messenger from Meta** (Tương tác với khách hàng trên Messenger), chọn hoặc tạo Business portfolio, bấm **Create app**.
2. Mở trang **Cài đặt** của app CRM, mục **Kênh kết nối**: ở dòng Facebook Messenger có sẵn **Callback URL** và **Verify token**.
3. Trong app Facebook, vào **Use cases** > **Customize** > **Messenger API Settings**:
   - Mục **Configure webhooks**: dán Callback URL và Verify token ở bước 2, bấm **Verify and save**.
   - Mục **Generate access tokens**: bấm **Connect** (hoặc Add Page), chọn Fanpage. Bấm **Generate** cạnh Fanpage, sao chép mã (Page access token). Bật **Webhook subscriptions** cho Fanpage, tích ô `messages`.
4. Trong Cloudflare, Worker **phongkham5s-appcrm** > **Settings** > **Variables and Secrets** > **Add**, loại **Secret**:
   - `FB_PAGE_TOKEN`: mã của Fanpage thứ nhất. Fanpage thứ hai là `FB_PAGE_TOKEN_2`, thứ ba `FB_PAGE_TOKEN_3`.
   - `FB_APP_SECRET`: trong app Facebook, **App settings** > **Basic** > **App secret** (bấm Show).
   Bấm **Deploy**. Dòng Facebook trong trang Cài đặt chuyển sang "Đã kết nối" và hiện tên các Fanpage.
5. Xuất bản app: **Publish** (chế độ Live). Trang chính sách quyền riêng tư: `https://tietnieu5s.com/chinh-sach-bao-mat.html`.

Lưu ý: khi app Facebook chưa được duyệt, chỉ người có vai trò trong app (quản trị viên, nhà phát triển, người thử) nhắn tới mới vào CRM, nên dùng chính tài khoản của mình để thử. Để nhận tin của mọi khách, gửi xét duyệt quyền `pages_messaging` (App Review, quyền Advanced access) và có thể cần xác minh doanh nghiệp. Facebook chỉ cho Fanpage nhắn tự do trong 24 giờ kể từ tin cuối của khách; tin nhắc lịch gửi sau 24 giờ có thể bị chặn, khi đó app ghi chú vào cuộc chat để lễ tân gọi điện.

## Nối Zalo OA (không bắt buộc)

Cần Zalo Official Account (OA) của phòng khám, đã xác thực. Zalo cá nhân (kể cả số điện thoại có Zalo) không nối được. Zalo hiện chỉ mở API cho OA dùng gói trả phí, xem giá ở https://oa.zalo.me.

1. Vào **https://developers.zalo.me**, tạo ứng dụng, liên kết với OA. Bật **Official Account API**.
2. Xác thực tên miền: Zalo đưa một tệp `zalo_verifier....html` có mã trong thẻ `meta`. Thêm Secret `ZALO_SITE_VERIFY` là mã đó, rồi bấm xác thực với địa chỉ app.
3. Dùng công cụ **API Explorer** của Zalo để lấy **OA refresh token**.
4. Thêm các Secret trong Cloudflare: `ZALO_APP_ID`, `ZALO_APP_SECRET` (khoá bí mật của ứng dụng), `ZALO_REFRESH_TOKEN`, `ZALO_OA_SECRET` (OA Secret Key ở mục Webhook, dùng kiểm tra chữ ký).
5. Mục **Webhook**: URL là `https://<địa-chỉ-app>/webhook/zalo`, bật các sự kiện người dùng gửi tin (`user_send_text`, ảnh, tệp).

App tự đổi access token mỗi ngày. Zalo có thể tính phí tin nhắn chủ động tuỳ gói OA.

### Nhắc lịch bằng Zalo ZNS (tin gửi theo số điện thoại)

Khách đặt lịch ở trang Đặt lịch của website hoặc qua điện thoại không có cuộc chat để nhắn, nên trước đây app chỉ ghi "cần gọi điện". Bật ZNS thì app gửi tin nhắc lịch tới Zalo của số điện thoại đó.

1. Nối Zalo OA như trên (ZNS dùng chung access token của OA). Nạp tiền ZNS cho OA trong trang quản lý ZNS của Zalo.
2. Tạo mẫu tin (template) loại chăm sóc khách hàng / xác nhận lịch hẹn, có đúng 2 tham số: `ten_khach` (tên khách) và `thoi_gian` (ví dụ "16:30 Thứ 2, 15/12"). Không ghi tên bệnh, tên dịch vụ. Gửi Zalo duyệt.
3. Khi mẫu được duyệt, chép **Template ID**. Trong app: **Tự động hoá** > mục **2. Tự nhắc và xác nhận lịch**, tích ô Zalo ZNS, dán mã mẫu, bấm **Lưu cài đặt tự động**.
4. Nhập số Zalo của quản trị viên OA rồi bấm **Gửi thử** (chế độ thử, không tính phí).

App chỉ gửi ZNS từ 6:00 đến 22:00 (quy định của Zalo); tin đến hạn ban đêm sẽ gửi lúc 6:00. Chỉ nhắc lần 1 bằng ZNS để đỡ phí. Gửi lỗi thì cuộc chat ghi lý do và "cần gọi điện".

## Đo nguồn khách

Khung chat ghi nguồn (utm_source / utm_campaign, quảng cáo Facebook/Google, trang giới thiệu). Website lưu nguồn lúc khách mới vào trong 30 ngày (`pk5_nguon` trong localStorage), nên khách vào từ quảng cáo rồi sang trang khác mới đặt lịch vẫn giữ đúng nguồn. Trang Đặt lịch và Hỏi đáp gửi trường `nguon` về `/api/site`; lịch hẹn lưu ở `nguon` và hiện trong danh sách Lịch hẹn.

---

## Dữ liệu và bảo mật

- Dữ liệu (tin nhắn, lịch hẹn) nằm trong D1 thuộc tài khoản Cloudflare của phòng khám. Không ai khác truy cập được nếu không có mật khẩu.
- Tin nhắc lịch không ghi tên bệnh hay dịch vụ.
- Dữ liệu sức khoẻ là dữ liệu cá nhân nhạy cảm theo Nghị định 13/2023/NĐ-CP. Máy chủ Cloudflare đặt ở nhiều nước, nên phòng khám cần lập hồ sơ đánh giá tác động chuyển dữ liệu ra nước ngoài, và giữ câu đồng ý trong khung chat và trang Đặt lịch.
- Đổi mật khẩu: sửa Secret trong Cloudflare. Mọi người phải đăng nhập lại khi đổi `SESSION_SECRET` hoặc `ADMIN_PASSWORD`.

## Cấu trúc mã

| Tệp | Nội dung |
| --- | --- |
| `src/worker.js` | Máy chủ: đường dẫn, đăng nhập, đồng bộ, khung chat, webhook, lịch chạy tự động |
| `src/engine.js` | Trợ lý trả lời, đặt lịch, khảo sát, việc tự động |
| `src/store.js` | Lưu trữ D1, gộp dữ liệu khi nhiều nơi cùng ghi |
| `src/channels.js` | Facebook Messenger, Zalo OA |
| `src/defaults.js`, `src/scripts.json` | Cài đặt và kịch bản mặc định khi chạy lần đầu |
| `public/index.html` | Trang quản trị |
| `public/widget.js` | Khung chat gắn vào website |
| `test/e2e.mjs` | Chạy thử toàn bộ trên máy |

Chạy trên máy: `npm install`, tạo tệp `.dev.vars` có `ADMIN_PASSWORD=...` và `ALLOW_TEST_TIME=1`, rồi `npx wrangler dev --test-scheduled`. Chạy thử: `node test/e2e.mjs`.
