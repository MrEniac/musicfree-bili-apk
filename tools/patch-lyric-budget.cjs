/**
 * 补丁二（配合 patch-lyric-speed.cjs）：
 *   1) 候选数恢复成 10——实测砍到 4 会漏掉能匹配到歌词的候选
 *   2) 预算耗尽仍没拿到词时抛错：App 只在插件「成功返回空」时才写 24 小时的「无歌词」缓存，
 *      抛错能让它不记 miss、下次播放重试（core/lyric #resolvePluginLyric 的 catch 分支）
 * 用法：node tools/patch-lyric-budget.cjs <插件文件>
 */
const fs = require('fs');

const file = process.argv[2];
let text = fs.readFileSync(file, 'utf8');
const report = [];

const capNeedle = 'cands = cands.slice(0, 4);';
if (text.includes(capNeedle)) {
    text = text.replace(capNeedle, 'cands = cands.slice(0, 10);');
    report.push('ok    候选恢复为 10');
} else {
    report.push('skip  候选数（未找到 4 的写法）');
}

const cacheNeedle = "  _lyricCache[cacheKey] = { lrc: lrc || '', trans: trans || '' };";
const guard =
    '  // 预算耗尽仍没拿到词：抛错让 App 不写「无歌词」缓存（它只在插件成功返回空时才记 miss），下次播放重试\n' +
    "  if (!lrc && Date.now() > lyricDeadline) {\n" +
    "    throw new Error('lyric budget exceeded');\n" +
    '  }\n';
if (text.includes("throw new Error('lyric budget exceeded')")) {
    report.push('skip  预算耗尽抛错（已存在）');
} else if (text.includes(cacheNeedle)) {
    text = text.replace(cacheNeedle, guard + cacheNeedle);
    report.push('ok    预算耗尽抛错');
} else {
    report.push('MISS  预算耗尽抛错（未找到缓存写入行）');
}

fs.writeFileSync(file, text);
console.log(`${file}\n  ${report.join('\n  ')}`);
