# Loạn 12 sứ quân

Game chiến lược theo lượt trên bản đồ tỉnh, cùng kiểu Age of History 3, chiến dịch đầu là loạn 12 sứ quân (966–968). Đây là bản thử chạy trên trình duyệt để chốt luật chơi. Bản thật dự kiến làm bằng Godot 4, 2D.

Người dùng nói tiếng Việt: trả lời và viết chữ trong game bằng tiếng Việt, có dấu.

## Đọc trước khi sửa

`docs/HUONG_DI.md` là nguồn chính của luật chơi. Đổi luật thì sửa cả file đó, code và `tests/rules.test.mjs`.

## Lệnh

- Chạy: mở `index.html` bằng trình duyệt, không cần server
- Kiểm tra luật: `npm install` và `npx playwright install chromium` (một lần), rồi `npm test`
- Gộp thành một file: `npm run build` → `dist/index.html`
- Dựng lại bản đồ: xem `tools/map/README.md`. Không sửa tay `data/map.js`

## Cấu trúc

JavaScript thuần, không framework. Các file trong `src/js/` là script thường, nạp theo thứ tự số và **dùng chung phạm vi toàn cục**: đừng khai báo trùng tên, đừng đổi thứ tự nạp.

| File | Nội dung |
|---|---|
| `01-units.js` | `ROWS`: 6 binh chủng × 6 thời kỳ, hình SVG |
| `03-symbols.js` | `arrow`, `march`, `SY.*`, `FORT`, `BLD` (công trình) |
| `05-map-data.js` | `LORD` (phe), `PR` (tỉnh), `STEP` (diễn biến lịch sử) |
| `06-rules.js` | Toàn bộ luật: `path`, `plan`, `seen`, `joint`, `strain`, `wallHP`, `defPow`, `atkPow`, AI (`think`, `friends`, `wings`), `clash`, `resolve` (hết lượt) |
| `07-draw-map.js` | Vẽ bản đồ: `wall`/`border`, `order`, `card`, `mapV` |
| `08-orders.js` | Ra lệnh: `give`, `fly`, `join`, `doA`; giao diện: `ui`, `detail` |
| `09-battle.js` | Màn Trận địa, vẽ tự động từ lệnh tiến công |

Trạng thái ván nằm trong `g`: `own[i]` chủ tỉnh, `built[i]` công trình, `corps[]` quân đoàn, `war`, `ally`, `hp` máu tường. Quân đoàn: `{id,o,no,at,u:[{r,d,n}],ord,air,base}` với `r` là binh chủng, `d` là số bậc kém thời kỳ hiện tại, `n` là số quân.

## Quyết định đã chốt với người dùng

- Người chơi **không tự vẽ**. Chỉ chọn quân đoàn và lệnh, máy vẽ mũi tên, tuyến thủ.
- **Không 2.5D, không 3D.** Chỉ ký hiệu phẳng kiểu bản đồ chiến dịch.
- Phòng thủ và hào vẽ **ngay trên cả đường biên của tỉnh**, không vẽ riêng ở một góc.
- Màu ký hiệu: ta xanh dương, đồng minh xanh lá, địch đỏ, nước khác đen. Màu nền tỉnh theo sứ quân, không theo quan hệ.
- **Không có chông.** Công sự chỉ có tường thành và hào.
- Hiệp đồng tính theo số tỉnh khác nhau cùng đánh, cộng máy bay. Nhiều quân đoàn cùng một tỉnh không được cộng.
- Thắng khi chiếm tỉnh mục tiêu thì không phải nghỉ. Chỉ nghỉ 1 lượt khi thắng trận dọc đường.
- Các con số cân bằng (tầm bay, % hao quân, % hiệp đồng, máu tường) là số tạm do Claude đặt, được phép chỉnh.

Mục "Còn chờ chốt" và "Việc tiếp theo" ở cuối `docs/HUONG_DI.md`: hỏi người dùng, đừng tự quyết.

## Dễ vấp

- Ván lưu trong localStorage, khóa `sq-game5`. Thêm trường mới vào `g` thì gán mặc định lúc nạp (cuối `06-rules.js`) để ván cũ vẫn mở được.
- `newGame` và AI chạy khi `g` chưa có, nên hàm luật nhận tham số `G`. Trong đó dùng `G`, đừng dùng `g`.
- Thời kỳ đổi bằng nút trên cùng, áp dụng cho cả ván. Phi đội và pháo phòng không chỉ hoạt động từ thời Thuốc súng (`era > 3`).
- Địa danh, năm tháng: phần chưa chắc đã ghi trong `docs/HUONG_DI.md`. Đừng ghi số liệu tự đặt thành sử liệu.
- Dữ liệu nền Natural Earth không gộp Hoàng Sa, Trường Sa vào phần Việt Nam. Bản đồ chưa vẽ hai quần đảo này. Cần xem lại trước khi phát hành.
