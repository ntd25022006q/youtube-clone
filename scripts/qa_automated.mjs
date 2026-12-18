import fs from "fs";
import path from "path";
import assert from "assert";
import { execSync } from "child_process";

const BASE_URL = process.env.YT_BASE_URL || "http://localhost:5173";

async function timedFetchJson(url) {
  const t0 = performance.now();
  const res = await fetch(url);
  const elapsedMs = Math.round(performance.now() - t0);
  const json = await res.json();
  return { res, json, elapsedMs };
}

console.log("=== [1/4] Running Rust WebAssembly Engine Tests & Benchmarks ===");
execSync("node scripts/test_rust_wasm.mjs", { stdio: "inherit" });

console.log("\n=== [2/4] Verifying Dead Code & Unused File Purge ===");
const deletedTargets = [
  "src/data/st319RealData.json",
  "src/data/vtv24RealData.json",
  "src/pages/NativeYouTube.jsx",
  "src/components/ChessModal.jsx",
  "src/components/chessModal.css",
  "src/assets/hero.png",
  "src/assets/react.svg",
  "src/assets/vite.svg",
  "src/utils/chessAlgorithms.js",
  "src/App.css",
  "public/icons.svg",
];
for (const rel of deletedTargets) {
  assert.strictEqual(fs.existsSync(path.resolve(process.cwd(), rel)), false, `Dead file still exists: ${rel}`);
}
console.log(`PASS: Verified ${deletedTargets.length} dead/template files purged cleanly.`);

console.log(`\n=== [3/4] Checking Live Dev Server Security Headers & WASM Delivery (${BASE_URL}) ===`);
let serverUp = true;
try {
  const homeRes = await fetch(`${BASE_URL}/`);
  assert.strictEqual(homeRes.status, 200, "Home HTML must return HTTP 200");
  const refPolicy = (homeRes.headers.get("referrer-policy") || "").toLowerCase();
  assert.strictEqual(
    refPolicy,
    "strict-origin-when-cross-origin",
    `Referrer-Policy must be strict-origin-when-cross-origin (fixes YouTube Error 153), got '${refPolicy}'`
  );

  const wasmRes = await fetch(`${BASE_URL}/wasm/yt_fast_engine.wasm`);
  assert.strictEqual(wasmRes.status, 200, "Rust WASM asset must return HTTP 200");
  const wasmBuf = new Uint8Array(await wasmRes.arrayBuffer());
  assert.ok(
    wasmBuf.length > 1000 && wasmBuf[0] === 0x00 && wasmBuf[1] === 0x61 && wasmBuf[2] === 0x73 && wasmBuf[3] === 0x6d,
    "Invalid WASM binary magic bytes"
  );
  console.log(`PASS: Referrer-Policy='${refPolicy}', WASM HTTP 200 (${wasmBuf.length} bytes).`);
} catch (err) {
  if (err?.cause?.code === "ECONNREFUSED" || String(err?.message || "").includes("fetch failed")) {
    serverUp = false;
    console.warn(`SKIP LIVE SERVER CHECKS: ${BASE_URL} is not listening right now.`);
  } else {
    throw err;
  }
}

if (serverUp) {
  console.log("\n=== [4/4] Auditing Realtime YouTube.js API Endpoints & Latency ===");

  // Watch endpoint (cold/first + warm repeat)
  const w1 = await timedFetchJson(`${BASE_URL}/api/youtube-watch?v=uLmOOC5on6Y`);
  assert.strictEqual(w1.res.status, 200, "Watch API must return 200");
  assert.strictEqual(w1.json?.channel?.name, "VTV24", `Expected VTV24, got ${w1.json?.channel?.name}`);
  assert.notStrictEqual(w1.json?.likeCount, 123000, "Must use real like count, not hardcoded 123K");
  assert.ok(Array.isArray(w1.json?.recommendedVideos) && w1.json.recommendedVideos.length > 0, "Watch recommendations missing");

  const w2 = await timedFetchJson(`${BASE_URL}/api/youtube-watch?v=uLmOOC5on6Y`);
  assert.ok(w2.elapsedMs < 100, `Cached watch response should be < 100ms, got ${w2.elapsedMs}ms`);

  // Channel endpoint (cold/first + warm repeat + 100% card fidelity)
  const ch1 = await timedFetchJson(`${BASE_URL}/api/youtube-channel?id=UCabsTV34JwALXKGMqHpvUiA`);
  assert.strictEqual(ch1.res.status, 200, "Channel API must return 200");
  assert.strictEqual(ch1.json?.handle, "@vtv24", `Expected @vtv24 handle, got ${ch1.json?.handle}`);
  assert.ok(String(ch1.json?.subscribers || "").includes("Tr"), `Expected real subscriber count, got ${ch1.json?.subscribers}`);
  assert.ok(ch1.elapsedMs < 8000, `Cold channel fetch exceeded 8000ms budget: ${ch1.elapsedMs}ms`);
  assert.ok(Array.isArray(ch1.json?.videos) && ch1.json.videos.length > 0, "Channel videos must be populated");
  for (const v of ch1.json.videos) {
    assert.strictEqual(v?.channel?.name, "VTV24", `Channel video card leaked non-VTV24 name: ${v?.channel?.name}`);
    assert.ok(!String(v?.channel?.avatar || "").includes("ui-avatars.com"), "Channel video card leaked ui-avatars.com");
  }

  const ch2 = await timedFetchJson(`${BASE_URL}/api/youtube-channel?id=UCabsTV34JwALXKGMqHpvUiA`);
  assert.ok(ch2.elapsedMs < 100, `Cached channel response should be < 100ms, got ${ch2.elapsedMs}ms`);

  // Channel videos unlimited continuation endpoint
  assert.ok(typeof ch1.json?.videosContinuation === "string" && ch1.json.videosContinuation.length > 5, "Channel videosContinuation token missing");
  const chCont = await timedFetchJson(`${BASE_URL}/api/youtube-channel-videos?continuation=${encodeURIComponent(ch1.json.videosContinuation)}`);
  assert.strictEqual(chCont.res.status, 200, "Channel continuation API must return 200");
  assert.ok(Array.isArray(chCont.json?.videos) && chCont.json.videos.length > 0, "Expected continuation channel videos > 0");
  for (const v of chCont.json.videos) {
    assert.strictEqual(v?.channel?.name, "VTV24", `Continuation card leaked non-VTV24 name: ${v?.channel?.name}`);
    assert.ok(!String(v?.channel?.avatar || "").includes("ui-avatars.com"), "Continuation card leaked ui-avatars.com");
  }

  // Search endpoint (cold/first + cached)
  const s1 = await timedFetchJson(`${BASE_URL}/api/youtube-search?q=vtv24`);
  assert.strictEqual(s1.res.status, 200, "Search API must return 200");
  assert.ok(Array.isArray(s1.json?.videos) && s1.json.videos.length > 0, "Search results missing");

  const s2 = await timedFetchJson(`${BASE_URL}/api/youtube-search?q=vtv24`);
  assert.ok(s2.elapsedMs < 100, `Cached search response should be < 100ms, got ${s2.elapsedMs}ms`);

  // Comments endpoint
  const c1 = await timedFetchJson(`${BASE_URL}/api/youtube-comments?id=uLmOOC5on6Y`);
  assert.strictEqual(c1.res.status, 200, "Comments API must return 200");
  assert.strictEqual(c1.json?.success, true, "Comments API must report success: true");

  // Search suggestions endpoint (youtubei.js realtime + cache)
  const sg1 = await timedFetchJson(`${BASE_URL}/api/youtube-suggest?q=vtv24`);
  assert.strictEqual(sg1.res.status, 200, "Suggest API must return 200");
  assert.ok(Array.isArray(sg1.json?.suggestions) && sg1.json.suggestions.length >= 3, "Expected >= 3 live YouTube suggestions");
  assert.ok(
    sg1.json.suggestions.every((s) => !String(s).includes("\uFFFD")),
    `Suggestions contained broken UTF-8 replacement chars: ${JSON.stringify(sg1.json.suggestions)}`
  );

  const sg2 = await timedFetchJson(`${BASE_URL}/api/youtube-suggest?q=vtv24`);
  assert.ok(sg2.elapsedMs < 100, `Cached suggest response should be < 100ms, got ${sg2.elapsedMs}ms`);

  console.log(JSON.stringify({
    status: "QA_ALL_PASSED",
    watchFirstMs: w1.elapsedMs,
    watchCachedMs: w2.elapsedMs,
    channelFirstMs: ch1.elapsedMs,
    channelCachedMs: ch2.elapsedMs,
    channelVideosVerified: ch1.json.videos.length,
    channelContinuationMs: chCont.elapsedMs,
    channelContinuationVideos: chCont.json.videos.length,
    searchFirstMs: s1.elapsedMs,
    searchCachedMs: s2.elapsedMs,
    commentsMs: c1.elapsedMs,
    suggestFirstMs: sg1.elapsedMs,
    suggestCachedMs: sg2.elapsedMs,
    suggestCount: sg1.json.suggestions.length,
  }, null, 2));
}
