import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatBytes, photoUri } from '@/lib/format';
import { useLibrary, type ApplyOutcome } from '@/lib/library';
import { useTheme } from '@/lib/theme';
import { useCountUp } from '@/lib/useCountUp';

const COLUMNS = 3;
const GAP = 3;

type Item = { id: string; kind: 'delete' | 'still' };

export default function ReviewScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const {
    pending,
    pendingStill,
    restore,
    markForDeletion,
    markForStill,
    applyPending,
    savingsFor,
    usesICloud,
    refreshSizes,
    assetById,
  } = useLibrary();
  const [applying, setApplying] = useState(false);
  const [outcome, setOutcome] = useState<ApplyOutcome | null>(null);
  // Spared photos stay on screen (unselected) so a mis-tap is easy to undo.
  const [items] = useState<Item[]>(() => [
    ...pending.map((id) => ({ id, kind: 'delete' as const })),
    ...pendingStill.map((id) => ({ id, kind: 'still' as const })),
  ]);

  useEffect(() => {
    refreshSizes(items.map((i) => i.id)).catch(() => {});
  }, [items, refreshSizes]);

  const selected = new Set([...pending, ...pendingStill]);
  const tile = (width - 32 - GAP * (COLUMNS - 1)) / COLUMNS;
  const savings = savingsFor(pending, pendingStill);
  const count = pending.length + pendingStill.length;

  const toggle = ({ id, kind }: Item) => {
    Haptics.selectionAsync();
    if (selected.has(id)) restore(id);
    else if (kind === 'still') markForStill(id);
    else markForDeletion(id);
  };

  const onApply = async () => {
    setApplying(true);
    try {
      const result = await applyPending();
      if (result) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setOutcome(result);
      }
    } catch (e) {
      Alert.alert('Couldn’t apply changes', e instanceof Error ? e.message : String(e));
    } finally {
      setApplying(false);
    }
  };

  if (outcome) return <Celebration outcome={outcome} />;

  const actions = [
    pending.length && `Delete ${pending.length}`,
    pendingStill.length && `Keep ${pendingStill.length} as stills`,
  ].filter(Boolean);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Review' }} />
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        numColumns={COLUMNS}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={styles.grid}
        ListHeaderComponent={
          <Text style={[styles.hint, { color: theme.secondary }]}>
            {items.length ? 'Tap a photo to leave it as it is.' : 'Nothing to review.'}
          </Text>
        }
        renderItem={({ item }) => {
          const isSelected = selected.has(item.id);
          const asset = assetById(item.id);
          const isStill = item.kind === 'still';
          const color = isStill ? theme.accent : theme.delete;
          return (
            <Pressable onPress={() => toggle(item)} style={[styles.tile, { width: tile, height: tile }]}>
              <Image
                source={{ uri: photoUri(item.id) }}
                style={[StyleSheet.absoluteFill, { opacity: isSelected ? 1 : 0.35 }]}
                contentFit="cover"
                transition={100}
              />
              {asset && (
                <Text style={styles.tileSize}>
                  {isStill ? `−${formatBytes(asset.liveVideoSize)}` : formatBytes(asset.size)}
                </Text>
              )}
              {isStill && (
                <View style={[styles.kind, { backgroundColor: color }]}>
                  <SymbolView name="livephoto.slash" size={12} tintColor="#fff" />
                </View>
              )}
              <View style={styles.check}>
                <SymbolView
                  name={isSelected ? 'checkmark.circle.fill' : 'circle'}
                  size={22}
                  tintColor={isSelected ? color : '#fff'}
                />
              </View>
            </Pressable>
          );
        }}
      />
      <View style={[styles.footer, { borderTopColor: theme.separator, backgroundColor: theme.background }]}>
        {pendingStill.length > 0 && (
          <Text style={[styles.hint, { color: theme.secondary }]}>
            Stills are saved as new full-size photos with the same date and albums, then the Live originals are
            removed. If an original is only in iCloud, your iPhone uses a bit more space until iOS moves the new photo
            to iCloud too.
          </Text>
        )}
        {usesICloud && count > 0 && (
          <Text style={[styles.hint, { color: theme.secondary }]}>
            Frees {formatBytes(savings.device)} on iPhone · {formatBytes(savings.cloud)} in iCloud
          </Text>
        )}
        <Pressable
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: theme.delete, opacity: !count || applying ? 0.4 : pressed ? 0.85 : 1 },
          ]}
          disabled={!count || applying}
          onPress={onApply}
        >
          <SymbolView name="trash.fill" size={16} tintColor="#fff" />
          <Text style={styles.buttonText}>
            {applying ? 'Preparing…' : `${actions.join(' · ') || 'Nothing selected'} · ${formatBytes(savings.device)}`}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function Celebration({ outcome }: { outcome: ApplyOutcome }) {
  const theme = useTheme();
  const { freed: total } = useLibrary();
  const { savings, converted, failed } = outcome;
  const device = useCountUp(savings.device);

  return (
    <SafeAreaView style={[styles.center, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: '', headerBackVisible: false }} />
      <View style={styles.centerBody}>
        <SymbolView name="checkmark.seal.fill" size={72} tintColor={theme.keep} />
        <Text style={[styles.bigNumber, { color: theme.text }]}>{formatBytes(device)}</Text>
        <Text style={[styles.caption, { color: theme.secondary }]}>freed on your iPhone</Text>
        {savings.cloud > 0 && (
          <View style={[styles.cloudPill, { backgroundColor: theme.surface }]}>
            <SymbolView name="icloud.fill" size={16} tintColor={theme.accent} />
            <Text style={[styles.cloudText, { color: theme.text }]}>{formatBytes(savings.cloud)} freed in iCloud</Text>
          </View>
        )}
        {converted > 0 && (
          <Text style={[styles.caption, { color: theme.secondary, fontSize: 15 }]}>
            {converted} Live {converted === 1 ? 'Photo' : 'Photos'} kept as stills
          </Text>
        )}
        {failed > 0 && (
          <Text style={[styles.caption, { color: theme.delete, fontSize: 15, textAlign: 'center' }]}>
            {failed} Live {failed === 1 ? 'Photo' : 'Photos'} couldn’t be downloaded from iCloud and were left as is.
          </Text>
        )}
        <Text style={[styles.note, { color: theme.secondary }]}>
          {formatBytes(total.device)} freed with Pic Cleaner so far.{'\n'}Removed items stay in Recently Deleted for 30
          days. Empty it in Photos to get the space back right away.
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.button, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}
        onPress={() => router.dismissAll()}
      >
        <Text style={styles.buttonText}>Done</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  grid: { paddingHorizontal: 16, gap: GAP, paddingBottom: 16 },
  hint: { textAlign: 'center', fontSize: 13, paddingVertical: 6, lineHeight: 18 },
  tile: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#0001' },
  tileSize: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 3,
  },
  kind: { position: 'absolute', top: 6, left: 6, borderRadius: 10, padding: 4 },
  check: { position: 'absolute', top: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.2)', borderRadius: 12 },
  footer: { paddingHorizontal: 16, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth },
  button: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingVertical: 16,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600', flexShrink: 1 },
  center: { flex: 1, paddingHorizontal: 24 },
  centerBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  bigNumber: { fontSize: 56, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 12 },
  caption: { fontSize: 18 },
  cloudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 12,
  },
  cloudText: { fontSize: 15, fontWeight: '600' },
  note: { fontSize: 14, textAlign: 'center', marginTop: 24, lineHeight: 20 },
});
