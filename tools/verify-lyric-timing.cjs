/**
 * 量一下插件 getLyric 的耗时，对照 App 的 10 秒取词超时（core/lyric 的 LYRIC_FETCH_TIMEOUT_MS）
 * 用法：node tools/verify-lyric-timing.cjs [已套好 overlay 的源码根目录]
 */
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const appRoot = path.resolve(process.argv[2] || path.join(repoRoot, '.work/src'));
const assets = path.join(appRoot, 'android/app/src/main/assets/bundled');

global.env = {
    getUserVariables: () => ({}),
    appVersion: '1.0.1',
    os: 'android',
    lang: 'zh-CN',
    capabilities: { structuredLyric: true },
};

const plugin = require(path.join(assets, 'playlistout-bili.js'));
const sheet = JSON.parse(fs.readFileSync(path.join(assets, 'playlist.json'), 'utf8'));

async function timed(label, item) {
    const started = Date.now();
    let result;
    let error = null;
    try {
        result = await plugin.getLyric(item);
    } catch (e) {
        error = e;
    }
    const ms = Date.now() - started;
    const lines = result && result.rawLrc ? result.rawLrc.split('\n').length : 0;
    console.log(
        `${label.padEnd(34)} ${String(ms).padStart(6)} ms  lines=${lines}` +
            (error ? `  ERROR=${error.message}` : '') +
            (ms > 10000 ? '  ⚠ 超过 App 的 10s 超时' : ''),
    );
    return { ms, lines };
}

(async () => {
    const withOrigin = sheet.tracks.filter(t => t._playlistout && t._playlistout.originalId);
    const withoutOrigin = sheet.tracks.filter(t => !t._playlistout || !t._playlistout.originalId);
    console.log(`带原平台 ID：${withOrigin.length} 首；不带：${withoutOrigin.length} 首\n`);

    console.log('== 带 _playlistout.originalId（走 QQ/网易直连） ==');
    for (const track of withOrigin.slice(0, 3)) {
        await timed(`${track.title}`, {
            id: String(track.cid || track.bvid),
            bvid: track.bvid,
            cid: track.cid,
            title: track.title,
            artist: track.artist,
            album: track.album,
            artwork: track.artwork,
            duration: track.duration,
            platform: plugin.platform,
            _originPlatform: 'bilibili',
            _playlistout: track._playlistout,
        });
    }

    console.log('\n== 不带原平台 ID（走标题搜索回退） ==');
    for (const track of (withoutOrigin.length ? withoutOrigin : sheet.tracks).slice(0, 3)) {
        await timed(`${track.title}`, {
            id: String(track.cid || track.bvid),
            bvid: track.bvid,
            cid: track.cid,
            title: track.title,
            artist: track.artist,
            album: track.album,
            artwork: track.artwork,
            duration: track.duration,
            platform: plugin.platform,
            _originPlatform: 'bilibili',
        });
    }
})();
