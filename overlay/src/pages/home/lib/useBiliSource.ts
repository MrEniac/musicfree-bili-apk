/**
 * 首页「发现 / 排行榜」的数据源：直接接插件已有的 B站接口（getTopLists / getTopListDetail）
 * 优先用随包的「PlaylistOut→B站」插件，没有就退到任意支持榜单的插件
 */
import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { pluginQueryKey, usePlugins } from '@/core/plugin';

import type { Plugin } from '@/core/plugin';
import type { PlaylistGroup, PlaylistItemBase, TopListInfoResult } from '@/types';

/** 随包 B站 插件的 platform 关键字（插件名含「B站」） */
const BILI_HINT = 'B站';

export function useBiliPlugin(): Plugin | undefined {
    const plugins = usePlugins();
    return useMemo(() => {
        const capable = plugins.filter(plugin =>
            plugin.supportedMethods.has('getTopLists'),
        );
        return (
            capable.find(plugin => plugin.platform.includes(BILI_HINT)) ??
            capable[0]
        );
    }, [plugins]);
}

/** 榜单分组（getTopLists 无分页） */
export function useTopListGroups(plugin: Plugin | undefined) {
    return useQuery<PlaylistGroup[]>({
        queryKey: pluginQueryKey(
            plugin?.platform,
            'home',
            'topLists',
            plugin?.hash,
        ),
        queryFn: () => plugin!.methods.getTopLists(),
        enabled: plugin !== undefined,
        staleTime: 5 * 60 * 1000,
    });
}

/** 某个榜单的首页（第一页）曲目，用作「发现」的热门内容 */
export function useTopListSongs(
    plugin: Plugin | undefined,
    item: PlaylistItemBase | undefined,
) {
    return useQuery<TopListInfoResult | null>({
        queryKey: pluginQueryKey(
            plugin?.platform,
            'home',
            'topListDetail',
            plugin?.hash,
            item?.id,
        ),
        queryFn: () => plugin!.methods.getTopListDetail(item!, 1),
        enabled: plugin !== undefined && item !== undefined,
        staleTime: 5 * 60 * 1000,
    });
}

/** 把分组拍平成榜单列表（首页只关心「有哪些榜单」） */
export function flattenTopLists(
    groups: PlaylistGroup[] | undefined,
): PlaylistItemBase[] {
    return (groups ?? []).flatMap(group => group.data ?? []);
}

/**
 * 每个榜单取首页第一首的封面：榜单本身没有封面字段，
 * 卡片图与详情页头部图都靠它（详情页头部读 item.artwork / 详情 topListItem.artwork）
 */
export function useTopListCovers(
    plugin: Plugin | undefined,
    items: readonly PlaylistItemBase[],
) {
    return useQueries({
        queries: items.map(item => ({
            queryKey: pluginQueryKey(
                plugin?.platform,
                'home',
                'topListCover',
                plugin?.hash,
                item.id,
            ),
            queryFn: () => plugin!.methods.getTopListDetail(item, 1),
            enabled: plugin !== undefined,
            staleTime: 5 * 60 * 1000,
        })),
    });
}
