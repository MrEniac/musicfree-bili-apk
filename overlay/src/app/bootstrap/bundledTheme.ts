/**
 * 首启播种一套「明前奶绿」主题：按系统日夜各建一个主题包并选中，让全局（榜单详情 / 播放页 / 列表）都用绿色
 * 只在用户没建过自定义主题时跑一次（标记文件兜底）；用户之后自己改主题不会被覆盖
 */
import { exists, writeFile } from '@dr.pogodin/react-native-fs';

import {
    BUILTIN_DARK_PACK_ID,
    BUILTIN_LIGHT_PACK_ID,
    theme,
} from '@/core/theme';
import { basePath } from '@/infra/paths';

/** 播种完成标记：存在即不再跑 */
const FLAG_FILE = `${basePath}/bundled-theme.done`;
/** 浅色主色：够深，白色前景才读得清 */
const LIGHT_PRIMARY = '#2E7D46';
/** 深色主色：提亮一档，深底上才不闷 */
const DARK_PRIMARY = '#7CC992';
/** 奶绿（品牌浅底 / 浅色强调底） */
const MILKY = '#EFFEE3';
/** 奶绿底上的深绿文字 */
const ON_MILKY = '#23492C';

/** 首次启动播种主题；恒 resolve，失败不拖垮启动 */
export async function seedBundledTheme(): Promise<void> {
    if (await exists(FLAG_FILE)) {
        return;
    }
    const preferences = theme.getPreferences();
    // 用户已经建过自己的主题：尊重现状，只写标记不再播种
    if (preferences.packs.length > 0) {
        await writeFile(FLAG_FILE, new Date().toISOString(), 'utf8');
        return;
    }
    const dayId = theme.createPack(BUILTIN_LIGHT_PACK_ID, '明前奶绿');
    theme.setPackColor(dayId, 'primary', LIGHT_PRIMARY);
    theme.setPackColor(dayId, 'primarySoft', MILKY);
    theme.setPackColor(dayId, 'onPrimarySoft', ON_MILKY);
    const nightId = theme.createPack(BUILTIN_DARK_PACK_ID, '明前奶绿 · 夜间');
    theme.setPackColor(nightId, 'primary', DARK_PRIMARY);
    // 跟随系统日夜：白天用浅色包、夜间用深色包
    theme.selectSystemPacks(dayId, nightId);
    await writeFile(FLAG_FILE, new Date().toISOString(), 'utf8');
}
