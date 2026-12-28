import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SwipeCard, type SwipeCardHandle, type SwipeDirection } from '@/components/SwipeCard';
import type { CategoryKey } from '@/lib/categories';
import { formatBytes } from '@/lib/format';
import { useLibrary } from '@/lib/library';
import { useTheme } from '@/lib/theme';

type HistoryEntry = { id: string; direction: SwipeDirection; position: number };

export default function SwipeScreen() {
  const theme = useTheme();
  const { category: key } = useLocalSearchParams<{ category: CategoryKey }>();
  const { categories, keep, markForDeletion, restore, pending, savingsFor, usesICloud, assetById } = useLibrary();

  // Snapshot the deck so it doesn't reshuffle as the library state changes under us.
  const [deck] = useState(() => categories.find((c) => c.key === key));
  const [index, setIndex] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const cardRef = useRef<SwipeCardHandle>(null);

  if (!deck) return null;

  // Skip photos deleted since the deck was dealt (from Review, or outside the app).
  const exists = (position: number) => !!assetById(deck.candidates[position].asset.id);
  const nextAvailable = (from: number) => {
    let position = from;
    while (position < deck.candidates.length && !exists(position)) position++;
    return position;
  };
  const position = nextAvailable(index);
  const current = deck.candidates[position];
  const next = deck.candidates[nextAvailable(position + 1)];
  const savings = savingsFor(pending);
  const undoable = history.filter((entry) => assetById(entry.id));

  const onSwiped = (direction: SwipeDirection) => {
    if (!current) return;
    if (direction === 'keep') keep(current.asset.id);
    else markForDeletion(current.asset.id);
    setHistory((h) => [...h, { id: current.asset.id, direction, position }]);
    setIndex(position + 1);
  };

  const undo = () => {
    const last = undoable.at(-1);
    if (!last) return;
    restore(last.id);
    setHistory((h) => h.slice(0, h.indexOf(last)));
    setIndex(last.position);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['bottom']}>
      <Stack.Screen options={{ title: deck.title }} />

      <View style={styles.counter}>
        <Text style={[styles.counterValue, { color: theme.text }]}>{formatBytes(savings.device)}</Text>
        <Text style={[styles.counterLabel, { color: theme.secondary }]}>
          {usesICloud ? `on iPhone · ${formatBytes(savings.cloud)} in iCloud` : 'ready to free'}
        </Text>
        <Text style={[styles.counterLabel, { color: theme.secondary }]}>
          {Math.min(position + 1, deck.candidates.length)} of {deck.candidates.length}
        </Text>
      </View>

      <View style={styles.deck}>
        {current ? (
          <>
            {next && (
              <View style={[StyleSheet.absoluteFill, styles.behind]} pointerEvents="none">
                <SwipeCard key={next.asset.id} candidate={next} onSwiped={() => {}} />
              </View>
            )}
            <SwipeCard key={current.asset.id} ref={cardRef} candidate={current} onSwiped={onSwiped} />
          </>
        ) : (
          <View style={styles.done}>
            <Text style={[styles.doneTitle, { color: theme.text }]}>All caught up</Text>
            <Text style={[styles.counterLabel, { color: theme.secondary }]}>
              Nothing left in {deck.title.toLowerCase()}.
            </Text>
          </View>
        )}
      </View>

      <View style={styles.actions}>
        <RoundButton label="✕" color={theme.delete} disabled={!current} onPress={() => cardRef.current?.swipe('delete')} />
        <RoundButton label="↺" color={theme.secondary} small disabled={undoable.length === 0} onPress={undo} />
        <RoundButton label="✓" color={theme.keep} disabled={!current} onPress={() => cardRef.current?.swipe('keep')} />
      </View>

      <Pressable
        style={[styles.review, { backgroundColor: theme.accent, opacity: pending.length ? 1 : 0.4 }]}
        disabled={!pending.length}
        onPress={() => router.push('/review')}
      >
        <Text style={styles.reviewText}>Review {pending.length} to delete</Text>
      </Pressable>
    </SafeAreaView>
  );
}

function RoundButton(props: { label: string; color: string; small?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme();
  const size = props.small ? 52 : 68;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [
        styles.round,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.surface,
          opacity: props.disabled ? 0.35 : pressed ? 0.6 : 1,
        },
      ]}
    >
      <Text style={{ color: props.color, fontSize: props.small ? 22 : 28, fontWeight: '600' }}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  counter: { alignItems: 'center', paddingVertical: 12 },
  counterValue: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  counterLabel: { fontSize: 15 },
  deck: { flex: 1 },
  behind: { transform: [{ scale: 0.95 }], opacity: 0.6 },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  doneTitle: { fontSize: 24, fontWeight: '600' },
  actions: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 28, paddingVertical: 20 },
  round: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  review: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginBottom: 8 },
  reviewText: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
