# Campaign Commander

Game chiến lược bản đồ theo lượt, chạy trên macOS và Windows. Chiến dịch đầu tiên: "Loạn 12 sứ quân".

Chơi được trọn một ván: chọn phe và độ khó, ra lệnh, tuyên chiến, đánh trận, liên minh, ký hòa bình, lưu và chơi tiếp. Chưa có tiền và lương. Luật chơi và lộ trình nằm trong `docs/HUONG_DI.md`; thư mục `docs/` chỉ có trên máy phát triển, không đưa lên git.

## Cách chơi

1. Chọn chiến dịch, bấm **Ván mới**, chọn sứ quân và độ khó.
2. Bấm thẻ quân đoàn của mình (màu xanh dương), chọn lệnh, rồi bấm một tỉnh được tô màu. Bấm Esc để thôi.
3. Bấm một tỉnh để xây công trình, lập quân đoàn, hoặc xem nước đang giữ nó. Tuyên chiến, liên minh và hòa bình nằm ở bảng của nước đó.
4. Bấm **Hết lượt**. Mọi nước đi cùng lúc, kết quả nằm trong nhật ký.
5. Tiến độ chiến tranh đạt 80% thì đòi được đất. Đất đang chiếm mà không đòi thì phải trả lại.

Ván tự lưu sau mỗi lệnh và mỗi lượt, mỗi chiến dịch một ván. File nằm trong thư mục `saves` ở chỗ chứa dữ liệu của app: `~/Library/Application Support/campaign-commander/` trên macOS, `%APPDATA%\campaign-commander\` trên Windows.

## Chạy

Cần Node.js 22.18 trở lên.

```bash
npm install
npm run dev
```

| Lệnh | Việc |
|---|---|
| `npm run check:packs` | Kiểm tra mọi gói, báo đúng file và mục sai |
| `npm test` | Kiểm tra phần lõi và dữ liệu |
| `npm run test:e2e` | Mở app thật và kiểm tra |
| `npm run selfplay` | Cho máy tự chơi nhiều ván, in số đo cân bằng |
| `npm run bench` | Đo độ mượt với 10.082 tỉnh giả |
| `npm run build && npm run dist:mac` | Tạo file `.dmg` trong `release/` |
| `npm run build && npm run dist:win` | Tạo bộ cài `.exe` trong `release/` (làm được từ máy Mac) |

App chưa có chữ ký, nên khi mở trên máy khác macOS và Windows sẽ hiện cảnh báo.

## Sửa và thêm nội dung

Mọi nội dung nằm trong `packs/`, tách khỏi code. Mỗi gói là một thư mục có `pack.json`. Sửa xong chạy `npm run check:packs`, rồi mở lại app.

| Thư mục | Chứa |
|---|---|
| `maps/` | Địa lý: tỉnh, đường biên, sông, núi |
| `campaigns/` | Phe, chủ tỉnh, công trình ban đầu, và mã của bốn gói được dùng |
| `rules/` | Số cân bằng (`balance.json`) và công thức (`*.ts`) |
| `units/` | Binh chủng, thời kỳ, công trình |
| `symbols/` | Màu và hình SVG |

**Thay một hình:** ghi đè file SVG cùng tên, ví dụ `packs/symbols/ban-do-tac-chien/buildings/thanh.svg`. Chữ `#CLOTH` trong file sẽ được thay bằng màu của phe. Hình lính nằm trong khung màu của phe, nên ở đó `#CLOTH` là màu nổi trên khung (trắng hoặc đen), còn `#FIELD` là màu của khung, dùng cho các nét khoét.

**Hình công trình theo thời kỳ:** thêm mã thời kỳ vào tên file, ví dụ `thanh-can-dai.svg`. Thời kỳ nào không có file riêng thì dùng `thanh.svg`.

**Dấu cấp quân** (II, III, X, XX) và số quân của từng dấu nằm ở `sizeMarks` trong `style.json`.

**Thêm bộ ký hiệu:** tạo thư mục mới trong `symbols/`, `pack.json` ghi `"extends": "ban-do-tac-chien"`. Chỉ cần bỏ vào những hình muốn khác, còn lại lấy từ gói gốc. Sau đó đổi dòng `"symbols"` trong `campaign.json`. Gói luật cũng dùng được `extends`.

**Thêm chiến dịch:** chép một thư mục trong `campaigns/`, **đổi `id` trong `pack.json`**, sửa `campaign.json`.

**Thêm bản đồ:** tạo thư mục trong `maps/` gồm `map.json`, `outlines.json` và ảnh mã `*.u16.gz`. Ảnh mã là lưới số uint16 nén gzip, mỗi điểm ghi số `px` của tỉnh, 0 là không có tỉnh. Lớp nền (`base`) dùng 0 cho biển, 1 cho đất, từ 2 trở lên là `code` của vùng trong `regions`. `tools/lib/raster.mjs` có sẵn hàm tạo ảnh mã từ đường biên; xem cách dùng trong `tools/importMockup.mjs`.

**Sửa luật:** số nằm trong `balance.json`, sửa xong mở lại app là có. Công thức trong các file `.ts` được đóng vào app lúc build, nên sửa công thức thì phải build lại.

`npm run import:mockup -- --force` dựng lại `packs/` từ mock-up và **ghi đè mọi chỉnh sửa tay**.

## Nguồn dữ liệu

Bờ biển và sông: Natural Earth. Lãnh thổ: lược đồ hiện đại, xem ghi chú trong `docs/HUONG_DI.md`. Font: Be Vietnam Pro và Saira Condensed, giấy phép OFL trong `src/ui/fonts/`.
