# YouTube Realtime Clone — Rust WebAssembly + YouTube.js Architecture

[![React](https://img.shields.io/badge/React-19.2.6-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8.0-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Rust WASM32](https://img.shields.io/badge/Rust-WASM32_Engine-000000?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![YouTube.js](https://img.shields.io/badge/YouTube.js-InnerTube_18.3-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://github.com/LuanRT/YouTube.js)
[![Responsive](https://img.shields.io/badge/UI-Desktop_%2B_Mobile_Parity-2ea44f?style=for-the-badge)](#desktop--mobile-responsive-parity)

> **YouTube Web Application** đồng bộ dữ liệu thời gian thực trực tiếp từ `youtube.com` thông qua **YouTube.js InnerTube Engine**, tăng tốc tính toán xếp hạng & tìm kiếm bằng nhân **Rust WebAssembly (`wasm32-unknown-unknown`)**, và tối ưu trải nghiệm chuẩn YouTube trên cả **Máy tính (Desktop 4-column grid)** lẫn **Điện thoại (Mobile App Bottom Nav & Adaptive Player)**.

---

## Kiến trúc hệ thống (System Architecture)

```mermaid
flowchart LR
    subgraph Client["Browser Client (React 19 + Vite Code-Splitting)"]
        UI["Desktop Grid & Mobile Bottom Nav"]
        RecSys["MMoE + Elo Hybrid RecSys"]
        Bridge["rustWasmBridge.js"]
        WASM["yt_fast_engine.wasm (50.8 KB)"]
        UI --> RecSys --> Bridge --> WASM
    end

    subgraph Middleware["Vite Dev / Node Proxy Layer"]
        YTJS["innertubeService.js (youtubei.js v18.3 + youtubei)"]
        Cache["15-min In-Memory Channel & Comment Cache"]
        YTJS <--> Cache
    end

    Upstream["https://www.youtube.com (InnerTube API)"]

    Client <-->|"/api/youtube-watch, /api/youtube-channel, /api/youtube-search, /api/youtube-comments"| Middleware
    Middleware <-->|"Realtime Protobuf / JSON"| Upstream
```

---

## Điểm nổi bật & Nâng cấp cốt lõi

### 1. Đồng bộ Realtime 100% từ `youtube.com` qua `youtubei.js` (`src/server/innertubeService.js`)
- **Trang Xem Video (`/watch`)**: Lấy trực tiếp tiêu đề, mô tả, lượt xem thực, số lượt thích chính xác (`basic.like_count`), thời lượng thực của danh sách video đề xuất, thông tin kênh chủ sở hữu, mô tả/bình luận hỗ trợ **mốc thời gian bấm tua nhanh (`0:45`, `1:12:30`)**, và tự động **lưu & khôi phục tiến độ xem** kèm thanh đỏ trên thẻ video ([VideoCard.jsx](src/components/VideoCard.jsx)).
- **Trang Kênh (`/channel`)**: Bóc tách đầy đủ `AboutChannelView` & `ContentMetadataView` của `youtubei.js` v18 (lấy đúng `@handle`, lượng người đăng ký thực tế, tổng số video, banner, avatar), kèm giới hạn timeout cho từng tab phụ để trang Kênh tải nhanh và ổn định.
- **Tối ưu tốc độ & Cache thông minh**: Cache TTL 5–10 phút cho search/watch, hover prefetch trực tiếp qua `/api/youtube-watch` & `/api/youtube-channel`, và loại bỏ hoàn toàn các fallback domain Invidious bị CORS/502 khi InnerTube cục bộ hoạt động.

### 2. Nhân tăng tốc Rust WebAssembly (`rust-engine/` → `public/wasm/yt_fast_engine.wasm`)
Biên dịch bằng `rustc 1.96.0` / `cargo 1.96.0` với profile release tối ưu tối đa (`opt-level = 3`, `lto = true`, `panic = "abort"`, `strip = true`, kích thước chỉ **50,820 bytes**):
- `compute_mmoe_score` & `batch_compute_mmoe_scores`: Chấm điểm đa nhiệm MMoE + Elo + Time Decay trực tiếp trên thanh ghi dấu phẩy động (FPU) trong bộ nhớ tuyến tính WASM (không tạo rác GC).
- `dedupe_hashes_u32`: Bảng băm open-addressed độ phức tạp $O(1)$ giúp khử trùng lặp danh sách video theo mã FNV-1a trong bộ nhớ tuyến tính.
- `score_search_utf8` & `hash_fnv1a_utf8`: Chuẩn hóa dấu tiếng Việt UTF-8 (`áàả... -> a`, `đ -> d`) và chấm điểm khớp truy vấn tìm kiếm tức thì.
- `extract_topic_scores_utf8` & `cosine_sim_slice`: Trích xuất vector 8 chủ đề và tính độ tương đồng Cosine cho thuật toán đề xuất [youtubeRecommendation.js](src/utils/youtubeRecommendation.js).

### 3. Desktop + Mobile Responsive Parity
- **Desktop (`>= 1300px`)**: Lưới 4 cột cân đối tuyệt đối (tự động căn bội số 4 cho cả phần trên và dưới Shorts, 0 thẻ lẻ hàng), Miniplayer nổi góc dưới phải có kéo thả, bộ phím tắt chuẩn YouTube (`Space`/`k`, `j`/`l`, `,`/`.` tua từng khung hình khi tạm dừng, `f`, `t`, `i`, `m`, `0-9`, `?`, mũi tên).
- **Mobile (`<= 768px` & `<= 640px`)**:
  - Thanh **Mobile Bottom Navigation** cố định đáy màn hình ([MobileBottomNav.jsx](src/components/MobileBottomNav.jsx)) với 5 tab chuẩn YouTube (`Trang chủ`, `Shorts`, `Kênh đăng ký`, `Đã xem`, `Đã thích`), hỗ trợ `env(safe-area-inset-bottom)`.
  - Header di động thu gọn thanh tìm kiếm thành nút kính lúp mở rộng toàn chiều rộng kèm nút Quay lại ([Header.jsx](src/components/Header.jsx)).
  - Trang `/watch` tối ưu tràn viền 16:9, hàng nút hành động cuộn ngang mượt mà; Miniplayer tự neo gọn phía trên Bottom Nav; Trang `/channel` cuộn ngang thanh tab mượt mà và không tràn chiều ngang (`scrollWidth <= clientWidth`).

---

## Hiệu năng đo kiểm thực tế (Verified Benchmarks & Bundle Metrics)

### Rust WASM Engine (`node scripts/test_rust_wasm.mjs`)
| Tác vụ kiểm thử | Khối lượng | Thời gian thực thi | Trạng thái |
| :--- | :--- | :---: | :---: |
| `batch_compute_mmoe_scores` | 1,000 video (batch) | **1.32 ms** | PASS |
| `compute_mmoe_score` | 20,000 lần gọi | **8.15 ms** | PASS |
| `score_search_utf8` (tiếng Việt) | 5,000 lần chấm điểm | **29.07 ms** | PASS |
| `dedupe_hashes_u32` + `cosine_sim_slice` + `extract_topic_scores_utf8` | Unit assertions | **0 lỗi** | PASS |

### Vite Production Code-Splitting (`npm run build`)
- Áp dụng `React.lazy` + `Suspense` cho 14 route/modal trong [App.jsx](src/App.jsx) và `manualChunks` (`react-vendor`, `icons-vendor`) trong [vite.config.js](vite.config.js):
  - **Bundle JS khởi đầu (`index-*.js`)**: Giảm từ `637.58 kB` xuống còn **`234.64 kB`** (gzip `68.82 kB`, **giảm ~63%**).
  - **Vendor cache độc lập**: `react-vendor` (`182.16 kB`), `icons-vendor` (`24.20 kB`), các trang `VideoDetail`, `Channel`, `Shorts`, `SearchResults` tải theo nhu cầu.

---

## Cấu trúc thư mục (Project Structure)

```text
Youtube/
├── public/
│   └── wasm/
│       └── yt_fast_engine.wasm      # Binary Rust WebAssembly (50.8 KB)
├── rust-engine/
│   ├── Cargo.toml                   # Cấu hình release LTO + panic=abort
│   └── src/lib.rs                   # MMoE batch, FNV-1a dedupe, UTF-8 Vietnamese search
├── scripts/
│   ├── qa_automated.mjs             # Suite kiểm thử tự động toàn diện (`npm test`)
│   └── test_rust_wasm.mjs           # Bộ kiểm thử & benchmark Rust WASM
├── src/
│   ├── App.jsx                      # Route code-splitting, Miniplayer, ErrorBoundary
│   ├── components/
│   │   ├── Header.jsx               # Desktop + expandable mobile search bar
│   │   ├── MobileBottomNav.jsx      # Thanh điều hướng đáy cho điện thoại (<= 768px)
│   │   ├── Sidebar.jsx              # Sidebar Desktop mở rộng / thu gọn
│   │   ├── VideoCard.jsx            # Thẻ video kèm preview phát trước & badge Live
│   │   └── CategoryBar.jsx          # Thanh lọc chủ đề ngang
│   ├── context/
│   │   └── YoutubeContext.jsx       # State trung tâm, Realtime InnerTube client, Auth, Playlists
│   ├── pages/
│   │   ├── Home.jsx                 # Trang chủ 4 cột (0 orphan cards) + Shorts shelf
│   │   ├── VideoDetail.jsx          # Trình phát custom, bình luận, rạp chiếu phim, PiP
│   │   ├── Channel.jsx              # Trang kênh đồng bộ đủ tab như youtube.com
│   │   ├── Shorts.jsx               # Trình xem Shorts dọc 9:16 + Comment drawer
│   │   ├── SearchResults.jsx        # Tìm kiếm kênh & video chuẩn xác tiếng Việt
│   │   ├── LikedVideos.jsx          # Danh sách video đã thích đồng bộ tài khoản
│   │   └── ...                      # History, WatchLater, Playlists, Downloads, Subscriptions
│   ├── server/
│   │   └── innertubeService.js      # Cầu nối Node.js <-> youtubei.js v18.3 realtime
│   └── utils/
│       ├── rustWasmBridge.js        # Bridge bộ nhớ tuyến tính WASM + fallback JS
│       └── youtubeRecommendation.js # Thuật toán gợi ý đa nhiệm + Elo
├── index.html                       # Cấu hình viewport-fit=cover & dark mobile chrome
└── vite.config.js                   # Proxy API InnerTube & tối ưu Rollup manualChunks
```

---

## Hướng dẫn cài đặt & Vận hành (Quick Start)

### Yêu cầu môi trường
- **Node.js** `>= 20` (đã kiểm thử trên `v26.8.1`) & **npm**
- **Rust toolchain** (chỉ cần nếu muốn biên dịch lại nhân WASM): `rustc` + `rustup target add wasm32-unknown-unknown`

### 1. Cài đặt phụ thuộc & Khởi chạy phát triển
```bash
npm install
npm run dev
```
Truy cập ứng dụng tại `http://localhost:5173/`.

### 2. Biên dịch lại nhân Rust WASM & Chạy kiểm thử hiệu năng
```bash
cd rust-engine
cargo build --target wasm32-unknown-unknown --release
cd ..
cp rust-engine/target/wasm32-unknown-unknown/release/yt_fast_engine.wasm public/wasm/yt_fast_engine.wasm
node scripts/test_rust_wasm.mjs
```

### 3. Kiểm thử tự động toàn diện, Lint & Build Production
```bash
npm test
npm run lint
npm run build
```
