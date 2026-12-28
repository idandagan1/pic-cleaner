import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useCallback, useImperativeHandle, useRef, type Ref } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { PhotoAsset } from '../../modules/photo-scanner';
import type { Candidate } from '@/lib/categories';
import { formatBytes, formatDate, formatDuration, photoUri } from '@/lib/format';
import { useTheme } from '@/lib/theme';

export type SwipeDirection = 'keep' | 'delete';

export type SwipeCardHandle = {
  swipe: (direction: SwipeDirection) => void;
};

type Props = {
  candidate: Candidate;
  onSwiped: (direction: SwipeDirection) => void;
  /** Drag progress shared with the card underneath: -1 (delete) … 1 (keep). */
  drag?: SharedValue<number>;
  ref?: Ref<SwipeCardHandle>;
};

const VELOCITY_THRESHOLD = 800;

function badgeFor(asset: PhotoAsset): { symbol: SFSymbol; label: string } | null {
  if (asset.mediaType === 'video') return { symbol: 'play.fill', label: formatDuration(asset.duration) };
  if (asset.isScreenshot) return { symbol: 'camera.viewfinder', label: 'Screenshot' };
  if (asset.isBurstExtra) return { symbol: 'square.stack.3d.down.right.fill', label: 'Burst' };
  if (asset.isLivePhoto) return { symbol: 'livephoto', label: 'Live' };
  return null;
}

const tick = () => {
  Haptics.selectionAsync();
};

export function SwipeCard({ candidate, onSwiped, drag, ref }: Props) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const threshold = width * 0.3;
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  // Set once the card is leaving, so a second tap or drag can't swipe it twice.
  const dismissed = useSharedValue(false);
  const pastThreshold = useSharedValue(false);
  // The card underneath becomes the top card without remounting, so the
  // callback has to be read at call time rather than captured.
  const onSwipedRef = useRef(onSwiped);
  onSwipedRef.current = onSwiped;
  const notifySwiped = useCallback((direction: SwipeDirection) => onSwipedRef.current(direction), []);

  const flyAway = (direction: SwipeDirection) => {
    'worklet';
    if (dismissed.value) return;
    dismissed.value = true;
    const sign = direction === 'keep' ? 1 : -1;
    if (drag) drag.value = withTiming(sign, { duration: 220 });
    translateX.value = withTiming(sign * width * 1.5, { duration: 220 }, (finished) => {
      if (finished) scheduleOnRN(notifySwiped, direction);
    });
  };

  useImperativeHandle(ref, () => ({ swipe: flyAway }));

  const pan = usePanGesture({
    onUpdate: (e) => {
      'worklet';
      if (dismissed.value) return;
      translateX.value = e.translationX;
      translateY.value = e.translationY;
      if (drag) drag.value = Math.max(-1, Math.min(1, e.translationX / threshold));
      const past = Math.abs(e.translationX) > threshold;
      if (past !== pastThreshold.value) {
        pastThreshold.value = past;
        scheduleOnRN(tick);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      if (dismissed.value) return;
      if (Math.abs(e.translationX) > threshold || Math.abs(e.velocityX) > VELOCITY_THRESHOLD) {
        flyAway(e.translationX > 0 ? 'keep' : 'delete');
      } else {
        translateX.value = withSpring(0);
        translateY.value = withSpring(0);
        if (drag) drag.value = withSpring(0);
        pastThreshold.value = false;
      }
    },
  });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value * 0.4 },
      { rotate: `${interpolate(translateX.value, [-width, width], [-10, 10])}deg` },
    ],
  }));
  const keepTint = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [0, threshold], [0, 0.35], 'clamp'),
  }));
  const deleteTint = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [-threshold, 0], [0.35, 0], 'clamp'),
  }));
  const keepIcon = useAnimatedStyle(() => {
    const p = interpolate(translateX.value, [0, threshold], [0, 1], 'clamp');
    return { opacity: p, transform: [{ scale: 0.6 + p * 0.4 }] };
  });
  const deleteIcon = useAnimatedStyle(() => {
    const p = interpolate(translateX.value, [-threshold, 0], [1, 0], 'clamp');
    return { opacity: p, transform: [{ scale: 0.6 + p * 0.4 }] };
  });

  const { asset, compareToId } = candidate;
  const uri = photoUri(asset.id);
  const badge = badgeFor(asset);
  const onlyInICloud = asset.localSize < asset.size;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, cardStyle]}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
        <View style={[StyleSheet.absoluteFill, styles.dim]} />
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" transition={120} />

        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.7)']} style={styles.gradient} pointerEvents="none" />
        <View style={styles.caption} pointerEvents="none">
          <Text style={styles.size}>{formatBytes(asset.size)}</Text>
          <Text style={styles.meta}>
            {formatDate(asset.creationTime)} · {asset.width}×{asset.height}
          </Text>
          {onlyInICloud && (
            <View style={styles.row}>
              <SymbolView name="icloud.fill" size={13} tintColor="rgba(255,255,255,0.85)" />
              <Text style={styles.meta}>Only {formatBytes(asset.localSize)} on this iPhone</Text>
            </View>
          )}
        </View>

        {badge && (
          <View style={[styles.pill, styles.badge]}>
            <SymbolView name={badge.symbol} size={12} tintColor="#fff" />
            <Text style={styles.pillText}>{badge.label}</Text>
          </View>
        )}

        {compareToId && (
          <View style={styles.compare}>
            <Image source={{ uri: photoUri(compareToId) }} style={styles.compareImage} contentFit="cover" />
            <View style={[styles.pill, styles.compareLabel]}>
              <SymbolView name="heart.fill" size={10} tintColor={theme.keep} />
              <Text style={styles.pillText}>Keeping</Text>
            </View>
          </View>
        )}

        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.keep }, keepTint]} pointerEvents="none" />
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.delete }, deleteTint]} pointerEvents="none" />
        <Animated.View style={[styles.centerIcon, { backgroundColor: theme.keep }, keepIcon]} pointerEvents="none">
          <SymbolView name="heart.fill" size={40} tintColor="#fff" />
        </Animated.View>
        <Animated.View style={[styles.centerIcon, { backgroundColor: theme.delete }, deleteIcon]} pointerEvents="none">
          <SymbolView name="trash.fill" size={38} tintColor="#fff" />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  card: {
    ...StyleSheet.absoluteFill,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#111',
    borderCurve: 'continuous',
  },
  dim: { backgroundColor: 'rgba(0,0,0,0.25)' },
  gradient: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 160 },
  caption: { position: 'absolute', left: 20, right: 20, bottom: 18, gap: 3 },
  size: { color: '#fff', fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  meta: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pillText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  badge: { position: 'absolute', top: 16, left: 16 },
  compare: { position: 'absolute', top: 16, right: 16, alignItems: 'center' },
  compareImage: { width: 76, height: 76, borderRadius: 14, borderWidth: 2, borderColor: '#fff' },
  compareLabel: { marginTop: -12 },
  centerIcon: {
    position: 'absolute',
    alignSelf: 'center',
    top: '42%',
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
