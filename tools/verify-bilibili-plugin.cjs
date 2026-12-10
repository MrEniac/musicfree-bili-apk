/**
 * 随包的官方 bilibili 插件验证（不需要真机）：
 *   1) 按 App 沙箱方式加载 assets/bundled/bilibili.js
 *   2) 核对 platform / version 与导出的方法
 *   3) 用歌单里第一首的 bvid + cid 调 getMediaSource，确认能取到 B站播放地址
 * 用法：node tools/verify-bilibili-plugin.cjs [已套好 overlay 的源码根目录，缺省 .work/src]
 */
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const appRoot = path.resolve(process.argv[2] || path.join(repoRoot, '.work/src'));
const assets = path.join(appRoot, 'android/app/src/main/assets/bundled');
const pluginPath = path.join(assets, 'bilibili.js');
const playlistPath = path.join(assets, 'playlist.json');

global.env = {
    getUserVariables: () => ({}),
    appVersion: '1.0.1',
    os: 'android',
    lang: 'zh-CN',
    capabilities: { structuredLyric: true },
};

const plugin = require(pluginPath);

function assert(cond, message) {
    if (!cond) {
        throw new Error('ASSERT FAILED: ' + message);
    }
    console.log('  ok  ' + message);
}

(async () => {
    console.log('app root:', appRoot);
    console.log('platform:', plugin.platform, 'version:', plugin.version);
    assert(plugin.platform === 'bilibili', '平台名 bilibili');
    assert(typeof plugin.getMediaSource === 'function', '导出 getMediaSource');
    assert(typeof plugin.search === 'function', '导出 search');

    const sheet = JSON.parse(fs.readFileSync(playlistPath, 'utf8'));
    const track = sheet.tracks[0];
    console.log('\n[sample]', track.title, track.bvid, track.cid);

    const source = await plugin.getMediaSource(
        { bvid: track.bvid, cid: track.cid, platform: 'bilibili' },
        'high',
    );
    assert(
        !!source && typeof source.url === 'string' && source.url.startsWith('http'),
        '返回 http(s) 播放地址',
    );
    assert(!!source.headers && !!source.headers.referer, '带 referer 请求头');
    console.log('  url host =', new URL(source.url).host);

    console.log('\nALL CHECKS PASSED');
})().catch(err => {
    console.error('\nFAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
});
