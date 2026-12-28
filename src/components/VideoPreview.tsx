import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import PhotoScanner from '../../modules/photo-scanner';

type State = 'idle' | 'loading' | 'ready' | 'error';

/** Tap-to-play preview for a library video. Loads lazily since iCloud videos need a download. */
export function VideoPreview({ id }: { id: string }) {
  const [uri, setUri] = useState<string | null>(null);
  const [state, setState] = useState<State>('idle');
  const [playing, setPlaying] = useState(false);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
  });

  useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying }) => setPlaying(isPlaying));
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    if (uri) player.play();
  }, [uri, player]);

  const onPress = async () => {
    if (state === 'ready') {
      if (playing) player.pause();
      else player.play();
      return;
    }
    if (state === 'loading') return;
    setState('loading');
    const url = await PhotoScanner.getVideoUrl(id).catch(() => null);
    if (!url) {
      setState('error');
      return;
    }
    setUri(url);
    setState('ready');
  };

  return (
    <Pressable style={StyleSheet.absoluteFill} onPress={onPress}>
      {state === 'ready' && (
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      )}
      {!playing && (
        <View style={styles.center} pointerEvents="none">
          <View style={styles.button}>
            {state === 'loading' ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <SymbolView name="play.fill" size={30} tintColor="#fff" style={{ marginLeft: 4 }} />
            )}
          </View>
          {state === 'loading' && <Text style={styles.label}>Loading video…</Text>}
          {state === 'error' && <Text style={styles.label}>Couldn’t load this video. Tap to try again.</Text>}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10 },
  button: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
});
