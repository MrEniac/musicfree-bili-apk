/**
 * 给 playlistout-bili.js 打「取词提速」补丁：App 的取词预算是 10 秒（core/lyric 的 LYRIC_FETCH_TIMEOUT_MS），
 * 而插件回退路径最多 10 个候选 ×（搜索 + 取词）、单请求 8–10 秒，慢网下必然超时 → App 里表现为「没歌词」。
 * 补丁内容：
 *   1) 候选 10 → 4
 *   2) 整个回退搜索加 7 秒总预算，超时就不再发新请求
 *   3) 取词相关单请求超时 8/10 秒 → 5 秒
 *   4) 版本号 +0.0.1（让 App 认成新版本、允许覆盖安装）
 * 用法：node tools/patch-lyric-speed.cjs <插件文件> [--bump]
 */
const fs = require('fs');

const file = process.argv[2];
const bump = process.argv.includes('--bump');
let text = fs.readFileSync(file, 'utf8');
const before = text;
const report = [];

function replaceOnce(needle, replacement, label) {
    const count = text.split(needle).length - 1;
    if (count === 0) {
        report.push(`MISS  ${label}`);
        return;
    }
    text = text.split(needle).join(replacement);
    report.push(`ok    ${label} ×${count}`);
}

// 1) 候选数
replaceOnce('cands = cands.slice(0, 10);', 'cands = cands.slice(0, 4);', '候选 10 → 4');

// 2) 总预算：进 getLyric 就记下截止时间
replaceOnce(
    '  var offset = getLyricOffset(musicItem);',
    '  var offset = getLyricOffset(musicItem);\n' +
        '  // App 取词预算 10 秒（core/lyric LYRIC_FETCH_TIMEOUT_MS），这里留 3 秒余量\n' +
        '  var lyricDeadline = Date.now() + 7000;',
    '注入 7 秒总预算',
);

// 3) 各搜索 / 取词循环开头加预算判断
const loops = [
    'for (var ci = 0; ci < cands.length; ci++) {',
    'for (var qi = 0; qi < qqHits.length && !full; qi++) {',
    'for (var cj = 0; cj < cands.length; cj++) {',
    'for (var ni = 0; ni < neHits.length && !full; ni++) {',
];
for (const loop of loops) {
    replaceOnce(
        loop,
        `${loop}\n        if (Date.now() > lyricDeadline) break;`,
        `预算判断：${loop.slice(0, 28)}…`,
    );
}

// 4) 翻译补全同样受预算约束
replaceOnce(
    'if (lrc && !trans && isTranslationEnabled()) {',
    'if (lrc && !trans && isTranslationEnabled() && Date.now() < lyricDeadline) {',
    '翻译补全受预算约束',
);

// 5) 取词相关单请求超时 8/10 秒 → 5 秒（只改这几个函数体内部）
const fns = [
    'async function qqSearchBest',
    'async function qqLyricFull',
    'async function neteaseSearchBest',
    'async function neteaseLyricFull',
];
for (const fn of fns) {
    const start = text.indexOf(fn);
    if (start < 0) {
        report.push(`MISS  超时：${fn}`);
        continue;
    }
    // 取函数体后 60 行范围
    const window = text.slice(start, start + 4000);
    const patched = window
        .replace(/timeout: 8000/g, 'timeout: 5000')
        .replace(/timeout: 10000/g, 'timeout: 5000');
    if (patched === window) {
        report.push(`MISS  超时：${fn}（没找到 8000/10000）`);
        continue;
    }
    text = text.slice(0, start) + patched + text.slice(start + window.length);
    report.push(`ok    超时 5s：${fn}`);
}

// 6) 版本号
if (bump) {
    const m = text.match(/const VERSION = '([\d.]+)';/);
    if (m) {
        const parts = m[1].split('.').map(Number);
        parts[2] = (parts[2] || 0) + 1;
        const next = parts.join('.');
        text = text.replace(m[0], `const VERSION = '${next}';`);
        report.push(`ok    版本 ${m[1]} → ${next}`);
    } else {
        report.push('MISS  版本号');
    }
}

if (text !== before) {
    fs.writeFileSync(file, text);
}
console.log(`${file}\n  ${report.join('\n  ')}`);
