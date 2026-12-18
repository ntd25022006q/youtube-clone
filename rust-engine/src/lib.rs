use std::alloc::{alloc as std_alloc, dealloc as std_dealloc, Layout};
use std::slice;

/// Allocate `len` bytes in WASM linear memory for JS -> Rust data transfer.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    let layout = match Layout::from_size_align(len, 8) {
        Ok(l) => l,
        Err(_) => return std::ptr::null_mut(),
    };
    unsafe { std_alloc(layout) }
}

/// Free memory previously allocated via `alloc`.
#[no_mangle]
pub extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    if let Ok(layout) = Layout::from_size_align(len, 8) {
        unsafe { std_dealloc(ptr, layout) };
    }
}

/// Fast FNV-1a 32-bit hash over UTF-8 bytes.
#[no_mangle]
pub extern "C" fn hash_fnv1a_utf8(ptr: *const u8, len: usize) -> u32 {
    if ptr.is_null() || len == 0 {
        return 0;
    }
    let bytes = unsafe { slice::from_raw_parts(ptr, len) };
    let mut hash: u32 = 0x811c_9dc5;
    for &b in bytes {
        hash ^= b as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

/// Compute cosine similarity between two f64 vectors in linear memory.
#[no_mangle]
pub extern "C" fn cosine_sim_slice(a_ptr: *const f64, b_ptr: *const f64, len: usize) -> f64 {
    if a_ptr.is_null() || b_ptr.is_null() || len == 0 {
        return 0.0;
    }
    let a = unsafe { slice::from_raw_parts(a_ptr, len) };
    let b = unsafe { slice::from_raw_parts(b_ptr, len) };

    let mut dot = 0.0_f64;
    let mut norm_a = 0.0_f64;
    let mut norm_b = 0.0_f64;

    for i in 0..len {
        let va = a[i];
        let vb = b[i];
        dot += va * vb;
        norm_a += va * va;
        norm_b += vb * vb;
    }

    if norm_a <= 0.0 || norm_b <= 0.0 {
        return 0.0;
    }
    dot / (norm_a.sqrt() * norm_b.sqrt())
}

/// Compute multi-task YouTube MMoE + Elo hybrid score in native FPU registers.
#[no_mangle]
pub extern "C" fn compute_mmoe_score(
    cosine_sim: f64,
    views: f64,
    hours_ago: f64,
    recency_decay_lambda: f64,
    channel_elo: f64,
    user_elo: f64,
    is_subscribed: i32,
    diversity_penalty: f64,
) -> f64 {
    // 1. Semantic topic alignment [0..40]
    let topic_score = cosine_sim.clamp(0.0, 1.0) * 40.0;

    // 2. Popularity / social proof via log10(views + 1) [0..20]
    let safe_views = if views > 0.0 { views } else { 0.0 };
    let pop_score = (safe_views + 1.0).log10().min(8.0) * 2.5;

    // 3. Exponential time decay: exp(-lambda * hours) [0..15]
    let safe_hours = if hours_ago > 0.0 { hours_ago } else { 0.0 };
    let freshness = (-recency_decay_lambda * safe_hours).exp() * 15.0;

    // 4. Elo skill/quality expectation: 1 / (1 + 10^((user - channel)/400)) [0..15]
    let elo_diff = (user_elo - channel_elo).clamp(-1200.0, 1200.0);
    let expected_win = 1.0 / (1.0 + 10.0_f64.powf(elo_diff / 400.0));
    let elo_score = expected_win * 15.0;

    // 5. Subscription affinity boost
    let sub_boost = if is_subscribed != 0 { 18.0 } else { 0.0 };

    // Final score minus diversity penalty
    (topic_score + pop_score + freshness + elo_score + sub_boost - diversity_penalty).max(0.0)
}

/// Normalize a single Unicode char (including Vietnamese diacritics) to ASCII lowercase byte.
#[inline(always)]
fn normalize_vi_char(c: char) -> char {
    match c {
        'A'..='Z' => ((c as u8) + 32) as char,
        'a'..='z' | '0'..='9' | ' ' => c,
        'á' | 'à' | 'ả' | 'ã' | 'ạ' | 'ă' | 'ắ' | 'ằ' | 'ẳ' | 'ẵ' | 'ặ' | 'â' | 'ấ' | 'ầ' | 'ẩ' | 'ẫ' | 'ậ'
        | 'Á' | 'À' | 'Ả' | 'Ã' | 'Ạ' | 'Ă' | 'Ắ' | 'Ằ' | 'Ẳ' | 'Ẵ' | 'Ặ' | 'Â' | 'Ấ' | 'Ầ' | 'Ẩ' | 'Ẫ' | 'Ậ' => 'a',
        'đ' | 'Đ' => 'd',
        'é' | 'è' | 'ẻ' | 'ẽ' | 'ẹ' | 'ê' | 'ế' | 'ề' | 'ể' | 'ễ' | 'ệ'
        | 'É' | 'È' | 'Ẻ' | 'Ẽ' | 'Ẹ' | 'Ê' | 'Ế' | 'Ề' | 'Ể' | 'Ễ' | 'Ệ' => 'e',
        'í' | 'ì' | 'ỉ' | 'ĩ' | 'ị' | 'Í' | 'Ì' | 'Ỉ' | 'Ĩ' | 'Ị' => 'i',
        'ó' | 'ò' | 'ỏ' | 'õ' | 'ọ' | 'ô' | 'ố' | 'ồ' | 'ổ' | 'ỗ' | 'ộ' | 'ơ' | 'ớ' | 'ờ' | 'ở' | 'ỡ' | 'ợ'
        | 'Ó' | 'Ò' | 'Ỏ' | 'Õ' | 'Ọ' | 'Ô' | 'Ố' | 'Ồ' | 'Ổ' | 'Ỗ' | 'Ộ' | 'Ơ' | 'Ớ' | 'Ờ' | 'Ở' | 'Ỡ' | 'Ợ' => 'o',
        'ú' | 'ù' | 'ủ' | 'ũ' | 'ụ' | 'ư' | 'ứ' | 'ừ' | 'ử' | 'ữ' | 'ự'
        | 'Ú' | 'Ù' | 'Ủ' | 'Ũ' | 'Ụ' | 'Ư' | 'Ứ' | 'Ừ' | 'Ử' | 'Ữ' | 'Ự' => 'u',
        'ý' | 'ỳ' | 'ỷ' | 'ỹ' | 'ỵ' | 'Ý' | 'Ỳ' | 'Ỷ' | 'Ỹ' | 'Ỵ' => 'y',
        _ => {
            if c.is_ascii_punctuation() {
                ' '
            } else {
                c.to_lowercase().next().unwrap_or(' ')
            }
        }
    }
}

fn normalize_vi_string(bytes: &[u8]) -> String {
    let s = String::from_utf8_lossy(bytes);
    let mut out = String::with_capacity(bytes.len());
    let mut prev_space = true;
    for c in s.chars() {
        let nc = normalize_vi_char(c);
        if nc == ' ' {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(nc);
            prev_space = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Score search relevance between query and (title, channel) with Vietnamese diacritic folding.
#[no_mangle]
pub extern "C" fn score_search_utf8(
    q_ptr: *const u8,
    q_len: usize,
    title_ptr: *const u8,
    title_len: usize,
    chan_ptr: *const u8,
    chan_len: usize,
) -> f64 {
    if q_ptr.is_null() || q_len == 0 {
        return 0.0;
    }
    let q_bytes = unsafe { slice::from_raw_parts(q_ptr, q_len) };
    let q_norm = normalize_vi_string(q_bytes);
    if q_norm.is_empty() {
        return 0.0;
    }

    let title_norm = if !title_ptr.is_null() && title_len > 0 {
        normalize_vi_string(unsafe { slice::from_raw_parts(title_ptr, title_len) })
    } else {
        String::new()
    };

    let chan_norm = if !chan_ptr.is_null() && chan_len > 0 {
        normalize_vi_string(unsafe { slice::from_raw_parts(chan_ptr, chan_len) })
    } else {
        String::new()
    };

    let mut score = 0.0_f64;

    // Exact channel match or substring match
    if !chan_norm.is_empty() {
        if chan_norm == q_norm {
            score += 120.0;
        } else if chan_norm.contains(&q_norm) {
            score += 75.0;
        }
    }

    // Exact / prefix / substring title match
    if !title_norm.is_empty() {
        if title_norm == q_norm {
            score += 110.0;
        } else if title_norm.starts_with(&q_norm) {
            score += 80.0;
        } else if title_norm.contains(&q_norm) {
            score += 55.0;
        }
    }

    // Token coverage scoring
    let tokens: Vec<&str> = q_norm.split(' ').filter(|t| !t.is_empty()).collect();
    if !tokens.is_empty() {
        let mut matched_title = 0usize;
        let mut matched_chan = 0usize;
        for tok in &tokens {
            if title_norm.contains(tok) {
                matched_title += 1;
            }
            if chan_norm.contains(tok) {
                matched_chan += 1;
            }
        }
        let total = tokens.len() as f64;
        score += (matched_title as f64 / total) * 40.0;
        score += (matched_chan as f64 / total) * 30.0;
    }

    score
}

/// Extract 8-dimensional normalized topic vector [music, news, gaming, tech, lifestyle, comedy, sports, entertainment]
/// Writes 8 f64 values into `out_ptr`.
#[no_mangle]
pub extern "C" fn extract_topic_scores_utf8(
    text_ptr: *const u8,
    text_len: usize,
    out_ptr: *mut f64,
) {
    if out_ptr.is_null() {
        return;
    }
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, 8) };
    for v in out.iter_mut() {
        *v = 0.0;
    }
    if text_ptr.is_null() || text_len == 0 {
        return;
    }

    let text = String::from_utf8_lossy(unsafe { slice::from_raw_parts(text_ptr, text_len) }).to_lowercase();

    const TOPICS: [&[&str]; 8] = [
        // 0: music
        &["nhạc", "mv", "song", "lofi", "chill", "remix", "ballad", "vpop", "rap", "acoustic", "cover", "album", "audio", "official music video", "singer", "ca sĩ", "hát", "giai điệu", "sơn tùng", "âm nhạc", "lyric", "lyrics", "karaoke", "live concert", "liveshow", "hieuthuhai"],
        // 1: news
        &["thời sự", "tin tức", "vtv", "vtv24", "24h", "bản tin", "phóng sự", "điều tra", "chính trị", "quốc tế", "nóng", "hôm nay", "chuyển động 24h", "vtv1", "vtv3", "chính phủ", "pháp luật", "dự báo", "bão", "tin nóng", "cảnh báo"],
        // 2: gaming
        &["game", "gaming", "liên quân", "free fire", "garena", "esports", "lmht", "lol", "pubg", "fifa", "fo4", "tốc chiến", "highlight game", "gameplay", "streamer", "mixigaming", "độ mixi", "cris devil", "rank", "leo rank"],
        // 3: tech
        &["công nghệ", "review", "đánh giá", "điện thoại", "iphone", "samsung", "laptop", "máy tính", "schannel", "tony phùng", "vật vờ", "unbox", "mở hộp", "pin", "chip", "ios", "android", "lập trình", "ai", "setup"],
        // 4: lifestyle
        &["ẩm thực", "du lịch", "vlog", "món ăn", "nấu ăn", "quê", "thôn quê", "khoai lang thang", "khám phá", "món ngon", "vỉa hè", "street food", "đời sống", "bình yên", "daily vlog", "gia đình", "mukbang"],
        // 5: comedy
        &["hài", "cười", "faptv", "tiểu phẩm", "sitcom", "hài hước", "vui nhộn", "chế", "parody", "troll", "thách thức", "giải trí"],
        // 6: sports
        &["bóng đá", "thể thao", "ngoại hạng anh", "cúp c1", "champions league", "highlight", "bàn thắng", "việt nam", "v-league", "u23", "world cup", "euro", "ronaldo", "messi", "arsenal", "manchester united", "chelsea"],
        // 7: entertainment
        &["2 ngày 1 đêm", "anh trai say hi", "rap việt", "running man", "gameshow", "đông tây", "show", "tập mới nhất", "hậu trường", "talkshow"],
    ];

    let mut total = 0.0_f64;
    for (idx, keywords) in TOPICS.iter().enumerate() {
        let mut s = 0.0_f64;
        for &kw in *keywords {
            if text.contains(kw) {
                s += if kw.contains(' ') { 2.5 } else { 1.0 };
            }
        }
        out[idx] = s;
        total += s;
    }

    if total > 0.0 {
        for v in out.iter_mut() {
            *v /= total;
        }
    }
}

/// Batch score `count` candidate videos in a single WASM call (zero JS-WASM boundary overhead per item).
/// `features_ptr` holds `count * 8` f64 values laid out as:
/// [cosine_sim, views, hours_ago, lambda, channel_elo, user_elo, is_subscribed (0/1), diversity_penalty]
#[no_mangle]
pub extern "C" fn batch_compute_mmoe_scores(
    features_ptr: *const f64,
    count: usize,
    out_ptr: *mut f64,
) {
    if features_ptr.is_null() || out_ptr.is_null() || count == 0 {
        return;
    }
    let features = unsafe { slice::from_raw_parts(features_ptr, count * 8) };
    let out = unsafe { slice::from_raw_parts_mut(out_ptr, count) };

    for i in 0..count {
        let base = i * 8;
        out[i] = compute_mmoe_score(
            features[base],
            features[base + 1],
            features[base + 2],
            features[base + 3],
            features[base + 4],
            features[base + 5],
            if features[base + 6] != 0.0 { 1 } else { 0 },
            features[base + 7],
        );
    }
}

/// Linear-memory deduplication for FNV-1a hashed feed item IDs using open-addressed linear probing.
/// Writes 1 to `keep_mask_ptr[i]` for the first occurrence of each hash, 0 for duplicates.
/// Returns the number of kept unique items.
#[no_mangle]
pub extern "C" fn dedupe_hashes_u32(
    hashes_ptr: *const u32,
    count: usize,
    keep_mask_ptr: *mut u8,
) -> usize {
    if hashes_ptr.is_null() || keep_mask_ptr.is_null() || count == 0 {
        return 0;
    }
    let hashes = unsafe { slice::from_raw_parts(hashes_ptr, count) };
    let mask = unsafe { slice::from_raw_parts_mut(keep_mask_ptr, count) };

    // Power-of-two open addressing hash table >= 2 * count for O(1) lookup with zero extra syscalls
    let mut cap = 64usize;
    let needed = count.saturating_mul(2).max(64);
    while cap < needed {
        cap <<= 1;
    }
    let table_mask = cap - 1;
    let mut keys = vec![0u32; cap];
    let mut used = vec![false; cap];
    let mut kept = 0usize;

    for i in 0..count {
        let h = hashes[i];
        let mut slot = (h as usize) & table_mask;
        let mut found = false;
        while used[slot] {
            if keys[slot] == h {
                found = true;
                break;
            }
            slot = (slot + 1) & table_mask;
        }
        if found {
            mask[i] = 0;
        } else {
            used[slot] = true;
            keys[slot] = h;
            mask[i] = 1;
            kept += 1;
        }
    }

    kept
}
