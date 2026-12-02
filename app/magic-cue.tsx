import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { MagicCueEntity, MagicCueType } from '@/types/mail';

interface CueSection {
  title: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  types: MagicCueType[];
}

const SECTIONS: CueSection[] = [
  { title: 'UPCOMING TRAVEL (FLIGHTS & HOTELS)', icon: 'flight-takeoff', types: ['flight', 'hotel'] },
  { title: 'PACKAGES & DELIVERIES', icon: 'local-shipping', types: ['package'] },
  { title: 'SECURITY & 2FA CODES', icon: 'vpn-key', types: ['otp'] },
  { title: 'APPOINTMENTS & EVENTS', icon: 'event', types: ['event', 'reservation'] },
  { title: 'BILLS & DEADLINES', icon: 'receipt-long', types: ['bill', 'deadline'] },
];

export default function MagicCueHubScreen() {
  const router = useRouter();
  const theme = useTheme();
  const threadsMap = useMailStore((s) => s.threads);
  const aiCapabilities = useMailStore((s) => s.aiCapabilities);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const activeThreads = React.useMemo(
    () =>
      Object.values(threadsMap)
        .filter(
          (t) => !t.labelIds.includes('TRASH') && !t.labelIds.includes('SPAM')
        )
        .sort((a, b) => b.lastMessageDate - a.lastMessageDate),
    [threadsMap]
  );

  const allCues = React.useMemo(() => {
    const list: MagicCueEntity[] = [];
    for (const t of activeThreads) {
      list.push(...t.magicCues);
    }
    return list.sort((a, b) => b.extractedAt - a.extractedAt);
  }, [activeThreads]);

  const actionItems = React.useMemo(() => {
    const items: Array<{ threadId: string; subject: string; text: string }> = [];
    for (const t of activeThreads) {
      if (!t.summary?.actionItems?.length) continue;
      for (const act of t.summary.actionItems) {
        items.push({ threadId: t.id, subject: t.subject, text: act });
      }
    }
    return items;
  }, [activeThreads]);

  const handleCopy = async (id: string, value: string) => {
    await Clipboard.setStringAsync(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 2000);
  };

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.root, { backgroundColor: theme.background }]}
    >
      <View
        style={[
          styles.topBar,
          { backgroundColor: theme.surface, borderBottomColor: theme.divider },
        ]}
      >
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <MaterialIcons name="arrow-back" size={22} color={theme.textPrimary} />
        </Pressable>
        <View style={styles.titleWrap}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            Magic Cue Hub
          </Text>
          <Text style={[styles.subTitle, { color: theme.textMuted }]}>
            100% on-device · Active engine: {aiCapabilities.activeProvider}
          </Text>
        </View>
        <MaterialIcons name="auto-awesome" size={22} color={theme.cueAccent} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          style={[
            styles.infoCard,
            { backgroundColor: theme.cueSurface, borderColor: theme.cueBorder },
          ]}
        >
          <Text style={[styles.infoText, { color: theme.textPrimary }]}>
            Magic Cue indexes flights, hotels, tracking numbers, 2FA codes,
            events, and bills locally on your device — and automatically
            surfaces matching details inside replies without leaving your inbox.
          </Text>
        </View>

        {SECTIONS.map((sec) => {
          const items = allCues.filter((c) => sec.types.includes(c.type));
          if (items.length === 0) return null;

          return (
            <View key={sec.title} style={styles.section}>
              <View style={styles.sectionHeader}>
                <MaterialIcons
                  name={sec.icon}
                  size={16}
                  color={theme.cueAccent}
                />
                <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
                  {sec.title}
                </Text>
              </View>

              {items.map((cue) => (
                <Pressable
                  key={cue.id}
                  onPress={() => router.push(`/thread/${cue.sourceThreadId}`)}
                  style={[
                    styles.card,
                    {
                      backgroundColor: theme.surface,
                      borderColor: theme.border,
                    },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <Text
                      style={[styles.cardTitle, { color: theme.textPrimary }]}
                    >
                      {cue.title}
                    </Text>
                    {cue.statusBadge && (
                      <View
                        style={[
                          styles.badge,
                          {
                            backgroundColor: cue.isUrgent
                              ? theme.warningContainer
                              : theme.primaryContainer,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            {
                              color: cue.isUrgent
                                ? theme.warning
                                : theme.onPrimaryContainer,
                            },
                          ]}
                        >
                          {cue.statusBadge}
                        </Text>
                      </View>
                    )}
                  </View>

                  <Text
                    style={[styles.cardSub, { color: theme.textSecondary }]}
                  >
                    {cue.subtitle}
                  </Text>

                  <View style={styles.cardFooter}>
                    <Text style={[styles.sourceText, { color: theme.textMuted }]}>
                      Source: {cue.sourceSender}
                    </Text>
                    {cue.copyValue && (
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          void handleCopy(cue.id, cue.copyValue!);
                        }}
                        style={[
                          styles.copyBtn,
                          { backgroundColor: theme.primaryContainer },
                        ]}
                      >
                        <MaterialIcons
                          name={copiedId === cue.id ? 'check' : 'content-copy'}
                          size={13}
                          color={theme.onPrimaryContainer}
                        />
                        <Text
                          style={[
                            styles.copyText,
                            { color: theme.onPrimaryContainer },
                          ]}
                        >
                          {copiedId === cue.id ? 'Copied' : cue.copyValue}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </Pressable>
              ))}
            </View>
          );
        })}

        {actionItems.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <MaterialIcons
                name="check-circle-outline"
                size={16}
                color={theme.warning}
              />
              <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
                EXTRACTED ACTION ITEMS
              </Text>
            </View>

            {actionItems.map((act, idx) => (
              <Pressable
                key={`${act.threadId}_${idx}`}
                onPress={() => router.push(`/thread/${act.threadId}`)}
                style={[
                  styles.card,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>
                  {act.text}
                </Text>
                <Text style={[styles.sourceText, { color: theme.textMuted }]}>
                  Thread: {act.subject}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  titleWrap: { flex: 1 },
  title: { fontSize: 18, fontWeight: '700' },
  subTitle: { fontSize: 11, marginTop: 1 },
  scrollContent: { padding: 14, gap: 16, paddingBottom: 36 },
  infoCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  infoText: { fontSize: 13, lineHeight: 19 },
  section: { gap: 8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '700' },
  cardSub: { fontSize: 13, lineHeight: 18 },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  sourceText: { fontSize: 12 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  copyText: { fontSize: 11, fontWeight: '700' },
});
