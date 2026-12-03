import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { ThreadSummaryCard } from '@/components/ThreadSummaryCard';
import { MagicCueCard } from '@/components/MagicCueCard';
import { EmailBodyView } from '@/components/EmailBodyView';
import { SnoozeModal } from '@/components/SnoozeModal';
import { LabelPickerModal } from '@/components/LabelPickerModal';
import { FilterEditorModal } from '@/components/FilterEditorModal';
import { aiEngine } from '@/services/ai/aiEngine';
import { getAvatarColor, getInitials } from '@/theme/colors';
import { formatBytes, formatFullDateTime } from '@/utils/formatters';
import { EmailMessage } from '@/types/mail';

export default function ThreadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();

  const threads = useMailStore((s) => s.threads);
  const messagesMap = useMailStore((s) => s.messages);
  const labels = useMailStore((s) => s.labels);
  const settings = useMailStore((s) => s.settings);
  const blockedSenders = useMailStore((s) => s.blockedSenders);
  const summarizingThreadIds = useMailStore((s) => s.summarizingThreadIds);
  const loadingBodyThreadIds = useMailStore((s) => s.loadingBodyThreadIds);

  const setThreadsRead = useMailStore((s) => s.setThreadsRead);
  const archiveThreads = useMailStore((s) => s.archiveThreads);
  const trashThreads = useMailStore((s) => s.trashThreads);
  const untrashThreads = useMailStore((s) => s.untrashThreads);
  const toggleStar = useMailStore((s) => s.toggleStar);
  const toggleImportant = useMailStore((s) => s.toggleImportant);
  const toggleMute = useMailStore((s) => s.toggleMute);
  const reportSpam = useMailStore((s) => s.reportSpam);
  const reportNotSpam = useMailStore((s) => s.reportNotSpam);
  const snoozeThreads = useMailStore((s) => s.snoozeThreads);
  const unsnoozeThread = useMailStore((s) => s.unsnoozeThread);
  const blockSender = useMailStore((s) => s.blockSender);
  const unblockSender = useMailStore((s) => s.unblockSender);
  const deleteDraft = useMailStore((s) => s.deleteDraft);
  const cancelScheduledSend = useMailStore((s) => s.cancelScheduledSend);
  const summarizeThread = useMailStore((s) => s.summarizeThread);
  const loadThreadBody = useMailStore((s) => s.loadThreadBody);
  const dismissMagicCue = useMailStore((s) => s.dismissMagicCue);

  const thread = id ? threads[id] : undefined;
  const threadMessages: EmailMessage[] = React.useMemo(() => {
    if (!thread) return [];
    return thread.messageIds
      .map((mid) => messagesMap[mid])
      .filter((m): m is EmailMessage => Boolean(m))
      .sort((a, b) => a.date - b.date);
  }, [thread, messagesMap]);

  const [expandedMsgIds, setExpandedMsgIds] = React.useState<
    Record<string, boolean>
  >({});
  const [snoozeOpen, setSnoozeOpen] = React.useState(false);
  const [labelOpen, setLabelOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [filterOpen, setFilterOpen] = React.useState(false);
  const [smartReplies, setSmartReplies] = React.useState<string[]>([]);

  const isLoadingBody = Boolean(thread && loadingBodyThreadIds[thread.id]);
  const wasLoadingBodyRef = React.useRef(false);

  // Mark as read on open, lazily fetch full body if only metadata was synced, & auto-summarize
  React.useEffect(() => {
    if (!thread) return;
    if (thread.isUnread) {
      setThreadsRead([thread.id], false);
    }
    const needsBody =
      threadMessages.length === 0 ||
      threadMessages.some((m) => m.bodyLoaded === false);
    if (needsBody) {
      void loadThreadBody(thread.id);
    } else if (settings.autoSummarizeThreads) {
      void summarizeThread(thread.id);
    }
    // Expand latest message by default
    const latest = threadMessages[threadMessages.length - 1];
    if (latest) {
      setExpandedMsgIds((prev) => ({ ...prev, [latest.id]: true }));
    }
  }, [thread?.id]);

  React.useEffect(() => {
    if (wasLoadingBodyRef.current && !isLoadingBody && thread) {
      if (settings.autoSummarizeThreads) {
        void summarizeThread(thread.id, true);
      }
      const latest = threadMessages[threadMessages.length - 1];
      if (latest) {
        setExpandedMsgIds((prev) => ({ ...prev, [latest.id]: true }));
      }
    }
    wasLoadingBodyRef.current = isLoadingBody;
  }, [isLoadingBody, thread?.id]);

  const allThreadsList = React.useMemo(
    () => Object.values(threads),
    [threads]
  );

  const threadCues = React.useMemo(
    () =>
      thread
        ? thread.magicCues.filter((c) => c.sourceThreadId === thread.id)
        : [],
    [thread]
  );

  const crossEmailSuggestions = React.useMemo(() => {
    if (!thread || !settings.magicCueEnabled) return [];
    const latest = threadMessages[threadMessages.length - 1];
    const queryText = latest
      ? `${thread.subject}\n${latest.bodyText}`
      : thread.subject;
    return aiEngine.findCrossEmailMagicCues(
      queryText,
      thread.id,
      allThreadsList
    );
  }, [thread, threadMessages, settings.magicCueEnabled, allThreadsList]);

  React.useEffect(() => {
    if (!thread || threadMessages.length === 0) return;
    let active = true;
    void aiEngine
      .generateSmartReplies(thread, threadMessages, crossEmailSuggestions, {
        preferredProvider: settings.aiPreferredProvider,
        activeLlamaModelPath: settings.activeLlamaModelPath,
      })
      .then((res) => {
        if (active) setSmartReplies(res);
      });
    return () => {
      active = false;
    };
  }, [thread?.id, threadMessages.length, crossEmailSuggestions.length]);

  if (!thread) {
    return (
      <SafeAreaView
        style={[styles.centerWrap, { backgroundColor: theme.background }]}
      >
        <Text style={[styles.notFoundText, { color: theme.textPrimary }]}>
          Conversation not found
        </Text>
        <Pressable
          onPress={() => router.back()}
          style={[styles.backBtnPill, { backgroundColor: theme.primary }]}
        >
          <Text style={{ color: theme.onPrimary, fontWeight: '700' }}>
            Back to Inbox
          </Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const latestMsg = threadMessages[threadMessages.length - 1];
  const latestSenderEmail = latestMsg?.from.email ?? '';
  const isSenderBlocked = blockedSenders.some(
    (b) => b.toLowerCase() === latestSenderEmail.toLowerCase()
  );
  const isTrash = thread.labelIds.includes('TRASH');
  const isSpam = thread.labelIds.includes('SPAM');
  const draftMsg = threadMessages.find((m) => m.isDraft);
  const scheduledMsg = threadMessages.find((m) => Boolean(m.scheduledAt));

  const userLabels = thread.labelIds
    .map((lid) => labels.find((l) => l.id === lid && l.type === 'user'))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));

  const openReply = (
    mode: 'reply' | 'replyAll' | 'forward' | 'draft',
    initialBody?: string
  ) => {
    router.push({
      pathname: '/compose',
      params: {
        threadId: thread.id,
        mode,
        ...(initialBody ? { initialBody } : {}),
      },
    });
  };

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.root, { backgroundColor: theme.background }]}
    >
      {/* Top Toolbar */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: theme.surface, borderBottomColor: theme.divider },
        ]}
      >
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.topIcon}>
          <MaterialIcons name="arrow-back" size={22} color={theme.textPrimary} />
        </Pressable>

        <View style={styles.topActions}>
          {isTrash ? (
            <Pressable
              onPress={() => {
                untrashThreads([thread.id]);
                router.back();
              }}
              hitSlop={8}
              style={styles.topIcon}
            >
              <MaterialIcons
                name="restore-from-trash"
                size={22}
                color={theme.textPrimary}
              />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => {
                archiveThreads([thread.id]);
                router.back();
              }}
              hitSlop={8}
              style={styles.topIcon}
            >
              <MaterialIcons name="archive" size={22} color={theme.textPrimary} />
            </Pressable>
          )}

          <Pressable
            onPress={() => {
              trashThreads([thread.id]);
              router.back();
            }}
            hitSlop={8}
            style={styles.topIcon}
          >
            <MaterialIcons
              name="delete-outline"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>

          <Pressable
            onPress={() => {
              setThreadsRead([thread.id], true);
              router.back();
            }}
            hitSlop={8}
            style={styles.topIcon}
          >
            <MaterialIcons
              name="mark-email-unread"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>

          <Pressable
            onPress={() => setSnoozeOpen(true)}
            hitSlop={8}
            style={styles.topIcon}
          >
            <MaterialIcons name="schedule" size={22} color={theme.textPrimary} />
          </Pressable>

          <Pressable
            onPress={() => setLabelOpen(true)}
            hitSlop={8}
            style={styles.topIcon}
          >
            <MaterialIcons
              name="label-outline"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>

          <Pressable
            onPress={() => setMoreOpen(true)}
            hitSlop={8}
            style={styles.topIcon}
          >
            <MaterialIcons name="more-vert" size={22} color={theme.textPrimary} />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Subject + Labels */}
        <View style={styles.subjectSection}>
          <View style={styles.subjectRow}>
            <Text style={[styles.subjectText, { color: theme.textPrimary }]}>
              {thread.subject}
            </Text>
            <Pressable onPress={() => toggleStar(thread.id)} hitSlop={8}>
              <MaterialIcons
                name={thread.isStarred ? 'star' : 'star-border'}
                size={24}
                color={thread.isStarred ? theme.starActive : theme.textMuted}
              />
            </Pressable>
          </View>

          <View style={styles.pillsRow}>
            {thread.labelIds.includes('INBOX') && (
              <View
                style={[
                  styles.labelChip,
                  { backgroundColor: theme.chipBackground },
                ]}
              >
                <Text
                  style={[styles.labelChipText, { color: theme.textSecondary }]}
                >
                  Inbox
                </Text>
              </View>
            )}
            {thread.isMuted && (
              <View
                style={[
                  styles.labelChip,
                  { backgroundColor: theme.warningContainer },
                ]}
              >
                <Text style={[styles.labelChipText, { color: theme.warning }]}>
                  Muted
                </Text>
              </View>
            )}
            {userLabels.map((lbl) => (
              <View
                key={lbl.id}
                style={[
                  styles.labelChip,
                  {
                    backgroundColor:
                      lbl.color?.backgroundColor ?? theme.chipBackground,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.labelChipText,
                    { color: lbl.color?.textColor ?? theme.textPrimary },
                  ]}
                >
                  {lbl.name}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {thread.snoozedUntil && (
          <View
            style={[
              styles.statusBanner,
              {
                backgroundColor: theme.warningContainer,
                borderColor: theme.border,
              },
            ]}
          >
            <Text style={[styles.statusBannerText, { color: theme.warning }]}>
              Snoozed until {formatFullDateTime(thread.snoozedUntil)}
            </Text>
            <Pressable onPress={() => unsnoozeThread(thread.id)}>
              <Text style={[styles.statusAction, { color: theme.primary }]}>
                Unsnooze
              </Text>
            </Pressable>
          </View>
        )}

        {scheduledMsg?.scheduledAt && (
          <View
            style={[
              styles.statusBanner,
              {
                backgroundColor: theme.primaryContainer,
                borderColor: theme.border,
              },
            ]}
          >
            <Text
              style={[
                styles.statusBannerText,
                { color: theme.onPrimaryContainer },
              ]}
            >
              Scheduled to send {formatFullDateTime(scheduledMsg.scheduledAt)}
            </Text>
            <Pressable onPress={() => cancelScheduledSend(thread.id)}>
              <Text style={[styles.statusAction, { color: theme.primary }]}>
                Cancel send
              </Text>
            </Pressable>
          </View>
        )}

        {draftMsg && (
          <View
            style={[
              styles.statusBanner,
              {
                backgroundColor: theme.surfaceVariant,
                borderColor: theme.border,
              },
            ]}
          >
            <Text style={[styles.statusBannerText, { color: theme.textPrimary }]}>
              Unsent draft in this thread
            </Text>
            <View style={{ flexDirection: 'row', gap: 14 }}>
              <Pressable onPress={() => openReply('draft')}>
                <Text style={[styles.statusAction, { color: theme.primary }]}>
                  Resume
                </Text>
              </Pressable>
              <Pressable onPress={() => deleteDraft(thread.id, draftMsg.id)}>
                <Text style={[styles.statusAction, { color: theme.danger }]}>
                  Discard
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* On-Device AI Thread Summary */}
        <ThreadSummaryCard
          summary={thread.summary}
          isLoading={Boolean(summarizingThreadIds[thread.id])}
          onRegenerate={() => void summarizeThread(thread.id, true)}
        />

        {/* Magic Cue Card (Extracted from this conversation) */}
        {settings.magicCueEnabled && (
          <MagicCueCard
            extractedCues={threadCues}
            crossEmailSuggestions={[]}
            messagesById={messagesMap}
            onInsertReplyText={(text) => openReply('reply', text)}
            onOpenSourceThread={(sourceId) =>
              router.push(`/thread/${sourceId}`)
            }
            onDismissCue={dismissMagicCue}
          />
        )}

        {/* Messages */}
        <View style={styles.messagesStack}>
          {threadMessages.map((msg, idx) => {
            const isExpanded =
              expandedMsgIds[msg.id] ?? idx === threadMessages.length - 1;
            const avatarBg = getAvatarColor(msg.from.email);

            return (
              <View
                key={msg.id}
                style={[
                  styles.messageCard,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                  },
                ]}
              >
                <Pressable
                  onPress={() =>
                    setExpandedMsgIds((prev) => ({
                      ...prev,
                      [msg.id]: !isExpanded,
                    }))
                  }
                  style={styles.msgHeader}
                >
                  <View
                    style={[styles.msgAvatar, { backgroundColor: avatarBg }]}
                  >
                    <Text style={styles.msgAvatarText}>
                      {getInitials(msg.from.name, msg.from.email)}
                    </Text>
                  </View>

                  <View style={styles.msgMeta}>
                    <View style={styles.msgMetaTop}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.msgSender,
                          { color: theme.textPrimary },
                        ]}
                      >
                        {msg.from.name || msg.from.email}
                      </Text>
                      <Text style={[styles.msgDate, { color: theme.textMuted }]}>
                        {formatFullDateTime(msg.date)}
                      </Text>
                    </View>
                    {isExpanded ? (
                      <Text
                        numberOfLines={1}
                        style={[styles.msgTo, { color: theme.textMuted }]}
                      >
                        to{' '}
                        {msg.to.map((a) => a.name || a.email).join(', ') ||
                          'me'}
                      </Text>
                    ) : (
                      <Text
                        numberOfLines={1}
                        style={[styles.msgSnippet, { color: theme.textMuted }]}
                      >
                        {msg.snippet}
                      </Text>
                    )}
                  </View>
                </Pressable>

                {isExpanded && (
                  <View style={styles.msgBodyWrap}>
                    {loadingBodyThreadIds[thread.id] && msg.bodyLoaded === false ? (
                      <View style={styles.loadingBodyWrap}>
                        <ActivityIndicator size="small" color={theme.primary} />
                        <Text
                          style={[
                            styles.loadingBodyText,
                            { color: theme.textMuted },
                          ]}
                        >
                          Loading full message...
                        </Text>
                      </View>
                    ) : (
                      <EmailBodyView
                        bodyText={msg.bodyText}
                        bodyHtml={msg.bodyHtml}
                        blockRemoteImages={settings.blockRemoteImages}
                      />
                    )}

                    {msg.attachments.length > 0 && (
                      <View style={styles.attRow}>
                        {msg.attachments.map((att) => (
                          <View
                            key={att.id}
                            style={[
                              styles.attChip,
                              {
                                backgroundColor: theme.surfaceVariant,
                                borderColor: theme.border,
                              },
                            ]}
                          >
                            <MaterialIcons
                              name="description"
                              size={16}
                              color={theme.danger}
                            />
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.attName,
                                { color: theme.textPrimary },
                              ]}
                            >
                              {att.filename}
                            </Text>
                            <Text
                              style={[
                                styles.attSize,
                                { color: theme.textMuted },
                              ]}
                            >
                              {formatBytes(att.size)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>

        {/* On-Device Smart Replies */}
        {smartReplies.length > 0 && (
          <View style={styles.smartReplySection}>
            <Text style={[styles.smartReplyLabel, { color: theme.textMuted }]}>
              ON-DEVICE SMART REPLIES
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.smartReplyRow}
            >
              {smartReplies.map((reply, idx) => (
                <Pressable
                  key={idx}
                  onPress={() => openReply('reply', reply)}
                  style={[
                    styles.smartReplyChip,
                    {
                      backgroundColor: theme.surface,
                      borderColor: theme.primary,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={2}
                    style={[styles.smartReplyText, { color: theme.primary }]}
                  >
                    {reply}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </ScrollView>

      {/* Bottom Reply / Reply All / Forward Bar */}
      <View
        style={[
          styles.bottomBar,
          { backgroundColor: theme.surface, borderTopColor: theme.divider },
        ]}
      >
        <Pressable
          onPress={() => openReply('reply')}
          style={[
            styles.replyBtn,
            { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
          ]}
        >
          <MaterialIcons name="reply" size={18} color={theme.textPrimary} />
          <Text style={[styles.replyBtnText, { color: theme.textPrimary }]}>
            Reply
          </Text>
        </Pressable>
        <Pressable
          onPress={() => openReply('replyAll')}
          style={[
            styles.replyBtn,
            { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
          ]}
        >
          <MaterialIcons name="reply-all" size={18} color={theme.textPrimary} />
          <Text style={[styles.replyBtnText, { color: theme.textPrimary }]}>
            Reply all
          </Text>
        </Pressable>
        <Pressable
          onPress={() => openReply('forward')}
          style={[
            styles.replyBtn,
            { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
          ]}
        >
          <MaterialIcons name="forward" size={18} color={theme.textPrimary} />
          <Text style={[styles.replyBtnText, { color: theme.textPrimary }]}>
            Forward
          </Text>
        </Pressable>
      </View>

      <SnoozeModal
        visible={snoozeOpen}
        onClose={() => setSnoozeOpen(false)}
        onSelectTime={(ts) => {
          snoozeThreads([thread.id], ts);
          router.back();
        }}
      />

      <LabelPickerModal
        visible={labelOpen}
        threadIds={[thread.id]}
        onClose={() => setLabelOpen(false)}
      />

      <FilterEditorModal
        visible={filterOpen}
        initialCriteria={
          latestSenderEmail ? { from: latestSenderEmail } : undefined
        }
        onClose={() => setFilterOpen(false)}
      />

      {/* More Options Modal */}
      <Modal
        visible={moreOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMoreOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setMoreOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.moreSheet,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Pressable
              onPress={() => {
                toggleImportant(thread.id);
                setMoreOpen(false);
              }}
              style={styles.moreRow}
            >
              <MaterialIcons
                name="label-important-outline"
                size={20}
                color={theme.textPrimary}
              />
              <Text style={[styles.moreText, { color: theme.textPrimary }]}>
                {thread.isImportant ? 'Mark not important' : 'Mark important'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                toggleMute(thread.id);
                setMoreOpen(false);
              }}
              style={styles.moreRow}
            >
              <MaterialIcons
                name="volume-off"
                size={20}
                color={theme.textPrimary}
              />
              <Text style={[styles.moreText, { color: theme.textPrimary }]}>
                {thread.isMuted ? 'Unmute conversation' : 'Mute conversation'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setMoreOpen(false);
                setFilterOpen(true);
              }}
              style={styles.moreRow}
            >
              <MaterialIcons
                name="filter-list"
                size={20}
                color={theme.primary}
              />
              <Text style={[styles.moreText, { color: theme.primary }]}>
                Filter messages like this
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                if (isSpam) reportNotSpam([thread.id]);
                else reportSpam([thread.id]);
                setMoreOpen(false);
                router.back();
              }}
              style={styles.moreRow}
            >
              <MaterialIcons
                name="report-gmailerrorred"
                size={20}
                color={theme.danger}
              />
              <Text style={[styles.moreText, { color: theme.danger }]}>
                {isSpam ? 'Report not spam' : 'Report spam'}
              </Text>
            </Pressable>

            {latestSenderEmail.length > 0 && (
              <Pressable
                onPress={() => {
                  if (isSenderBlocked) unblockSender(latestSenderEmail);
                  else blockSender(latestSenderEmail);
                  setMoreOpen(false);
                }}
                style={styles.moreRow}
              >
                <MaterialIcons
                  name="block"
                  size={20}
                  color={theme.danger}
                />
                <Text style={[styles.moreText, { color: theme.danger }]}>
                  {isSenderBlocked
                    ? `Unblock ${latestSenderEmail}`
                    : `Block "${latestSenderEmail}"`}
                </Text>
              </Pressable>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centerWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  notFoundText: {
    fontSize: 16,
    fontWeight: '600',
  },
  backBtnPill: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 18,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  topIcon: {
    padding: 6,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 32,
  },
  subjectSection: {
    marginBottom: 12,
    gap: 8,
  },
  subjectRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  subjectText: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 26,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  labelChip: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  labelChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  statusBannerText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  statusAction: {
    fontSize: 13,
    fontWeight: '700',
  },
  messagesStack: {
    gap: 10,
  },
  messageCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  msgHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  msgAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  msgAvatarText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  msgMeta: {
    flex: 1,
    gap: 2,
  },
  msgMetaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  msgSender: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  msgDate: {
    fontSize: 11,
  },
  msgTo: {
    fontSize: 12,
  },
  msgSnippet: {
    fontSize: 13,
  },
  msgBodyWrap: {
    marginTop: 12,
    gap: 12,
  },
  loadingBodyWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
  },
  loadingBodyText: {
    fontSize: 13,
    fontWeight: '600',
  },
  attRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  attChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    maxWidth: 260,
  },
  attName: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  attSize: {
    fontSize: 11,
  },
  smartReplySection: {
    marginTop: 16,
    gap: 8,
  },
  smartReplyLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  smartReplyRow: {
    gap: 8,
  },
  smartReplyChip: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxWidth: 270,
  },
  smartReplyText: {
    fontSize: 13,
    fontWeight: '600',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  replyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  replyBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  moreSheet: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 18,
    borderWidth: 1,
    padding: 8,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  moreText: {
    fontSize: 15,
    fontWeight: '500',
  },
});
