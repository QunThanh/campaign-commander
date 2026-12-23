# Loạn 12 sứ quân

Bản thử game chiến lược theo lượt. Mở `index.html` bằng trình duyệt là chơi được.

## Làm tiếp bằng Claude Code trong VS Code

1. Giải nén, mở thư mục này trong VS Code (File → Open Folder).
2. Mở terminal: Terminal → New Terminal.
3. Nếu chưa cài Claude Code:
   - Windows (PowerShell): `irm https://claude.ai/install.ps1 | iex`
   - macOS, Linux, WSL: `curl -fsSL https://claude.ai/install.sh | bash`
4. Gõ `claude`. Nó tự đọc `CLAUDE.md` nên đã biết dự án và các luật đã chốt.

Câu mở đầu gợi ý:

> Đọc CLAUDE.md và docs/HUONG_DI.md, rồi hỏi tôi các mục còn chờ chốt trước khi làm phần tiền và lương.

Nên lưu lại từng bước bằng git: `git init`, `git add .`, `git commit -m "Bản chuyển từ chat"`.

## Các thư mục

- `docs/HUONG_DI.md`: luật chơi và lộ trình
- `src/`: mã nguồn
- `data/map.js`: bản đồ (sinh tự động)
- `tests/`: kiểm tra luật, cần Node.js
- `tools/`: gộp file, dựng bản đồ
