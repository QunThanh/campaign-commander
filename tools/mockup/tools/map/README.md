# Dữ liệu bản đồ

`build_map.py` sinh ra `data/map.js`. Chỉ cần chạy khi thêm, dời hoặc đổi tên tỉnh.

```
pip install -r tools/map/requirements.txt
python tools/map/build_map.py
```

| File | Là gì |
|---|---|
| `seeds.txt` | 52 tỉnh: `tên\|kinh độ\|vĩ độ\|vùng ép\|chủ theo sử\|căn cứ theo lược đồ\|căn cứ theo sử\|nay thuộc`. Dấu `.` là để máy tự tính |
| `mtn.txt` | Các tỉnh vẽ núi |
| `regions.npz` | Vùng sứ quân tách từ ảnh "Lược đồ loạn Hậu Ngô" |
| `M.npy` | Phép căn ảnh đó vào kinh vĩ độ thật |
| `reference/` | Mã đã dùng để tạo hai file trên. Cần ảnh gốc mới chạy lại được |

Hệ tọa độ game: `x = (kinh độ − 102) × cos(20,7°) × 200`, `y = (23,6 − vĩ độ) × 200`. Một đơn vị khoảng 0,5545 km.

Đổi số thứ tự tỉnh trong `seeds.txt` sẽ làm hỏng ván đã lưu. Khi đó đổi khóa `game5` trong `src/js/06-rules.js`.
