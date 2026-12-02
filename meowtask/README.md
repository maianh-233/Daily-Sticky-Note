# 🐾 MeowTask – Trợ lý Todo List hình mèo

> **MeowTask – Người bạn mèo nhỏ đồng hành cùng bạn mỗi ngày.**

MeowTask là tiện ích mở rộng (Manifest V3) cho **Google Chrome** và **Microsoft Edge**. Một chú mèo nhỏ tên **Miu** ngồi ở góc màn hình trên mọi trang web bạn mở. Click vào mèo để mở bảng công việc, click lần nữa để đóng. Bạn quản lý công việc ngay trên trang đang xem mà không phải chuyển tab.

<p align="center">
  <img src="assets/cat/meowtask-cat-idle.svg" width="96" alt="Idle">
  <img src="assets/cat/meowtask-cat-hover.svg" width="96" alt="Hover">
  <img src="assets/cat/meowtask-cat-happy.svg" width="96" alt="Happy">
  <img src="assets/cat/meowtask-cat-sleeping.svg" width="96" alt="Sleeping">
  <br><sub>Idle · Hover · Happy · Sleeping</sub>
</p>

---

## 1. Cài đặt

Không cần build, không cần `npm install`. Thư mục `meowtask/` chính là extension.

### Google Chrome
1. Mở `chrome://extensions`.
2. Bật **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải.
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `meowtask/` (thư mục chứa `manifest.json`).
4. (Tuỳ chọn) Bấm biểu tượng 🧩 rồi ghim MeowTask lên thanh công cụ.
5. **Tải lại (F5) các tab đang mở.** Content script chỉ được chèn vào trang tải sau khi cài.

### Microsoft Edge
1. Mở `edge://extensions`.
2. Bật **Developer mode** (Chế độ nhà phát triển) ở thanh bên trái.
3. Bấm **Load unpacked** (Tải mục đã giải nén) và chọn thư mục `meowtask/`.
4. Tải lại các tab đang mở.

### Dùng với file cục bộ (`file://`) – tuỳ chọn
Trong trang chi tiết của MeowTask (`chrome://extensions` → *Details*), bật **Allow access to file URLs**.

---

## 2. Cách dùng nhanh

| Thao tác | Kết quả |
|---|---|
| Rê chuột vào mèo | Mèo chớp mắt, vẫy chân, vẫy đuôi, nhún nhẹ và nói một câu ngẫu nhiên (có thời gian chờ để không làm phiền) |
| Click mèo | Mở bảng Todo (mèo chuyển sang trạng thái vui) |
| Click mèo lần nữa / nút ✕ / phím `Esc` | Đóng bảng |
| Kéo mèo | Di chuyển mèo; vị trí được lưu lại và dùng chung cho mọi tab |
| Không thao tác vài phút | Mèo đi ngủ (zzz) và tự thức dậy khi bạn quay lại |
| `Ctrl + Enter` trong biểu mẫu | Lưu công việc |
| `←` `→` trên thanh chế độ xem | Chuyển chế độ xem |

**Popup** (biểu tượng MeowTask trên thanh công cụ): xem nhanh tiến độ hôm nay, mở bảng trên trang hiện tại, bật/tắt mèo, chọn thời gian mèo đi ngủ, đưa mèo về góc mặc định.

---

## 2b. Nhắc việc & lịch hẹn (v1.1)

| Tính năng | Cách dùng |
|---|---|
| **Lịch hẹn** | Khi thêm mục, chọn **Lịch hẹn** (thay vì *Công việc*) để nhập ngày giờ hẹn và **Địa điểm / Khách hàng**. Trong danh sách, lịch hẹn có nhãn xanh 📅 và dòng 📍 địa điểm. |
| **Nhắc trước giờ** | Ô **Nhắc tôi**: đúng giờ, trước 5/15/30 phút, 1/2 giờ hoặc 1 ngày. Mặc định là 15 phút với công việc và 1 giờ với lịch hẹn. Chỉ dùng được khi mục có giờ cụ thể. Thông báo của Windows hiện cả khi bạn đang ở tab hay ứng dụng khác, kèm nút **✓ Xong rồi** và **⏰ Nhắc lại sau 10 phút**. |
| **Tóm tắt buổi sáng** | Mỗi ngày lúc 07:30 (đổi được): lịch hẹn và việc hôm nay, cùng số việc quá hạn. Nếu lúc đó máy đang tắt, tóm tắt sẽ hiện ngay khi bạn mở trình duyệt. |
| **Báo trước ngày mai** | Lúc 20:00 (đổi được): ngày mai có hẹn gì, để bạn chuẩn bị trước. |
| **Số trên biểu tượng** | Số việc và lịch hẹn hôm nay cộng việc quá hạn. Màu đỏ nghĩa là có việc quá hạn. |
| **Mèo nhắc** | Rê chuột vào mèo: *"Hôm nay có hẹn … lúc 09:00 nha!"* |

Cài đặt nằm trong **popup → 🔔 Nhắc việc**. Bấm **Gửi thử một thông báo** để kiểm tra.
Nếu không thấy thông báo, vào **Cài đặt Windows → Hệ thống → Thông báo**, bật cho Google Chrome và tắt *Không làm phiền*.

Cơ chế: service worker đặt `chrome.alarms` chạy mỗi phút, gọi `MeowTask.reminders.planReminders()` (hàm thuần trong `storage/reminders.js`, có unit test) rồi lưu các mốc đã nhắc vào `meow_notify`. Vì vậy mỗi mốc chỉ nhắc đúng một lần, kể cả khi mở nhiều tab hay trình duyệt khởi động lại. Nhắc đã trễ quá 6 giờ (máy tắt cả đêm) sẽ được bỏ qua và chỉ xuất hiện trong bản tóm tắt.

## 2c. Lịch lặp lại (v1.2)

Trong biểu mẫu, chọn ngày rồi chọn **Lặp lại**: *Hằng ngày*, *Thứ 2 – Thứ 6 hằng tuần*, *Hằng tuần vào Thứ …*, *Hằng tháng vào ngày …* hoặc *Hằng năm vào dd/mm*. Nhãn tự đổi theo ngày bạn chọn, và form cho xem trước ngày của lần kế tiếp.

| Loại | Điều gì xảy ra |
|---|---|
| **Công việc lặp** (nộp báo cáo tuần…) | Khi bạn tick **Xong**, lần này được lưu vào *Đã xong* (vẫn tính vào tiến độ hôm nay), còn việc gốc chuyển sang lần kế tiếp **sau hôm nay**. Nếu chưa làm, việc ở lại *Quá hạn* cho tới khi bạn làm xong. |
| **Lịch hẹn lặp** (giao ban, tiếp khách định kỳ, sinh nhật…) | Qua giờ hẹn 2 tiếng, lịch **tự chuyển** sang lần kế tiếp, không cần tick. Nếu máy tắt nhiều ngày, lịch vẫn nhảy tới đúng lần chưa diễn ra. |
| **Bỏ qua lần này** | Trong *Xem chi tiết*, dùng khi tuần này không họp: lịch chuyển sang lần sau mà không ghi là đã xong. |

Hằng tháng và hằng năm luôn bám theo **ngày gốc**: ngày 31/01 sang 28/02 rồi về 31/03; sinh nhật 29/02 rơi vào 28/02 ở năm không nhuận. Mỗi lần chuyển lịch được ghi vào *Lịch sử thay đổi*. Thông báo nhắc, tóm tắt sáng và báo trước buổi tối đều tự áp dụng cho lần kế tiếp.

## 2d. Sao lưu & khôi phục (v1.3)

Mở bằng **popup → 💾 Sao lưu & khôi phục** (hoặc `chrome://extensions` → MeowTask → *Tùy chọn tiện ích*).

| Mục | Chức năng |
|---|---|
| **1. Tải bản sao lưu** | **.json** chứa toàn bộ công việc, lịch hẹn, lịch lặp và cài đặt nhắc việc; file này dùng để khôi phục. **.csv** để mở bằng Excel hoặc Google Sheets xem và in, có BOM cho tiếng Việt và chặn chèn công thức. |
| **2. Khôi phục từ file** | Chọn hoặc kéo thả file .json, xem trước nội dung, rồi chọn: **Gộp** (thêm mục mới, cập nhật mục đã sửa, không xóa gì) hoặc **Thay thế toàn bộ** (khôi phục cả cài đặt nhắc việc, có hỏi xác nhận). File từ phiên bản cũ được nâng cấp tự động; mục bị hỏng sẽ bị bỏ qua. |
| **3. Bản sao tự động** | Mỗi ngày một bản (giữ 7 ngày) cộng 3 bản gần nhất được tạo *trước khi khôi phục hoặc quay lại*. Bấm **Quay lại bản này** để hoàn tác; dữ liệu hiện tại lại được lưu một bản trước khi ghi đè. |

Popup và trang sao lưu sẽ nhắc nếu bạn **chưa từng** tải bản sao lưu, hoặc đã hơn **14 ngày** chưa tải. Bản sao tự động nằm trong `chrome.storage.local` (quyền `unlimitedStorage`), nên **mất khi gỡ extension**. Hãy cất file .json vào Drive hoặc USB.

## 2e. Thêm nhanh bằng phím tắt (v1.4)

Nhấn **Alt+M** trên bất kỳ trang web nào (đổi phím tại `chrome://extensions/shortcuts`), gõ một câu rồi nhấn **Enter**. Popup MeowTask cũng có ô ⚡ Thêm nhanh. Trên trang hệ thống (`chrome://`, tab mới…), phím tắt sẽ mở popup.

| Gõ | MeowTask hiểu |
|---|---|
| `Tiếp khách ABC mai 9h @Nhà hàng Sen !cao` | Lịch hẹn · ngày mai 09:00 · 📍 Nhà hàng Sen · ưu tiên Cao · nhắc trước 1 giờ |
| `gui bao gia thu 6 3h chieu` (không dấu) | Công việc · thứ Sáu 15:00 |
| `Họp giao ban hằng tuần thứ 2 8h30` | Lịch hẹn lặp hằng tuần vào thứ Hai 08:30 |
| `Sinh nhật mẹ 15/3 hằng năm` | Lịch hẹn lặp hằng năm |
| `Đóng tiền nhà ngày 5 hằng tháng` | Công việc lặp hằng tháng ngày 5 |
| `Uống thuốc mỗi ngày 21h nhắc 5p` | Lặp hằng ngày, nhắc trước 5 phút |

- **Ngày:** hôm nay, mai, mốt, thứ 2…CN, t2…t7, "… tuần sau", cuối tuần, 15/12, 15/12/2027, ngày 5, sáng/chiều/tối nay|mai.
- **Giờ:** 9h, 9h30, 14:00, 9 giờ, 2h chiều, tối 8h, 12h rưỡi.
- **Lặp:** hằng/hàng/mỗi ngày|tuần|tháng|năm, ngày thường, mỗi thứ 3.
- **Nhắc:** nhắc 30p, nhắc trước 2 tiếng, nhắc trước 1 ngày, nhắc đúng giờ, không nhắc.
- **Ưu tiên:** !cao / !gấp / !! · !tb · !thấp.
- **Loại:** #hẹn, #việc. Không ghi thì tự nhận *Lịch hẹn* khi có @địa điểm hoặc các từ như hẹn, gặp, họp, tiếp khách, sinh nhật, giỗ, phỏng vấn…
- Gõ không dấu cũng được. Tiêu đề vẫn giữ nguyên dấu và chữ hoa.
- Không hiểu nhầm các trường hợp: *chị Mai*, *gửi thư 2 bản*, *mua 3 hộp sữa*.

Các nhãn xem trước hiện ngay khi gõ. **Ctrl+Enter** mở form chi tiết đã điền sẵn để chỉnh thêm trước khi lưu. Phần hiểu câu nằm ở `storage/quickparse.js` (hàm thuần, có unit test).

## 2f. Đồng bộ giữa các máy (v1.5)

Mở **popup → 💾 Sao lưu & đồng bộ → mục 4**, rồi bật **"Bật đồng bộ trên máy này"** trên **từng máy**.

**Điều kiện:** cả hai máy đăng nhập **cùng tài khoản Google** trong Chrome và bật *Đồng bộ hóa* (mục *Tiện ích* phải được bật). Dữ liệu đi qua `chrome.storage.sync` của chính tài khoản đó, không qua máy chủ nào khác.

| Tình huống | Kết quả |
|---|---|
| Thêm hoặc sửa ở máy A | Máy B nhận được sau vài giây đến vài phút (tùy Chrome Sync) |
| Hai máy cùng sửa khi mất mạng | Gộp theo từng mục: mỗi mục lấy bản sửa **mới nhất**, không ghi đè cả danh sách |
| Xóa ở một máy | Máy kia cũng xóa (dấu xóa giữ 90 ngày). Nếu máy kia sửa mục đó **sau** khi bị xóa thì mục được giữ lại |
| Khôi phục bản cũ / file sao lưu | Thay đổi được đồng bộ như bình thường; mục được khôi phục không bị máy kia xóa lại |
| Dữ liệu từ máy kia mới về được một phần | Chờ cho đủ (có mã kiểm tra), không ghi đè |

**Giới hạn 100 KB của tài khoản:** dữ liệu được nén (deflate) rồi chia thành các mảnh nhỏ hơn 8 KB. Lịch sử chỉnh sửa và bản sao tự động chỉ giữ trên từng máy. Khi gần đầy, các việc **đã xong từ lâu** chỉ giữ trên máy và không gửi sang máy kia. Việc chưa xong và ghi chú **không bao giờ** bị cắt. Trang hiển thị dung lượng đã dùng, danh sách các máy và thời điểm đồng bộ gần nhất.

Cơ chế: `storage/sync.js` (`mergeSync`, `buildRemote`, `decodeRemote` là hàm thuần; unit test giả lập 2 máy). Service worker đồng bộ 3 giây sau mỗi thay đổi, khi máy khác gửi dữ liệu lên, và kiểm tra lại mỗi 10 phút.

## 2g. Quản lý thu chi (v1.6)

Bấm **Thu chi** (cạnh **Việc**) ở đầu bảng để chuyển sang sổ thu chi. Bấm **Việc** để quay lại danh sách công việc.

| Phần | Nội dung |
|---|---|
| **Thẻ tháng** | Còn lại = Thu − Chi của tháng, kèm tổng thu, tổng chi và số tiền *hôm nay đã chi*. Dùng ‹ › để xem tháng trước (không xem được tháng tương lai). |
| **Danh sách** | Các khoản nhóm theo ngày, mới nhất ở trên, kèm tổng thu / chi từng ngày. Lọc theo *Tất cả · Khoản chi · Khoản thu*. Bấm vào một khoản để sửa, rê chuột rồi bấm 🗑 để xóa (có hỏi lại). |
| **Theo danh mục** | Chi tiêu và thu nhập trong tháng theo từng danh mục: số tiền, số lần, % (có thanh tỉ lệ). |
| **Thêm khoản** | Chọn *Khoản chi* hoặc *Khoản thu*, nhập số tiền, chọn danh mục và ngày (*Hôm nay*, *Hôm qua* hoặc ngày bất kỳ), ghi chú nếu cần. Có các nút số tiền nhanh 20k · 50k · 100k · 200k · 500k. `Ctrl + Enter` để lưu. |

**Gõ tắt số tiền:** `45000`, `45.000`, `45k`, `1tr`, `1.5tr`, `1,5tr`, `1tr5`, `2 triệu`, `200 nghìn`, `3 tỷ`. Dưới ô nhập luôn hiện số đã hiểu, ví dụ *= 1.500.000 đ*.

**Danh mục chi:** Ăn uống, Đi lại, Nhà & hóa đơn, Mua sắm, Sức khỏe, Học tập, Giải trí, Gia đình & quà, Khác. **Danh mục thu:** Lương, Thưởng, Kinh doanh, Được cho / tặng, Khác.

Thu chi được **sao lưu** cùng công việc (file `.json` và bản sao tự động), **đồng bộ** giữa các máy như công việc, và có thể **xuất riêng ra bảng tính** (*Sao lưu & đồng bộ → Xuất bảng thu chi (.csv)*). Rê chuột vào linh vật sẽ thỉnh thoảng thấy nhắc *"Tháng này bạn đã chi …"*.

Cơ chế: `storage/finance.js` (khóa `meow_finance`). Ghi qua **cùng hàng đợi** với công việc trong service worker, dùng chung bảng dấu xóa `meow_tombs`. Tiền lưu dạng số nguyên VNĐ. Phần tính toán (`parseAmount`, `summarizeMonth`, `mergeSyncEntries`…) là hàm thuần, có unit test.

## 2h. Chọn bạn đồng hành (v1.6)

Ngoài mèo, bạn có thể chọn **Chó Lu, Rái cá Bông, Thỏ Mochi, Gấu trúc Đậu** hoặc **Cáo Cam**: bấm vào **ô hình con vật ở góc trái trên của bảng** (có dấu ⇄), hoặc vào **popup → 🐾 Chọn bạn đồng hành**, rồi bấm vào con vật. Con vật đổi ngay trên mọi tab (không cần tải lại), giữ nguyên vị trí, và vẫn có đủ trạng thái chớp mắt, vẫy chân, vui, ngủ. Lời chào, chữ trong popup ("Hiện rái cá trên các trang web"…) cũng đổi theo.

Mọi con vật dùng chung một bộ khung SVG (`content/cat/cat-svg.js`, `MeowTask.mascots`) với cùng tên class, nên `cat.css` tạo chuyển động cho tất cả. Muốn thêm con mới chỉ cần khai báo bảng màu, tai, đuôi, hoa văn mặt và mũi trong `SPECIES`.

## 2i. Thông tin hay dùng (v1.7)

Bấm nút **Thông tin** (icon thẻ tên, cạnh **Việc** và **Thu chi**) ở đầu bảng. Đây là chỗ lưu những thứ phải gõ đi gõ lại hằng ngày: **SĐT công ty cấp, email công ty, mã nhân viên, Zalo công việc, mẫu tin nhắn chào khách, số tài khoản…**

| Thao tác | Kết quả |
|---|---|
| Bấm **Thêm thông tin** | Nhập *Tên gọi* (bấm gợi ý như "SĐT công ty" để điền nhanh) và *Nội dung*. Nội dung nhiều dòng được, phù hợp cho mẫu tin nhắn. |
| Bấm vào một mục | **Chép nội dung** vào clipboard, mục sáng xanh "Đã chép". Sau đó dán bằng `Ctrl + V` vào Zalo, form, email… |
| Ô **Tìm** (hiện khi có từ 5 mục) | Tìm không cần dấu: gõ `sdt` ra "SĐT công ty". Nhấn `Enter` để chép ngay mục đầu tiên, `Esc` để xóa ô tìm. |
| Nút ✎ | Sửa hoặc xóa mục. |

Thông tin **chỉ lưu trong máy này** (`chrome.storage.local`, khóa `meow_info`), **không đồng bộ** lên tài khoản. Có trong file sao lưu `.json` và bản sao tự động. Dữ liệu không được mã hoá, nên **đừng lưu mật khẩu** ở đây.

Cơ chế: `storage/info.js` (logic thuần, có unit test) ghi qua cùng hàng đợi với công việc trong service worker; `content/dashboard/info-view.js` là giao diện. Trên trang `https` dùng `navigator.clipboard`; trang `http`/`file://` dùng cách chép dự phòng trong Shadow DOM.

## 2j. Nhắc uống nước (v1.7)

Bật trong **popup → 💧 Nhắc uống nước** (mặc định tắt):

| Cài đặt | Mặc định | Ý nghĩa |
|---|---|---|
| Nhắc mỗi | 1 giờ | 30 / 45 phút, 1 / 1,5 / 2 giờ. Tính từ **lần uống hoặc lần nhắc gần nhất**, nên vừa uống xong sẽ không bị nhắc ngay. |
| Trong khung giờ | 08:00 – 18:00 | Ngoài giờ này không nhắc. |
| Mục tiêu mỗi ngày | 8 ly | Mỗi ly tính 250 ml. **Uống đủ thì thôi nhắc** trong ngày đó. |

- Thông báo **"💧 Uống nước thôi!"** có 2 nút: **Đã uống 1 ly** và **Nhắc lại sau 15 phút**.
- Trong bảng (chế độ **Việc**) và popup có thanh **Nước hôm nay 3/8 ly** với nút **+ 1 ly**. Bấm nhầm thì dùng nút **−**. Số ly tự về 0 khi sang ngày mới.
- Rê chuột vào mèo sẽ thỉnh thoảng thấy *"Hôm nay mới uống 3/8 ly nước thôi…"*.

Cơ chế: `storage/water.js` (khóa `meow_water`, chỉ service worker ghi, giữ ~1 tháng). `planWater()` là hàm thuần, có unit test, được gọi trong lượt kiểm tra nhắc việc mỗi phút. Số ly chỉ lưu trong máy này, không đồng bộ.

---

## 3. Chức năng đã hoàn thành

**Chú mèo**
- Mascot gốc (SVG, không dùng nhân vật có bản quyền), nền trong suốt, 4 trạng thái Idle / Hover / Happy / Sleeping dùng chung một bản vẽ nhân vật.
- Mặc định ở góc dưới bên phải, tự né thanh cuộn, luôn nằm trên nội dung trang (z-index tối đa) và không làm thay đổi bố cục website.
- Kéo thả bằng Pointer Events (chuột, bút, cảm ứng). Vị trí lưu theo tỉ lệ màn hình nên vẫn hợp lý khi cửa sổ đổi kích thước.
- Click/kéo được phân biệt bằng ngưỡng di chuyển, có khoá chống bấm đúp 300ms, và chỉ dùng một luồng sự kiện. Vì vậy không có tình trạng "mở rồi tự đóng".
- Bong bóng thoại ngẫu nhiên, không lặp lại câu vừa nói, có thời gian chờ 7 giây. Ngoài câu mặc định còn có câu theo ngữ cảnh, ví dụ "Có 2 việc quá hạn…" hoặc "… sắp đến hạn đó!".
- Hỗ trợ bàn phím (`Tab` tới mèo rồi `Enter`/`Space`) và `prefers-reduced-motion`.

**Bảng Todo**
- Tiêu đề, thứ/ngày/tháng/năm tiếng Việt lấy từ đồng hồ hệ thống (tự đổi khi qua nửa đêm).
- Tổng quan hôm nay: tổng, đã xong, chưa xong, quá hạn, % hoàn thành và thanh tiến độ. Số liệu cập nhật ngay sau mỗi thao tác.
- 5 chế độ xem: **Hôm nay**, **Sắp tới** (nhóm theo ngày), **Quá hạn**, **Đã xong** (nhóm theo ngày hoàn thành), **Tất cả** (nhóm Quá hạn / Hôm nay / Sắp tới / Không deadline / Đã hoàn thành).
- Mỗi công việc hiển thị: checkbox, tiêu đề, deadline (đỏ khi quá hạn, cam khi còn dưới 24 giờ), chip ưu tiên có màu riêng, trạng thái, thời gian hoàn thành, đoạn xem trước ghi chú (2 dòng), và các nút Xem chi tiết / Sửa / Xóa.
- **Thêm / Sửa**: kiểm tra dữ liệu (bắt buộc tiêu đề; ngày/giờ hợp lệ; giờ phải đi kèm ngày), có nút chọn nhanh Hôm nay / Ngày mai / Tuần sau / Không deadline, ưu tiên 3 mức, ghi chú nhiều dòng tối đa 20.000 ký tự. Chống lưu hai lần, hỏi lại trước khi bỏ thay đổi chưa lưu. Khi sửa, ngày tạo và ID được giữ nguyên, ngày cập nhật được ghi mới.
- **Xem chi tiết**: toàn bộ thông tin, ghi chú dài có thanh cuộn riêng, lịch sử thay đổi của công việc, và các nút Sửa / Hoàn thành / Xóa ngay trên màn hình.
- **Xóa**: hộp thoại xác nhận nằm trong bảng, nút *Hủy* được focus sẵn để tránh xóa nhầm.
- **Hoàn thành**: ghi thời điểm thực tế, ví dụ "Đã hoàn thành lúc 14:35 ngày 30/11/2026". Khi bỏ đánh dấu, thời gian hoàn thành bị xóa.
- **Qua ngày mới**: không bao giờ tự xóa và không tự đánh dấu hoàn thành. Việc chưa xong chuyển sang *Quá hạn* và vẫn hiện ở *Hôm nay* và *Tất cả*.

**Lưu trữ & ổn định**
- `chrome.storage.local` là nơi lưu chính (không dùng `localStorage`), có `schemaVersion` và hàm migrate.
- Tự động lưu, đồng bộ tức thời giữa các tab (`storage.onChanged`), giữ nguyên dữ liệu khi đóng hoặc khởi động lại trình duyệt.
- Lưu vị trí mèo, trạng thái đóng/mở bảng, chế độ xem đang chọn, và các thiết lập (hiện mèo, thời gian ngủ).
- Bảng tự định vị gần mèo nhưng luôn nằm trọn trong màn hình (trên, dưới, hoặc cạnh mèo).
- Shadow DOM (closed) cô lập CSS hai chiều. Toàn bộ kích thước dùng `px` nên không phụ thuộc `font-size` của trang. Không dùng style inline, nên vẫn hoạt động trên trang có CSP nghiêm ngặt.
- Phím gõ trong MeowTask không kích hoạt phím tắt của website (YouTube, GitHub…).
- Tự gắn lại khi website xóa phần tử; tự dọn giao diện cũ khi extension được tải lại.

---

## 4. Kiến trúc (Giai đoạn 1 – phân tích & thiết kế)

```
┌──────────────────────── Trang web bất kỳ (http/https/file) ────────────────────────┐
│  <meowtask-root>  ──closed Shadow DOM──┐                                            │
│                                        │  Cat (cat.js)        Dashboard (dashboard.js)│
│     content.js (khởi động, điều phối)  │   ├ kéo thả / hover   ├ tổng quan, tab, list │
│                                        │   └ trạng thái mèo    ├ task-form.js         │
│                                        │                       └ task-details.js      │
│              MeowTask.store (storage.js – phía client)                              │
└───────────────┬───────────────────────────────────────────────▲────────────────────┘
                │ chrome.runtime.sendMessage                     │ chrome.storage.onChanged
                │ (task:create / update / setCompleted / delete) │ (đồng bộ mọi tab + popup)
                ▼                                                │
     background/service-worker.js ── MeowTask.repo ──► chrome.storage.local ──┘
     (điểm ghi DUY NHẤT cho công việc, hàng đợi tuần tự, migrate schema)

     popup/ ── đọc storage, đổi thiết lập, gửi "meow:open-panel" tới tab hiện tại
```

**Vì sao cần service worker?** Nhiều tab cùng mở MeowTask. Nếu mỗi tab tự đọc, sửa rồi ghi danh sách công việc, hai thao tác gần nhau có thể ghi đè lên nhau. Service worker là nơi ghi duy nhất và xếp hàng mọi lệnh ghi. Test "25 lệnh tạo đồng thời → đủ 25 việc" kiểm chứng điều này. Các khóa ít quan trọng (vị trí mèo, view, thiết lập) do content script/popup ghi trực tiếp.

**Luồng chính**
1. Trang tải xong → `content.js` tạo Shadow DOM, nạp CSS (`web_accessible_resources`) và đọc storage.
2. Click mèo → `setPanel()` mở hoặc đóng bảng và lưu `panelOpen`.
3. Người dùng lưu công việc → message tới service worker → `repo` kiểm tra dữ liệu và ghi storage → `onChanged` → mọi tab và popup render lại.
4. Mỗi lần ghi UI đều kèm mã tab (`by`), nên tab gửi bỏ qua thay đổi do chính nó tạo ra. Nhờ vậy bấm nhanh liên tiếp không gây nhấp nháy.

### Cấu trúc dữ liệu (`chrome.storage.local`, schema v3)

| Khóa | Nội dung |
|---|---|
| `meow_meta` | `{ schemaVersion, installedAt, migratedAt }` |
| `meow_tasks` | `Task[]` |
| `meow_settings` | `{ catVisible, sleepAfterMinutes, notifyEnabled, digestEnabled, digestTime, previewEnabled, previewTime }` |
| `meow_backups` | `[{ id, at, reason: 'daily' \| 'before-import' \| 'before-restore', count, tasks }]` – bản sao tự động (service worker ghi) |
| `meow_tombs` | `{ [taskId]: deletedAt }` – dấu xóa cho đồng bộ (ghi tự động trong `repo`) |
| `meow_device`, `meow_sync_status` | mã + tên máy này, trạng thái đồng bộ gần nhất |
| *(storage.sync)* `mt_meta`, `mt_c0…N`, `mt_devices` | dữ liệu đồng bộ đã nén & chia mảnh, danh sách máy |
| `meow_notify` | `{ fired: {id: deadlineMs}, snooze: {id: untilMs}, digestDay, previewDay }` (chỉ service worker ghi) |
| `meow_ui` | `{ catPos: {fx, fy} \| null, panelOpen, view, by }` |

```js
Task = {
  id: string,                       // crypto.randomUUID()
  title: string,                    // bắt buộc, ≤ 200 ký tự
  createdAt: number,                // epoch ms – không đổi khi sửa
  updatedAt: number,                // epoch ms – lần chỉnh sửa gần nhất
  deadlineDate: 'YYYY-MM-DD'|null,  // ngày deadline (giờ địa phương)
  deadlineTime: 'HH:mm'|null,       // không có giờ ⇒ hạn là cuối ngày
  priority: 'high'|'medium'|'low',
  kind: 'task'|'event',           // v2: công việc / lịch hẹn
  location: string,                 // v2: địa điểm / khách (chỉ với lịch hẹn)
  remindBefore: number|null,        // v2: phút nhắc trước (0,5,15,30,60,120,1440); null = không nhắc
  repeat: 'none'|'daily'|'weekdays'|'weekly'|'monthly'|'yearly', // v3
  repeatAnchor: 'YYYY-MM-DD'|null,  // v3: ngày gốc để tính lần lặp
  seriesId?: string,                // v3: bản "đã xong" của một lần lặp trỏ về mục gốc
  status: 'pending'|'completed',
  completedAt: number|null,         // thời điểm thực tế hoàn thành
  notes: string,                    // ghi chú / yêu cầu bổ sung, ≤ 20.000 ký tự
  history: [{ action: 'created'|'edited'|'completed'|'reopened', at, detail? }]  // ≤ 50 mục
}
```

Khi schema đổi: tăng `SCHEMA_VERSION` trong `storage/schema.js` và thêm bước `vN → vN+1` trong `migrate()`. Hàm migrate chỉ chuẩn hóa dữ liệu, **không bao giờ xóa công việc**.

**Quy tắc phân loại** (`schema.inView`):
- *Hôm nay*: deadline hôm nay, việc quá hạn chưa xong, việc không deadline chưa xong, và mọi việc hoàn thành trong hôm nay.
- *Sắp tới*: deadline sau hôm nay.
- *Quá hạn*: chưa xong và đã qua deadline.
- *Đã xong*: trạng thái hoàn thành.
- *Tất cả*: mọi việc.

Tổng quan tính trên tập *Hôm nay*: `% = đã xong / tổng × 100`. Việc đã xóa không được tính.

---

## 5. Cấu trúc thư mục

```
meowtask/
├── manifest.json                  # Manifest V3 – quyền: storage, unlimitedStorage, activeTab, alarms, notifications
├── background/service-worker.js   # migrate schema + điểm ghi duy nhất cho công việc
├── storage/
│   ├── schema.js                  # schema, kiểm tra dữ liệu, nghiệp vụ thuần, phân loại, định dạng tiếng Việt
│   ├── storage.js                 # repo (service worker) + store (content/popup), message passing
│   ├── sync.js                    # đồng bộ giữa các máy: gộp, nén, chia mảnh, dấu xóa
│   ├── finance.js                 # thu chi: số tiền, danh mục, tổng kết tháng, gộp/đồng bộ, repo
│   ├── quickparse.js              # hiểu câu Thêm nhanh tiếng Việt (có/không dấu)
│   ├── water.js                   # nhắc uống nước: đếm ly, planWater() (thuần), lệnh +/− ly
│   ├── info.js                    # thông tin hay dùng (SĐT, email công ty…): kiểm tra, tìm, repo
│   ├── backup.js                  # xuất/nhập .json, .csv, gộp, bản sao tự động, khôi phục
│   └── reminders.js               # logic nhắc việc thuần: nhắc trước giờ, snooze, tóm tắt sáng, báo trước tối, badge
├── content/
│   ├── quick-add.js               # thanh Thêm nhanh (Alt+M)
│   ├── content.js                 # khởi động: Shadow DOM, đồng bộ, điều phối mèo ↔ bảng
│   ├── base.css                   # reset & biến trong Shadow DOM
│   ├── cat/
│   │   ├── cat-svg.js             # linh vật SVG: mèo, chó, rái cá, thỏ, gấu trúc, cáo (chung một bộ khung)
│   │   ├── cat.js                 # vị trí, kéo thả, hover, click, ngủ, bong bóng thoại
│   │   └── cat.css                # animation các trạng thái
│   └── dashboard/
│       ├── dashboard.js           # bảng Todo, định vị, danh sách, tab, sheet
│       ├── dashboard.css          # giao diện Japanese Minimalist + Cute Stationery
│       ├── task-form.js           # biểu mẫu thêm / sửa
│       ├── task-details.js        # màn hình chi tiết + lịch sử
│       ├── finance-view.js        # chế độ Thu chi: thẻ tháng, danh sách, theo danh mục, form thêm/sửa
│       ├── info-view.js           # chế độ Thông tin: danh sách bấm-để-chép, tìm kiếm, form thêm/sửa
│       └── components/ui.js       # icon, escape HTML, toast, hộp xác nhận
├── options/                       # trang Sao lưu & khôi phục (options_ui, mở trong tab)
├── popup/                         # popup.html / popup.js / popup.css
├── assets/
│   ├── cat/                       # mascot SVG: idle, hover, happy, sleeping, head
│   └── icons/                     # icon-16/32/48/128.png
├── tools/
│   ├── build-assets.js            # xuất SVG tĩnh từ cat-svg.js
│   └── make-icons.py              # render icon PNG (Edge/Chrome headless + Pillow)
└── tests/
    ├── logic.test.js              # unit test nghiệp vụ & lưu trữ (node:test)
    └── e2e/run-e2e.js             # E2E trên trình duyệt thật qua DevTools Protocol
```

---

## 6. Kiểm thử

```bash
npm test               # 49 unit test (lịch hẹn, nhắc việc, snooze, tóm tắt, badge, lặp lại, sao lưu/khôi phục, thêm nhanh, đồng bộ 2 máy, migrate v1→v2→v3, thu chi)
                       # gồm 14 test gốc: kiểm tra dữ liệu, CRUD, thời gian hoàn thành, phân loại ngày, migrate, ghi đồng thời
npm run test:e2e       # 148 kiểm tra E2E (thêm lịch hẹn, alarm, thông báo, badge, lặp lại, tải/nhập file sao lưu, quay lại bản sao, thêm nhanh, đồng bộ, thu chi, chọn con vật) trên Microsoft Edge (extension + chrome.storage.local thật)
npm run test:e2e:chrome  # cùng bộ E2E trên Google Chrome (nạp qua CDP Extensions.loadUnpacked)
```

Không cần cài gói npm nào (Node ≥ 22). Bộ E2E chạy trên một trang thử nghiệm được thiết kế để "phá" giao diện: CSS `* { font-size: 30px !important }`, `meowtask-root { display: none !important }`, CSP chặn style inline, và phím tắt `keydown` trên `document`. Ảnh chụp từng bước được lưu ở `tests/e2e/screenshots/`.

**Kết quả (30/11/2026, Windows 11):**

| Môi trường | Kết quả |
|---|---|
| Unit test (Node 22) | 14/14 đạt |
| Microsoft Edge 158 (headless) | 67/67 đạt, chạy lặp nhiều lần ổn định |
| Google Chrome 158 (headless) | 67/67 đạt |
| Lỗi Console | Không có |

Bộ E2E bao phủ: hiển thị mèo và cô lập CSS; hover, bong bóng thoại; mở/đóng bằng click và không tự đóng; nút ✕; `Esc`; validate tiêu đề; tạo việc có/không deadline, quá hạn, sắp tới; ghi chú dài nhiều dòng; hoàn thành/bỏ hoàn thành và thời gian; % tiến độ; sửa (giữ ngày tạo, không tạo bản sao); chi tiết có cuộn riêng; xóa có xác nhận (Hủy/Xóa); 5 chế độ xem; kéo thả và lưu vị trí; tải lại trang giữ vị trí, trạng thái và dữ liệu; đồng bộ hai tab; màn hình nhỏ 420×520; popup (thống kê, ẩn/hiện mèo, đặt lại vị trí); trạng thái ngủ và thức; không giành focus khi tải trang; tự gắn lại khi bị xóa; không có lỗi Console.

---

## 7. Giới hạn hiện tại

- Trình duyệt **không cho phép** extension chạy trên trang hệ thống (`chrome://`, `edge://`, trang New Tab, Chrome Web Store / Edge Add-ons, trình xem PDF tích hợp). Trên các trang này mèo không xuất hiện; popup sẽ giải thích và hướng dẫn.
- Các tab mở **trước khi cài** cần tải lại (F5) thì mèo mới xuất hiện.
- Mèo chỉ chạy ở khung chính (không chạy trong iframe).
- Trạng thái đóng/mở bảng được đồng bộ giữa các tab theo chủ ý ("duy trì trạng thái khi chuyển tab").
- Website lắng nghe phím ở pha *capture* trên `window` vẫn có thể nhận phím gõ trong MeowTask. Đa số website dùng pha *bubble* và đã được chặn.
- Xóa là vĩnh viễn (có hộp xác nhận nhưng chưa có thùng rác / hoàn tác). Lịch sử mỗi công việc giữ tối đa 50 mục.
- Chưa có thông báo nhắc việc (notification) theo deadline, vì không nằm trong yêu cầu.
- Deadline lưu theo giờ địa phương (ngày + giờ đồng hồ). Nếu đổi múi giờ, deadline vẫn giữ nguyên giờ đồng hồ.
- `chrome.storage.local` có hạn mức khoảng 10 MB, đủ cho hàng nghìn công việc kèm ghi chú dài.
- E2E chạy ở chế độ headless. Kéo thả bằng màn hình cảm ứng thật và giao diện popup khi mở từ thanh công cụ chưa được kiểm thử tự động (popup đã được test như một trang của extension).

---

## 8. Tạo lại tài nguyên

```bash
npm run assets   # = node tools/build-assets.js && python tools/make-icons.py
```

Mascot chỉ có một nguồn duy nhất: `content/cat/cat-svg.js`. Muốn chỉnh mèo, sửa file này rồi chạy lại lệnh trên.
