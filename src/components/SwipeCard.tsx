import { Image } from 'expo-image';
import { useImperativeHandle, type Ref } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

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
  ref?: Ref<SwipeCardHandle>;
};

const VELOCITY_THRESHOLD = 800;

export function SwipeCard({ candidate, onSwiped, ref }: Props) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const distanceThreshold = width * 0.3;
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  // Set once the card is leaving, so a second tap or drag can't swipe it twice.
  const dismissed = useSharedValue(false);

  const flyAway = (direction: SwipeDirection) => {
    'worklet';
    if (dismissed.value) return;
    dismissed.value = true;
    const sign = direction === 'keep' ? 1 : -1;
    translateX.value = withTiming(sign * width * 1.5, { duration: 220 }, (finished) => {
      if (finished) scheduleOnRN(onSwiped, direction);
    });
  };

  useImperativeHandle(ref, () => ({ swipe: flyAway }));

  const pan = usePanGesture({
    onUpdate: (e) => {
      'worklet';
      if (dismissed.value) return;
      translateX.value = e.translationX;
      translateY.value = e.translationY;
    },
    onDeactivate: (e) => {
      'worklet';
      if (dismissed.value) return;
      if (Math.abs(e.translationX) > distanceThreshold || Math.abs(e.velocityX) > VELOCITY_THRESHOLD) {
        flyAway(e.translationX > 0 ? 'keep' : 'delete');
      } else {
        translateX.value = withSpring(0);
        translateY.value = withSpring(0);
      }
    },
  });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { rotate: `${interpolate(translateX.value, [-width, width], [-12, 12])}deg` },
    ],
  }));
  const keepStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [0, distanceThreshold], [0, 1], 'clamp'),
  }));
  const deleteStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.value, [-distanceThreshold, 0], [1, 0], 'clamp'),
  }));

  const { asset, compareToId } = candidate;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, { backgroundColor: theme.surface }, cardStyle]}>
        <View style={styles.imageWrap}>
          <Image source={{ uri: photoUri(asset.id) }} style={StyleSheet.absoluteFill} contentFit="contain" />
          {asset.mediaType === 'video' && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>▶ {formatDuration(asset.duration)}</Text>
            </View>
          )}
          {compareToId && (
            <View style={styles.compare}>
              <Image source={{ uri: photoUri(compareToId) }} style={styles.compareImage} contentFit="cover" />
              <Text style={styles.compareLabel}>Keeping</Text>
            </View>
          )}
          <Animated.View style={[styles.stamp, styles.stampKeep, { borderColor: theme.keep }, keepStyle]}>
            <Text style={[styles.stampText, { color: theme.keep }]}>KEEP</Text>
          </Animated.View>
          <Animated.View style={[styles.stamp, styles.stampDelete, { borderColor: theme.delete }, deleteStyle]}>
            <Text style={[styles.stampText, { color: theme.delete }]}>DELETE</Text>
          </Animated.View>
        </View>
        <View style={styles.footer}>
          <Text style={[styles.size, { color: theme.text }]}>{formatBytes(asset.size)}</Text>
          <Text style={[styles.meta, { color: theme.secondary }]}>
            {formatDate(asset.creationTime)} · {asset.width}×{asset.height}
            {asset.localSize < asset.size && ` · ${formatBytes(asset.localSize)} on iPhone`}
          </Text>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  card: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
  },
  imageWrap: { flex: 1, backgroundColor: '#00000008' },
  footer: { paddingHorizontal: 20, paddingVertical: 14, gap: 2 },
  size: { fontSize: 20, fontWeight: '600' },
  meta: { fontSize: 14 },
  badge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: '#000000AA',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  compare: { position: 'absolute', bottom: 12, right: 12, alignItems: 'center' },
  compareImage: { width: 72, height: 72, borderRadius: 12, borderWidth: 2, borderColor: '#fff' },
  compareLabel: { marginTop: 4, color: '#fff', fontSize: 11, fontWeight: '600', textShadowColor: '#000', textShadowRadius: 4 },
  stamp: { position: 'absolute', top: 24, borderWidth: 3, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 4 },
  stampKeep: { left: 24, transform: [{ rotate: '-12deg' }] },
  stampDelete: { right: 24, transform: [{ rotate: '12deg' }] },
  stampText: { fontSize: 28, fontWeight: '800', letterSpacing: 2 },
});
