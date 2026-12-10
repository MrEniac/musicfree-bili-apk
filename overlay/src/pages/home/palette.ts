/**
 * 明前奶绿配色（首页品牌头 / 入口图标专用）
 *
 * 取色依据：
 * - 深橄榄绿（brand / brandDeep / entryTints）：LAPLACE 站点截图主色（偏绿像素聚类 #222D1C / #2E3926 / #3A4633）
 * - 奶绿（onBrand / accent）：官方聊天浮层 laplace-live/chat-overlay 的 username 色 #EFFEE3
 * - 灰绿（onBrandMuted）：站点偏绿簇里的 #9BA79A
 * 只用于首页品牌头与入口图标着色，不覆盖 App 的语义色（卡片 / 正文仍走主题 token）
 */
export const MILKY_GREEN = {
    /** 品牌底色（AppBar / Tab 栏）：深橄榄绿 */
    brand: '#2E3926',
    /** 品牌底加深（按压 / 分隔） */
    brandDeep: '#222D1C',
    /** 品牌底上的主文字：奶绿 */
    onBrand: '#EFFEE3',
    /** 品牌底上的次文字（未选中 Tab）：灰绿 */
    onBrandMuted: '#9BA79A',
    /** 强调色：选中指示、圆形播放键 */
    accent: '#EFFEE3',
    /** 强调色上的前景（播放键里的图标） */
    onAccent: '#2E3926',
    /** 图标底（入口行左侧的圆形图标槽） */
    iconWell: '#E1F6D2',
} as const;

/** 入口行图标色：同色系不同深浅，靠图标形状区分（本地 / 历史 / 收藏 / 下载） */
export const ENTRY_TINTS = {
    local: '#3A4633',
    history: '#4C593D',
    favorite: '#6F7B6C',
    download: '#57533A',
} as const;
