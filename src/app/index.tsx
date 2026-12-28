import * as Application from 'expo-application';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Progress } from '../../modules/photo-scanner';
import type { Category } from '@/lib/categories';
import { CATEGORY_STYLE } from '@/lib/categoryStyle';
import { formatBytes } from '@/lib/format';
import { useLibrary } from '@/lib/library';
import { useTheme } from '@/lib/theme';

export default function HomeScreen() {
  const { permission } = useLibrary();
  if (permission === 'authorized' || permission === 'limited') return <Dashboard />;
  return <Onboarding />;
}

const FEATURES: { symbol: SFSymbol; title: string; body: string }[] = [
  { symbol: 'hand.draw', title: 'Swipe to decide', body: 'Left to delete, right to keep. Undo anytime.' },
  { symbol: 'sparkles', title: 'Smart picks', body: 'Similar shots, big videos, screenshots and bursts first.' },
  { symbol: 'lock.shield', title: 'Private by design', body: 'Everything happens on your iPhone. Nothing is uploaded.' },
];

function Onboarding() {
  const theme = useTheme();
  const { permission, requestPermission } = useLibrary();
  const blocked = permission === 'denied' || permission === 'restricted';

  return (
    <SafeAreaView style={[styles.onboarding, { backgroundColor: theme.background }]}>
      <View style={styles.onboardingBody}>
        <Image source={require('../../assets/icon.png')} style={styles.appIcon} />
        <Text style={[styles.hero, { color: theme.text }]}>Free up space,{'\n'}one swipe at a time.</Text>
        <View style={styles.features}>
          {FEATURES.map((f) => (
            <View key={f.title} style={styles.feature}>
              <SymbolView name={f.symbol} size={26} tintColor={theme.accent} style={styles.featureIcon} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.featureTitle, { color: theme.text }]}>{f.title}</Text>
                <Text style={[styles.featureBody, { color: theme.secondary }]}>{f.body}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>
      <PrimaryButton onPress={blocked ? () => Linking.openSettings() : requestPermission}>
        {blocked ? 'Open Settings' : 'Allow Photo Access'}
      </PrimaryButton>
      <Text style={[styles.footnote, { color: theme.secondary }]}>
        {blocked
          ? 'Photo access is off. Turn it on in Settings › Pic Cleaner › Photos.'
          : 'Choose “Allow Full Access” so we can find everything worth cleaning.'}
      </Text>
    </SafeAreaView>
  );
}

function Dashboard() {
  const theme = useTheme();
  const {
    permission,
    assets,
    scanProgress,
    duplicatesProgress,
    categories,
    pending,
    pendingStill,
    awaitingOffload,
    freed,
    keptCount,
    resetKept,
    savingsFor,
  } = useLibrary();

  const librarySize = assets?.reduce((sum, a) => sum + a.size, 0) ?? 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: theme.text }]}>Pic Cleaner</Text>

        <LinearGradient colors={[theme.accent, theme.accentDeep]} style={styles.hero2}>
          <Text style={styles.heroLabel}>Freed so far</Text>
          <Text style={styles.heroValue}>{formatBytes(freed.device)}</Text>
          {freed.cloud > 0 && <Text style={styles.heroSub}>+ {formatBytes(freed.cloud)} in iCloud</Text>}
          {awaitingOffload.count > 0 && (
            <View style={[styles.heroRow, { marginTop: 8 }]}>
              <SymbolView name="icloud.and.arrow.up" size={16} tintColor="rgba(255,255,255,0.85)" />
              <Text style={[styles.heroSub, { flex: 1 }]}>
                {awaitingOffload.count} new {awaitingOffload.count === 1 ? 'still uses' : 'stills use'}{' '}
                {formatBytes(awaitingOffload.bytes)} on iPhone until iOS moves them to iCloud
              </Text>
            </View>
          )}
          <View style={styles.heroDivider} />
          <View style={styles.heroRow}>
            <SymbolView name="photo.on.rectangle" size={16} tintColor="rgba(255,255,255,0.85)" />
            <Text style={styles.heroSub}>
              {assets
                ? `${assets.length.toLocaleString()} items · ${formatBytes(librarySize)} in your library`
                : 'Reading your library…'}
            </Text>
          </View>
        </LinearGradient>

        {permission === 'limited' && (
          <Pressable onPress={() => Linking.openSettings()}>
            <Text style={[styles.footnote, { color: theme.secondary }]}>
              You’ve shared only some photos. <Text style={{ color: theme.accent }}>Allow full access</Text>
            </Text>
          </Pressable>
        )}

        {pending.length + pendingStill.length > 0 && (
          <Pressable
            onPress={() => router.push('/review')}
            style={({ pressed }) => [styles.card, styles.rowCard, { backgroundColor: theme.surface, opacity: pressed ? 0.7 : 1 }]}
          >
            <IconTile symbol="trash.fill" tint={theme.delete} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>{describePending(pending.length, pendingStill.length)}</Text>
              <Text style={[styles.rowSubtitle, { color: theme.secondary }]}>
                Review and free {formatBytes(savingsFor(pending, pendingStill).device)}
              </Text>
            </View>
            <SymbolView name="chevron.right" size={14} tintColor={theme.secondary} weight="semibold" />
          </Pressable>
        )}

        {!assets ? (
          <View style={[styles.card, styles.scanCard, { backgroundColor: theme.surface }]}>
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
              <View style={[styles.card, styles.notice, { backgroundColor: theme.surface }]}>
                <ActivityIndicator size="small" color={theme.accent} />
                <Text style={[styles.rowSubtitle, { color: theme.text, flex: 1, marginTop: 0 }]}>
                  You can start now. We’re still finding similar photos in the background, and they’ll show up below
                  when ready.
                </Text>
              </View>
            )}
            <Text style={[styles.section, { color: theme.secondary }]}>CLEAN UP</Text>
            <View style={[styles.card, { backgroundColor: theme.surface }]}>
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
              {keptCount.toLocaleString()} photos you kept are hidden.{' '}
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

function describePending(deletes: number, stills: number) {
  const parts = [];
  if (deletes) parts.push(`${deletes} to delete`);
  if (stills) parts.push(`${stills} to keep as still`);
  return parts.join(' · ');
}

function IconTile({ symbol, tint }: { symbol: SFSymbol; tint: string }) {
  return (
    <View style={[styles.iconTile, { backgroundColor: tint }]}>
      <SymbolView name={symbol} size={17} tintColor="#fff" />
    </View>
  );
}

function CategoryRow({ category, isLast, progress }: { category: Category; isLast: boolean; progress: Progress | null }) {
  const theme = useTheme();
  const count = category.candidates.length;
  const disabled = count === 0;
  // Cached results from a previous run stay usable while a rescan runs.
  const waiting = progress && count === 0;
  const { symbol, tint } = CATEGORY_STYLE[category.key];
  return (
    <Pressable
      disabled={disabled}
      onPress={() => router.push({ pathname: '/swipe/[category]', params: { category: category.key } })}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={{ opacity: disabled && !waiting ? 0.4 : 1 }}>
        <IconTile symbol={symbol} tint={tint} />
      </View>
      <View
        style={[
          styles.rowContent,
          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.separator },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, { color: disabled ? theme.secondary : theme.text }]}>{category.title}</Text>
          <Text style={[styles.rowSubtitle, { color: theme.secondary }]}>
            {progress
              ? `${count ? 'Updating' : 'Finding similar photos'}… ${percent(progress)}%`
              : count
                ? `${count.toLocaleString()} items · ${category.description}`
                : 'Nothing to clean here'}
          </Text>
          {waiting && <ProgressBar progress={progress} />}
        </View>
        {waiting ? (
          <ActivityIndicator color={theme.secondary} />
        ) : (
          count > 0 && (
            <Text style={[styles.rowSize, { color: theme.text }]}>{formatBytes(category.totalSize)}</Text>
          )
        )}
        {!disabled && <SymbolView name="chevron.right" size={13} tintColor={theme.secondary} weight="semibold" />}
      </View>
    </Pressable>
  );
}

function PrimaryButton({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.primary, { backgroundColor: theme.accent, opacity: pressed ? 0.85 : 1 }]}
    >
      <Text style={styles.primaryText}>{children}</Text>
    </Pressable>
  );
}

function ProgressBar({ progress }: { progress: Progress | null }) {
  const theme = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: theme.fill }]}>
      <View style={[styles.trackFill, { backgroundColor: theme.accent, width: `${progress ? percent(progress) : 0}%` }]} />
    </View>
  );
}

function percent({ done, total }: { done: number; total: number }) {
  return total ? Math.round((done / total) * 100) : 0;
}

const styles = StyleSheet.create({
  onboarding: { flex: 1, paddingHorizontal: 24, paddingBottom: 8 },
  onboardingBody: { flex: 1, justifyContent: 'center', gap: 28 },
  appIcon: { width: 88, height: 88, borderRadius: 20 },
  hero: { fontSize: 34, fontWeight: '800', lineHeight: 40, letterSpacing: -0.5 },
  features: { gap: 22 },
  feature: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  featureIcon: { width: 32, height: 32 },
  featureTitle: { fontSize: 17, fontWeight: '600' },
  featureBody: { fontSize: 15, lineHeight: 20, marginTop: 2 },
  primary: { borderRadius: 16, borderCurve: 'continuous', paddingVertical: 17, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  footnote: { fontSize: 13, textAlign: 'center', marginTop: 12, lineHeight: 18 },

  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  title: { fontSize: 34, fontWeight: '800', letterSpacing: -0.5, marginTop: 8 },
  hero2: { borderRadius: 22, borderCurve: 'continuous', padding: 20 },
  heroLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 15, fontWeight: '600' },
  heroValue: { color: '#fff', fontSize: 44, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 14 },
  heroDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.35)', marginVertical: 14 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  card: { borderRadius: 16, borderCurve: 'continuous', overflow: 'hidden' },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  section: { fontSize: 13, fontWeight: '600', letterSpacing: 0.5, marginTop: 6, marginBottom: -6, marginLeft: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, gap: 14 },
  rowContent: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, paddingRight: 16 },
  rowTitle: { fontSize: 17, fontWeight: '600' },
  rowSubtitle: { fontSize: 13, marginTop: 2 },
  rowSize: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  iconTile: { width: 32, height: 32, borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  scanCard: { padding: 24, alignItems: 'center', gap: 12 },
  notice: { padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  track: { alignSelf: 'stretch', height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 8 },
  trackFill: { height: 4, borderRadius: 2 },
  version: { fontSize: 12, textAlign: 'center', marginTop: 4 },
});
