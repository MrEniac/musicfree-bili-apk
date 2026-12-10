/**
 * 歌单插件 + 内置歌单验证（不需要真机）：
 *   1) 按 App 沙箱的方式加载 assets/bundled/playlistout-bili.js
 *   2) 调 importMusicSheet 解析内置 playlist.json，核对曲目数与字段形状（= 首启播种会写进歌单的内容）
 *   3) 对第一首调 getMediaSource，确认 B站 playurl 能取到可播放地址与请求头
 *   4) 对第一首调 getLyric，确认歌词通道可用
 * 用法：node tools/verify-plugin.cjs [已套好 overlay 的源码根目录，缺省 .work/src]
 *       （插件里的 require('axios') / require('crypto-js') 依赖源码树里的 node_modules）
 */
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const appRoot = path.resolve(process.argv[2] || path.join(repoRoot, '.work/src'));
const assets = path.join(appRoot, 'android/app/src/main/assets/bundled');
const pluginPath = path.join(assets, 'playlistout-bili.js');
const playlistPath = path.join(assets, 'playlist.json');

// 与 App 沙箱一致的 env（appVersion / os / capabilities 都是宿主注入的）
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
    console.log('plugin:', plugin.platform, plugin.version);

    // 歌单是个人数据，不入库：没有 overlay/assets/bundled/playlist.json 时只校验插件本身
    if (!fs.existsSync(playlistPath)) {
        console.log(
            '\n[skip] 没有内置歌单（playlist.json 不在仓库里），跳过歌单 / 取流 / 歌词校验',
        );
        console.log('       要校验自己的歌单：把它放到 overlay/assets/bundled/playlist.json 后重跑');
        console.log('\nPLUGIN LOADED OK');
        return;
    }

    const raw = fs.readFileSync(playlistPath, 'utf8');
    const expectedCount = JSON.parse(raw).tracks.length;
    const items = await plugin.importMusicSheet(raw);
    console.log('\n[importMusicSheet] 导入曲目数 =', items.length);
    assert(
        items.length === expectedCount,
        `曲目数 ${expectedCount}（与歌单 JSON 一致）`,
    );
    assert(
        items.every(
            it =>
                it.platform === plugin.platform &&
                typeof it.id === 'string' &&
                it.id.length > 0 &&
                typeof it.title === 'string' &&
                typeof it.artist === 'string' &&
                typeof it.album === 'string' &&
                typeof it.artwork === 'string' &&
                typeof it.duration === 'number',
        ),
        '每首都有 platform / id / title / artist / album / artwork / duration',
    );
    assert(
        items.every(it => typeof it.bvid === 'string' && it.bvid.startsWith('BV')),
        '每首都带 bvid（导入不触发搜索）',
    );
    const withCid = items.filter(it => it.cid).length;
    assert(withCid === items.length, `每首都带 cid（${withCid}/${items.length}）`);
    const uniqueIds = new Set(items.map(it => it.id)).size;
    assert(uniqueIds === items.length, `id 无重复（${uniqueIds} 个唯一 id）`);

    const sample = items[0];
    console.log('\n[sample]', JSON.stringify(sample).slice(0, 300));

    console.log('\n[getMediaSource] 取第一首的播放地址…');
    const source = await plugin.getMediaSource(sample, 'high');
    assert(!!source && typeof source.url === 'string' && source.url.startsWith('http'), '返回 http(s) 播放地址');
    assert(
        !!source.headers && !!source.headers.referer && !!source.headers['user-agent'],
        '带 referer / user-agent 请求头（B站 CDN 必需）',
    );
    console.log('  url host =', new URL(source.url).host);

    console.log('\n[getLyric] 取第一首的歌词…');
    const lyric = await plugin.getLyric(sample);
    const rawLrc = lyric && (lyric.rawLrc || '');
    assert(typeof rawLrc === 'string', '返回 rawLrc 字符串（没有歌词时为空串）');
    console.log('  歌词行数 =', rawLrc ? rawLrc.split('\n').length : 0);

    console.log('\nALL CHECKS PASSED');
})().catch(err => {
    console.error('\nFAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
});
