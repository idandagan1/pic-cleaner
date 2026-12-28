import * as Application from 'expo-application';
import { router } from 'expo-router';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Progress } from '../../modules/photo-scanner';
import type { Category } from '@/lib/categories';
import { formatBytes } from '@/lib/format';
import { useLibrary } from '@/lib/library';
import { useTheme } from '@/lib/theme';

export default function HomeScreen() {
  const { permission } = useLibrary();
  if (permission === 'authorized' || permission === 'limited') return <Dashboard />;
  return <Onboarding />;
}

function Onboarding() {
  const theme = useTheme();
  const { permission, requestPermission } = useLibrary();
  const blocked = permission === 'denied' || permission === 'restricted';

  return (
    <SafeAreaView style={[styles.onboarding, { backgroundColor: theme.background }]}>
      <View style={styles.onboardingBody}>
        <Text style={[styles.hero, { color: theme.text }]}>Free up space,{'\n'}one swipe at a time.</Text>
        <Text style={[styles.body, { color: theme.secondary }]}>
          We’ll suggest photos and videos you probably don’t need. Swipe left to delete, right to keep.
        </Text>
        <Text style={[styles.body, { color: theme.secondary }]}>
          Everything happens on your iPhone. Your photos never leave your device.
        </Text>
      </View>
      <Pressable
        style={[styles.primary, { backgroundColor: theme.accent }]}
        onPress={blocked ? () => Linking.openSettings() : requestPermission}
      >
        <Text style={styles.primaryText}>{blocked ? 'Open Settings' : 'Allow Photo Access'}</Text>
      </Pressable>
      {blocked && (
        <Text style={[styles.footnote, { color: theme.secondary }]}>
          Photo access is off. Turn it on in Settings › Pic Cleaner › Photos.
        </Text>
      )}
    </SafeAreaView>
  );
}

function Dashboard() {
  const theme = useTheme();
  const { permission, assets, scanProgress, duplicatesProgress, categories, pending, freed, keptCount, resetKept } =
    useLibrary();

  const librarySize = assets?.reduce((sum, a) => sum + a.size, 0) ?? 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: theme.text }]}>Pic Cleaner</Text>

        <View style={[styles.statCard, { backgroundColor: theme.surface }]}>
          <Stat
            label={freed.cloud > 0 ? `Freed on iPhone\n${formatBytes(freed.cloud)} in iCloud` : 'Freed so far'}
            value={formatBytes(freed.device)}
          />
          <View style={[styles.divider, { backgroundColor: theme.separator }]} />
          <Stat
            label={assets ? `${assets.length.toLocaleString()} items` : 'Library'}
            value={assets ? formatBytes(librarySize) : '—'}
          />
        </View>

        {permission === 'limited' && (
          <Pressable onPress={() => Linking.openSettings()}>
            <Text style={[styles.footnote, { color: theme.secondary }]}>
              You’ve shared only some photos. <Text style={{ color: theme.accent }}>Allow full access</Text>
            </Text>
          </Pressable>
        )}

        {pending.length > 0 && (
          <Pressable
            style={[styles.pendingBanner, { backgroundColor: theme.delete }]}
            onPress={() => router.push('/review')}
          >
            <Text style={styles.primaryText}>{pending.length} ready to delete — Review</Text>
          </Pressable>
        )}

        {!assets ? (
          <View style={[styles.scanCard, { backgroundColor: theme.surface }]}>
            <ActivityIndicator color={theme.accent} />
            <Text style={[styles.rowTitle, { color: theme.text }]}>
              Scanning your library{scanProgress ? ` · ${percent(scanProgress)}%` : '…'}
            </Text>
            <ProgressBar progress={scanProgress} />
            <Text style={[styles.rowSubtitle, { color: theme.secondary, textAlign: 'center' }]}>
              Measuring how much space each photo and video takes. The first scan takes a moment; after that it’s
              quick.
            </Text>
          </View>
        ) : (
          <>
            {duplicatesProgress && (
              <View style={[styles.notice, { backgroundColor: theme.surface }]}>
                <ActivityIndicator size="small" color={theme.accent} />
                <Text style={[styles.rowSubtitle, { color: theme.text, flex: 1, marginTop: 0 }]}>
                  You can start now. We’re still finding similar photos in the background, and they’ll show up below
                  when ready.
                </Text>
              </View>
            )}
            <View style={[styles.list, { backgroundColor: theme.surface }]}>
              {categories.map((category, i) => (
                <CategoryRow
                  key={category.key}
                  category={category}
                  isLast={i === categories.length - 1}
                  progress={category.key === 'duplicates' ? duplicatesProgress : null}
                />
              ))}
            </View>
          </>
        )}

        {keptCount > 0 && (
          <Pressable onPress={resetKept}>
            <Text style={[styles.footnote, { color: theme.secondary }]}>
              {keptCount.toLocaleString()} photos marked as kept are hidden.{' '}
              <Text style={{ color: theme.accent }}>Show them again</Text>
            </Text>
          </Pressable>
        )}

        <Text style={[styles.version, { color: theme.secondary }]}>
          Version {Application.nativeApplicationVersion} ({Application.nativeBuildVersion})
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.secondary }]}>{label}</Text>
    </View>
  );
}

function CategoryRow({ category, isLast, progress }: { category: Category; isLast: boolean; progress: Progress | null }) {
  const theme = useTheme();
  const count = category.candidates.length;
  const disabled = count === 0;
  // Cached results from a previous run stay usable while a rescan runs.
  const waiting = progress && count === 0;
  return (
    <Pressable
      disabled={disabled}
      onPress={() => router.push({ pathname: '/swipe/[category]', params: { category: category.key } })}
      style={({ pressed }) => [
        styles.row,
        !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.separator },
        { opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, { color: disabled ? theme.secondary : theme.text }]}>{category.title}</Text>
        <Text style={[styles.rowSubtitle, { color: theme.secondary }]}>
          {progress ? `${count ? 'Updating' : 'Finding similar photos'}… ${percent(progress)}%` : category.description}
        </Text>
        {waiting && <ProgressBar progress={progress} />}
      </View>
      {waiting ? (
        <ActivityIndicator color={theme.secondary} />
      ) : (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.rowSize, { color: disabled ? theme.secondary : theme.text }]}>
            {formatBytes(category.totalSize)}
          </Text>
          <Text style={[styles.rowSubtitle, { color: theme.secondary }]}>{count.toLocaleString()} items</Text>
        </View>
      )}
      <Text style={[styles.chevron, { color: theme.separator }]}>›</Text>
    </Pressable>
  );
}

function ProgressBar({ progress }: { progress: Progress | null }) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.separator }]}>
      <View style={[styles.fill, { backgroundColor: theme.accent, width: `${progress ? percent(progress) : 0}%` }]} />
    </View>
  );
}

function percent({ done, total }: { done: number; total: number }) {
  return total ? Math.round((done / total) * 100) : 0;
}

const styles = StyleSheet.create({
  onboarding: { flex: 1, paddingHorizontal: 24, paddingBottom: 16 },
  onboardingBody: { flex: 1, justifyContent: 'center', gap: 16 },
  hero: { fontSize: 36, fontWeight: '700', lineHeight: 42 },
  body: { fontSize: 17, lineHeight: 24 },
  primary: { borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  footnote: { fontSize: 13, textAlign: 'center', marginTop: 12, lineHeight: 18 },
  scroll: { padding: 16, gap: 16 },
  title: { fontSize: 34, fontWeight: '700', marginTop: 8 },
  statCard: { borderRadius: 16, flexDirection: 'row', paddingVertical: 18 },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 13, textAlign: 'center' },
  divider: { width: StyleSheet.hairlineWidth },
  pendingBanner: { borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  list: { borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, gap: 12 },
  rowTitle: { fontSize: 17, fontWeight: '500' },
  rowSubtitle: { fontSize: 13, marginTop: 2 },
  rowSize: { fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chevron: { fontSize: 24, marginLeft: 4 },
  scanCard: { borderRadius: 16, padding: 24, alignItems: 'center', gap: 12 },
  notice: { borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: { alignSelf: 'stretch', height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 8 },
  fill: { height: 4, borderRadius: 2 },
  version: { fontSize: 12, textAlign: 'center', marginTop: 8 },
});
