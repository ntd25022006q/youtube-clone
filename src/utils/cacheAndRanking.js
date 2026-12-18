/**
 * Deterministic LRU + TTL cache and engagement-affinity ranking engine.
 * Extracted cleanly with zero chess engine code.
 */

export class TranspositionTable {
  constructor(maxEntries = 600) {
    this.maxEntries = maxEntries;
    this.table = new Map();
    this.accessOrder = [];
    this.hits = 0;
    this.misses = 0;
  }

  hash(key) {
    const str = typeof key === "string" ? key : JSON.stringify(key);
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  get(key) {
    const h = this.hash(key);
    const entry = this.table.get(h);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (Date.now() > entry.expiry) {
      this.table.delete(h);
      this.accessOrder = this.accessOrder.filter((k) => k !== h);
      this.misses++;
      return null;
    }
    this.hits++;
    this.accessOrder = this.accessOrder.filter((k) => k !== h);
    this.accessOrder.push(h);
    return entry.value;
  }

  set(key, value, ttlMs = 900000) {
    const h = this.hash(key);
    if (this.table.has(h)) {
      this.accessOrder = this.accessOrder.filter((k) => k !== h);
    } else if (this.table.size >= this.maxEntries) {
      const oldest = this.accessOrder.shift();
      if (oldest) this.table.delete(oldest);
    }
    this.table.set(h, {
      value,
      expiry: Date.now() + ttlMs,
      timestamp: Date.now(),
    });
    this.accessOrder.push(h);
    return value;
  }

  has(key) {
    return this.get(key) !== null;
  }

  clear() {
    this.table.clear();
    this.accessOrder = [];
  }
}

export const globalTranspositionTable = new TranspositionTable(800);

export class EloRecommendationEngine {
  constructor() {
    this.userEloKey = "yt_user_affinity";
    this.videoEloKey = "yt_video_affinity";
    this.userProfile = this.loadUserProfile();
    this.videoRatings = this.loadVideoRatings();
  }

  loadUserProfile() {
    try {
      const saved = localStorage.getItem(this.userEloKey);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {
      globalRating: 1500,
      categoryRatings: {
        "Tất cả": 1500,
        "Âm nhạc": 1550,
        "Tin tức": 1520,
        "Trò chơi": 1500,
      },
      matchHistoryCount: 0,
    };
  }

  saveUserProfile() {
    try {
      localStorage.setItem(this.userEloKey, JSON.stringify(this.userProfile));
    } catch (e) {}
  }

  loadVideoRatings() {
    try {
      const saved = localStorage.getItem(this.videoEloKey);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return {};
  }

  saveVideoRatings() {
    try {
      localStorage.setItem(this.videoEloKey, JSON.stringify(this.videoRatings));
    } catch (e) {}
  }

  getVideoRating(video) {
    const vId = video?.id || (typeof video === "string" ? video : "");
    if (!vId) return 1500;
    if (this.videoRatings[vId]) return this.videoRatings[vId];

    let base = 1500;
    const views = String(video.views || "");
    if (views.includes("Tr")) base += 120;
    else if (views.includes("N")) base += 40;
    if (video.channel?.isVerified) base += 50;

    this.videoRatings[vId] = base;
    return base;
  }

  calculateExpectedScore(ratingA, ratingB) {
    return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  }

  recordEngagement(video, action, watchRatio = 1.0) {
    if (!video || !video.id) return;
    const vId = video.id;
    const currentVideoElo = this.getVideoRating(video);
    const category = video.category || "Tất cả";
    const currentUserElo = this.userProfile.categoryRatings[category] || this.userProfile.globalRating;

    let actualScore = 0.5;
    if (action === "like" || action === "save" || (action === "watch" && watchRatio >= 0.6)) {
      actualScore = 1.0;
    } else if (action === "dislike" || (action === "watch" && watchRatio < 0.2)) {
      actualScore = 0.0;
    } else if (action === "watch") {
      actualScore = Math.min(1.0, Math.max(0.1, watchRatio));
    }

    const expectedUser = this.calculateExpectedScore(currentUserElo, currentVideoElo);
    const expectedVideo = 1 - expectedUser;

    const K = 32;
    const newVideoElo = Math.round(currentVideoElo + K * (actualScore - expectedVideo));
    const newUserElo = Math.round(currentUserElo + (K / 2) * (actualScore - expectedUser));

    this.videoRatings[vId] = newVideoElo;
    this.userProfile.categoryRatings[category] = newUserElo;
    this.userProfile.globalRating = Math.round((this.userProfile.globalRating * 4 + newUserElo) / 5);
    this.userProfile.matchHistoryCount++;

    this.saveVideoRatings();
    this.saveUserProfile();
  }

  rankFeed(videos, activeCategory = "Tất cả") {
    if (!Array.isArray(videos) || videos.length === 0) return [];

    const userRating = this.userProfile.categoryRatings[activeCategory] || this.userProfile.globalRating;
    const N = Math.max(1, this.userProfile.matchHistoryCount);

    return [...videos]
      .map((video, originalIndex) => {
        const vElo = this.getVideoRating(video);
        const expectedEngage = this.calculateExpectedScore(userRating, vElo);
        const c = 0.35;
        const visits = Math.max(1, (video.viewsCount || 1000) / 1000);
        const explorationBonus = c * Math.sqrt(Math.log(N + 10) / visits);
        const isRecent = String(video.uploadedAt || "").includes("giờ") || String(video.uploadedAt || "").includes("ngày");
        const freshnessBoost = isRecent ? 0.12 : 0;
        const tieBreaker = Math.sin(originalIndex * 997 + vElo) * 0.04;
        const finalScore = expectedEngage + explorationBonus + freshnessBoost + tieBreaker;

        return {
          ...video,
          _eloScore: vElo,
          _compositeRank: finalScore,
        };
      })
      .sort((a, b) => b._compositeRank - a._compositeRank);
  }
}

export const globalEloEngine = new EloRecommendationEngine();
