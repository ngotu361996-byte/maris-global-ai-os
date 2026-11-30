# MARIS Worker: ghép nối một máy với MARIS

Worker là chương trình nhỏ chạy trên VPS, máy quản trị hay máy GPU. Nó tự kết nối ra máy chủ MARIS và báo CPU, RAM, ổ đĩa, GPU mỗi 15 giây.

- Worker chỉ gọi ra ngoài. Nó không mở cổng nào trên máy và không chạy lệnh nào do máy chủ gửi.
- Bộ cài không chứa tài khoản quản trị. Mỗi máy có một khóa thiết bị riêng. MARIS chỉ giữ bản băm của khóa.
- GPU NVIDIA được đọc qua `nvidia-smi` (có sẵn khi cài driver NVIDIA). Máy không có GPU NVIDIA vẫn báo CPU, RAM và ổ đĩa.

## Cài trên Windows bằng bộ cài

Có ba bộ cài, cùng một chương trình Worker, kèm sẵn Node.js (không cần cài Node hay mã nguồn MARIS):

| Bộ cài | Dùng cho | Chạy với |
| --- | --- | --- |
| `MARIS-Worker-Setup-<phiên bản>.exe` | Máy thường: báo tài nguyên, AI cục bộ, xử lý ảnh và video | `run` |
| `MARIS-GPU-Worker-Setup-<phiên bản>.exe` | Máy có GPU NVIDIA (bộ cài cảnh báo khi không thấy `nvidia-smi`) | `run` |
| `MARIS-Code-Runner-Setup-<phiên bản>.exe` | Chỉ máy được cấp quyền phát triển, cần Docker Desktop (bộ cài cảnh báo khi chưa có) | `run --allow-code` |

1. Trên MARIS, **Hạ tầng → Thêm thiết bị**, chọn đúng loại (Code Runner cho bộ cài Code Runner), lấy chuỗi ghép nối.
2. Chạy bộ cài (không cần quyền quản trị; cài vào `%LOCALAPPDATA%\Programs`). Ở bước **Ghép nối với MARIS**, nhập địa chỉ MARIS và chuỗi ghép nối. Để trống để ghép nối sau bằng **Ghép nối lại** trong Start menu.
3. Bỏ chọn **Chạy cùng Windows** nếu không muốn Worker tự chạy khi đăng nhập.

Bộ cài không chứa khóa, token hay mật khẩu nào. Khóa thiết bị chỉ có sau khi ghép nối, nằm trong `C:\Users\<tên>\.maris-worker`. Gỡ cài đặt ở **Cài đặt → Ứng dụng** hoặc Start menu; bộ gỡ hỏi có xóa luôn khóa thiết bị không.

**Cấu hình được cấp:** đặt tệp `maris-worker.ini` cạnh Setup.exe để điền sẵn địa chỉ máy chủ:

```
[MARIS]
server=https://maris.congty.vn
```

**Cài hàng loạt (không hỏi):** `MARIS-Worker-Setup-1.0.0.exe /S /SERVER=https://maris.congty.vn /PAIRING=maris1.… /AUTOSTART=1`. Mã thoát 3 nghĩa là đã cài nhưng ghép nối không được.

Windows có thể hiện cảnh báo SmartScreen vì bộ cài chưa ký số: bấm **Thêm thông tin → Vẫn chạy**. Kiểm tra tệp bằng `Get-FileHash <tệp>` so với `SHA256SUMS-<phiên bản>.txt`.

Người làm phát hành dựng bộ cài trên Linux: `pnpm build && installers/windows/build.sh` (cần `nsis`). Bộ cài đưa lên Release Server như gói Worker hoặc Code Runner.

## Ghép nối (chạy từ mã nguồn)

1. Trên MARIS, vào **Hạ tầng → Thêm thiết bị**, đặt tên, chọn loại, bấm **Tạo và lấy chuỗi ghép nối**. Chuỗi hiện một lần, dùng được một lần, hết hạn sau 30 phút.
2. Trên máy cần ghép nối (đã có Node.js 22 và thư mục mã MARIS đã `pnpm build`), mở terminal ở thư mục MARIS và chạy:

```
pnpm worker pair "maris1.…" --server https://maris.cong-ty.vn
```

3. Chạy Worker:

```
pnpm worker run
```

Trang Hạ tầng hiện máy là **Trực tuyến** trong vòng 15 giây. Bấm Ctrl+C để dừng Worker.

`pnpm worker status` cho biết máy đã ghép nối với đâu. Khóa thiết bị nằm ở `~/.maris-worker/config.json` (Windows: `C:\Users\<tên>\.maris-worker\config.json`). Không gửi tệp này cho ai.

## Nhận việc

`pnpm worker run` vừa báo cáo vừa nhận việc. Muốn máy chỉ báo cáo, chạy `pnpm worker run --monitor-only`, hoặc đặt **Số việc chạy cùng lúc** là 0 trên trang Hạ tầng.

Worker chỉ làm các loại việc có sẵn trong chương trình, không chạy lệnh hay mã do máy chủ gửi:

| Loại việc | Làm gì |
| --- | --- |
| Kiểm tra máy | Báo cáo hệ điều hành, CPU, RAM, ổ đĩa, GPU, Node.js, Ollama và độ trễ tới MARIS |
| AI cục bộ (Ollama) | Chạy model trên Ollama của chính máy đó (`127.0.0.1:11434`). Cần cài Ollama và tải model, ví dụ `ollama pull llama3.2`. Worker tự nhận ra trong vòng 5 phút |
| Việc thử | Đếm giây và báo tiến độ, để thử phân việc, hủy và chuyển máy |
| Xử lý ảnh | Đổi cỡ, gắn logo, chỉnh ảnh cho ảnh trong Kho nội dung gốc (thư viện sharp, có sẵn) |
| Xử lý video | Cắt đoạn, đổi tỉ lệ khung hình, gắn logo, giảm nhiễu, tăng nét, lồng giọng đọc, làm ảnh bìa. Cần FFmpeg: trên Windows chạy `winget install --id Gyan.FFmpeg -e` rồi mở lại cửa sổ (hoặc đặt `FFMPEG_PATH` tới `ffmpeg.exe`) |
| Chạy mã trong sandbox | Chạy Python hoặc Node.js trong container Docker cách ly. Chỉ trên máy Code Runner có `--allow-code` (xem bên dưới) |
| Kiểm thử kho mã nguồn | Chạy cài đặt, build và kiểm thử của một nhánh làm việc trong AI Development Studio, trong Docker. Chỉ trên máy Code Runner có `--allow-code` (xem bên dưới) |

Sau mỗi lần cập nhật MARIS (`git pull`, `pnpm install`, `pnpm build`), hãy dừng Worker bằng Ctrl+C rồi chạy lại `pnpm worker run`. Worker chưa cập nhật vẫn nhận việc video thường, nhưng không nhận việc dùng tính năng mới hơn nó (in phụ đề, che chữ cũ): việc đó chờ và ghi "Worker cần cập nhật" cho tới khi có một Worker đã cập nhật.

Giao việc ở **Hạ tầng → Việc của Worker**. Máy nhận việc khi đang hoạt động, còn chỗ trống, RAM và ổ đĩa chưa đầy. Máy tắt hay mất mạng quá 60 giây thì việc tự chuyển sang máy khác, tối đa 3 lần. Bấm Ctrl+C khi đang chạy việc thì việc cũng được trả về hàng đợi.

## Media AI (sửa ảnh bằng AI)

Việc **Sửa ảnh bằng AI** (`media.ai.image`) chạy kế hoạch chỉnh sửa đã được duyệt trong Kho nội dung: tách nền, phóng to, nền màu,
cỡ theo nền tảng. Mô hình AI chạy trong container Docker `maris/media-ai`, không mạng, chỉ đọc, không quyền đặc biệt, người dùng
không phải root; gói mô hình gắn vào ở chế độ chỉ đọc. Việc chỉ chọn được thao tác có sẵn, không chọn được tệp, mô hình hay lệnh.

Cài một lần trên máy Worker (cần Docker Desktop đang chạy và Internet):

```
maris-worker media-ai setup
maris-worker media-ai status
```

`setup` dựng ảnh Docker từ `media-ai/Dockerfile` đi kèm Worker và tải ba gói mô hình vào `~/.maris-worker/models`:
**image-basic** (khoảng 277 MB, sửa ảnh), **speech** (khoảng 1,6 GB, nhận dạng lời nói để làm phụ đề) và **text** (15 MB, tìm
chữ in sẵn trong video). Chỉ tải một gói: `setup --pack image-basic`, `setup --pack speech` hoặc `setup --pack text`. Mỗi tệp được so với SHA-256 ghi sẵn trong MARIS; sai là xóa, không dùng.
Ảnh Docker mang nhãn `<phiên bản>-<mã của Dockerfile và run.py>`, nên khi Worker cập nhật phần Media AI, `setup` dựng lại ảnh mới
và xóa ảnh cũ.

| Tệp | Mô hình | Giấy phép | Dùng cho |
| --- | --- | --- | --- |
| `birefnet-lite.onnx` | [BiRefNet lite (ONNX)](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) | MIT | Tách nền |
| `swin2sr-x4.onnx` | [Swin2SR real-world x4](https://huggingface.co/caidas/swin2SR-realworld-sr-x4-64-bsrgan-psnr) | Apache 2.0 | Phóng to 4 lần |
| gói `speech` (5 tệp) | [Whisper large-v3-turbo (CTranslate2)](https://huggingface.co/deepdml/faster-whisper-large-v3-turbo-ct2), chạy bằng faster-whisper | MIT | Nhận dạng lời nói |
| gói `text`: `rapidocr.whl` | Bộ tìm chữ PP-OCRv4 của PaddleOCR, lấy từ gói [rapidocr-onnxruntime 1.4.4](https://pypi.org/project/rapidocr-onnxruntime/1.4.4/) trên PyPI (chỉ đọc tệp mô hình, không chạy mã của gói) | Apache 2.0 | Tìm chữ in sẵn trong video |

**Phụ đề:** việc `media.transcribe` tải video hoặc âm thanh, FFmpeg tách tiếng thành WAV 16 kHz một kênh, container nghe và trả
các đoạn có thời điểm (bỏ qua khoảng lặng). Video tối đa 120 phút; trên CPU mất khoảng một nửa đến bằng thời lượng video. Việc
xử lý video in phụ đề lên hình bằng FFmpeg (FFmpeg cần có libass, như các bản FFmpeg phổ biến cho Windows).

Sprint này chạy trên CPU (máy có GPU cũng chạy bằng CPU): tách nền một ảnh mất vài giây đến vài chục giây; phóng to chỉ làm với ảnh
có cạnh dài dưới 1024 px và mất vài phút với ảnh gần 1024 px.

**Bộ nhớ:** tách nền cần khoảng 6,7 GB RAM, nên Docker phải cho container dùng được **8 GB**. `media-ai status` cho biết Docker
đang có bao nhiêu. Docker Desktop trên Windows mặc định chỉ dùng một nửa RAM của máy (máy 16 GB thì chưa đủ). Để tăng, tạo tệp
`.wslconfig` trong thư mục người dùng (`C:\Users\<tên>\.wslconfig`) có nội dung:

```
[wsl2]
memory=12GB
```

rồi chạy `wsl --shutdown` và mở lại Docker Desktop. Máy cần ít nhất 16 GB RAM. Sau khi cài, chạy lại Worker (`run`): dòng "Nhận các loại việc" có `media.ai.image` (gói image-basic), `media.transcribe` (gói speech) và `media.find_text` (gói text). Máy sau proxy có
chứng chỉ riêng: `maris-worker media-ai setup --ca <tệp CA>`.

## Máy chạy mã (Code Runner)

Chỉ dùng cho máy bạn đồng ý cho chạy mã. Cần ba điều:

1. Thiết bị được tạo với loại **Code Runner** trên trang Hạ tầng. Máy loại khác không bao giờ nhận việc chạy mã.
2. Docker Desktop đã cài và đang chạy (“Engine running”).
3. Chạy Worker bằng lệnh:

```
pnpm worker run --allow-code
```

Lần đầu Worker tải hai ảnh `python:3.12-alpine` và `node:22-alpine` (khoảng 100 MB). Dòng “Nhận các loại việc” có `code.run` là sẵn sàng.

Mỗi lần chạy là một container mới, xóa ngay khi xong: không có mạng, không đọc hay ghi được file của máy, tối đa 256 MB RAM, 1 nhân CPU, 64 tiến trình, quá giờ thì bị dừng. Chỉ người có quyền “chạy mã” (`infra.code`, mặc định chủ và quản trị) mới giao được việc này.

### Kiểm thử kho mã nguồn (`dev.test`)

Cùng máy Code Runner đó cũng nhận việc kiểm thử của AI Development Studio (dòng “Nhận các loại việc” có `dev.test`). Worker tải bản chụp nhánh làm việc từ MARIS, giải nén vào một ổ đĩa Docker riêng (không phải thư mục của máy), rồi chạy lệnh cài đặt và các bước trong container: người dùng không đặc quyền, không Linux capability, tối đa 4 GB RAM, 2 CPU. Bước kiểm thử không có Internet; nếu cấu hình có PostgreSQL hoặc Redis, chúng chạy trong mạng nội bộ của lần chạy (tên máy `postgres`, `redis`). Xong thì xóa hết container, mạng và ổ đĩa.

Lần đầu Worker tải ảnh Docker của cấu hình (ví dụ `node:22`, khoảng 400 MB; `postgres:16-alpine`, `redis:7-alpine`). Nên để trống ít nhất 10 GB ổ đĩa cho Docker.

**Build DEMO (bản xem trước):** khi cấu hình kiểm thử của kho bật "Build DEMO", sau khi các bước đạt, Worker chạy ứng dụng đã build trong một container như các bước (không Internet, mạng nội bộ của lần chạy, tên máy `app`, cổng qua biến `PORT`). Một container khác chạy trình duyệt Chromium không giao diện (ảnh `mcr.microsoft.com/playwright:v1.49.1-noble`, khoảng 3,5 GB, tải một lần) với người dùng không đặc quyền, chỉ thấy ứng dụng, chụp từng trang 1280×800 rồi gửi ảnh PNG về MARIS. Trang trả lỗi (HTTP 400 trở lên), không trả lời, hoặc ứng dụng không chạy trong thời gian chờ thì lần chạy là lỗi và bản nâng cấp không phát hành được. Với Build DEMO nên để trống ít nhất 15 GB cho Docker.

## Địa chỉ máy chủ

- Máy chủ trên Internet phải dùng `https://`. Worker từ chối `http://` để khóa không bị lộ trên đường truyền.
- `http://` chỉ được dùng cho chính máy đó (`localhost`) hoặc mạng nội bộ (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`).

## Thu hồi và chuyển máy

- **Thu hồi khóa:** khóa hết hiệu lực ngay. Worker trên máy đó tự dừng ở lần báo kế tiếp. Thiết bị đã thu hồi không ghép nối lại được; tạo thiết bị mới.
- **Tạo chuỗi ghép nối mới:** dùng khi chuyển Worker sang máy khác. Khi Worker dùng chuỗi mới, khóa cũ hết hiệu lực.
- **Tạm dừng:** máy vẫn báo cáo nhưng không nhận việc mới. Việc đang chạy vẫn chạy tiếp.
