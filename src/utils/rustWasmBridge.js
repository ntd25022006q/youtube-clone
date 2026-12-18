/**
 * Rust WebAssembly Acceleration Bridge (yt_fast_engine.wasm)
 * Provides zero-GC linear-memory execution for search scoring, topic extraction,
 * cosine similarity, and MMoE+Elo hybrid ranking with automatic JS fallback.
 */

const TOPIC_KEYS = [
  "music",
  "news",
  "gaming",
  "tech",
  "lifestyle",
  "comedy",
  "sports",
  "entertainment",
];

let wasmExports = null;
let wasmMemory = null;
let initPromise = null;
let callsAccelerated = 0;

// Reusable encoder and scratch buffer pointers in WASM linear memory
const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
const SCRATCH_SIZE = 4096;
let scratchPtrA = 0;
let scratchPtrB = 0;
let scratchPtrC = 0;
let scratchF64Out = 0; // 8 * 8 = 64 bytes
let scratchF64VecA = 0; // 64 bytes
let scratchF64VecB = 0; // 64 bytes

function initScratchBuffers() {
  if (!wasmExports || !wasmExports.alloc) return;
  scratchPtrA = wasmExports.alloc(SCRATCH_SIZE);
  scratchPtrB = wasmExports.alloc(SCRATCH_SIZE);
  scratchPtrC = wasmExports.alloc(SCRATCH_SIZE);
  scratchF64Out = wasmExports.alloc(64);
  scratchF64VecA = wasmExports.alloc(64);
  scratchF64VecB = wasmExports.alloc(64);
}

/**
 * Initialize the Rust WASM engine asynchronously (non-blocking, singleton).
 */
export function initRustEngine(wasmUrl = "/wasm/yt_fast_engine.wasm") {
  if (wasmExports) return Promise.resolve(true);
  if (initPromise) return initPromise;
  if (typeof WebAssembly === "undefined" || typeof fetch === "undefined") {
    return Promise.resolve(false);
  }

  initPromise = (async () => {
    try {
      let instanceResult;
      if (typeof WebAssembly.instantiateStreaming === "function") {
        try {
          const resp = await fetch(wasmUrl);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const contentType = resp.headers.get("content-type") || "";
          if (contentType.includes("application/wasm")) {
            instanceResult = await WebAssembly.instantiateStreaming(resp, {});
          } else {
            const buf = await resp.arrayBuffer();
            instanceResult = await WebAssembly.instantiate(buf, {});
          }
        } catch {
          const resp = await fetch(wasmUrl);
          if (!resp.ok) return false;
          const buf = await resp.arrayBuffer();
          instanceResult = await WebAssembly.instantiate(buf, {});
        }
      } else {
        const resp = await fetch(wasmUrl);
        if (!resp.ok) return false;
        const buf = await resp.arrayBuffer();
        instanceResult = await WebAssembly.instantiate(buf, {});
      }

      wasmExports = instanceResult.instance.exports;
      wasmMemory = wasmExports.memory;
      initScratchBuffers();
      return true;
    } catch {
      wasmExports = null;
      return false;
    }
  })();

  return initPromise;
}

/**
 * Allow Node.js / test harnesses to inject an instantiated WASM module directly.
 */
export function _setWasmInstanceForTest(instance) {
  wasmExports = instance.exports;
  wasmMemory = wasmExports.memory;
  initScratchBuffers();
}

export function isRustEngineReady() {
  return Boolean(wasmExports && wasmMemory);
}

export function getRustEngineStats() {
  return {
    ready: isRustEngineReady(),
    callsAccelerated,
    engine: isRustEngineReady() ? "rust-wasm32" : "js-fallback",
  };
}

function writeUtf8ToScratch(str, scratchPtr) {
  if (!str || !textEncoder || !wasmMemory || !scratchPtr) return { ptr: 0, len: 0, dynamic: false };
  const encoded = textEncoder.encode(str);
  if (encoded.length <= SCRATCH_SIZE) {
    const view = new Uint8Array(wasmMemory.buffer, scratchPtr, encoded.length);
    view.set(encoded);
    return { ptr: scratchPtr, len: encoded.length, dynamic: false };
  }
  const ptr = wasmExports.alloc(encoded.length);
  if (!ptr) return { ptr: 0, len: 0, dynamic: false };
  const view = new Uint8Array(wasmMemory.buffer, ptr, encoded.length);
  view.set(encoded);
  return { ptr, len: encoded.length, dynamic: true };
}

function freeIfDynamic(buf) {
  if (buf.dynamic && buf.ptr && wasmExports?.dealloc) {
    wasmExports.dealloc(buf.ptr, buf.len);
  }
}

/**
 * Fast FNV-1a 32-bit hash accelerated via Rust WASM.
 */
export function rustHashFnv1a(str) {
  if (!str) return 0;
  if (wasmExports && wasmMemory && scratchPtrA) {
    const buf = writeUtf8ToScratch(str, scratchPtrA);
    const h = wasmExports.hash_fnv1a_utf8(buf.ptr, buf.len) >>> 0;
    freeIfDynamic(buf);
    callsAccelerated++;
    return h;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Compute cosine similarity between two topic vectors.
 * Uses Rust WASM f64 slice math when ready.
 */
export function rustCosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB) return 0;
  if (wasmExports && wasmMemory && scratchF64VecA && scratchF64VecB) {
    const f64A = new Float64Array(wasmMemory.buffer, scratchF64VecA, 8);
    const f64B = new Float64Array(wasmMemory.buffer, scratchF64VecB, 8);
    for (let i = 0; i < 8; i++) {
      const k = TOPIC_KEYS[i];
      f64A[i] = vecA[k] || 0;
      f64B[i] = vecB[k] || 0;
    }
    const sim = wasmExports.cosine_sim_slice(scratchF64VecA, scratchF64VecB, 8);
    callsAccelerated++;
    return sim;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of Object.entries(vecA)) {
    normA += v * v;
    if (vecB[k]) dot += v * vecB[k];
  }
  for (const v of Object.values(vecB)) {
    normB += v * v;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Compute MMoE + Elo hybrid video score via Rust WASM FPU instructions.
 */
export function rustComputeMmoeScore(
  cosineSim,
  views,
  hoursAgo,
  recencyDecayLambda = 0.005,
  channelElo = 1500,
  userElo = 1500,
  isSubscribed = false,
  diversityPenalty = 0
) {
  if (wasmExports && wasmExports.compute_mmoe_score) {
    callsAccelerated++;
    return wasmExports.compute_mmoe_score(
      cosineSim || 0,
      views || 0,
      hoursAgo || 0,
      recencyDecayLambda,
      channelElo || 1500,
      userElo || 1500,
      isSubscribed ? 1 : 0,
      diversityPenalty || 0
    );
  }
  const topicScore = Math.max(0, Math.min(1, cosineSim || 0)) * 40;
  const safeViews = Math.max(0, views || 0);
  const popScore = Math.min(8, Math.log10(safeViews + 1)) * 2.5;
  const freshness = Math.exp(-recencyDecayLambda * Math.max(0, hoursAgo || 0)) * 15;
  const eloDiff = Math.max(-1200, Math.min(1200, (userElo || 1500) - (channelElo || 1500)));
  const expectedWin = 1 / (1 + Math.pow(10, eloDiff / 400));
  const eloScore = expectedWin * 15;
  const subBoost = isSubscribed ? 18 : 0;
  return Math.max(0, topicScore + popScore + freshness + eloScore + subBoost - (diversityPenalty || 0));
}

/**
 * Score search relevance with Vietnamese diacritic folding in Rust WASM.
 */
export function rustScoreSearch(query, title, channelName = "") {
  if (!query) return 0;
  if (wasmExports && wasmMemory && scratchPtrA && scratchPtrB && scratchPtrC) {
    const qBuf = writeUtf8ToScratch(String(query), scratchPtrA);
    const tBuf = writeUtf8ToScratch(String(title || ""), scratchPtrB);
    const cBuf = writeUtf8ToScratch(String(channelName || ""), scratchPtrC);
    const score = wasmExports.score_search_utf8(
      qBuf.ptr, qBuf.len,
      tBuf.ptr, tBuf.len,
      cBuf.ptr, cBuf.len
    );
    freeIfDynamic(qBuf);
    freeIfDynamic(tBuf);
    freeIfDynamic(cBuf);
    callsAccelerated++;
    return score;
  }
  // JS fallback
  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  const qn = norm(query);
  const tn = norm(title);
  const cn = norm(channelName);
  if (!qn) return 0;
  let score = 0;
  if (cn === qn) score += 120;
  else if (cn.includes(qn)) score += 75;
  if (tn === qn) score += 110;
  else if (tn.startsWith(qn)) score += 80;
  else if (tn.includes(qn)) score += 55;
  const toks = qn.split(" ").filter(Boolean);
  if (toks.length > 0) {
    let mt = 0;
    let mc = 0;
    for (const tok of toks) {
      if (tn.includes(tok)) mt++;
      if (cn.includes(tok)) mc++;
    }
    score += (mt / toks.length) * 40 + (mc / toks.length) * 30;
  }
  return score;
}

/**
 * Extract normalized 8-topic vector from text via Rust WASM.
 */
export function rustExtractTopicVector(text) {
  if (!text) return { general: 1.0 };
  if (wasmExports && wasmMemory && scratchPtrA && scratchF64Out) {
    const buf = writeUtf8ToScratch(String(text), scratchPtrA);
    wasmExports.extract_topic_scores_utf8(buf.ptr, buf.len, scratchF64Out);
    freeIfDynamic(buf);
    const f64 = new Float64Array(wasmMemory.buffer, scratchF64Out, 8);
    const vec = {};
    let hasAny = false;
    for (let i = 0; i < 8; i++) {
      if (f64[i] > 0) {
        vec[TOPIC_KEYS[i]] = Number(f64[i].toFixed(4));
        hasAny = true;
      }
    }
    callsAccelerated++;
    return hasAny ? vec : { general: 1.0 };
  }
  return null; // Caller falls back to JS implementation
}

/**
 * Batch-score N candidate videos in a single zero-GC Rust WASM call.
 * Each item in `featureRows` is [cosineSim, views, hoursAgo, lambda, channelElo, userElo, isSubscribed (0|1), diversityPenalty].
 */
export function rustBatchComputeMmoeScores(featureRows) {
  if (!Array.isArray(featureRows) || featureRows.length === 0) return [];
  const count = featureRows.length;

  if (wasmExports && wasmMemory && wasmExports.batch_compute_mmoe_scores && wasmExports.alloc && wasmExports.dealloc) {
    const featBytes = count * 8 * 8;
    const outBytes = count * 8;
    const fPtr = wasmExports.alloc(featBytes);
    const oPtr = wasmExports.alloc(outBytes);
    if (fPtr && oPtr) {
      const fView = new Float64Array(wasmMemory.buffer, fPtr, count * 8);
      for (let i = 0; i < count; i++) {
        const row = featureRows[i];
        const base = i * 8;
        fView[base] = row[0] || 0;
        fView[base + 1] = row[1] || 0;
        fView[base + 2] = row[2] || 0;
        fView[base + 3] = row[3] ?? 0.005;
        fView[base + 4] = row[4] || 1500;
        fView[base + 5] = row[5] || 1500;
        fView[base + 6] = row[6] ? 1 : 0;
        fView[base + 7] = row[7] || 0;
      }
      wasmExports.batch_compute_mmoe_scores(fPtr, count, oPtr);
      const oView = new Float64Array(wasmMemory.buffer, oPtr, count);
      const results = Array.from(oView);
      wasmExports.dealloc(fPtr, featBytes);
      wasmExports.dealloc(oPtr, outBytes);
      callsAccelerated += count;
      return results;
    }
    if (fPtr) wasmExports.dealloc(fPtr, featBytes);
    if (oPtr) wasmExports.dealloc(oPtr, outBytes);
  }

  return featureRows.map((row) =>
    rustComputeMmoeScore(row[0], row[1], row[2], row[3] ?? 0.005, row[4] || 1500, row[5] || 1500, Boolean(row[6]), row[7] || 0)
  );
}

/**
 * Deduplicate string IDs in linear memory via Rust FNV-1a + open-addressed u32 table.
 * Returns array of kept unique indices (or boolean mask).
 */
export function rustDedupeIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const count = ids.length;

  if (wasmExports && wasmMemory && wasmExports.dedupe_hashes_u32 && wasmExports.alloc && wasmExports.dealloc) {
    const hBytes = count * 4;
    const mBytes = count;
    const hPtr = wasmExports.alloc(hBytes);
    const mPtr = wasmExports.alloc(mBytes);
    if (hPtr && mPtr) {
      const hView = new Uint32Array(wasmMemory.buffer, hPtr, count);
      for (let i = 0; i < count; i++) {
        const s = String(ids[i] || "");
        // Hash string cleanly without touching hPtr/mPtr during loop
        let hash = 0x811c9dc5;
        for (let j = 0; j < s.length; j++) {
          hash ^= s.charCodeAt(j);
          hash = Math.imul(hash, 0x01000193);
        }
        hView[i] = hash >>> 0;
      }
      wasmExports.dedupe_hashes_u32(hPtr, count, mPtr);
      const mView = new Uint8Array(wasmMemory.buffer, mPtr, count);
      const unique = [];
      for (let i = 0; i < count; i++) {
        if (mView[i] === 1) unique.push(ids[i]);
      }
      wasmExports.dealloc(hPtr, hBytes);
      wasmExports.dealloc(mPtr, mBytes);
      callsAccelerated += count;
      return unique;
    }
    if (hPtr) wasmExports.dealloc(hPtr, hBytes);
    if (mPtr) wasmExports.dealloc(mPtr, mBytes);
  }

  return Array.from(new Set(ids));
}

// Auto-initialize in browser environment immediately
if (typeof window !== "undefined") {
  initRustEngine();
}
