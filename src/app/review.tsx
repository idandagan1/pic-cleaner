import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatBytes, photoUri } from '@/lib/format';
import { useLibrary, type Savings } from '@/lib/library';
import { useTheme } from '@/lib/theme';
import { useCountUp } from '@/lib/useCountUp';

const COLUMNS = 3;
const GAP = 3;

export default function ReviewScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { pending, restore, markForDeletion, deletePending, savingsFor, usesICloud, refreshSizes, assetById } =
    useLibrary();
  const [deleting, setDeleting] = useState(false);
  const [freedNow, setFreedNow] = useState<Savings | null>(null);
  // Spared photos stay on screen (unselected) so a mis-tap is easy to undo.
  const [items] = useState(() => [...pending]);

  useEffect(() => {
    refreshSizes(items).catch(() => {});
  }, [items, refreshSizes]);

  const selected = new Set(pending);
  const tile = (width - 32 - GAP * (COLUMNS - 1)) / COLUMNS;
  const savings = savingsFor(pending);

  const toggle = (id: string) => {
    Haptics.selectionAsync();
    if (selected.has(id)) restore(id);
    else markForDeletion(id);
  };

  const onDelete = async () => {
    setDeleting(true);
    try {
      const result = await deletePending();
      if (result) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setFreedNow(result);
      }
    } catch (e) {
      Alert.alert('Couldn’t delete', e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  };

  if (freedNow) return <Celebration freed={freedNow} />;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Review' }} />
      <FlatList
        data={items}
        keyExtractor={(id) => id}
        numColumns={COLUMNS}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={styles.grid}
        ListHeaderComponent={
          <Text style={[styles.hint, { color: theme.secondary }]}>
            {items.length ? 'Tap a photo to keep it instead.' : 'Nothing marked for deletion.'}
          </Text>
        }
        renderItem={({ item }) => {
          const isSelected = selected.has(item);
          const asset = assetById(item);
          return (
            <Pressable onPress={() => toggle(item)} style={[styles.tile, { width: tile, height: tile }]}>
              <Image
                source={{ uri: photoUri(item) }}
                style={[StyleSheet.absoluteFill, { opacity: isSelected ? 1 : 0.35 }]}
                contentFit="cover"
                transition={100}
              />
              {asset && <Text style={styles.tileSize}>{formatBytes(asset.size)}</Text>}
              <View style={styles.check}>
                <SymbolView
                  name={isSelected ? 'checkmark.circle.fill' : 'circle'}
                  size={22}
                  tintColor={isSelected ? theme.delete : '#fff'}
                />
              </View>
            </Pressable>
          );
        }}
      />
      <View style={[styles.footer, { borderTopColor: theme.separator, backgroundColor: theme.background }]}>
        {usesICloud && pending.length > 0 && (
          <Text style={[styles.hint, { color: theme.secondary }]}>
            Frees {formatBytes(savings.device)} on iPhone · {formatBytes(savings.cloud)} in iCloud
          </Text>
        )}
        <Pressable
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: theme.delete, opacity: !pending.length || deleting ? 0.4 : pressed ? 0.85 : 1 },
          ]}
          disabled={!pending.length || deleting}
          onPress={onDelete}
        >
          <SymbolView name="trash.fill" size={16} tintColor="#fff" />
          <Text style={styles.buttonText}>
            Delete {pending.length} · {formatBytes(savings.device)}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function Celebration({ freed }: { freed: Savings }) {
  const theme = useTheme();
  const { freed: total } = useLibrary();
  const device = useCountUp(freed.device);

  return (
    <SafeAreaView style={[styles.center, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: '', headerBackVisible: false }} />
      <View style={styles.centerBody}>
        <SymbolView name="checkmark.seal.fill" size={72} tintColor={theme.keep} />
        <Text style={[styles.bigNumber, { color: theme.text }]}>{formatBytes(device)}</Text>
        <Text style={[styles.caption, { color: theme.secondary }]}>freed on your iPhone</Text>
        {freed.cloud > 0 && (
          <View style={[styles.cloudPill, { backgroundColor: theme.surface }]}>
            <SymbolView name="icloud.fill" size={16} tintColor={theme.accent} />
            <Text style={[styles.cloudText, { color: theme.text }]}>{formatBytes(freed.cloud)} freed in iCloud</Text>
          </View>
        )}
        <Text style={[styles.note, { color: theme.secondary }]}>
          {formatBytes(total.device)} freed with Pic Cleaner so far.{'\n'}Deleted items stay in Recently Deleted for 30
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
  hint: { textAlign: 'center', fontSize: 14, paddingVertical: 10 },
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
  check: { position: 'absolute', top: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.2)', borderRadius: 12 },
  footer: { paddingHorizontal: 16, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth },
  button: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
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
