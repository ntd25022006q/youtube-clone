import fs from "fs";
import path from "path";
import assert from "assert";
import {
  _setWasmInstanceForTest,
  isRustEngineReady,
  rustHashFnv1a,
  rustCosineSimilarity,
  rustComputeMmoeScore,
  rustScoreSearch,
  rustExtractTopicVector,
  rustBatchComputeMmoeScores,
  rustDedupeIds,
  getRustEngineStats,
} from "../src/utils/rustWasmBridge.js";

const wasmPath = path.resolve(process.cwd(), "public/wasm/yt_fast_engine.wasm");
const wasmBytes = fs.readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
_setWasmInstanceForTest(instance);

assert.strictEqual(isRustEngineReady(), true, "Rust WASM engine must be ready");

// 1. Test FNV-1a Hash determinism
const h1 = rustHashFnv1a("vtv24 thời sự");
const h2 = rustHashFnv1a("vtv24 thời sự");
const h3 = rustHashFnv1a("vương bình");
assert.strictEqual(h1, h2, "Hash must be deterministic");
assert.notStrictEqual(h1, h3, "Different strings must have different hashes");

// 2. Test Cosine Similarity
const vecA = { music: 0.8, entertainment: 0.2 };
const vecB = { music: 0.8, entertainment: 0.2 };
const vecC = { news: 1.0 };
assert.ok(Math.abs(rustCosineSimilarity(vecA, vecB) - 1.0) < 1e-6, "Identical vectors cosine sim = 1.0");
assert.strictEqual(rustCosineSimilarity(vecA, vecC), 0.0, "Orthogonal vectors cosine sim = 0.0");

// 3. Test MMoE Score
const sHigh = rustComputeMmoeScore(0.9, 1_500_000, 2, 0.005, 1650, 1500, true, 0);
const sLow = rustComputeMmoeScore(0.1, 500, 720, 0.005, 1300, 1500, false, 5);
assert.ok(sHigh > sLow, `High relevance video (${sHigh}) should outrank low relevance (${sLow})`);

// 4. Test Vietnamese Search Scoring (diacritic-insensitive)
const scoreExact = rustScoreSearch("vuong binh", "VƯƠNG BÌNH - BÀN TÌNH CA", "ST.319 Entertainment");
const scoreMismatch = rustScoreSearch("vuong binh", "Highlights Bóng Đá Cúp C1", "FPT Bóng Đá");
assert.ok(scoreExact > 100, `Exact Vietnamese folded match should score > 100, got ${scoreExact}`);
assert.ok(scoreExact > scoreMismatch, "Exact match must outscore mismatch");

// 5. Test Topic Vector Extraction
const topicMusic = rustExtractTopicVector("Sơn Tùng M-TP - Hãy Trao Cho Anh Official Music Video MV");
assert.ok(topicMusic && topicMusic.music > 0.5, `Expected music topic > 0.5, got ${JSON.stringify(topicMusic)}`);

const topicNews = rustExtractTopicVector("Thời sự toàn cảnh VTV24 bản tin nóng hôm nay");
assert.ok(topicNews && topicNews.news > 0.5, `Expected news topic > 0.5, got ${JSON.stringify(topicNews)}`);

// 6. Test batch_compute_mmoe_scores & dedupe_hashes_u32
const batchRows = [];
for (let i = 0; i < 1000; i++) {
  batchRows.push([0.85, 250000 + i * 100, 6 + (i % 48), 0.005, 1650, 1500, i % 3 === 0 ? 1 : 0, 0]);
}
const batchT0 = performance.now();
const batchOut = rustBatchComputeMmoeScores(batchRows);
const dtBatch1k = performance.now() - batchT0;
assert.strictEqual(batchOut.length, 1000, "Batch output length must match input");
assert.strictEqual(
  Number(batchOut[0].toFixed(6)),
  Number(rustComputeMmoeScore(0.85, 250000, 6, 0.005, 1650, 1500, true, 0).toFixed(6)),
  "Batch score must equal scalar score"
);

const dupList = ["vid_a", "vid_b", "vid_a", "vid_c", "vid_b", "vid_d"];
const deduped = rustDedupeIds(dupList);
assert.deepStrictEqual(deduped, ["vid_a", "vid_b", "vid_c", "vid_d"], "Dedupe must preserve first-seen order");

// 7. Benchmark 20,000 scalar calls + 5,000 search calls
const t0 = performance.now();
let acc = 0;
for (let i = 0; i < 20000; i++) {
  acc += rustComputeMmoeScore(0.75, 120000 + i, 12, 0.005, 1600, 1500, i % 2 === 0, 0);
}
const dtMmoe = performance.now() - t0;

const t1 = performance.now();
let accSearch = 0;
for (let i = 0; i < 5000; i++) {
  accSearch += rustScoreSearch("vuong binh", "VƯƠNG BÌNH - BÀN TÌNH CA (Official MV)", "ST.319 Entertainment");
}
const dtSearch = performance.now() - t1;

console.log(JSON.stringify({
  status: "ALL_TESTS_PASSED",
  wasmSizeBytes: wasmBytes.length,
  stats: getRustEngineStats(),
  batch1kMs: Number(dtBatch1k.toFixed(2)),
  mmoe20kMs: Number(dtMmoe.toFixed(2)),
  search5kMs: Number(dtSearch.toFixed(2)),
  checksum: Number((acc + accSearch + batchOut[0]).toFixed(2))
}, null, 2));
