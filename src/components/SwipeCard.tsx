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
import { useLibrary } from '@/lib/library';
import { useTheme } from '@/lib/theme';
import { VideoPreview } from './VideoPreview';

/** `still`: keep a Live Photo as a plain photo, dropping its video. */
export type SwipeDirection = 'keep' | 'delete' | 'still';

export type SwipeCardHandle = {
  swipe: (direction: SwipeDirection) => void;
};

type Props = {
  candidate: Candidate;
  onSwiped: (direction: SwipeDirection) => void;
  /** Drag progress shared with the card underneath: 0 at rest, 1 when the card is about to go. */
  drag?: SharedValue<number>;
  /** Only the top card loads interactive content such as video playback. */
  active?: boolean;
  ref?: Ref<SwipeCardHandle>;
};

const VELOCITY_THRESHOLD = 800;
const UP_THRESHOLD = 120;

export function canKeepAsStill(asset: PhotoAsset): boolean {
  return asset.liveVideoSize > 0;
}

function badgeFor(asset: PhotoAsset): { symbol: SFSymbol; label: string } | null {
  if (asset.mediaType === 'video') return { symbol: 'play.fill', label: formatDuration(asset.duration) };
  if (asset.isScreenshot) return { symbol: 'camera.viewfinder', label: 'Screenshot' };
  if (asset.isBurstExtra) return { symbol: 'square.stack.3d.down.right.fill', label: 'Burst' };
  if (asset.isLivePhoto) return { symbol: 'livephoto', label: 'Live Photo' };
  return null;
}

const tick = () => {
  Haptics.selectionAsync();
};

export function SwipeCard({ candidate, onSwiped, drag, active = true, ref }: Props) {
  const theme = useTheme();
  const { usesICloud } = useLibrary();
  const { width, height } = useWindowDimensions();
  const threshold = width * 0.3;
  const { asset, compareToId } = candidate;
  const allowStill = canKeepAsStill(asset);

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
    if (drag) drag.value = withTiming(1, { duration: 220 });
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(notifySwiped, direction);
    };
    if (direction === 'still') {
      translateY.value = withTiming(-height * 1.2, { duration: 240 }, done);
    } else {
      translateX.value = withTiming((direction === 'keep' ? 1 : -1) * width * 1.5, { duration: 220 }, done);
    }
  };

  useImperativeHandle(ref, () => ({ swipe: flyAway }));

  const pan = usePanGesture({
    onUpdate: (e) => {
      'worklet';
      if (dismissed.value) return;
      translateX.value = e.translationX;
      translateY.value = e.translationY;
      const up = allowStill ? Math.max(0, -e.translationY) / UP_THRESHOLD : 0;
      const side = Math.abs(e.translationX) / threshold;
      if (drag) drag.value = Math.min(1, Math.max(up, side));
      const past = side > 1 || (up > 1 && -e.translationY > Math.abs(e.translationX));
      if (past !== pastThreshold.value) {
        pastThreshold.value = past;
        scheduleOnRN(tick);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      if (dismissed.value) return;
      const goingUp = allowStill && -e.translationY > Math.abs(e.translationX);
      if (goingUp && (-e.translationY > UP_THRESHOLD || -e.velocityY > VELOCITY_THRESHOLD)) {
        flyAway('still');
      } else if (!goingUp && (Math.abs(e.translationX) > threshold || Math.abs(e.velocityX) > VELOCITY_THRESHOLD)) {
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
      { translateY: allowStill ? Math.min(translateY.value, translateY.value * 0.4) : translateY.value * 0.4 },
      { rotate: `${interpolate(translateX.value, [-width, width], [-10, 10])}deg` },
    ],
  }));
  // Horizontal intent wins unless the drag is mostly upward.
  const upAmount = () => {
    'worklet';
    return allowStill && -translateY.value > Math.abs(translateX.value) ? -translateY.value : 0;
  };
  const sideAmount = (sign: 1 | -1) => {
    'worklet';
    return upAmount() > 0 ? 0 : Math.max(0, sign * translateX.value);
  };
  const tint = (amount: number, limit: number) => {
    'worklet';
    return interpolate(amount, [0, limit], [0, 0.35], 'clamp');
  };
  const icon = (amount: number, limit: number) => {
    'worklet';
    const p = interpolate(amount, [0, limit], [0, 1], 'clamp');
    return { opacity: p, transform: [{ scale: 0.6 + p * 0.4 }] };
  };
  const keepTint = useAnimatedStyle(() => ({ opacity: tint(sideAmount(1), threshold) }));
  const deleteTint = useAnimatedStyle(() => ({ opacity: tint(sideAmount(-1), threshold) }));
  const stillTint = useAnimatedStyle(() => ({ opacity: tint(upAmount(), UP_THRESHOLD) }));
  const keepIcon = useAnimatedStyle(() => icon(sideAmount(1), threshold));
  const deleteIcon = useAnimatedStyle(() => icon(sideAmount(-1), threshold));
  const stillIcon = useAnimatedStyle(() => icon(upAmount(), UP_THRESHOLD));

  const uri = photoUri(asset.id);
  const badge = badgeFor(asset);
  // With "Optimize iPhone Storage" the phone holds only a small preview.
  const originalInICloud = usesICloud && asset.localSize < asset.size / 2;
  const where = !usesICloud ? 'on this iPhone' : originalInICloud ? 'in iCloud' : 'on iPhone and in iCloud';

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, cardStyle]}>
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} />
        <View style={[StyleSheet.absoluteFill, styles.dim]} />
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" transition={120} />
        {asset.mediaType === 'video' && active && <VideoPreview id={asset.id} />}

        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.75)']} style={styles.gradient} pointerEvents="none" />
        <View style={styles.caption} pointerEvents="none">
          <View style={styles.sizeRow}>
            <Text style={styles.size}>{formatBytes(asset.size)}</Text>
            {originalInICloud && <SymbolView name="icloud.fill" size={16} tintColor="#fff" />}
            <Text style={styles.where}>{where}</Text>
          </View>
          <Text style={styles.meta}>
            {formatDate(asset.creationTime)} · {asset.width}×{asset.height}
          </Text>
          {originalInICloud && (
            <Text style={styles.meta}>The original is in iCloud. This iPhone keeps only a small preview.</Text>
          )}
          {allowStill && (
            <View style={styles.liveNote}>
              <SymbolView name="livephoto" size={16} tintColor="#fff" />
              <Text style={styles.liveText}>
                <Text style={styles.liveStrong}>Live Photo: </Text>
                {formatBytes(asset.liveVideoSize)} of this is a 3-second video. Swipe up to keep just the photo.
              </Text>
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
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.accent }, stillTint]} pointerEvents="none" />
        <Animated.View style={[styles.centerIcon, { backgroundColor: theme.keep }, keepIcon]} pointerEvents="none">
          <SymbolView name="heart.fill" size={40} tintColor="#fff" />
        </Animated.View>
        <Animated.View style={[styles.centerIcon, { backgroundColor: theme.delete }, deleteIcon]} pointerEvents="none">
          <SymbolView name="trash.fill" size={38} tintColor="#fff" />
        </Animated.View>
        <Animated.View style={[styles.centerIcon, { backgroundColor: theme.accent }, stillIcon]} pointerEvents="none">
          <SymbolView name="livephoto.slash" size={40} tintColor="#fff" />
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
  gradient: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 220 },
  caption: { position: 'absolute', left: 20, right: 20, bottom: 18, gap: 4 },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  size: { color: '#fff', fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  where: { color: '#fff', fontSize: 17, fontWeight: '600' },
  meta: { color: 'rgba(255,255,255,0.85)', fontSize: 14, lineHeight: 19 },
  liveNote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 12,
    padding: 10,
    marginTop: 6,
  },
  liveText: { flex: 1, color: '#fff', fontSize: 13, lineHeight: 18 },
  liveStrong: { fontWeight: '700' },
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
    top: '38%',
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
