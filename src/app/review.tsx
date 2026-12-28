import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatBytes, photoUri } from '@/lib/format';
import { useLibrary, type Savings } from '@/lib/library';
import { useTheme } from '@/lib/theme';

const COLUMNS = 3;
const GAP = 2;

export default function ReviewScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { pending, restore, deletePending, freed, savingsFor, usesICloud, refreshSizes } = useLibrary();
  const [deleting, setDeleting] = useState(false);
  const [freedNow, setFreedNow] = useState<Savings | null>(null);

  // Only on open: the list shrinks as photos are spared, it never grows here.
  useEffect(() => {
    refreshSizes(pending).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tile = (width - GAP * (COLUMNS - 1)) / COLUMNS;
  const savings = savingsFor(pending);

  const onDelete = async () => {
    setDeleting(true);
    try {
      const result = await deletePending();
      if (result) setFreedNow(result);
    } catch (e) {
      Alert.alert('Couldn’t delete', e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  };

  if (freedNow != null) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ title: 'Done' }} />
        <Text style={[styles.bigNumber, { color: theme.text }]}>{formatBytes(freedNow.device)}</Text>
        <Text style={[styles.caption, { color: theme.secondary }]}>freed on iPhone</Text>
        {freedNow.cloud > 0 && (
          <Text style={[styles.cloud, { color: theme.text }]}>{formatBytes(freedNow.cloud)} freed in iCloud</Text>
        )}
        <Text style={[styles.note, { color: theme.secondary }]}>
          {formatBytes(freed.device)} on iPhone{freed.cloud > 0 ? ` and ${formatBytes(freed.cloud)} in iCloud` : ''}{' '}
          freed in total.{'\n'}Deleted items stay in Recently Deleted for 30 days — empty it in Photos to reclaim the
          space right away.
        </Text>
        <Pressable style={[styles.button, { backgroundColor: theme.accent }]} onPress={() => router.dismissAll()}>
          <Text style={styles.buttonText}>Back home</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['bottom']}>
      <Stack.Screen options={{ title: 'Review' }} />
      <Text style={[styles.hint, { color: theme.secondary }]}>Tap a photo to keep it instead.</Text>
      <FlatList
        data={pending}
        keyExtractor={(id) => id}
        numColumns={COLUMNS}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ gap: GAP }}
        renderItem={({ item }) => (
          <Pressable onPress={() => restore(item)}>
            <Image source={{ uri: photoUri(item) }} style={{ width: tile, height: tile }} contentFit="cover" />
          </Pressable>
        )}
        ListEmptyComponent={
          <Text style={[styles.hint, { color: theme.secondary, paddingTop: 40 }]}>Nothing marked for deletion.</Text>
        }
      />
      <View style={styles.footer}>
        <Pressable
          style={[styles.button, { backgroundColor: theme.delete, opacity: pending.length && !deleting ? 1 : 0.4 }]}
          disabled={!pending.length || deleting}
          onPress={onDelete}
        >
          <Text style={styles.buttonText}>
            Delete {pending.length} · {formatBytes(savings.device)}
          </Text>
        </Pressable>
        {usesICloud && (
          <Text style={[styles.hint, { color: theme.secondary }]}>
            Frees {formatBytes(savings.device)} on iPhone and {formatBytes(savings.cloud)} in iCloud
          </Text>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 8 },
  hint: { textAlign: 'center', fontSize: 14, paddingVertical: 10 },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
  button: { borderRadius: 14, paddingVertical: 16, paddingHorizontal: 32, alignItems: 'center', alignSelf: 'stretch' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  bigNumber: { fontSize: 56, fontWeight: '700' },
  caption: { fontSize: 20 },
  cloud: { fontSize: 17, fontWeight: '600', marginTop: 8 },
  note: { fontSize: 14, textAlign: 'center', marginVertical: 24, lineHeight: 20 },
});
