'use strict';
/**
 * PlaylistOut → B站 定向插件 (MusicFree)
 *
 * 作用：导入 PlaylistOut 导出的歌单 JSON，把每一首歌在哔哩哔哩搜索匹配的音频视频，
 *       产出 platform = "bilibili" 的曲目，交给已安装的 bilibili 插件取流播放。
 *
 * 输入支持（importMusicSheet / importPlaylist）：
 *   1. 本地 JSON 文件路径（如 D:\playlist.json，仅桌面端）
 *   2. JSON 直链（http/https）
 *   3. 直接粘贴的 JSON 内容
 *   4. 已经是 B 站来源的曲目（track.bilibili.bvid）会直接复用，不重新搜索
 *
 * 依赖：宿主注入的 axios；桌面端另需已安装 platform 为 "bilibili" 的插件用于播放。
 * 语法：全量 ES6（无 ?. / ?? / async 箭头），兼容 Android Hermes。
 */

const axios = require('axios');
const CryptoJs = require('crypto-js');

const PLATFORM = 'PlaylistOut→B站';
const BILI_PLATFORM = 'bilibili';
const VERSION = '1.15.1';

/**
 * 内置手动指定：这些歌不参与搜索，永远用指定的 BV 号。
 * 缓存过期、搜索结果变化都不会影响它们。
 * 需要增删可以直接改这里，或在插件设置「手动指定」里追加（设置项优先）。
 */
const BUILTIN_OVERRIDES = [];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36';

const SEARCH_HEADERS = {
  'user-agent': UA,
  accept: 'application/json, text/plain, */*',
  origin: 'https://search.bilibili.com',
  'sec-fetch-site': 'same-site',
  'sec-fetch-mode': 'cors',
  'sec-fetch-dest': 'empty',
  referer: 'https://search.bilibili.com/',
  'accept-language': 'zh-CN,zh;q=0.9',
};

const API_HEADERS = {
  'user-agent': UA,
  accept: '*/*',
  referer: 'https://www.bilibili.com/',
  'accept-language': 'zh-CN,zh;q=0.9',
};

const CACHE_FILE = 'playlistout-bili-cache.json';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 天

// ───────────────────────── 用户设置 ─────────────────────────

function getUserVars() {
  try {
    if (typeof env !== 'undefined' && env && typeof env.getUserVariables === 'function') {
      return env.getUserVariables() || {};
    }
  } catch (e) {
    /* ignore */
  }
  return {};
}

function splitKeywords(raw, fallback) {
  var list = String(raw == null ? '' : raw)
    .split(/[,，\n]/)
    .map(function (s) {
      return s.trim();
    })
    .filter(function (s) {
      return !!s;
    });
  return list.length ? list : fallback;
}

function getOptions() {
  var v = getUserVars();
  var routeMode = String(v.routeMode || 'self').toLowerCase();
  return {
    avoidKeywords: splitKeywords(v.avoidKeywords, ['伴奏', '教学', '教程', '乐谱', 'reaction', '纯音乐']),
    preferKeywords: splitKeywords(v.preferKeywords, ['无损', 'hi-res', '官方', 'mv', '4k', '高音质']),
    minScore: toInt(v.minScore, 5),
    looseTitle: String(v.looseTitle || '') === '1' || String(v.looseTitle || '').toLowerCase() === 'true',
    concurrency: clamp(toInt(v.concurrency, 4), 1, 8),
    topCandidates: clamp(toInt(v.topCandidates, 3), 1, 6),
    routeSelf: routeMode === 'self' || routeMode === '1' || routeMode === '本插件',
    keywordSuffix: String(v.keywordSuffix || '').trim(),
  };
}

function toInt(val, def) {
  var n = parseInt(val, 10);
  return isNaN(n) ? def : n;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

// ───────────────────────── 文本工具 ─────────────────────────

/** 归一化：去空白、去标点、小写，只保留中日韩文字与字母数字 */
function norm(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
}

function stripTags(s) {
  return String(s == null ? '' : s).replace(/<[^>]+>/g, '');
}

function decodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

/** "4:30" / "1:02:03" / 数字 → 秒 */
function durationToSec(duration) {
  if (typeof duration === 'number') return duration > 0 ? Math.round(duration) : 0;
  var s = String(duration == null ? '' : duration).trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  var parts = s.split(':').map(function (p) {
    return parseInt(p, 10) || 0;
  });
  var sec = 0;
  for (var i = 0; i < parts.length; i++) sec = sec * 60 + parts[i];
  return sec;
}

function primaryArtist(artist) {
  return String(artist == null ? '' : artist)
    .replace(/未知歌手/g, '')
    .split(/[,，、/]/)
    .map(function (s) {
      return s.trim();
    })
    .filter(function (s) {
      return !!s;
    });
}

var VERSION_TAGS = [
  'live',
  '现场',
  '伴奏',
  'remix',
  'cover',
  '翻唱',
  'instrumental',
  'acoustic',
  '不插电',
  'demo',
  '合唱',
  '合唱版',
  'ost',
  'feat',
];

function versionTagSet(text) {
  var t = norm(text);
  var set = {};
  for (var i = 0; i < VERSION_TAGS.length; i++) {
    if (t.indexOf(norm(VERSION_TAGS[i])) >= 0) set[VERSION_TAGS[i]] = true;
  }
  return set;
}

// ───────────────────────── B 站接口 ─────────────────────────

var _cookie = null;

async function ensureCookie() {
  if (_cookie) return _cookie;
  try {
    var res = await axios.get('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: { 'User-Agent': UA },
      timeout: 15000,
    });
    var d = res && res.data && res.data.data;
    if (d && d.b_3) _cookie = d;
  } catch (e) {
    /* 拿不到 cookie 也继续尝试搜索 */
  }
  return _cookie;
}

function cookieString() {
  if (!_cookie) return '';
  return 'buvid3=' + _cookie.b_3 + ';buvid4=' + _cookie.b_4;
}

/** B 站搜索视频，返回原始 result 数组 */
async function biliSearch(keyword, page) {
  await ensureCookie();
  var params = {
    context: '',
    page: page || 1,
    order: '',
    page_size: 20,
    keyword: keyword,
    duration: '',
    tids_1: '',
    tids_2: '',
    __refresh__: true,
    _extra: '',
    highlight: 1,
    single_column: 0,
    platform: 'pc',
    from_source: '',
    search_type: 'video',
    dynamic_offset: 0,
  };
  var lastErr = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    try {
      var res = await axios.get('https://api.bilibili.com/x/web-interface/search/type', {
        headers: Object.assign({}, SEARCH_HEADERS, { cookie: cookieString() }),
        params: params,
        timeout: 20000,
      });
      var body = res && res.data;
      if (body && body.code === 0) {
        return (body.data && body.data.result) || [];
      }
      lastErr = new Error('B站搜索返回 code=' + (body && body.code) + ' ' + (body && body.message));
      // -412 风控：退避后重试一次
      if (body && body.code === -412) {
        await sleep(1500);
        continue;
      }
      break;
    } catch (e) {
      lastErr = e;
      await sleep(800);
    }
  }
  throw lastErr || new Error('B站搜索失败');
}

/** 视频详情（含 cid 与分 P 列表） */
async function biliView(bvid, aid) {
  var params = bvid ? { bvid: bvid } : { aid: aid };
  var res = await axios.get('https://api.bilibili.com/x/web-interface/view', {
    headers: API_HEADERS,
    params: params,
    timeout: 20000,
  });
  var body = res && res.data;
  if (!body || body.code !== 0 || !body.data) {
    throw new Error('B站视频详情失败 code=' + (body && body.code) + ' ' + (body && body.message));
  }
  return body.data;
}

function sleep(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

// ───────────────────────── 匹配打分 ─────────────────────────

function scoreTitle(songTitle, candTitle) {
  var st = norm(songTitle);
  var ct = norm(candTitle);
  if (!st || !ct) return 0;
  if (ct.indexOf(st) >= 0) return 4;
  if (st.length >= 4) {
    var head = st.slice(0, Math.ceil(st.length * 0.6));
    if (ct.indexOf(head) >= 0) return 2;
  }
  if (st.indexOf(ct) >= 0 && ct.length >= 2) return 1;
  return 0;
}

function scoreArtist(artist, haystack) {
  var names = primaryArtist(artist);
  if (!names.length) return 0;
  var h = norm(haystack);
  for (var i = 0; i < names.length; i++) {
    if (h.indexOf(norm(names[i])) >= 0) return i === 0 ? 3 : 2;
  }
  return 0;
}

/** 歌手已知但视频标题/UP主/标签里都没出现：扣分（多半是翻唱或同名歌） */
function artistPenalty(artist, artistScore) {
  var names = primaryArtist(artist);
  if (!names.length) return 0;
  return artistScore > 0 ? 0 : -4;
}

function scoreDuration(songSec, candSec) {
  if (!songSec || !candSec) return 0;
  var diff = Math.abs(candSec - songSec);
  var s = 0;
  if (diff <= 10) s = 4;
  else if (diff <= 30) s = 3;
  else if (diff <= 60) s = 2;
  else if (diff <= 120) s = 1;
  if (candSec < songSec * 0.7) s -= 3; // 明显偏短：多半是片段/试听
  if (candSec > songSec * 2.2 && candSec > 420) s -= 2; // 明显偏长：多半是合集/盘点
  return s;
}

function scoreKeywords(title, author, opts) {
  var hay = norm(title + ' ' + (author || ''));
  var s = 0;
  for (var i = 0; i < opts.avoidKeywords.length; i++) {
    if (hay.indexOf(norm(opts.avoidKeywords[i])) >= 0) s -= 5;
  }
  var bonus = 0;
  for (var j = 0; j < opts.preferKeywords.length; j++) {
    if (hay.indexOf(norm(opts.preferKeywords[j])) >= 0) {
      bonus += 1;
      if (bonus >= 2) break;
    }
  }
  return s + bonus;
}

function scoreVersionMismatch(songTitle, candTitle) {
  var a = versionTagSet(songTitle);
  var b = versionTagSet(candTitle);
  var penalty = 0;
  for (var k in a) {
    if (Object.prototype.hasOwnProperty.call(a, k) && !b[k]) penalty -= 2;
  }
  for (var m in b) {
    if (Object.prototype.hasOwnProperty.call(b, m) && !a[m]) penalty -= 2;
  }
  return penalty;
}

/**
 * 给一个候选（搜索结果 + 可能的分 P）打分
 * @returns {{score:number, cid:number|null, pageTitle:string, duration:number, gate:string}}
 */
function scoreCandidate(track, video, view, opts) {
  var songSec = track.durationMs ? Math.round(track.durationMs / 1000) : 0;
  var videoTitle = decodeEntities(stripTags(video.title));
  var author = video.author || (video.owner && video.owner.name) || '';
  var tagStr = video.tag || '';
  var best = {
    score: -999,
    cid: null,
    pageTitle: '',
    duration: durationToSec(video.duration),
    gate: '',
  };

  var candidates = [];
  if (view && view.pages && view.pages.length > 1) {
    for (var i = 0; i < view.pages.length; i++) {
      candidates.push({
        title: view.pages[i].part || '',
        duration: durationToSec(view.pages[i].duration),
        cid: view.pages[i].cid,
      });
    }
  } else {
    candidates.push({
      title: '',
      duration: view && view.duration ? durationToSec(view.duration) : durationToSec(video.duration),
      cid: view ? view.cid : null,
    });
  }

  var songNormLen = norm(track.title).length;

  for (var c = 0; c < candidates.length; c++) {
    var cand = candidates[c];
    var titleForScore = cand.title ? videoTitle + ' ' + cand.title : videoTitle;
    var haystack = titleForScore + ' ' + author + ' ' + tagStr;

    var titleScore = Math.max(scoreTitle(track.title, videoTitle), scoreTitle(track.title, cand.title));
    var artistScore = scoreArtist(track.artist, haystack);

    var s = 0;
    s += titleScore;
    s += artistScore;
    s += artistPenalty(track.artist, artistScore);
    s += scoreDuration(songSec, cand.duration);
    s += scoreKeywords(titleForScore, author, opts);
    s += scoreVersionMismatch(track.title, titleForScore);

    // 硬性门槛：标题必须命中；极短歌名还要求歌手命中
    var gate = '';
    if (!opts.looseTitle && titleScore < 2) gate = '标题不匹配';
    else if (songNormLen > 0 && songNormLen <= 2 && artistScore === 0) gate = '短歌名且歌手不匹配';

    if (gate) {
      if (!best.gate) best.gate = gate;
      continue;
    }

    if (s > best.score) {
      best = { score: s, cid: cand.cid, pageTitle: cand.title, duration: cand.duration, gate: '' };
    }
  }
  return best;
}

// ───────────────────────── 缓存 ─────────────────────────

var _cache = null;
var _fs = null;
var _path = null;
var _fsTried = false;

async function getFs() {
  if (_fsTried) return _fs;
  _fsTried = true;
  try {
    var f = require('fs');
    if (f && typeof f.readFileSync === 'function') {
      _fs = f;
      try {
        _path = require('path');
      } catch (e2) {
        _path = null;
      }
      return _fs;
    }
  } catch (e) {
    /* 沙箱内 require('fs') 可能返回 null，走下面的穿透方案 */
  }
  try {
    var mod = await new Function('return import("module")')();
    var modRef = mod && mod.default ? mod.default : mod;
    if (modRef && typeof modRef._load === 'function') {
      var fsMod = modRef._load('fs', null, false);
      if (fsMod && typeof fsMod.readFileSync === 'function') {
        _fs = fsMod;
        try {
          _path = modRef._load('path', null, false);
        } catch (e3) {
          _path = null;
        }
      }
    }
  } catch (e4) {
    /* 移动端无 Node 模块，忽略 */
  }
  return _fs;
}

function cacheFilePath() {
  try {
    var proc = new Function('return typeof process !== "undefined" ? process : null')();
    var base = (proc && proc.env && (proc.env.TEMP || proc.env.TMP || proc.env.TMPDIR)) || '';
    if (!base || !_path) return '';
    return _path.join(base, CACHE_FILE);
  } catch (e) {
    return '';
  }
}

async function loadCache() {
  if (_cache) return _cache;
  _cache = {};
  var fs = await getFs();
  var file = cacheFilePath();
  if (!fs || !file) return _cache;
  try {
    if (fs.existsSync(file)) {
      var parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') _cache = parsed;
    }
  } catch (e) {
    _cache = {};
  }
  return _cache;
}

async function saveCache() {
  var fs = await getFs();
  var file = cacheFilePath();
  if (!fs || !file || !_cache) return;
  try {
    fs.writeFileSync(file, JSON.stringify(_cache), 'utf8');
  } catch (e) {
    /* 缓存写失败不影响导入 */
  }
}

function cacheKey(track) {
  var sec = track.durationMs ? Math.round(track.durationMs / 1000) : 0;
  return [norm(track.title), norm(track.artist), sec].join('|');
}

function readCache(track) {
  if (!_cache) return null;
  var entry = _cache[cacheKey(track)];
  if (!entry) return null;
  if (Date.now() - (entry.at || 0) > CACHE_TTL_MS) return null;
  return entry;
}

function writeCache(track, entry) {
  if (!_cache) _cache = {};
  entry.at = Date.now();
  _cache[cacheKey(track)] = entry;
}

// ───────────────────────── 曲目解析 ─────────────────────────

function extractTracks(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') return null;
  if (Array.isArray(parsed.tracks)) return parsed.tracks;
  if (parsed.data && parsed.data.result && Array.isArray(parsed.data.result.tracks)) {
    return parsed.data.result.tracks;
  }
  if (parsed.result && Array.isArray(parsed.result.tracks)) return parsed.result.tracks;
  if (parsed.data && Array.isArray(parsed.data.tracks)) return parsed.data.tracks;
  return null;
}

/** 已经是 B 站来源的曲目：直接复用 bvid / cid */
function fromBilibiliTrack(track, opts) {
  var bili = track.bilibili || {};
  var bvid = bili.bvid || (/^BV[0-9A-Za-z]{10}$/.test(String(track.id || '')) ? track.id : '');
  if (!bvid) return null;
  var cid = bili.cid || null;
  var item = buildItem({
    bvid: bvid,
    aid: null,
    cid: cid,
    track: track,
    videoTitle: bili.mainTrackTitle || track.title,
    pageTitle: bili.isMultiPage ? track.title : '',
    duration: track.durationMs ? Math.round(track.durationMs / 1000) : 0,
    pic: track.coverUrl || '',
    score: 99,
    opts: opts,
  });
  return item;
}

/**
 * 从一页搜索结果里挑最佳候选：先粗排取前 N，再查视频详情（含分 P）精排
 * @returns {{best:object|null, gate:string, passedGate:boolean}}
 */
async function pickBest(track, results, opts) {
  var songSec = track.durationMs ? Math.round(track.durationMs / 1000) : 0;
  var rough = results
    .map(function (v) {
      var vt = decodeEntities(stripTags(v.title));
      var s = 0;
      s += scoreTitle(track.title, vt);
      s += scoreArtist(track.artist, vt + ' ' + (v.author || '') + ' ' + (v.tag || ''));
      s += scoreDuration(songSec, durationToSec(v.duration));
      s += scoreKeywords(vt, v.author, opts);
      return { video: v, rough: s };
    })
    .sort(function (a, b) {
      return b.rough - a.rough;
    })
    .slice(0, opts.topCandidates);

  var best = null;
  var gate = '';
  var passedGate = false;
  for (var i = 0; i < rough.length; i++) {
    var v = rough[i].video;
    var view = null;
    try {
      view = await biliView(v.bvid, v.aid);
    } catch (e) {
      view = null;
    }
    var scored = scoreCandidate(track, v, view, opts);
    if (scored.gate) {
      if (!gate) gate = scored.gate;
      continue;
    }
    passedGate = true;
    if (!best || scored.score > best.score) {
      best = {
        score: scored.score,
        bvid: v.bvid,
        aid: v.aid,
        cid: scored.cid != null ? scored.cid : view ? view.cid : null,
        videoTitle: decodeEntities(stripTags(v.title)),
        pageTitle: scored.pageTitle,
        duration: scored.duration,
        pic: v.pic && String(v.pic).indexOf('//') === 0 ? 'https:' + v.pic : v.pic || '',
      };
    }
  }
  return { best: best, gate: gate, passedGate: passedGate };
}

// ───────────────────────── 手动指定 ─────────────────────────

/** 解析设置项里的文本：每行 `歌名|歌手|BV号` 或 `歌名|BV号`，# 开头为注释 */
function parseOverrideLines(raw) {
  var list = [];
  String(raw == null ? '' : raw)
    .split(/\r?\n/)
    .forEach(function (line) {
      line = line.trim();
      if (!line || line.charAt(0) === '#') return;
      var parts = line.split('|').map(function (s) {
        return s.trim();
      });
      if (parts.length >= 3 && /^BV[0-9A-Za-z]{10}$/.test(parts[2])) {
        list.push({ title: parts[0], artist: parts[1], bvid: parts[2] });
      } else if (parts.length === 2 && /^BV[0-9A-Za-z]{10}$/.test(parts[1])) {
        list.push({ title: parts[0], artist: '', bvid: parts[1] });
      }
    });
  return list;
}

/** 用户设置里的指定优先于内置指定 */
function getOverrides() {
  var user = [];
  try {
    user = parseOverrideLines(getUserVars().manualOverrides);
  } catch (e) {
    user = [];
  }
  return user.concat(BUILTIN_OVERRIDES);
}

function findOverride(track) {
  var list = getOverrides();
  var nt = norm(track.title);
  var na = norm(track.artist);
  var first = norm(primaryArtist(track.artist)[0] || '');
  for (var i = 0; i < list.length; i++) {
    var o = list[i];
    if (norm(o.title) !== nt) continue;
    if (!o.artist) return o;
    var oa = norm(o.artist);
    if (na && (na.indexOf(oa) >= 0 || oa.indexOf(na) >= 0)) return o;
    if (first && (first === oa || oa.indexOf(first) >= 0 || first.indexOf(oa) >= 0)) return o;
  }
  return null;
}

/** 按指定 BV 号生成曲目（多 P 时选时长最接近原曲的一 P） */
async function itemFromOverride(track, ov, opts) {
  var view = await biliView(ov.bvid, null);
  var songSec = track.durationMs ? Math.round(track.durationMs / 1000) : 0;
  var pages = view.pages || [];
  var cid = view.cid;
  var pageTitle = '';
  var duration = view.duration || 0;
  if (pages.length > 1) {
    var best = pages[0];
    var bestDiff = Infinity;
    for (var i = 0; i < pages.length; i++) {
      var diff = songSec ? Math.abs(pages[i].duration - songSec) : 0;
      if (diff < bestDiff) {
        bestDiff = diff;
        best = pages[i];
      }
    }
    cid = best.cid;
    pageTitle = best.part || '';
    duration = best.duration;
  }
  return buildItem({
    bvid: ov.bvid,
    aid: view.aid || null,
    cid: cid,
    track: track,
    videoTitle: view.title || '',
    pageTitle: pageTitle,
    duration: duration,
    pic: view.pic || '',
    score: 100,
    manual: true,
    opts: opts,
  });
}

// ───────────────────────── 可视化选择的视频（右键「选择 B 站音源」） ─────────────────────────

var OVERRIDE_FILE = 'playlistout-bili-video-overrides.json';
var _videoOverrides = null;
var _electronApp = null;

async function getElectronApp() {
  if (_electronApp) return _electronApp;
  try {
    var e = require('electron');
    if (e && e.app) {
      _electronApp = e.app;
      return _electronApp;
    }
  } catch (err) {
    /* 沙箱内 require('electron') 可能不可用 */
  }
  try {
    var mod = await new Function('return import("module")')();
    var modRef = mod && mod.default ? mod.default : mod;
    if (modRef && typeof modRef._load === 'function') {
      var e2 = modRef._load('electron', null, false);
      if (e2 && e2.app) _electronApp = e2.app;
    }
  } catch (e3) {
    /* 移动端无 Node 模块 */
  }
  return _electronApp;
}

/** 覆盖文件路径：优先应用 userData 目录，退回系统临时目录 */
async function overrideFilePath() {
  var fs = await getFs();
  if (!fs || !_path) return '';
  try {
    var app = await getElectronApp();
    if (app && typeof app.getPath === 'function') {
      return _path.join(app.getPath('userData'), OVERRIDE_FILE);
    }
  } catch (e) {
    /* 落到 TEMP */
  }
  try {
    var proc = new Function('return typeof process !== "undefined" ? process : null')();
    var base = (proc && proc.env && (proc.env.TEMP || proc.env.TMP || proc.env.TMPDIR)) || '';
    return base ? _path.join(base, OVERRIDE_FILE) : '';
  } catch (e2) {
    return '';
  }
}

/** 插件自带的 KV 存储（沙箱提供，落在 userData/musicfree-plugin-storage） */
var OVERRIDE_STORE_KEY = 'video-overrides';
var _storage;
var _storageTried = false;

function getPluginStorage() {
  if (_storageTried) return _storage;
  _storageTried = true;
  try {
    _storage = require('@musicfree/storage') || require('musicfree/storage') || null;
  } catch (e) {
    _storage = null;
  }
  return _storage && typeof _storage.getItem === 'function' ? _storage : null;
}

async function loadVideoOverrides() {
  if (_videoOverrides) return _videoOverrides;
  _videoOverrides = {};

  // 优先用插件 KV 存储（应用沙箱里没有 fs）
  var st = getPluginStorage();
  if (st) {
    try {
      var raw = st.getItem(OVERRIDE_STORE_KEY);
      if (raw) {
        var parsedSt = JSON.parse(raw);
        if (parsedSt && typeof parsedSt === 'object') _videoOverrides = parsedSt;
      }
    } catch (e) {
      _videoOverrides = {};
    }
    return _videoOverrides;
  }

  // 退回文件方案（仅在有 fs 的环境可用，例如本地 Node 调试）
  var fs = await getFs();
  var file = await overrideFilePath();
  if (!fs || !file) return _videoOverrides;
  try {
    if (fs.existsSync(file)) {
      var parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object') _videoOverrides = parsed;
    }
  } catch (e2) {
    _videoOverrides = {};
  }
  return _videoOverrides;
}

async function saveVideoOverrides() {
  if (!_videoOverrides) return false;

  var st = getPluginStorage();
  if (st) {
    try {
      st.setItem(OVERRIDE_STORE_KEY, JSON.stringify(_videoOverrides));
      return true;
    } catch (e) {
      return false;
    }
  }

  var fs = await getFs();
  var file = await overrideFilePath();
  if (!fs || !file) return false;
  try {
    fs.writeFileSync(file, JSON.stringify(_videoOverrides), 'utf8');
    return true;
  } catch (e2) {
    return false;
  }
}

function overrideKey(title, artist) {
  return norm(title) + '|' + norm(artist);
}

/**
 * 一首歌可能对应多个查找键：平台+ID（改名后仍能命中）、歌名+歌手、以及历史遗留键。
 * 写入时所有键都存一份，查找时按顺序尝试。
 */
function overrideKeys(query) {
  var keys = [];
  if (query && query.platform != null && query.id != null && String(query.id) !== '') {
    keys.push('pid|' + String(query.platform) + '|' + String(query.id));
  }
  keys.push('ta|' + overrideKey(query && query.title, query && query.artist));
  keys.push(overrideKey(query && query.title, query && query.artist));
  return keys;
}

function findVideoOverride(query) {
  if (!_videoOverrides || !query) return null;
  if (typeof query === 'string') return null;
  var keys = overrideKeys(query);
  for (var i = 0; i < keys.length; i++) {
    if (_videoOverrides[keys[i]]) return _videoOverrides[keys[i]];
  }
  return null;
}

/** 搜索候选视频：返回 B 站搜索结果（标题 / UP 主 / 时长 / BV 号） */
async function searchCandidates(query) {
  var title = (query && query.title) || '';
  var artist = (query && query.artist) || '';
  if (!title) return [];
  var results = await biliSearch(title + (artist ? ' ' + artist : ''), 1);
  return results.slice(0, 20).map(function (v) {
    var pic = v.pic && String(v.pic).indexOf('//') === 0 ? 'https:' + v.pic : v.pic || '';
    return {
      bvid: v.bvid,
      aid: v.aid || null,
      title: decodeEntities(stripTags(v.title)),
      author: v.author || '',
      duration: durationToSec(v.duration),
      pic: pic,
      url: 'https://www.bilibili.com/video/' + v.bvid,
    };
  });
}

/** 指定某首歌使用哪个 B 站视频（多 P 时选时长最接近的一 P） */
async function setVideoOverride(payload) {
  if (!payload || !payload.title || !payload.bvid) throw new Error('参数不完整');
  var view = await biliView(payload.bvid, null);
  var songSec = payload.duration ? Math.round(payload.duration) : 0;
  var pages = view.pages || [];
  var cid = view.cid;
  var pageTitle = '';
  var duration = view.duration || 0;
  if (pages.length > 1) {
    var best = pages[0];
    var bestDiff = Infinity;
    for (var i = 0; i < pages.length; i++) {
      var diff = songSec ? Math.abs(pages[i].duration - songSec) : 0;
      if (diff < bestDiff) {
        bestDiff = diff;
        best = pages[i];
      }
    }
    cid = best.cid;
    pageTitle = best.part || '';
    duration = best.duration;
  }
  var entry = {
    bvid: payload.bvid,
    aid: view.aid || null,
    cid: cid,
    videoTitle: view.title || '',
    pageTitle: pageTitle,
    duration: duration,
    pic: view.pic || '',
    at: Date.now(),
  };
  await loadVideoOverrides();
  var keys = overrideKeys(payload);
  var prev = null;
  for (var k = 0; k < keys.length; k++) {
    if (_videoOverrides[keys[k]]) {
      prev = _videoOverrides[keys[k]];
      break;
    }
  }
  if (prev && prev.original) {
    // 多次更换视频时保留最初那份原始资料，方便「恢复自动匹配」还原
    entry.original = prev.original;
  } else if (payload.originalTitle || payload.originalArtwork || payload.originalAlbum) {
    entry.original = {
      title: payload.originalTitle || '',
      artwork: payload.originalArtwork || '',
      album: payload.originalAlbum || '',
    };
  }
  for (var w = 0; w < keys.length; w++) {
    _videoOverrides[keys[w]] = entry;
  }
  await saveVideoOverrides();
  return entry;
}

/** 清除某首歌的指定视频，恢复自动匹配 */
async function clearVideoOverride(payload) {
  if (!payload || !payload.title) return false;
  await loadVideoOverrides();
  var keys = overrideKeys(payload);
  var removed = false;
  for (var i = 0; i < keys.length; i++) {
    if (_videoOverrides[keys[i]]) {
      delete _videoOverrides[keys[i]];
      removed = true;
    }
  }
  if (removed) await saveVideoOverrides();
  return removed;
}

/** 查询某首歌当前指定的视频 */
async function getVideoOverride(query) {
  await loadVideoOverrides();
  return findVideoOverride(query);
}

// ── 分P选择 ──
// 分P选择存在插件记录里（而不是歌曲条目上）：播放器队列会把条目精简成 7 个字段，
// 挂在条目上的 cid / 标记会丢，存这里则始终能命中。

/** 指定某首歌播放视频的哪一P */
async function setPartOverride(payload) {
  if (!payload || !payload.cid) throw new Error('参数不完整');
  await loadVideoOverrides();
  var keys = overrideKeys(payload);
  var prev = null;
  for (var k = 0; k < keys.length; k++) {
    if (_videoOverrides[keys[k]]) {
      prev = _videoOverrides[keys[k]];
      break;
    }
  }
  var entry = prev ? Object.assign({}, prev) : { at: Date.now() };
  if (!entry.partOriginal) {
    // 第一次选分P前的展示资料，用于「恢复默认」
    entry.partOriginal = {
      title: payload.originalTitle || '',
      album: payload.originalAlbum || '',
    };
  }
  entry.partBvid = payload.bvid || entry.bvid || '';
  entry.partCid = payload.cid;
  entry.partIndex = payload.index || 0;
  entry.partTotal = payload.total || 0;
  entry.partTitle = payload.partTitle || '';
  entry.partAt = Date.now();
  for (var w = 0; w < keys.length; w++) {
    _videoOverrides[keys[w]] = entry;
  }
  await saveVideoOverrides();
  return entry;
}

/** 清除某首歌的分P选择，恢复默认（第一P） */
async function clearPartOverride(payload) {
  if (!payload) return false;
  await loadVideoOverrides();
  var keys = overrideKeys(payload);
  var changed = false;
  for (var i = 0; i < keys.length; i++) {
    var e = _videoOverrides[keys[i]];
    if (!e) continue;
    // 这条记录如果本来只是为分P建的（没有指定视频），整条删掉
    if (!e.videoTitle && !e.cid) {
      delete _videoOverrides[keys[i]];
    } else {
      delete e.partBvid;
      delete e.partCid;
      delete e.partIndex;
      delete e.partTotal;
      delete e.partTitle;
      delete e.partOriginal;
      delete e.partAt;
    }
    changed = true;
  }
  if (changed) await saveVideoOverrides();
  return changed;
}

/**
 * 顺序播放时的「下一段」：多P视频返回下一个分P；单P、已是最后一P或不知道当前是第几P时返回 null。
 * 返回的条目带 cid / 标题 / 专辑 / _biliPart，可直接播放；同时把选择记进插件。
 */
async function getNextPart(musicItem) {
  if (!musicItem) return null;
  var info;
  try {
    info = await getVideoParts(musicItem);
  } catch (e) {
    return null;
  }
  var parts = (info && info.parts) || [];
  if (parts.length <= 1) return null;

  var currentCid = (info.part && info.part.cid) || info.currentCid || musicItem.cid || null;
  var idx = -1;
  for (var i = 0; i < parts.length; i++) {
    if (String(parts[i].cid) === String(currentCid)) {
      idx = i;
      break;
    }
  }
  if (idx < 0 || idx >= parts.length - 1) return null;

  var next = parts[idx + 1];
  var total = parts.length;
  var base = {
    title: (info.original && info.original.title) || stripPartSuffix(musicItem.title),
    album: (info.original && info.original.album) || '',
    cid: currentCid,
  };
  var item = Object.assign({}, musicItem, {
    title: (base.title || '') + ' · P' + next.index + (next.title ? ' ' + next.title : ''),
    album: 'P' + next.index + '/' + total,
    cid: next.cid,
    _biliPart: { bvid: info.bvid, cid: next.cid, index: next.index, total: total, title: next.title },
    _biliPartBase: base,
  });

  // 记进插件：之后按分P歌名找歌词、再次展开时都以它为准
  try {
    await setPartOverride({
      platform: item.platform,
      id: String(item.id),
      title: item.title,
      artist: item.artist,
      bvid: info.bvid,
      cid: next.cid,
      index: next.index,
      total: total,
      partTitle: next.title,
      originalTitle: base.title,
      originalAlbum: base.album,
    });
  } catch (e2) {
    /* 记录失败不影响播放 */
  }
  return item;
}

// ───────────────────────── B 站音乐区热度（榜单） ─────────────────────────
// 参考 https://github.com/wood3n/biu 的「音乐推荐」页：
//   流行 → /x/centralization/interface/music/comprehensive/web/rank
//   新音乐 → /x/centralization/interface/new/music
//   音乐区 / 鬼畜区 → /x/web-interface/region/feed/rcmd（需要 WBI 签名）

var MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41,
  13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34,
  44, 52,
];

function getMixinKey(orig) {
  return MIXIN_KEY_ENC_TAB.map(function (n) {
    return orig.charAt(n);
  })
    .join('')
    .slice(0, 32);
}

function keyFromUrl(url) {
  if (!url) return '';
  return String(url).slice(String(url).lastIndexOf('/') + 1, String(url).lastIndexOf('.'));
}

var _wbiKeys = null;

/** 取 WBI 签名用的 img_key / sub_key（未登录也有） */
async function getWbiKeys() {
  if (_wbiKeys) return _wbiKeys;
  try {
    await ensureCookie();
    var res = await axios.get('https://api.bilibili.com/x/web-interface/nav', {
      headers: Object.assign({}, API_HEADERS, { cookie: cookieString() }),
      timeout: 15000,
    });
    var wbi = res && res.data && res.data.data && res.data.data.wbi_img;
    _wbiKeys = { img: keyFromUrl(wbi && wbi.img_url), sub: keyFromUrl(wbi && wbi.sub_url) };
  } catch (e) {
    _wbiKeys = { img: '', sub: '' };
  }
  return _wbiKeys;
}

/** 给参数加 WBI 签名（wts + w_rid） */
function wbiSign(params, keys) {
  if (!keys || !keys.img || !keys.sub) return params;
  var mixinKey = getMixinKey(keys.img + keys.sub);
  var all = Object.assign({}, params, { wts: Math.round(Date.now() / 1000) });
  var query = Object.keys(all)
    .filter(function (k) {
      return all[k] !== undefined && all[k] !== null;
    })
    .sort()
    .map(function (k) {
      return encodeURIComponent(k) + '=' + encodeURIComponent(String(all[k]).replace(/[!'()*]/g, ''));
    })
    .join('&');
  all.w_rid = CryptoJs.MD5(query + mixinKey).toString();
  return all;
}

/** 榜单里的条目转成可播放的歌曲（音源由本插件提供） */
function toBiliMusicItem(o) {
  var item = {
    id: o.cid ? String(o.cid) : String(o.bvid),
    bvid: o.bvid,
    title: o.title || '',
    artist: o.author || '未知歌手',
    album: o.album || '',
    artwork: o.cover || '',
    duration: o.duration || 0,
    platform: PLATFORM,
    _originPlatform: 'bilibili',
  };
  if (o.cid) item.cid = o.cid;
  if (o.aid) item.aid = o.aid;
  return item;
}

function mapRankItem(it) {
  var a = it.related_archive || {};
  return toBiliMusicItem({
    bvid: a.bvid || it.bvid,
    // 注意：related_archive.cid 实际是 aid，真正的视频 cid 是顶层的 it.cid
    cid: it.cid && String(it.cid) !== '0' ? it.cid : null,
    aid: it.aid || a.aid,
    title: a.title || it.music_title,
    author: a.username || it.author,
    album: it.album || a.fname || '',
    cover: a.cover || it.cover,
    duration: a.duration || 0,
  });
}

function mapNewMusicItem(it) {
  return toBiliMusicItem({
    bvid: it.bvid,
    cid: it.cid && String(it.cid) !== '0' ? it.cid : null,
    aid: it.aid,
    title: it.music_title,
    author: it.author,
    album: it.album || '',
    cover: it.cover,
    duration: 0,
  });
}

function mapRegionItem(it) {
  return toBiliMusicItem({
    bvid: it.bvid,
    cid: it.cid,
    aid: it.aid,
    title: it.title,
    author: it.author && it.author.name,
    cover: it.cover,
    duration: it.duration || 0,
  });
}

var TOPLISTS = [
  { id: 'bili-music-rank', title: '音乐综合榜', description: 'B 站音乐综合热度榜（流行）' },
  { id: 'bili-new-music', title: '新音乐榜', description: 'B 站新音乐推荐' },
  { id: 'bili-region-1003', title: '音乐区热门', description: '音乐区热门视频' },
  { id: 'bili-region-1007', title: '鬼畜区热门', description: '鬼畜区热门视频' },
];

async function getTopLists() {
  return [
    {
      title: 'B站音乐热度',
      data: TOPLISTS.map(function (t) {
        return { id: t.id, title: t.title, description: t.description };
      }),
    },
  ];
}

async function getTopListDetail(topListItem, page) {
  var id = String((topListItem && topListItem.id) || '');
  var pn = page || 1;
  var list = [];
  var isEnd = true;
  await ensureCookie();
  var headers = Object.assign({}, API_HEADERS, { cookie: cookieString() });

  if (id === 'bili-music-rank') {
    var r1 = await axios.get('https://api.bilibili.com/x/centralization/interface/music/comprehensive/web/rank', {
      headers: headers,
      params: { pn: pn, ps: 20, web_location: '333.1351' },
      timeout: 15000,
    });
    list = ((r1.data && r1.data.data && r1.data.data.list) || []).map(mapRankItem);
    isEnd = list.length < 20;
  } else if (id === 'bili-new-music') {
    var r2 = await axios.get('https://api.bilibili.com/x/centralization/interface/new/music', {
      headers: headers,
      params: { plat: 2, web_location: '333.1351' },
      timeout: 15000,
    });
    list = ((r2.data && r2.data.data && r2.data.data.list) || []).map(mapNewMusicItem);
    isEnd = true; // 该接口不分页
  } else if (id.indexOf('bili-region-') === 0) {
    var region = Number(id.replace('bili-region-', '')) || 1003;
    var params = wbiSign(
      { display_id: pn, request_cnt: 15, from_region: region, device: 'web', plat: 30, web_location: '333.40138' },
      await getWbiKeys(),
    );
    var r3 = await axios.get('https://api.bilibili.com/x/web-interface/region/feed/rcmd', {
      headers: headers,
      params: params,
      timeout: 15000,
    });
    list = ((r3.data && r3.data.data && r3.data.data.archives) || []).map(function (it) {
      return tagRegion(mapRegionItem(it), region);
    });
    isEnd = list.length < 15;
  } else {
    throw new Error('未知的榜单：' + id);
  }

  return { isEnd: isEnd, musicList: list };
}

// ───────────────────────── B 站音乐推荐（可视化页面用） ─────────────────────────
// 与榜单同一批接口，但额外带上封面 / 播放量 / UP 主等展示字段，供卡片网格渲染。

/** 推荐条目：既是可播放的歌曲，也带展示字段 */
function toHotItem(o) {
  var item = toBiliMusicItem({
    bvid: o.bvid,
    cid: o.cid,
    aid: o.aid,
    title: o.title,
    author: o.author,
    album: o.album || '',
    cover: o.cover,
    duration: o.duration || 0,
  });
  if (o.playCount != null) item.playCount = o.playCount;
  if (o.authorMid != null) item.authorMid = o.authorMid;
  if (o.date) item.date = o.date;
  return item;
}

/** 标记所属分区；鬼畜区的条目不匹配歌词 */
function tagRegion(item, region) {
  if (item && region) item._biliRegion = Number(region) === 1007 ? 'guichu' : 'music';
  return item;
}

/**
 * 推荐流：tab = music（音乐区）/ guichu（鬼畜区）/ pop（音乐综合榜）
 * @returns {{list: object[], isEnd: boolean}}
 */
async function getBiliHot(query) {
  var tab = (query && query.tab) || 'music';
  var pn = (query && query.page) || 1;
  await ensureCookie();
  var headers = Object.assign({}, API_HEADERS, { cookie: cookieString() });

  if (tab === 'pop') {
    var r1 = await axios.get('https://api.bilibili.com/x/centralization/interface/music/comprehensive/web/rank', {
      headers: headers,
      params: { pn: pn, ps: 20, web_location: '333.1351' },
      timeout: 15000,
    });
    var list1 = ((r1.data && r1.data.data && r1.data.data.list) || []).map(function (it) {
      var a = it.related_archive || {};
      return toHotItem({
        bvid: a.bvid || it.bvid,
        // related_archive.cid 实际是 aid，真正的 cid 是顶层 it.cid
        cid: it.cid && String(it.cid) !== '0' ? it.cid : null,
        aid: it.aid || a.aid,
        title: a.title || it.music_title,
        author: a.username || it.author,
        album: it.album || a.fname || '',
        cover: a.cover || it.cover,
        duration: a.duration || 0,
        playCount: a.vv_count,
        authorMid: a.uid,
      });
    });
    return { list: list1, isEnd: list1.length < 20 };
  }

  var region = tab === 'guichu' ? 1007 : 1003;
  var params = wbiSign(
    { display_id: pn, request_cnt: 15, from_region: region, device: 'web', plat: 30, web_location: '333.40138' },
    await getWbiKeys(),
  );
  var r2 = await axios.get('https://api.bilibili.com/x/web-interface/region/feed/rcmd', {
    headers: headers,
    params: params,
    timeout: 15000,
  });
  var list2 = ((r2.data && r2.data.data && r2.data.data.archives) || []).map(function (it) {
    return tagRegion(
      toHotItem({
        bvid: it.bvid,
        cid: it.cid,
        aid: it.aid,
        title: it.title,
        author: it.author && it.author.name,
        cover: it.cover,
        duration: it.duration || 0,
        playCount: it.stat && it.stat.view,
        authorMid: it.author && it.author.mid,
      }),
      region,
    );
  });
  return { list: list2, isEnd: list2.length < 15 };
}

/** 新歌速递：banner + 新音乐合并去重 */
async function getBiliNewMusic() {
  await ensureCookie();
  var headers = Object.assign({}, API_HEADERS, { cookie: cookieString() });
  var out = [];
  var seen = {};

  function push(o) {
    var key = o.bvid || o.title;
    if (!key || seen[key]) return;
    seen[key] = true;
    out.push(toHotItem(o));
  }

  try {
    var b = await axios.get('https://api.bilibili.com/x/centralization/interface/new/music/banner', {
      headers: headers,
      params: { web_location: '333.1351' },
      timeout: 15000,
    });
    ((b.data && b.data.data && b.data.data.list) || []).forEach(function (it) {
      push({
        bvid: it.bvid,
        cid: it.cid && String(it.cid) !== '0' ? it.cid : null,
        aid: it.aid,
        title: it.archive_title,
        author: it.author,
        cover: it.cover,
        duration: 0,
        date: it.publish_time ? String(it.publish_time).slice(0, 10) : '',
      });
    });
  } catch (e) {
    /* banner 失败不影响新音乐列表 */
  }

  try {
    var n = await axios.get('https://api.bilibili.com/x/centralization/interface/new/music', {
      headers: headers,
      params: { plat: 2, web_location: '333.1351' },
      timeout: 15000,
    });
    ((n.data && n.data.data && n.data.data.list) || []).forEach(function (it) {
      push({
        bvid: it.bvid,
        cid: it.cid && String(it.cid) !== '0' ? it.cid : null,
        aid: it.aid,
        title: it.music_title,
        author: it.author,
        album: it.album || '',
        cover: it.cover,
        duration: 0,
        playCount: it.total_vv,
        date: it.publish_time ? String(it.publish_time).slice(0, 10) : '',
      });
    });
  } catch (e2) {
    /* 新音乐失败时返回已拿到的 banner 数据 */
  }

  return { list: out };
}

/**
 * 搜索 B 站视频（MusicFree 搜索页「音乐」类型）
 * 返回的条目由本插件提供音源，封面 / 播放量 / 时长等字段供卡片网格展示。
 */
async function search(query, page, type) {
  if (type && type !== 'music') return { isEnd: true, data: [] };
  var results = await biliSearch(String(query || ''), page || 1);
  var data = results.map(function (v) {
    return toHotItem({
      bvid: v.bvid,
      // 搜索结果不带 cid，取流时由 getMediaSource 查视频详情补齐
      cid: null,
      aid: v.aid,
      title: decodeEntities(stripTags(v.title)),
      author: v.author,
      cover: v.pic && String(v.pic).indexOf('//') === 0 ? 'https:' + v.pic : v.pic || '',
      duration: durationToSec(v.duration),
      playCount: typeof v.play === 'number' ? v.play : undefined,
      authorMid: v.mid,
    });
  });
  return { isEnd: data.length < 20, data: data };
}

async function resolveTrack(track, opts, stats) {
  if (!track || !track.title) return null;

  var direct = fromBilibiliTrack(track, opts);
  if (direct) {
    stats.direct++;
    return direct;
  }

  // 手动指定优先于缓存与搜索：永久固定，不受缓存过期和搜索结果变化影响
  var ov = findOverride(track);
  if (ov) {
    try {
      var ovItem = await itemFromOverride(track, ov, opts);
      stats.override = (stats.override || 0) + 1;
      return ovItem;
    } catch (e) {
      // 指定的视频取不到详情时退回正常流程
    }
  }

  // 可视化选择的视频（右键「选择 B 站音源」）同样优先
  var picked = findVideoOverride(track);
  if (picked) {
    try {
      var pickedItem = await itemFromOverride(track, picked, opts);
      stats.override = (stats.override || 0) + 1;
      return pickedItem;
    } catch (e2) {
      // 取不到详情时退回正常流程
    }
  }

  var cached = readCache(track);
  if (cached && cached.bvid) {
    stats.cached++;
    return buildItem({
      bvid: cached.bvid,
      aid: cached.aid || null,
      cid: cached.cid || null,
      track: track,
      videoTitle: cached.videoTitle || '',
      pageTitle: cached.pageTitle || '',
      duration: cached.duration || 0,
      pic: cached.pic || '',
      score: cached.score,
      opts: opts,
    });
  }

  var artists = primaryArtist(track.artist);
  var keywords = [];
  var k1 = track.title + (artists.length ? ' ' + artists[0] : '') + (opts.keywordSuffix ? ' ' + opts.keywordSuffix : '');
  keywords.push(k1);
  if (artists.length) keywords.push(track.title + ' ' + artists[0]);
  keywords.push(track.title + (opts.keywordSuffix ? ' ' + opts.keywordSuffix : ''));

  var best = null;
  var lastGate = '';
  for (var k = 0; k < keywords.length; k++) {
    if (k > 0 && keywords[k] === keywords[k - 1]) continue;
    var results;
    try {
      results = await biliSearch(keywords[k], 1);
    } catch (e) {
      stats.failed++;
      return null;
    }
    if (!results.length) continue;
    var picked = await pickBest(track, results, opts);
    if (picked.best && picked.best.score >= opts.minScore) {
      best = picked.best;
      break;
    }
    if (picked.gate) lastGate = picked.gate;
    // 已有候选通过门槛但分数不足：不再放宽关键词，避免过多请求
    if (picked.passedGate) {
      if (picked.best && (!best || picked.best.score > best.score)) best = picked.best;
      break;
    }
  }

  if (!best || best.score < opts.minScore) {
    stats.unmatched++;
    try {
      console.log('[' + PLATFORM + '] 未匹配：' + track.title + ' - ' + (track.artist || '') + (lastGate ? '（' + lastGate + '）' : ''));
    } catch (e2) {
      /* ignore */
    }
    return null;
  }

  writeCache(track, {
    bvid: best.bvid,
    aid: best.aid,
    cid: best.cid,
    videoTitle: best.videoTitle,
    pageTitle: best.pageTitle,
    duration: best.duration,
    pic: best.pic,
    score: best.score,
  });
  stats.searched++;
  return buildItem({
    bvid: best.bvid,
    aid: best.aid,
    cid: best.cid,
    track: track,
    videoTitle: best.videoTitle,
    pageTitle: best.pageTitle,
    duration: best.duration,
    pic: best.pic,
    score: best.score,
    opts: opts,
  });
}

/** 生成交给 bilibili 插件播放的曲目 */
function buildItem(info) {
  var track = info.track;
  var bvid = info.bvid;
  var cid = info.cid || null;
  var songSec = track.durationMs ? Math.round(track.durationMs / 1000) : 0;
  var item = {
    id: cid != null ? String(cid) : String(bvid),
    aid: info.aid || undefined,
    bvid: bvid,
    cid: cid != null ? cid : undefined,
    title: track.title,
    artist: track.artist || '未知歌手',
    album: info.pageTitle ? info.videoTitle + ' · ' + info.pageTitle : info.videoTitle || track.album || '',
    artwork: info.pic || track.coverUrl || '',
    duration: songSec || info.duration || 0,
    platform: info.opts.routeSelf ? PLATFORM : BILI_PLATFORM,
    _originPlatform: BILI_PLATFORM,
    _playlistout: {
      originalId: track.id || '',
      originalPlatform: track.platform || '',
      originalAlbum: track.album || '',
      sourceUrl: track.sourceUrl || '',
      bvid: bvid,
      cid: cid,
      videoTitle: info.videoTitle || '',
      pageTitle: info.pageTitle || '',
      score: info.score,
      manual: info.manual ? true : undefined,
    },
  };
  if (!item.aid) delete item.aid;
  if (item.cid == null) delete item.cid;
  protectPlatform(item, item.platform);
  return item;
}

/**
 * MusicFree 宿主导入后会用 resetMediaItem(item, plugin.name) 把 platform 改写成本插件名，
 * 这里拦截「本插件名」的写入，保证播放请求仍然分发给 bilibili 插件。
 */
function protectPlatform(item, initialPlatform) {
  var current = initialPlatform || PLATFORM;
  try {
    Object.defineProperty(item, 'platform', {
      enumerable: true,
      configurable: true,
      get: function () {
        return current;
      },
      set: function (val) {
        if (!val) return;
        if (val === PLATFORM) return;
        current = val;
      },
    });
  } catch (e) {
    item.platform = current;
  }
  return item;
}

// ───────────────────────── 并发控制 ─────────────────────────

async function mapLimit(items, limit, worker) {
  var results = new Array(items.length);
  var index = 0;
  async function runner() {
    while (index < items.length) {
      var i = index++;
      try {
        results[i] = await worker(items[i], i);
      } catch (e) {
        results[i] = null;
      }
    }
  }
  var runners = [];
  for (var r = 0; r < Math.min(limit, items.length); r++) runners.push(runner());
  await Promise.all(runners);
  return results;
}

// ───────────────────────── 输入读取 ─────────────────────────

async function readInput(urlLike) {
  var text = String(urlLike == null ? '' : urlLike).trim();
  text = text.replace(/^["']|["']$/g, '');
  if (!text) {
    throw new Error('请输入 PlaylistOut 导出的 JSON 文件路径、JSON 直链，或直接粘贴 JSON 内容');
  }
  if (/^https?:\/\//i.test(text)) {
    var res = await axios.get(text, { timeout: 30000, headers: { 'User-Agent': UA } });
    var data = res && res.data;
    return typeof data === 'string' ? data : JSON.stringify(data);
  }
  if (text.charAt(0) === '{' || text.charAt(0) === '[') return text;

  var fs = await getFs();
  if (!fs) {
    throw new Error('当前环境无法读取本地文件，请改用 JSON 直链或直接粘贴 JSON 内容');
  }
  if (!fs.existsSync(text)) {
    throw new Error('找不到文件：' + text);
  }
  return fs.readFileSync(text, 'utf8');
}

// ───────────────────────── 导出方法 ─────────────────────────

/** 本插件导出的条目 → 可直接播放的歌曲（已经匹配好 B 站视频，不用再搜） */
function toImportedItem(t) {
  if (!t || !t.title) return null;
  var item = {
    id: t.cid ? String(t.cid) : String(t.bvid || t.id || ''),
    bvid: t.bvid || '',
    title: String(t.title),
    artist: t.artist || '未知歌手',
    album: t.album || '',
    artwork: t.artwork || '',
    duration: t.duration || 0,
    platform: PLATFORM,
    _originPlatform: 'bilibili',
  };
  if (!item.id) return null;
  if (t.cid) item.cid = t.cid;
  if (t.aid) item.aid = t.aid;
  // 原平台信息（歌词用）与分P信息原样带上
  if (t._playlistout) item._playlistout = t._playlistout;
  if (t._biliPart) item._biliPart = t._biliPart;
  return item;
}

async function importMusicSheet(urlLike) {
  var opts = getOptions();
  var raw = await readInput(urlLike);
  var parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error('JSON 解析失败：' + e.message);
  }

  // 本插件导出的歌单：条目已经匹配好 B 站视频，直接导入（并恢复「指定视频 / 分P」记录）
  if (parsed && parsed._playlistoutBili && Array.isArray(parsed.tracks)) {
    await loadVideoOverrides();
    if (parsed.overrides && typeof parsed.overrides === 'object') {
      var changed = false;
      Object.keys(parsed.overrides).forEach(function (k) {
        if (!_videoOverrides[k]) {
          _videoOverrides[k] = parsed.overrides[k];
          changed = true;
        }
      });
      if (changed) await saveVideoOverrides();
    }
    return parsed.tracks
      .map(toImportedItem)
      .filter(function (it) {
        return !!it;
      });
  }

  var tracks = extractTracks(parsed);
  if (!tracks) throw new Error('未在 JSON 中找到歌曲列表（tracks）');
  if (!tracks.length) throw new Error('JSON 中没有任何歌曲');

  await loadCache();
  await loadVideoOverrides();
  var stats = { direct: 0, cached: 0, searched: 0, unmatched: 0, failed: 0, override: 0 };
  var items = await mapLimit(tracks, opts.concurrency, function (track) {
    return resolveTrack(track, opts, stats);
  });
  await saveCache();

  var out = items.filter(function (it) {
    return !!it;
  });
  try {
    console.log(
      '[' +
        PLATFORM +
        '] 共 ' +
        tracks.length +
        ' 首 → 成功 ' +
        out.length +
        ' 首（手动指定 ' +
        (stats.override || 0) +
        '，直接复用 ' +
        stats.direct +
        '，缓存 ' +
        stats.cached +
        '，新搜索 ' +
        stats.searched +
        '，未匹配 ' +
        stats.unmatched +
        '，请求失败 ' +
        stats.failed +
        '）'
    );
  } catch (e) {
    /* ignore */
  }
  if (!out.length) {
    throw new Error('没有任何歌曲匹配到 B 站视频，请调低插件设置中的「最低匹配分」或调整关键词');
  }
  return out;
}

async function importMusicItem(urlLike) {
  var opts = getOptions();
  var text = String(urlLike == null ? '' : urlLike).trim();
  var bv = text.match(/BV[0-9A-Za-z]{10}/);
  if (bv) {
    var view = await biliView(bv[0], null);
    var track = {
      title: view.title,
      artist: (view.owner && view.owner.name) || '未知歌手',
      durationMs: (view.duration || 0) * 1000,
      id: bv[0],
      platform: BILI_PLATFORM,
      bilibili: { bvid: bv[0], cid: view.cid },
    };
    return fromBilibiliTrack(track, opts);
  }
  // 其余情况按「歌名 - 歌手」或 JSON 单曲处理
  var trackObj = null;
  if (text.charAt(0) === '{') {
    try {
      trackObj = JSON.parse(text);
    } catch (e) {
      trackObj = null;
    }
  }
  if (!trackObj) {
    var parts = text.split(/\s+-\s+|\s*[-—]\s*/);
    trackObj = { title: parts[0] || text, artist: parts.slice(1).join(', ') || '' };
  }
  await loadCache();
  await loadVideoOverrides();
  var stats = { direct: 0, cached: 0, searched: 0, unmatched: 0, failed: 0 };
  var item = await resolveTrack(trackObj, opts, stats);
  await saveCache();
  if (!item) throw new Error('未匹配到 B 站视频');
  return item;
}

/** 视频详情缓存：分P列表很少变，缓存 30 分钟，避免「下一段」每次都请求被 B 站限流 */
var _viewCache = {};
var VIEW_CACHE_TTL = 30 * 60 * 1000;

async function getCachedView(bvid, aid) {
  var key = bvid || 'av' + aid;
  var hit = _viewCache[key];
  if (hit && Date.now() - hit.at < VIEW_CACHE_TTL) return hit.view;
  var view = await biliView(bvid, aid);
  _viewCache[key] = { at: Date.now(), view: view };
  return view;
}

/** 视频的分P列表（供界面选择） */
async function getVideoParts(musicItem) {
  var bvid = musicItem && (musicItem.bvid || (musicItem._playlistout && musicItem._playlistout.bvid));
  var aid = musicItem && musicItem.aid;

  await loadVideoOverrides();
  var picked = findVideoOverride(musicItem);
  if (picked && picked.bvid) {
    bvid = picked.bvid;
    aid = picked.aid || aid;
  }
  // 条目被精简后可能没有 bvid：用记录里的视频 ID 兜底
  if (!bvid && !aid && picked && (picked.partBvid || picked.bvid)) {
    bvid = picked.partBvid || picked.bvid;
  }
  if (!bvid && !aid) throw new Error('没有可用的视频 ID');

  var view = await getCachedView(bvid, aid);
  var itemPart = musicItem && musicItem._biliPart;
  var part = null;
  if (picked && picked.partCid) {
    part = {
      cid: picked.partCid,
      index: picked.partIndex || 0,
      total: picked.partTotal || 0,
      title: picked.partTitle || '',
      bvid: picked.partBvid || bvid,
    };
  } else if (itemPart && itemPart.cid) {
    part = {
      cid: itemPart.cid,
      index: itemPart.index || 0,
      total: itemPart.total || 0,
      title: itemPart.title || '',
      bvid: itemPart.bvid || bvid,
    };
  }

  return {
    bvid: view.bvid || bvid,
    title: view.title || '',
    currentCid: part ? part.cid : (picked && picked.cid) || (musicItem && musicItem.cid) || view.cid || null,
    part: part,
    original: (picked && picked.partOriginal) || null,
    parts: (view.pages || []).map(function (p, i) {
      return { cid: p.cid, index: i + 1, title: p.part || '', duration: p.duration || 0 };
    }),
  };
}

/** 自用取流（routeMode=self 或 bilibili 插件不可用时使用） */
async function getMediaSource(musicItem, quality) {
  var bvid = musicItem && (musicItem.bvid || (musicItem._playlistout && musicItem._playlistout.bvid));
  var aid = musicItem && musicItem.aid;
  var cid = musicItem && musicItem.cid;

  await loadVideoOverrides();
  var picked = findVideoOverride(musicItem);

  // 条目被播放器精简后可能没有 bvid：用记录里的视频 ID 兜底
  if (!bvid && !aid && picked && (picked.partBvid || picked.bvid)) {
    bvid = picked.partBvid || picked.bvid;
  }
  if (!bvid && !aid) return null;

  // 可视化选择的视频优先于曲目自带的 bvid / cid
  if (picked && picked.bvid) {
    bvid = picked.bvid;
    aid = picked.aid || aid;
    cid = picked.cid || cid;
  }

  // 手动选择的分P优先（前提是它属于当前这个视频）
  var partCid = (picked && picked.partCid) || (musicItem && musicItem._biliPart && musicItem._biliPart.cid) || null;
  var partBvid = (picked && picked.partBvid) || (musicItem && musicItem._biliPart && musicItem._biliPart.bvid) || '';
  if (partCid && (!partBvid || !bvid || partBvid === bvid)) {
    cid = partCid;
  }

  if (!cid) {
    var view = await biliView(bvid, aid);
    cid = view.cid;
  }
  var params = bvid ? { bvid: bvid } : { aid: aid };
  params.cid = cid;
  params.fnval = 16;
  var res = await axios.get('https://api.bilibili.com/x/player/playurl', {
    headers: API_HEADERS,
    params: params,
    timeout: 20000,
  });
  var data = res && res.data && res.data.data;
  if (!data) throw new Error('B站取流失败 code=' + (res && res.data && res.data.code));
  var url = '';
  if (data.dash && data.dash.audio && data.dash.audio.length) {
    var audios = data.dash.audio.slice().sort(function (a, b) {
      return a.bandwidth - b.bandwidth;
    });
    var len = audios.length;
    var idx = len - 1;
    if (quality === 'low') idx = 0;
    else if (quality === 'standard') idx = Math.min(1, len - 1);
    else if (quality === 'high') idx = Math.min(2, len - 1);
    url = (audios[idx] && audios[idx].baseUrl) || audios[len - 1].baseUrl;
  } else if (data.durl && data.durl.length) {
    url = data.durl[0].url;
  }
  if (!url) return null;
  var host = url.substring(url.indexOf('//') + 2);
  return {
    url: url,
    headers: {
      'user-agent': UA,
      accept: '*/*',
      host: host.substring(0, host.indexOf('/')),
      referer: 'https://www.bilibili.com/video/' + (bvid || 'av' + aid),
    },
  };
}

// ───────────────────────── 歌词 ─────────────────────────

var _lyricCache = {};

/** QQ 音乐官方歌词接口（nobase64=1 返回明文 LRC；trans 为官方翻译，多数歌曲为空） */
async function qqLyricFull(mid) {
  if (!mid) return null;
  try {
    var res = await axios.get(
      'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' +
        encodeURIComponent(mid) +
        '&format=json&nobase64=1',
      { timeout: 5000, headers: { 'User-Agent': UA, Referer: 'https://y.qq.com' } }
    );
    var d = (res && res.data) || {};
    var lrc = typeof d.lyric === 'string' ? d.lyric : '';
    var trans = typeof d.trans === 'string' ? d.trans : '';
    if (lrc.trim() && lrc.indexOf('[') >= 0) {
      return { lyric: lrc, trans: trans.trim() && trans.indexOf('[') >= 0 ? trans : '' };
    }
  } catch (e) {
    /* 落到下一个通道 */
  }
  return null;
}

/** 网易云官方歌词接口（tlyric 为翻译） */
async function neteaseLyricFull(id) {
  if (!id) return null;
  try {
    var res = await axios.get(
      'https://music.163.com/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=1&kv=1&tv=-1',
      { timeout: 5000, headers: { 'User-Agent': UA, Referer: 'https://music.163.com/' } }
    );
    var d = (res && res.data) || {};
    var lrc = d.lrc && typeof d.lrc.lyric === 'string' ? d.lrc.lyric : '';
    var trans = d.tlyric && typeof d.tlyric.lyric === 'string' ? d.tlyric.lyric : '';
    if (lrc.trim() && lrc.indexOf('[') >= 0) {
      return { lyric: lrc, trans: trans.trim() && trans.indexOf('[') >= 0 ? trans : '' };
    }
  } catch (e) {
    /* 落到下一个通道 */
  }
  return null;
}

/** 用歌名 + 歌手在 QQ 音乐搜 songmid，返回匹配分最高的候选 */
async function qqSearchBest(title, artist) {
  if (!title) return null;
  try {
    var key = title + (artist ? ' ' + artist : '');
    var res = await axios.get(
      'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=' + encodeURIComponent(key) + '&format=json',
      { timeout: 5000, headers: { 'User-Agent': UA, Referer: 'https://y.qq.com' } }
    );
    var list = res && res.data && res.data.data && res.data.data.song && res.data.data.song.itemlist;
    if (!list || !list.length) return null;
    var st = norm(title);
    var sa = norm(artist);
    var best = null;
    var bestScore = -1;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var s = 0;
      var nt = norm(it.name);
      if (nt === st) s += 3;
      else if (nt.indexOf(st) >= 0 || st.indexOf(nt) >= 0) s += 1;
      var singer = it.singer && it.singer.name ? norm(it.singer.name) : '';
      if (sa && singer && (singer.indexOf(sa) >= 0 || sa.indexOf(singer) >= 0)) s += 2;
      if (s > bestScore) {
        bestScore = s;
        best = it;
      }
    }
    return best && best.mid ? { id: best.mid, score: bestScore } : null;
  } catch (e) {
    return null;
  }
}

/** 用歌名 + 歌手在网易云搜歌曲 id，返回匹配分最高的候选（QQ 音乐搜不到时的第二来源） */
async function neteaseSearchBest(title, artist) {
  if (!title) return null;
  try {
    var res = await axios.get('https://music.163.com/api/search/get', {
      params: { s: title + (artist ? ' ' + artist : ''), type: 1, limit: 8, offset: 0 },
      timeout: 5000,
      headers: { 'User-Agent': UA, Referer: 'https://music.163.com/', Cookie: 'appver=2.0.2' },
    });
    var songs = (res && res.data && res.data.result && res.data.result.songs) || [];
    if (!songs.length) return null;
    var st = norm(title);
    var sa = norm(artist);
    var best = null;
    var bestScore = -1;
    for (var i = 0; i < songs.length; i++) {
      var it = songs[i];
      var s = 0;
      var nt = norm(it.name);
      if (nt === st) s += 3;
      else if (nt.indexOf(st) >= 0 || st.indexOf(nt) >= 0) s += 1;
      var artists = (it.artists || it.ar || [])
        .map(function (a) {
          return norm(a.name);
        })
        .join('');
      if (sa && artists && (artists.indexOf(sa) >= 0 || sa.indexOf(artists) >= 0)) s += 2;
      if (s > bestScore) {
        bestScore = s;
        best = it;
      }
    }
    return best && best.id ? { id: best.id, score: bestScore } : null;
  } catch (e) {
    return null;
  }
}

/** 标题里常见的与歌名无关的词 */
var TITLE_NOISE =
  /(无损音质|无损|hi-?res|高音质|音质|4k|60fps|1080p|2160p|高清|画质|修复版?|重制版?|完整版|纯享版?|动态歌词|官方版?|官方|mv|现场版?|现场|翻唱版?|翻唱|伴奏版?|伴奏|试听版?|试听|合集|盘点|排行|榜|热歌|热门|推荐|安利|循环播放|后台播放|循环|单曲|歌词|字幕|双语|中字|高燃|神级|神曲|梗曲|洗脑|百万豪装|录音棚|大声听|纯音乐|珍藏|收藏|歌单|精选|私藏|宝藏|冷门|小众|上册|下册|变速|降调|升调|剪辑|混剪|片段|点赞|关注|不迷路|强烈推荐|建议收藏|必听)/gi;

/** 去掉【】[]（）《》等装饰与分隔符 */
function stripDecorations(text) {
  return String(text == null ? '' : text)
    .replace(/【[^】]*】/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/（[^）]*）/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/《[^》]*》/g, ' ')
    .replace(/[｜|｜]/g, ' ')
    .replace(/["'“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 去掉曲目前的序号：007. / 07. / 01 - */
function stripTrackNumber(text) {
  return String(text == null ? '' : text)
    .replace(/^\s*\d{1,3}\s*[.、．)）]\s*/, '')
    .replace(/^\s*\d{1,3}\s+[-–—]?\s*/, '')
    .trim();
}

/** 去掉标题里的分P后缀（· P7 07.发如雪） */
function stripPartSuffix(title) {
  return String(title == null ? '' : title)
    .replace(/\s*·\s*P\d+\s*.+$/, '')
    .trim();
}

/** 取条目对应的分P标题：条目上的标记 → 插件记录 → 标题后缀 */
async function getPartTitle(musicItem) {
  if (!musicItem) return '';
  var it = musicItem._biliPart;
  if (it && it.title) return String(it.title);
  try {
    await loadVideoOverrides();
    var picked = findVideoOverride(musicItem);
    if (picked && picked.partTitle) return String(picked.partTitle);
  } catch (e) {
    /* 读不到记录就退回标题解析 */
  }
  var m = String(musicItem.title || '').match(/·\s*P\d+\s+(.+)$/);
  return m ? String(m[1]).trim() : '';
}

/**
 * 从 B 站视频标题里猜出若干组「歌名 + 歌手」候选，用于搜歌词。
 * 书名号里的内容最可信，其次是去掉装饰后按「-」拆开的片段，最后才是整条标题。
 */
function buildLyricSearchCandidates(videoTitle, upName) {
  var raw = stripTrackNumber(String(videoTitle || ''));
  var out = [];
  var seen = {};
  function push(title, artist) {
    title = String(title || '').trim();
    artist = String(artist || '').trim();
    if (!title || title.length < 2) return;
    var k = norm(title) + '|' + norm(artist);
    if (seen[k]) return;
    seen[k] = true;
    out.push({ title: title, artist: artist });
  }

  // 1) 《》里的内容最可能是歌名
  var books = [];
  raw.replace(/《([^》]{1,40})》/g, function (m, g) {
    books.push(String(g).trim());
    return m;
  });
  books.forEach(function (b) {
    push(b, '');
  });

  // 2) 去掉装饰后的正文，按 - / · 拆段
  var stripped = stripDecorations(raw);
  var parts = stripped
    .split(/\s+[-–—]\s+|\s*[-–—]\s*|\s+·\s+/)
    .map(function (p) {
      return p.trim();
    })
    .filter(function (p) {
      return !!p;
    });
  if (parts.length >= 2) {
    push(parts[0], parts[1]);
    push(parts[1], parts[0]);
    books.forEach(function (b) {
      parts.forEach(function (p) {
        if (norm(p) !== norm(b)) push(b, p);
      });
    });
  } else if (parts.length === 1) {
    push(parts[0], '');
    books.forEach(function (b) {
      if (norm(b) !== norm(parts[0])) push(b, '');
    });
  }

  // 3) 再去掉常见噪声词后试一次（含逐段去噪）
  var deNoised = stripped
    .replace(TITLE_NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (deNoised && deNoised !== stripped) {
    push(deNoised, '');
    var dnParts = deNoised
      .split(/\s+[-–—]\s+|\s*[-–—]\s*/)
      .map(function (p) {
        return p.trim();
      })
      .filter(function (p) {
        return !!p;
      });
    if (dnParts.length >= 2) {
      push(dnParts[0], dnParts[1]);
      push(dnParts[1], dnParts[0]);
    }
  }
  if (parts.length >= 2) {
    var partClean = parts.map(function (p) {
      return p
        .replace(TITLE_NOISE, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    });
    push(partClean[0], partClean[1]);
    push(partClean[1], partClean[0]);
  }

  // 4) 整条标题兜底
  push(stripped, upName);
  push(raw, upName);
  return out;
}

// ───────────────────────── 歌词解析与翻译 ─────────────────────────

/** 解析 LRC → [{time(ms), text}]，只保留带时间戳且有文字的行 */
function parseLrc(lrc) {
  var out = [];
  String(lrc == null ? '' : lrc)
    .split(/\r?\n/)
    .forEach(function (line) {
      var text = String(line).trim();
      if (!text) return;
      var times = [];
      var rest = text.replace(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, function (m, mm, ss, frac) {
        var ms = (parseInt(mm, 10) * 60 + parseInt(ss, 10)) * 1000;
        if (frac) {
          if (frac.length === 3) ms += parseInt(frac, 10);
          else if (frac.length === 2) ms += parseInt(frac, 10) * 10;
          else ms += parseInt(frac, 10) * 100;
        }
        times.push(ms);
        return '';
      });
      rest = rest.trim();
      if (!times.length || !rest) return; // 元信息行（[ti:] 等）或空行
      times.forEach(function (t) {
        out.push({ time: t, text: rest });
      });
    });
  out.sort(function (a, b) {
    return a.time - b.time;
  });
  return out;
}

function fmtLrcTime(ms) {
  var total = Math.max(0, Math.round(ms));
  var m = Math.floor(total / 60000);
  var s = Math.floor((total % 60000) / 1000);
  var cs = Math.floor((total % 1000) / 10);
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s + '.' + (cs < 10 ? '0' : '') + cs;
}

function buildLrc(lines) {
  return lines
    .map(function (l) {
      return '[' + fmtLrcTime(l.time) + ']' + l.text;
    })
    .join('\n');
}

/** 判断歌词是否需要翻译：含假名/谚文，或拉丁字母明显多于汉字 */
function looksForeign(text) {
  var t = String(text == null ? '' : text);
  var kana = (t.match(/[\u3040-\u309f\u30a0-\u30ff]/g) || []).length;
  var hangul = (t.match(/[\uac00-\ud7af]/g) || []).length;
  var latin = (t.match(/[A-Za-z]/g) || []).length;
  var han = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (kana + hangul > 0) return true;
  if (latin > 0 && latin > han * 2) return true;
  return false;
}

/** 按歌名 + 歌手在网易云搜歌曲，取最匹配的一条 */
async function neteaseSearchSong(title, artist, songSec) {
  if (!title) return null;
  try {
    var res = await axios.get('https://music.163.com/api/search/get', {
      params: { s: title + (artist ? ' ' + artist : ''), type: 1, limit: 8, offset: 0 },
      timeout: 10000,
      headers: { 'User-Agent': UA, Referer: 'https://music.163.com/', Cookie: 'appver=2.0.2' },
    });
    var songs = (res && res.data && res.data.result && res.data.result.songs) || [];
    if (!songs.length) return null;
    var st = norm(title);
    var sa = norm(artist);
    var best = null;
    var bestScore = -1;
    for (var i = 0; i < songs.length; i++) {
      var s = songs[i];
      var nt = norm(s.name);
      var score = 0;
      if (nt === st) score += 4;
      else if (nt.indexOf(st) >= 0 || st.indexOf(nt) >= 0) score += 2;
      else continue; // 歌名对不上直接排除
      var artists = (s.artists || s.ar || [])
        .map(function (a) {
          return norm(a.name);
        })
        .join('');
      if (sa && artists && (artists.indexOf(sa) >= 0 || sa.indexOf(artists) >= 0)) score += 3;
      if (songSec && s.duration) {
        var diff = Math.abs(s.duration - songSec * 1000);
        if (diff <= 5000) score += 2;
        else if (diff <= 15000) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best ? { id: best.id, name: best.name } : null;
  } catch (e) {
    return null;
  }
}

/**
 * 把翻译行对齐到原文行：行数相同按序号，否则按时间就近匹配（容差 2 秒）
 * 返回使用「原文时间戳」的翻译行，保证与原文逐行对应
 */
function alignTranslation(orig, trans) {
  var pairs = [];
  if (!orig.length || !trans.length) return pairs;
  if (orig.length === trans.length) {
    for (var i = 0; i < orig.length; i++) {
      pairs.push({ time: orig[i].time, text: trans[i].text });
    }
    return pairs;
  }
  var used = {};
  orig.forEach(function (o) {
    var best = -1;
    var bestDiff = Infinity;
    for (var j = 0; j < trans.length; j++) {
      if (used[j]) continue;
      var d = Math.abs(trans[j].time - o.time);
      if (d < bestDiff) {
        bestDiff = d;
        best = j;
      }
    }
    if (best >= 0 && bestDiff <= 2000) {
      used[best] = true;
      pairs.push({ time: o.time, text: trans[best].text });
    }
  });
  return pairs;
}

/**
 * 为外语歌词取翻译：在网易云找同首歌，优先使用它的「原文 + 译文」这一对（天然对齐）；
 * 只有译文没有原文时，才把译文按时间对齐到我们已有的原文上。
 * @returns {{lyric:string, trans:string}|null}
 */
async function fetchTranslation(musicItem, origLines) {
  var artist = String(musicItem.artist || '').split(/[,，、/]/)[0];
  var songSec = musicItem.duration ? Math.round(musicItem.duration) : 0;
  var hit = await neteaseSearchSong(musicItem.title, artist, songSec);
  if (!hit) return null;
  var full = await neteaseLyricFull(hit.id);
  if (!full || !full.trans) return null;
  if (full.lyric) {
    // 原文与译文同源，时间轴天然对应，直接整体采用
    return { lyric: full.lyric, trans: full.trans };
  }
  var transLines = parseLrc(full.trans);
  if (!transLines.length) return null;
  var pairs = alignTranslation(origLines, transLines);
  if (!pairs.length) return null;
  return { lyric: '', trans: buildLrc(pairs) };
}

// ───────────────────────── 歌词偏移 ─────────────────────────

/** 解析偏移值：毫秒整数，或带 s 后缀的秒（如 1.5s）；非法值返回 0 */
function parseOffsetValue(raw) {
  var s = String(raw == null ? '' : raw).trim();
  if (!s) return 0;
  var m = /^([+-]?\d+(?:\.\d+)?)\s*(ms|s)?$/i.exec(s);
  if (!m) return 0;
  var v = parseFloat(m[1]);
  if (m[2] && m[2].toLowerCase() === 's') v *= 1000;
  if (!isFinite(v)) return 0;
  return Math.round(v);
}

/** 解析「歌名|歌手|值」或「歌名|值」的多行设置 */
function parseSettingLines(raw) {
  var list = [];
  String(raw == null ? '' : raw)
    .split(/\r?\n/)
    .forEach(function (line) {
      line = line.trim();
      if (!line || line.charAt(0) === '#') return;
      var parts = line.split('|').map(function (s) {
        return s.trim();
      });
      if (parts.length >= 2 && parts[0]) list.push(parts);
    });
  return list;
}

/** 按歌名（+ 可选歌手）匹配一行设置，返回该行的值；无匹配返回 null */
function matchSongSetting(musicItem, raw) {
  var lines = parseSettingLines(raw);
  if (!lines.length) return null;
  var nt = norm(musicItem.title);
  var na = norm(musicItem.artist);
  var first = norm(primaryArtist(musicItem.artist)[0] || '');
  for (var i = 0; i < lines.length; i++) {
    var parts = lines[i];
    if (norm(parts[0]) !== nt) continue;
    if (parts.length === 2) return parts[1];
    var oa = norm(parts[1]);
    if (!oa) return parts[2];
    if (na && (na.indexOf(oa) >= 0 || oa.indexOf(na) >= 0)) return parts[2];
    if (first && (first === oa || oa.indexOf(first) >= 0 || first.indexOf(oa) >= 0)) return parts[2];
  }
  return null;
}

/** 歌词偏移（毫秒）：单曲设置优先于全局设置 */
function getLyricOffset(musicItem) {
  var v = getUserVars();
  var perSong = matchSongSetting(musicItem, v.lyricOffsets);
  if (perSong != null && String(perSong).trim() !== '') return parseOffsetValue(perSong);
  return parseOffsetValue(v.lyricOffset);
}

/** 整体平移 LRC 的所有时间戳（保留 [ti:] 等元信息行），结果不小于 0 */
function shiftLrc(lrc, offsetMs) {
  if (!offsetMs || !lrc) return lrc;
  return String(lrc).replace(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, function (m, mm, ss, frac) {
    var ms = (parseInt(mm, 10) * 60 + parseInt(ss, 10)) * 1000;
    if (frac) {
      if (frac.length === 3) ms += parseInt(frac, 10);
      else if (frac.length === 2) ms += parseInt(frac, 10) * 10;
      else ms += parseInt(frac, 10) * 100;
    }
    return '[' + fmtLrcTime(Math.max(0, ms + offsetMs)) + ']';
  });
}

function isTranslationEnabled() {
  var v = String(getUserVars().lyricTranslation == null ? '' : getUserVars().lyricTranslation).toLowerCase();
  return !(v === '0' || v === 'off' || v === '关闭');
}

/**
 * 获取歌词：音频走 B 站，歌词回到原平台（QQ 音乐 / 网易云）取原曲歌词；
 * 外语歌再从网易云取同首歌的翻译，按原文时间轴对齐后作为 translation 返回。
 * 依赖曲目上的 _playlistout.originalId / originalPlatform（导入或注入时写入）
 */
async function getLyric(musicItem) {
  var empty = { rawLrc: '' };
  if (!musicItem || !musicItem.title) return empty;
  // 鬼畜区的条目不匹配歌词（都是梗曲，匹配到的大概率是别的歌）
  if (String(musicItem._biliRegion || '') === 'guichu') return empty;
  var po = musicItem._playlistout || {};
  var originId = String(po.originalId || '').trim();
  var originPlat = String(po.originalPlatform || musicItem._originPlatform || '').toLowerCase();
  var offset = getLyricOffset(musicItem);
  // App 取词预算 10 秒（core/lyric LYRIC_FETCH_TIMEOUT_MS），这里留 3 秒余量
  var lyricDeadline = Date.now() + 7000;
  // 多P视频按分P自己的歌名找歌词
  var partTitle = await getPartTitle(musicItem);
  var baseTitle = partTitle ? stripPartSuffix(musicItem.title) : String(musicItem.title || '');
  // 偏移与分P都参与缓存键：改了设置或换了分P都不会命中旧缓存
  var cacheKey =
    originPlat + '|' + originId + '|' + norm(baseTitle) + '|' + norm(partTitle) + '|' + norm(musicItem.artist) + '|' + offset;
  if (Object.prototype.hasOwnProperty.call(_lyricCache, cacheKey)) {
    var c = _lyricCache[cacheKey];
    return c.trans ? { rawLrc: c.lrc, translation: c.trans } : { rawLrc: c.lrc };
  }

  var lrc = '';
  var trans = '';
  try {
    var full = null;
    if (originId && /qq/.test(originPlat)) full = await qqLyricFull(originId);
    if (!full && originId && /netease|163/.test(originPlat)) full = await neteaseLyricFull(originId);
    if (!full) {
      // B 站条目没有原平台 ID：先按分P的歌名找，再退回视频标题；
      // 收集各候选的匹配结果，按分数从高到低依次取词（最高分可能是伴奏版，没有歌词时继续试下一个）
      var upName = String(musicItem.artist || '').split(/[,，、/]/)[0];
      var rawCands = [];
      if (partTitle) rawCands = rawCands.concat(buildLyricSearchCandidates(partTitle, upName));
      rawCands = rawCands.concat(buildLyricSearchCandidates(baseTitle, upName));
      var seenCand = {};
      var cands = [];
      rawCands.forEach(function (c) {
        var k = norm(c.title) + '|' + norm(c.artist);
        if (seenCand[k]) return;
        seenCand[k] = true;
        cands.push(c);
      });
      cands = cands.slice(0, 10);
      // 门槛 2：歌名精确命中（3），或"包含 + 歌手吻合"（1+2），避免给不相干的歌配词
      var MIN_SCORE = 2;

      var qqHits = [];
      var seenQ = {};
      for (var ci = 0; ci < cands.length; ci++) {
        if (Date.now() > lyricDeadline) break;
        var rq = await qqSearchBest(cands[ci].title, cands[ci].artist);
        if (rq && rq.score >= MIN_SCORE && !seenQ[rq.id]) {
          seenQ[rq.id] = true;
          qqHits.push(rq);
        }
      }
      qqHits.sort(function (a, b) {
        return b.score - a.score;
      });
      for (var qi = 0; qi < qqHits.length && !full; qi++) {
        if (Date.now() > lyricDeadline) break;
        full = await qqLyricFull(qqHits[qi].id);
      }

      if (!full) {
        var neHits = [];
        var seenN = {};
        for (var cj = 0; cj < cands.length; cj++) {
        if (Date.now() > lyricDeadline) break;
          var rn = await neteaseSearchBest(cands[cj].title, cands[cj].artist);
          if (rn && rn.score >= MIN_SCORE && !seenN[rn.id]) {
            seenN[rn.id] = true;
            neHits.push(rn);
          }
        }
        neHits.sort(function (a, b) {
          return b.score - a.score;
        });
        for (var ni = 0; ni < neHits.length && !full; ni++) {
        if (Date.now() > lyricDeadline) break;
          full = await neteaseLyricFull(neHits[ni].id);
        }
      }
    }
    if (full) {
      lrc = full.lyric;
      trans = full.trans || '';
    }

    // 外语歌词补翻译
    if (lrc && !trans && isTranslationEnabled() && Date.now() < lyricDeadline) {
      var origLines = parseLrc(lrc);
      var joined = origLines
        .map(function (l) {
          return l.text;
        })
        .join(' ');
      if (origLines.length && looksForeign(joined)) {
        var tr = await fetchTranslation(musicItem, origLines);
        if (tr) {
          if (tr.lyric) lrc = tr.lyric; // 原文与译文同源，整体替换，保证逐行对应
          trans = tr.trans || '';
        }
      }
    }
  } catch (e) {
    /* 拿不到歌词就返回空 */
  }

  // 歌词比音频快/慢时整体平移时间轴（原文与译文一起移，保持逐行对应）
  if (offset) {
    lrc = shiftLrc(lrc, offset);
    trans = shiftLrc(trans, offset);
  }

  // 预算耗尽仍没拿到词：抛错让 App 不写「无歌词」缓存（它只在插件成功返回空时才记 miss），下次播放重试
  if (!lrc && Date.now() > lyricDeadline) {
    throw new Error('lyric budget exceeded');
  }
  _lyricCache[cacheKey] = { lrc: lrc || '', trans: trans || '' };
  return trans ? { rawLrc: lrc, translation: trans } : { rawLrc: lrc || '' };
}

module.exports = {
  platform: PLATFORM,
  author: 'local',
  version: VERSION,
  cacheControl: 'no-store',
  primaryKey: ['id', 'bvid', 'cid'],
  supportedSearchType: ['music'],
  hints: {
    importMusicSheet: [
      '支持 PlaylistOut 导出的 JSON：本地文件路径（如 D:\\playlist.json）、JSON 直链，或直接粘贴 JSON 内容',
      '每首歌会在 B 站搜索匹配的音频视频，导入后由已安装的 bilibili 插件播放',
      '已是 B 站来源的曲目（track.bilibili.bvid）直接复用，不重新搜索',
      '「手动指定」里的歌永远用指定视频，不受缓存过期和搜索结果变化影响',
      '歌单较大时耗时较长；匹配不到的歌会被跳过，可调低「最低匹配分」',
    ],
    importPlaylist: [
      '支持 PlaylistOut 导出的 JSON：本地文件路径（如 D:\\playlist.json）、JSON 直链，或直接粘贴 JSON 内容',
      '每首歌会在 B 站搜索匹配的音频视频，导入后由已安装的 bilibili 插件播放',
      '已是 B 站来源的曲目（track.bilibili.bvid）直接复用，不重新搜索',
      '「手动指定」里的歌永远用指定视频，不受缓存过期和搜索结果变化影响',
      '歌单较大时耗时较长；匹配不到的歌会被跳过，可调低「最低匹配分」',
    ],
    importMusicItem: ['支持 BV 号 / B 站视频链接 / 「歌名 - 歌手」 / PlaylistOut 单曲 JSON'],
  },
  userVariables: [
    {
      key: 'manualOverrides',
      name: '手动指定',
      hint: '每行一条：歌名|歌手|BV号（歌手可省略为 歌名|BV号）。指定的歌永远用这个视频，不受缓存过期影响',
    },
    { key: 'routeMode', name: '路由方式', hint: 'self=本插件取流并提供歌词(默认)，plugin=交给 bilibili 插件播放(无歌词)' },
    { key: 'lyricTranslation', name: '歌词翻译', hint: '默认开；外语歌词从网易云取同首歌的翻译并对齐时间轴。填 0 关闭' },
    {
      key: 'lyricOffset',
      name: '歌词偏移',
      hint: '毫秒，正数=歌词延后，负数=歌词提前。例：800 表示歌词整体晚 0.8 秒；也可写 0.8s',
    },
    {
      key: 'lyricOffsets',
      name: '单曲歌词偏移',
      hint: '每行一条：歌名|歌手|偏移毫秒（歌手可省略）。优先于「歌词偏移」，不同视频偏移不同时用',
    },
    { key: 'minScore', name: '最低匹配分', hint: '默认 5，越高越严格；匹配不到的歌会被跳过' },
    { key: 'looseTitle', name: '放宽标题匹配', hint: '填 1 后不要求视频标题包含歌名（容易匹配到同名歌）' },
    { key: 'avoidKeywords', name: '排除关键词', hint: '逗号分隔，默认 伴奏,教学,教程,乐谱,reaction,纯音乐' },
    { key: 'preferKeywords', name: '优先关键词', hint: '逗号分隔，默认 无损,hi-res,官方,mv,4k,高音质' },
    { key: 'keywordSuffix', name: '搜索词后缀', hint: '可留空，例如 官方MV' },
    { key: 'concurrency', name: '并发数', hint: '默认 4，范围 1-8' },
    { key: 'topCandidates', name: '精排候选数', hint: '默认 3，范围 1-6（每个候选会查一次视频详情）' },
  ],
  importMusicSheet: importMusicSheet,
  importPlaylist: importMusicSheet,
  importMusicItem: importMusicItem,
  getMediaSource: getMediaSource,
  getVideoParts: getVideoParts,
  getLyric: getLyric,
  getTopLists: getTopLists,
  getTopListDetail: getTopListDetail,
  getBiliHot: getBiliHot,
  getBiliNewMusic: getBiliNewMusic,
  search: search,
  // 调试用
  _biliSearch: biliSearch,
  _biliView: biliView,
  _scoreCandidate: scoreCandidate,
  _buildLyricSearchCandidates: buildLyricSearchCandidates,
  _qqSearchBest: qqSearchBest,
  _neteaseSearchBest: neteaseSearchBest,
  // 可视化选择 B 站音源（客户端右键菜单调用）
  searchCandidates: searchCandidates,
  setVideoOverride: setVideoOverride,
  clearVideoOverride: clearVideoOverride,
  getVideoOverride: getVideoOverride,
  setPartOverride: setPartOverride,
  clearPartOverride: clearPartOverride,
  getNextPart: getNextPart,
};
