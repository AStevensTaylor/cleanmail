import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { aiEngine } from '@/services/ai/aiEngine';
import { EmailAttachment } from '@/types/mail';

export default function ComposeScreen() {
  const { threadId, mode, initialBody } = useLocalSearchParams<{
    threadId?: string;
    mode?: 'new' | 'reply' | 'replyAll' | 'forward' | 'draft';
    initialBody?: string;
  }>();
  const router = useRouter();
  const theme = useTheme();

  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const threads = useMailStore((s) => s.threads);
  const messages = useMailStore((s) => s.messages);
  const settings = useMailStore((s) => s.settings);
  const saveDraft = useMailStore((s) => s.saveDraft);
  const sendEmail = useMailStore((s) => s.sendEmail);

  const thread = threadId ? threads[threadId] : undefined;
  const threadMsgs = React.useMemo(() => {
    if (!thread) return [];
    return thread.messageIds
      .map((id) => messages[id])
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .sort((a, b) => a.date - b.date);
  }, [thread, messages]);

  const initialAccount =
    (thread
      ? accounts.find((a) => a.id === thread.accountId)
      : accounts.find((a) => a.id === activeAccountId)) ?? accounts[0];

  const [fromAccountId, setFromAccountId] = React.useState(
    initialAccount?.id ?? ''
  );

  React.useEffect(() => {
    if (!fromAccountId && initialAccount?.id) {
      setFromAccountId(initialAccount.id);
    }
  }, [fromAccountId, initialAccount?.id]);
  const [toText, setToText] = React.useState('');
  const [ccText, setCcText] = React.useState('');
  const [bccText, setBccText] = React.useState('');
  const [showCcBcc, setShowCcBcc] = React.useState(false);
  const [subject, setSubject] = React.useState('');
  const [bodyText, setBodyText] = React.useState(initialBody ?? '');
  const [attachments, setAttachments] = React.useState<EmailAttachment[]>([]);
  const [draftMsgId, setDraftMsgId] = React.useState<string | undefined>();
  const [polishing, setPolishing] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = React.useState(false);
  const [scheduledAt, setScheduledAt] = React.useState<number | undefined>();

  React.useEffect(() => {
    if (!thread || threadMsgs.length === 0) return;
    const latest = threadMsgs[threadMsgs.length - 1];
    const draft = threadMsgs.find((m) => m.isDraft);
    const acc =
      accounts.find((a) => a.id === thread.accountId) ?? accounts[0];

    if (mode === 'draft' && draft) {
      setDraftMsgId(draft.id);
      setToText(draft.to.map((a) => a.email).join(', '));
      setCcText(draft.cc.map((a) => a.email).join(', '));
      setBccText(draft.bcc.map((a) => a.email).join(', '));
      setSubject(draft.subject);
      setBodyText(initialBody ?? draft.bodyText);
      setAttachments(draft.attachments);
      return;
    }

    if (mode === 'reply') {
      const target =
        latest.from.email.toLowerCase() === acc?.email.toLowerCase()
          ? latest.to[0]
          : latest.from;
      setToText(target ? target.email : '');
      setSubject(
        thread.subject.toLowerCase().startsWith('re:')
          ? thread.subject
          : `Re: ${thread.subject}`
      );
      if (initialBody) setBodyText(initialBody);
    } else if (mode === 'replyAll') {
      const allAddrs = [latest.from, ...latest.to, ...latest.cc].filter(
        (a) => a.email.toLowerCase() !== acc?.email.toLowerCase()
      );
      const uniqueEmails = Array.from(new Set(allAddrs.map((a) => a.email)));
      setToText(uniqueEmails.join(', '));
      setSubject(
        thread.subject.toLowerCase().startsWith('re:')
          ? thread.subject
          : `Re: ${thread.subject}`
      );
      if (initialBody) setBodyText(initialBody);
    } else if (mode === 'forward') {
      setToText('');
      setSubject(
        thread.subject.toLowerCase().startsWith('fwd:')
          ? thread.subject
          : `Fwd: ${thread.subject}`
      );
      setBodyText(
        `${initialBody ? `${initialBody}\n\n` : ''}---------- Forwarded message ---------\nFrom: ${latest.from.name} <${latest.from.email}>\nSubject: ${latest.subject}\n\n${latest.bodyText}`
      );
    }
  }, [thread?.id, mode]);

  const knownContacts = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const t of Object.values(threads)) {
      for (const p of t.participants) {
        if (p.email && !map.has(p.email.toLowerCase())) {
          map.set(p.email.toLowerCase(), p.name);
        }
      }
    }
    return Array.from(map.entries()).map(([email, name]) => ({ email, name }));
  }, [threads]);

  const toQuery = toText.split(',').pop()?.trim().toLowerCase() ?? '';
  const contactMatches = React.useMemo(() => {
    if (!toQuery || toQuery.includes('@')) return [];
    return knownContacts
      .filter(
        (c) =>
          c.email.toLowerCase().includes(toQuery) ||
          c.name.toLowerCase().includes(toQuery)
      )
      .slice(0, 4);
  }, [toQuery, knownContacts]);

  const allThreadsList = React.useMemo(
    () => Object.values(threads),
    [threads]
  );

  // Live Magic Cue Assist based on draft text + replied thread context
  const liveMagicCues = React.useMemo(() => {
    if (!settings.magicCueEnabled) return [];
    const latest = threadMsgs[threadMsgs.length - 1];
    const context = [
      subject,
      bodyText,
      latest ? `${latest.subject}\n${latest.bodyText}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return aiEngine.findCrossEmailMagicCues(context, thread?.id, allThreadsList);
  }, [
    settings.magicCueEnabled,
    subject,
    bodyText,
    threadMsgs,
    thread?.id,
    allThreadsList,
  ]);

  const splitRecipients = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSaveDraftAndClose = () => {
    if (bodyText.trim() || subject.trim() || toText.trim()) {
      saveDraft({
        draftMessageId: draftMsgId,
        threadId: thread?.id,
        mode: mode ?? 'new',
        accountId: fromAccountId,
        to: splitRecipients(toText),
        cc: splitRecipients(ccText),
        bcc: splitRecipients(bccText),
        subject,
        bodyText,
        attachments,
      });
    }
    router.back();
  };

  const handleSend = async (customScheduledAt?: number) => {
    if (!selectedAccount) {
      Alert.alert(
        'No account connected',
        'Connect a Gmail account in Settings before sending mail.'
      );
      return;
    }
    const recipients = splitRecipients(toText);
    if (recipients.length === 0) {
      Alert.alert('Missing recipient', 'Add at least one recipient in To.');
      return;
    }
    setSending(true);
    try {
      await sendEmail({
        draftMessageId: draftMsgId,
        threadId: thread?.id,
        mode: mode ?? 'new',
        accountId: selectedAccount.id,
        to: recipients,
        cc: splitRecipients(ccText),
        bcc: splitRecipients(bccText),
        subject,
        bodyText,
        attachments,
        scheduledAt: customScheduledAt ?? scheduledAt,
      });
      router.back();
    } catch (err) {
      Alert.alert(
        'Send failed',
        err instanceof Error ? err.message : 'Unable to send email'
      );
    } finally {
      setSending(false);
    }
  };

  const handlePolish = async (tone: 'concise' | 'professional' | 'friendly') => {
    if (!bodyText.trim()) return;
    setPolishing(true);
    try {
      const updated = await aiEngine.polishDraft(bodyText, tone, {
        preferredProvider: settings.aiPreferredProvider,
        activeLlamaModelPath: settings.activeLlamaModelPath,
      });
      setBodyText(updated);
    } finally {
      setPolishing(false);
    }
  };

  const selectedAccount =
    accounts.find((a) => a.id === fromAccountId) ?? accounts[0];

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.root, { backgroundColor: theme.background }]}
    >
      {/* Top Bar */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: theme.surface, borderBottomColor: theme.divider },
        ]}
      >
        <Pressable onPress={handleSaveDraftAndClose} hitSlop={10}>
          <MaterialIcons name="close" size={24} color={theme.textPrimary} />
        </Pressable>
        <Text style={[styles.topTitle, { color: theme.textPrimary }]}>
          {mode === 'reply' || mode === 'replyAll'
            ? 'Reply'
            : mode === 'forward'
              ? 'Forward'
              : 'Compose'}
        </Text>
        <View style={styles.topRight}>
          <Pressable
            onPress={() =>
              setAttachments((prev) => [
                ...prev,
                {
                  id: `att_${Date.now()}`,
                  filename: `Attachment-${prev.length + 1}.pdf`,
                  mimeType: 'application/pdf',
                  size: 48_200,
                },
              ])
            }
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name="attach-file"
              size={22}
              color={theme.textSecondary}
            />
          </Pressable>
          <Pressable
            onPress={() => setScheduleModalOpen(true)}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name="schedule-send"
              size={22}
              color={theme.textSecondary}
            />
          </Pressable>
          <Pressable
            onPress={() => void handleSend()}
            disabled={sending}
            style={[styles.sendBtn, { backgroundColor: theme.primary }]}
          >
            {sending ? (
              <ActivityIndicator size="small" color={theme.onPrimary} />
            ) : (
              <>
                <MaterialIcons name="send" size={16} color={theme.onPrimary} />
                <Text style={[styles.sendText, { color: theme.onPrimary }]}>
                  Send
                </Text>
              </>
            )}
          </Pressable>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        {/* From Account */}
        <View style={[styles.fieldRow, { borderBottomColor: theme.divider }]}>
          <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
            From
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.fromPills}
          >
            {accounts.map((acc) => {
              const active = acc.id === selectedAccount?.id;
              return (
                <Pressable
                  key={acc.id}
                  onPress={() => setFromAccountId(acc.id)}
                  style={[
                    styles.fromPill,
                    {
                      backgroundColor: active
                        ? theme.primaryContainer
                        : theme.chipBackground,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.onPrimaryContainer
                        : theme.textSecondary,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {acc.email}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* To */}
        <View style={[styles.fieldRow, { borderBottomColor: theme.divider }]}>
          <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>To</Text>
          <TextInput
            value={toText}
            onChangeText={setToText}
            placeholder="Recipients (comma separated)"
            placeholderTextColor={theme.textMuted}
            autoCapitalize="none"
            keyboardType="email-address"
            style={[styles.fieldInput, { color: theme.textPrimary }]}
          />
          <Pressable onPress={() => setShowCcBcc((s) => !s)} hitSlop={8}>
            <MaterialIcons
              name={showCcBcc ? 'expand-less' : 'expand-more'}
              size={20}
              color={theme.textMuted}
            />
          </Pressable>
        </View>

        {contactMatches.length > 0 && (
          <View style={styles.autocompleteRow}>
            {contactMatches.map((c) => (
              <Pressable
                key={c.email}
                onPress={() => {
                  const parts = toText.split(',');
                  parts[parts.length - 1] = ` ${c.email}`;
                  setToText(parts.join(',').replace(/^,\s*/, '').trim() + ', ');
                }}
                style={[
                  styles.contactChip,
                  {
                    backgroundColor: theme.surfaceVariant,
                    borderColor: theme.border,
                  },
                ]}
              >
                <Text style={[styles.contactText, { color: theme.textPrimary }]}>
                  {c.name} ({c.email})
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {showCcBcc && (
          <>
            <View
              style={[styles.fieldRow, { borderBottomColor: theme.divider }]}
            >
              <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                Cc
              </Text>
              <TextInput
                value={ccText}
                onChangeText={setCcText}
                placeholder="Cc recipients"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[styles.fieldInput, { color: theme.textPrimary }]}
              />
            </View>
            <View
              style={[styles.fieldRow, { borderBottomColor: theme.divider }]}
            >
              <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                Bcc
              </Text>
              <TextInput
                value={bccText}
                onChangeText={setBccText}
                placeholder="Bcc recipients"
                placeholderTextColor={theme.textMuted}
                autoCapitalize="none"
                style={[styles.fieldInput, { color: theme.textPrimary }]}
              />
            </View>
          </>
        )}

        {/* Subject */}
        <View style={[styles.fieldRow, { borderBottomColor: theme.divider }]}>
          <TextInput
            value={subject}
            onChangeText={setSubject}
            placeholder="Subject"
            placeholderTextColor={theme.textMuted}
            style={[
              styles.fieldInput,
              { color: theme.textPrimary, fontWeight: '600' },
            ]}
          />
        </View>

        {/* Live Magic Cue Assist Bar */}
        {liveMagicCues.length > 0 && (
          <View
            style={[
              styles.cueAssistBox,
              {
                backgroundColor: theme.cueSurface,
                borderColor: theme.cueBorder,
              },
            ]}
          >
            <View style={styles.cueHeader}>
              <MaterialIcons
                name="auto-awesome"
                size={15}
                color={theme.cueAccent}
              />
              <Text style={[styles.cueTitle, { color: theme.cueAccent }]}>
                Magic Cue found matching details in your inbox
              </Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.cueChipList}
            >
              {liveMagicCues.map((sug) => (
                <Pressable
                  key={sug.id}
                  onPress={() =>
                    setBodyText((prev) =>
                      prev.trim().length > 0
                        ? `${prev.trimEnd()}\n\n${sug.insertText}`
                        : sug.insertText
                    )
                  }
                  style={[
                    styles.cueInsertChip,
                    {
                      backgroundColor: theme.surface,
                      borderColor: theme.cueAccent,
                    },
                  ]}
                >
                  <Text
                    style={[styles.cueChipTitle, { color: theme.textPrimary }]}
                  >
                    + Insert: {sug.entity.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.cueChipSub, { color: theme.textMuted }]}
                  >
                    {sug.insertText}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* On-Device AI Polish Toolbar */}
        <View style={styles.polishBar}>
          <Text style={[styles.polishLabel, { color: theme.textMuted }]}>
            On-Device Polish:
          </Text>
          {(['concise', 'professional', 'friendly'] as const).map((tone) => (
            <Pressable
              key={tone}
              disabled={polishing || !bodyText.trim()}
              onPress={() => void handlePolish(tone)}
              style={[
                styles.polishChip,
                { backgroundColor: theme.chipBackground },
              ]}
            >
              <Text style={[styles.polishChipText, { color: theme.primary }]}>
                {tone.charAt(0).toUpperCase() + tone.slice(1)}
              </Text>
            </Pressable>
          ))}
          {polishing && (
            <ActivityIndicator size="small" color={theme.primary} />
          )}
        </View>

        {/* Attachments */}
        {attachments.length > 0 && (
          <View style={styles.attRow}>
            {attachments.map((att) => (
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
                <Text
                  numberOfLines={1}
                  style={[styles.attText, { color: theme.textPrimary }]}
                >
                  {att.filename}
                </Text>
                <Pressable
                  onPress={() =>
                    setAttachments((prev) =>
                      prev.filter((a) => a.id !== att.id)
                    )
                  }
                >
                  <MaterialIcons name="close" size={16} color={theme.textMuted} />
                </Pressable>
              </View>
            ))}
          </View>
        )}

        {/* Body */}
        <TextInput
          value={bodyText}
          onChangeText={setBodyText}
          placeholder="Compose email..."
          placeholderTextColor={theme.textMuted}
          multiline
          textAlignVertical="top"
          style={[styles.bodyInput, { color: theme.textPrimary }]}
        />
      </ScrollView>

      {/* Schedule Send Modal */}
      <Modal
        visible={scheduleModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setScheduleModalOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setScheduleModalOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.schedSheet,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.schedTitle, { color: theme.textPrimary }]}>
              Schedule send
            </Text>
            {[
              { label: 'In 2 hours', offsetMs: 2 * 3600_000 },
              { label: 'Tomorrow morning (8:00 AM)', offsetMs: 16 * 3600_000 },
              { label: 'Next Monday (8:00 AM)', offsetMs: 72 * 3600_000 },
            ].map((opt) => (
              <Pressable
                key={opt.label}
                onPress={() => {
                  const target = Date.now() + opt.offsetMs;
                  setScheduledAt(target);
                  setScheduleModalOpen(false);
                  void handleSend(target);
                }}
                style={styles.schedRow}
              >
                <MaterialIcons
                  name="schedule-send"
                  size={20}
                  color={theme.primary}
                />
                <Text style={[styles.schedRowText, { color: theme.textPrimary }]}>
                  {opt.label}
                </Text>
              </Pressable>
            ))}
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  topTitle: {
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
    marginLeft: 14,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    padding: 4,
  },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
  },
  sendText: {
    fontSize: 13,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  fieldLabel: {
    width: 42,
    fontSize: 14,
    fontWeight: '500',
  },
  fieldInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 4,
  },
  fromPills: {
    gap: 8,
  },
  fromPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  autocompleteRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  contactChip: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  contactText: {
    fontSize: 12,
    fontWeight: '500',
  },
  cueAssistBox: {
    margin: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  cueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cueTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  cueChipList: {
    gap: 8,
  },
  cueInsertChip: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    maxWidth: 250,
    gap: 2,
  },
  cueChipTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  cueChipSub: {
    fontSize: 11,
  },
  polishBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  polishLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  polishChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  polishChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  attRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  attChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  attText: {
    fontSize: 12,
    fontWeight: '600',
  },
  bodyInput: {
    minHeight: 260,
    paddingHorizontal: 16,
    paddingTop: 10,
    fontSize: 15,
    lineHeight: 22,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  schedSheet: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 6,
  },
  schedTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 4,
  },
  schedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  schedRowText: {
    fontSize: 15,
    fontWeight: '500',
  },
});
