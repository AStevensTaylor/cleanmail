import React from 'react';
import {
  Linking,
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
import {
  extractActionItemsLocally,
  makeActionItemKey,
  resolveMagicCueAction,
} from '@/services/ai/localHeuristicEngine';
import { EmailMessage, MagicCueEntity, MagicCueType } from '@/types/mail';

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
  const messagesMap = useMailStore((s) => s.messages);
  const dismissedCueIds = useMailStore((s) => s.dismissedCueIds);
  const dismissedActionItemKeys = useMailStore(
    (s) => s.dismissedActionItemKeys
  );
  const aiCapabilities = useMailStore((s) => s.aiCapabilities);
  const dismissMagicCue = useMailStore((s) => s.dismissMagicCue);
  const dismissActionItem = useMailStore((s) => s.dismissActionItem);
  const restoreDismissedCues = useMailStore((s) => s.restoreDismissedCues);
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
    const dismissedSet = new Set(dismissedCueIds);
    const list: MagicCueEntity[] = [];
    for (const t of activeThreads) {
      for (const cue of t.magicCues) {
        if (!dismissedSet.has(cue.id)) {
          list.push(cue);
        }
      }
    }
    return list.sort((a, b) => b.extractedAt - a.extractedAt);
  }, [activeThreads, dismissedCueIds]);

  const actionItems = React.useMemo(() => {
    const dismissedSet = new Set(dismissedActionItemKeys);
    const seenKeys = new Set<string>();
    const items: Array<{
      key: string;
      threadId: string;
      subject: string;
      text: string;
    }> = [];

    const fallbackInboxIds = new Set(
      activeThreads
        .slice(0, 60)
        .filter(
          (t) =>
            t.labelIds.includes('INBOX') &&
            !t.labelIds.includes('CATEGORY_PROMOTIONS')
        )
        .map((t) => t.id)
    );

    for (const t of activeThreads) {
      let rawTexts: string[] = [];
      if (t.summary?.actionItems?.length) {
        rawTexts = t.summary.actionItems;
      } else if (fallbackInboxIds.has(t.id)) {
        const threadMsgs = t.messageIds
          .map((mid) => messagesMap[mid])
          .filter((m): m is EmailMessage => Boolean(m));
        if (threadMsgs.length > 0) {
          rawTexts = extractActionItemsLocally(threadMsgs, 2);
        }
      }

      for (const act of rawTexts) {
        const key = makeActionItemKey(t.id, act);
        if (dismissedSet.has(key) || seenKeys.has(key)) continue;
        seenKeys.add(key);
        items.push({ key, threadId: t.id, subject: t.subject, text: act });
      }
    }
    return items;
  }, [activeThreads, messagesMap, dismissedActionItemKeys]);

  const dismissedCount =
    dismissedCueIds.length + dismissedActionItemKeys.length;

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

        {actionItems.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <MaterialIcons
                name="check-circle-outline"
                size={16}
                color={theme.warning}
              />
              <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
                ACTION ITEMS
              </Text>
            </View>

            {actionItems.map((act) => (
              <Pressable
                key={act.key}
                onPress={() => router.push(`/thread/${act.threadId}`)}
                style={[
                  styles.card,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={styles.cardTop}>
                  <Text
                    style={[styles.cardTitle, { color: theme.textPrimary }]}
                  >
                    {act.text}
                  </Text>
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      dismissActionItem(act.key);
                    }}
                    hitSlop={10}
                    accessibilityLabel="Dismiss action item"
                    style={styles.dismissBtn}
                  >
                    <MaterialIcons
                      name="close"
                      size={16}
                      color={theme.textMuted}
                    />
                  </Pressable>
                </View>
                <Text style={[styles.sourceText, { color: theme.textMuted }]}>
                  Thread: {act.subject}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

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

              {items.map((cue) => {
                const cueAction = resolveMagicCueAction(
                  cue,
                  messagesMap[cue.sourceMessageId]
                );
                return (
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
                    <View style={styles.cardTopRight}>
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
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          dismissMagicCue(cue.id);
                        }}
                        hitSlop={10}
                        accessibilityLabel="Dismiss Magic Cue"
                        style={styles.dismissBtn}
                      >
                        <MaterialIcons
                          name="close"
                          size={16}
                          color={theme.textMuted}
                        />
                      </Pressable>
                    </View>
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
                    {(cueAction || cue.copyValue) && (
                      <View style={styles.footerActions}>
                        {cueAction && (
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              void Linking.openURL(cueAction.url).catch(
                                () => undefined
                              );
                            }}
                            style={[
                              styles.copyBtn,
                              { backgroundColor: theme.primary },
                            ]}
                          >
                            <MaterialIcons
                              name={
                                cue.type === 'package'
                                  ? 'local-shipping'
                                  : cue.type === 'event'
                                    ? 'videocam'
                                    : 'open-in-new'
                              }
                              size={13}
                              color={theme.onPrimary}
                            />
                            <Text
                              style={[
                                styles.copyText,
                                { color: theme.onPrimary },
                              ]}
                            >
                              {cueAction.label}
                            </Text>
                          </Pressable>
                        )}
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
                    )}
                  </View>
                </Pressable>
                );
              })}
            </View>
          );
        })}

        {actionItems.length === 0 && allCues.length === 0 && (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <MaterialIcons
              name="done-all"
              size={28}
              color={theme.cueAccent}
            />
            <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
              You're all caught up
            </Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              No active Magic Cues or action items right now. New flights,
              packages, 2FA codes, bills, and follow-ups will appear here
              automatically.
            </Text>
          </View>
        )}

        {dismissedCount > 0 && (
          <Pressable
            onPress={restoreDismissedCues}
            style={[
              styles.restoreBtn,
              {
                backgroundColor: theme.surfaceVariant,
                borderColor: theme.border,
              },
            ]}
          >
            <MaterialIcons
              name="restore"
              size={16}
              color={theme.textSecondary}
            />
            <Text style={[styles.restoreText, { color: theme.textSecondary }]}>
              Restore dismissed items ({dismissedCount})
            </Text>
          </Pressable>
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dismissBtn: {
    padding: 2,
    borderRadius: 8,
  },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '700' },
  cardSub: { fontSize: 13, lineHeight: 18 },
  badge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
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
  emptyCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  emptySub: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 4,
  },
  restoreText: { fontSize: 12, fontWeight: '600' },
});
