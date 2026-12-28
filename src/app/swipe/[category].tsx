import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { canKeepAsStill, SwipeCard, type SwipeCardHandle, type SwipeDirection } from '@/components/SwipeCard';
import type { Candidate, CategoryKey } from '@/lib/categories';
import { formatBytes } from '@/lib/format';
import { useLibrary } from '@/lib/library';
import { useTheme } from '@/lib/theme';

type HistoryEntry = { id: string; direction: SwipeDirection; position: number };

export default function SwipeScreen() {
  const theme = useTheme();
  const { category: key } = useLocalSearchParams<{ category: CategoryKey }>();
  const { categories, keep, markForDeletion, markForStill, restore, pending, pendingStill, savingsFor, usesICloud, assetById } =
    useLibrary();

  // Snapshot the deck so it doesn't reshuffle as the library state changes under us.
  const [deck] = useState(() => categories.find((c) => c.key === key));
  const [index, setIndex] = useState(0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const cardRef = useRef<SwipeCardHandle>(null);
  const drag = useSharedValue(0);

  if (!deck) return null;

  // Skip photos deleted since the deck was dealt (from Review, or outside the app).
  const exists = (position: number) => !!assetById(deck.candidates[position].asset.id);
  const nextAvailable = (from: number) => {
    let position = from;
    while (position < deck.candidates.length && !exists(position)) position++;
    return position;
  };
  const total = deck.candidates.length;
  const position = nextAvailable(index);
  const current = deck.candidates[position];
  const next = deck.candidates[nextAvailable(position + 1)];
  const savings = savingsFor(pending, pendingStill);
  const pendingCount = pending.length + pendingStill.length;
  const undoable = history.filter((entry) => assetById(entry.id));

  const onSwiped = (direction: SwipeDirection) => {
    if (!current) return;
    Haptics.impactAsync(direction === 'delete' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
    if (direction === 'keep') keep(current.asset.id);
    else if (direction === 'still') markForStill(current.asset.id);
    else markForDeletion(current.asset.id);
    setHistory((h) => [...h, { id: current.asset.id, direction, position }]);
    drag.value = 0;
    setIndex(position + 1);
  };

  const undo = () => {
    const last = undoable.at(-1);
    if (!last) return;
    Haptics.selectionAsync();
    restore(last.id);
    setHistory((h) => h.slice(0, h.indexOf(last)));
    drag.value = 0;
    setIndex(last.position);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['bottom']}>
      <Stack.Screen options={{ title: deck.title }} />

      <View style={[styles.track, { backgroundColor: theme.fill }]}>
        <View
          style={[styles.trackFill, { backgroundColor: theme.accent, width: `${total ? (position / total) * 100 : 0}%` }]}
        />
      </View>

      <View style={styles.counter}>
        <Text style={[styles.counterValue, { color: theme.text }]}>{formatBytes(savings.device)}</Text>
        <Text style={[styles.counterLabel, { color: theme.secondary }]}>
          {usesICloud ? `to free on iPhone · ${formatBytes(savings.cloud)} in iCloud` : 'ready to free'}
        </Text>
      </View>

      <View style={styles.deck}>
        {current ? (
          // Same parent and keys, so the card underneath is reused as the next top card instead of remounting.
          [next, current].map(
            (candidate) =>
              candidate && (
                <DeckCard
                  key={candidate.asset.id}
                  candidate={candidate}
                  isTop={candidate === current}
                  drag={drag}
                  cardRef={cardRef}
                  onSwiped={onSwiped}
                />
              ),
          )
        ) : (
          <View style={styles.done}>
            <SymbolView name="checkmark.circle.fill" size={64} tintColor={theme.keep} />
            <Text style={[styles.doneTitle, { color: theme.text }]}>All caught up</Text>
            <Text style={[styles.counterLabel, { color: theme.secondary, textAlign: 'center' }]}>
              Nothing left in {deck.title.toLowerCase()}.
            </Text>
          </View>
        )}
      </View>

      <View style={styles.hint}>
        {current && history.length === 0 ? (
          <>
            <Text style={[styles.hintText, { color: theme.delete }]}>← Delete</Text>
            <Text style={[styles.hintText, { color: theme.secondary }]}>
              {position + 1} of {total}
            </Text>
            <Text style={[styles.hintText, { color: theme.keep }]}>Keep →</Text>
          </>
        ) : (
          <Text style={[styles.hintText, { color: theme.secondary, flex: 1, textAlign: 'center' }]}>
            {current ? `${position + 1} of ${total}` : ' '}
          </Text>
        )}
      </View>

      <View style={styles.actions}>
        <RoundButton
          symbol="xmark"
          color={theme.delete}
          disabled={!current}
          onPress={() => cardRef.current?.swipe('delete')}
        />
        <RoundButton symbol="arrow.uturn.backward" color={theme.secondary} small disabled={!undoable.length} onPress={undo} />
        {current && canKeepAsStill(current.asset) && (
          <RoundButton
            symbol="livephoto.slash"
            color={theme.accent}
            small
            onPress={() => cardRef.current?.swipe('still')}
          />
        )}
        <RoundButton symbol="heart.fill" color={theme.keep} disabled={!current} onPress={() => cardRef.current?.swipe('keep')} />
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.review,
          { backgroundColor: theme.accent, opacity: !pendingCount ? 0.35 : pressed ? 0.8 : 1 },
        ]}
        disabled={!pendingCount}
        onPress={() => router.push('/review')}
      >
        <Text style={styles.reviewText}>
          {pendingCount ? `Review ${pendingCount} changes` : 'Swipe left on what you don’t need'}
        </Text>
        {pendingCount > 0 && <SymbolView name="chevron.right" size={14} tintColor="#fff" weight="semibold" />}
      </Pressable>
    </SafeAreaView>
  );
}

function DeckCard(props: {
  candidate: Candidate;
  isTop: boolean;
  drag: SharedValue<number>;
  cardRef: React.RefObject<SwipeCardHandle | null>;
  onSwiped: (direction: SwipeDirection) => void;
}) {
  const { isTop, drag } = props;
  const style = useAnimatedStyle(() => {
    if (isTop) return { transform: [{ scale: 1 }], opacity: 1 };
    const p = Math.abs(drag.value);
    return { transform: [{ scale: interpolate(p, [0, 1], [0.93, 1]) }], opacity: interpolate(p, [0, 1], [0.5, 1]) };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents={isTop ? 'auto' : 'none'}>
      <SwipeCard
        candidate={props.candidate}
        ref={isTop ? props.cardRef : undefined}
        onSwiped={isTop ? props.onSwiped : () => {}}
        active={isTop}
        drag={drag}
      />
    </Animated.View>
  );
}

function RoundButton(props: {
  symbol: SFSymbol;
  color: string;
  small?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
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
          opacity: props.disabled ? 0.35 : 1,
          transform: [{ scale: pressed ? 0.92 : 1 }],
        },
      ]}
    >
      <SymbolView name={props.symbol} size={props.small ? 20 : 28} tintColor={props.color} weight="bold" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 4 },
  trackFill: { height: 4, borderRadius: 2 },
  counter: { alignItems: 'center', paddingVertical: 14 },
  counterValue: { fontSize: 36, fontWeight: '700', fontVariant: ['tabular-nums'] },
  counterLabel: { fontSize: 15 },
  deck: { flex: 1 },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
  doneTitle: { fontSize: 26, fontWeight: '700' },
  hint: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 12 },
  hintText: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 24, paddingVertical: 16 },
  round: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
  },
  review: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  reviewText: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
