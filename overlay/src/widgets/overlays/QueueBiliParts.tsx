import { useQuery } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';

import { ListItem } from '@/components/ui/ListItem';
import { Text } from '@/components/ui/Text';
import { player } from '@/core/player';
import { space } from '@/design';
import { useT } from '@/i18n';
import { currentBiliCid, loadBiliParts, playBiliPart } from '@/infra/biliParts';
import { mediaKey } from '@/utils/media';

import type { MusicItem } from '@/types';

export function QueueBiliParts({
    item,
    current,
}: {
    item: MusicItem;
    current: MusicItem | null;
}) {
    const t = useT();
    const { data, isPending } = useQuery({
        queryKey: [
            'playQueue',
            'biliParts',
            mediaKey(item),
            item.bvid,
            item.aid,
        ],
        queryFn: () => loadBiliParts(item),
        gcTime: 0,
    });
    if (!data || data.parts.length <= 1) {
        const message = isPending
            ? t('common.loading')
            : data
            ? t('playQueuePanel.parts.single')
            : t('playQueuePanel.parts.failed');
        return (
            <Text size="sm" color="textSecondary" style={styles.hint}>
                {message}
            </Text>
        );
    }
    const currentCid = currentBiliCid(current ?? item, data);
    return (
        <View style={styles.parts}>
            {data.parts.map(part => (
                <ListItem
                    key={String(part.cid)}
                    dense
                    selected={String(currentCid) === String(part.cid)}
                    title={
                        <Text size="sm" numberOfLines={1}>
                            {`P${part.index} ${part.title}`.trim()}
                        </Text>
                    }
                    onPress={() =>
                        player
                            .play(playBiliPart(item, data, part))
                            .catch(() => {})
                    }
                />
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    parts: {
        paddingLeft: space.lg,
    },
    hint: {
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
    },
});
