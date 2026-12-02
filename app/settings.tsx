import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { LLAMA_MODEL_CATALOG } from '@/services/ai/nativeProviders.types';
import { isGoogleOAuthConfigured } from '@/services/gmail/gmailAuth';
import { AIProviderKind, SwipeAction } from '@/types/mail';

const SWIPE_OPTIONS: Array<{ id: SwipeAction; label: string }> = [
  { id: 'archive', label: 'Archive' },
  { id: 'delete', label: 'Trash' },
  { id: 'toggle_read', label: 'Read/Unread' },
  { id: 'snooze', label: 'Snooze' },
  { id: 'move', label: 'Move/Label' },
  { id: 'none', label: 'None' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const theme = useTheme();

  const accounts = useMailStore((s) => s.accounts);
  const settings = useMailStore((s) => s.settings);
  const aiCapabilities = useMailStore((s) => s.aiCapabilities);
  const llamaDownloadProgress = useMailStore((s) => s.llamaDownloadProgress);
  const isSyncing = useMailStore((s) => s.isSyncing);
  const syncError = useMailStore((s) => s.syncError);
  const syncProgress = useMailStore((s) => s.syncProgress);

  const updateSettings = useMailStore((s) => s.updateSettings);
  const setAIProviderPreference = useMailStore(
    (s) => s.setAIProviderPreference
  );
  const downloadLlamaModel = useMailStore((s) => s.downloadLlamaModel);
  const removeLlamaModel = useMailStore((s) => s.removeLlamaModel);
  const refreshAICapabilities = useMailStore((s) => s.refreshAICapabilities);
  const connectGmailAccount = useMailStore((s) => s.connectGmailAccount);
  const removeAccount = useMailStore((s) => s.removeAccount);
  const syncActiveAccount = useMailStore((s) => s.syncActiveAccount);
  const loadMoreForActiveView = useMailStore((s) => s.loadMoreForActiveView);

  const oauthReady = isGoogleOAuthConfigured();
  const hasIncompleteFullSync = accounts.some((a) => !a.fullSyncComplete);

  const handleConnectGmail = async () => {
    try {
      await connectGmailAccount();
      Alert.alert('Connected', 'Gmail account linked and syncing.');
    } catch (err) {
      Alert.alert(
        'Gmail OAuth Setup',
        err instanceof Error ? err.message : 'Unable to connect Gmail account'
      );
    }
  };

  const handleRemoveAccount = (accountId: string, email: string) => {
    const message = `Remove ${email}? Local synced messages, labels, and OAuth tokens for this account will be deleted from this device.`;
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        typeof window.confirm === 'function' &&
        !window.confirm(message)
      ) {
        return;
      }
      void removeAccount(accountId);
      return;
    }

    Alert.alert('Remove Gmail account', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void removeAccount(accountId);
        },
      },
    ]);
  };

  const handleDownloadModel = async (repoFile: string) => {
    try {
      await downloadLlamaModel(repoFile);
    } catch (err) {
      Alert.alert(
        'GGUF Download Info',
        err instanceof Error ? err.message : 'Download requires native dev build'
      );
    }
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
        <Text style={[styles.title, { color: theme.textPrimary }]}>
          Settings & On-Device AI
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* On-Device AI Engine */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.cueSurface, borderColor: theme.cueBorder },
          ]}
        >
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialIcons name="memory" size={18} color={theme.cueAccent} />
              <Text style={[styles.sectionTitle, { color: theme.cueAccent }]}>
                ON-DEVICE AI ENGINE
              </Text>
            </View>
            <Pressable onPress={() => void refreshAICapabilities()}>
              <Text style={{ color: theme.primary, fontSize: 12, fontWeight: '700' }}>
                Refresh
              </Text>
            </Pressable>
          </View>

          <Text style={[styles.desc, { color: theme.textPrimary }]}>
            Active provider:{' '}
            <Text style={{ fontWeight: '800' }}>
              {aiCapabilities.activeProvider.toUpperCase()}
            </Text>{' '}
            ({aiCapabilities.platform}) — Zero cloud LLM calls; all summaries,
            Magic Cue extraction, and triage run locally.
          </Text>

          <View style={styles.statusList}>
            <Text style={[styles.statusLine, { color: theme.textSecondary }]}>
              • Apple Intelligence:{' '}
              {aiCapabilities.appleAvailable ? 'Available' : aiCapabilities.appleReason}
            </Text>
            <Text style={[styles.statusLine, { color: theme.textSecondary }]}>
              • Android Gemini Nano:{' '}
              {aiCapabilities.androidAvailable
                ? 'Available'
                : aiCapabilities.androidReason}
            </Text>
            <Text style={[styles.statusLine, { color: theme.textSecondary }]}>
              • llama.rn GGUF: {aiCapabilities.llamaReason}
            </Text>
          </View>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Preferred AI Engine
          </Text>
          <View style={styles.pillRow}>
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'apple', label: 'Apple' },
                { id: 'android', label: 'Gemini Nano' },
                { id: 'llama', label: 'Llama GGUF' },
                { id: 'heuristic', label: 'Fast NLP' },
              ] as Array<{ id: AIProviderKind | 'auto'; label: string }>
            ).map((p) => {
              const active = settings.aiPreferredProvider === p.id;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => void setAIProviderPreference(p.id)}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active
                        ? theme.chipSelectedBackground
                        : theme.surface,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? theme.chipSelectedText : theme.textSecondary,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>
              Auto-summarize threads on open
            </Text>
            <Switch
              value={settings.autoSummarizeThreads}
              onValueChange={(val) =>
                updateSettings({ autoSummarizeThreads: val })
              }
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>
              Enable Magic Cue context extraction
            </Text>
            <Switch
              value={settings.magicCueEnabled}
              onValueChange={(val) => updateSettings({ magicCueEnabled: val })}
            />
          </View>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Local GGUF Models (llama.rn)
          </Text>
          {LLAMA_MODEL_CATALOG.map((m) => {
            const downloadedPath = aiCapabilities.llamaDownloadedModels.find(
              (p) => p.includes(m.repoFile.split('/').pop() ?? '')
            );
            const progress = llamaDownloadProgress[m.repoFile];

            return (
              <View
                key={m.id}
                style={[
                  styles.modelCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.modelName, { color: theme.textPrimary }]}>
                    {m.name}
                  </Text>
                  <Text style={[styles.modelMeta, { color: theme.textMuted }]}>
                    {m.sizeLabel} · {m.ramRecommendation}
                  </Text>
                  <Text style={[styles.modelDesc, { color: theme.textSecondary }]}>
                    {m.description}
                  </Text>
                </View>

                {progress !== undefined ? (
                  <View style={styles.dlBadge}>
                    <ActivityIndicator size="small" color={theme.primary} />
                    <Text style={{ color: theme.primary, fontSize: 11, fontWeight: '700' }}>
                      {progress}%
                    </Text>
                  </View>
                ) : downloadedPath ? (
                  <Pressable
                    onPress={() => void removeLlamaModel(downloadedPath)}
                    style={[
                      styles.modelBtn,
                      { backgroundColor: theme.dangerContainer },
                    ]}
                  >
                    <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
                      Remove
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() => void handleDownloadModel(m.repoFile)}
                    style={[
                      styles.modelBtn,
                      { backgroundColor: theme.primaryContainer },
                    ]}
                  >
                    <Text
                      style={{
                        color: theme.onPrimaryContainer,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    >
                      Download
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>

        {/* Accounts & Sync */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            ACCOUNTS & GMAIL API SYNC
          </Text>
          {accounts.length === 0 ? (
            <Text style={[styles.desc, { color: theme.textMuted }]}>
              No Gmail accounts connected yet.
            </Text>
          ) : (
            accounts.map((acc) => {
              const syncedCount = acc.syncedThreadsCount ?? 0;
              const estimateLabel = acc.totalThreadsEstimate
                ? ` / ~${acc.totalThreadsEstimate}`
                : '';
              const statusSuffix = acc.fullSyncComplete
                ? ' · All mail synced'
                : syncedCount > 0
                  ? ' · Partial sync'
                  : '';
              return (
                <View key={acc.id} style={styles.accountRow}>
                  <View
                    style={[styles.dot, { backgroundColor: acc.avatarColor }]}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>
                      {acc.displayName}
                    </Text>
                    <Text style={[styles.modelMeta, { color: theme.textMuted }]}>
                      {acc.email} · {syncedCount}
                      {estimateLabel} synced{statusSuffix}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => handleRemoveAccount(acc.id, acc.email)}
                    style={[
                      styles.removeAccBtn,
                      { backgroundColor: theme.dangerContainer },
                    ]}
                  >
                    <Text
                      style={{
                        color: theme.danger,
                        fontSize: 12,
                        fontWeight: '700',
                      }}
                    >
                      Remove
                    </Text>
                  </Pressable>
                </View>
              );
            })
          )}

          {syncProgress && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator size="small" color={theme.primary} />
              <Text style={{ color: theme.textSecondary, fontSize: 12 }}>
                {syncProgress.phase}
                {syncProgress.total
                  ? ` (${syncProgress.synced} / ~${syncProgress.total})`
                  : ''}
              </Text>
            </View>
          )}

          {syncError && (
            <Text style={{ color: theme.danger, fontSize: 12 }}>{syncError}</Text>
          )}

          <View style={styles.pillRow}>
            <Pressable
              onPress={() => void handleConnectGmail()}
              style={[styles.actionPill, { backgroundColor: theme.primary }]}
            >
              <Text style={{ color: theme.onPrimary, fontSize: 12, fontWeight: '700' }}>
                {oauthReady ? 'Link Gmail Account (OAuth)' : 'Link Gmail (Setup OAuth)'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void syncActiveAccount()}
              disabled={isSyncing || accounts.length === 0}
              style={[
                styles.actionPill,
                {
                  backgroundColor: theme.primaryContainer,
                  opacity: accounts.length === 0 ? 0.5 : 1,
                },
              ]}
            >
              <Text
                style={{
                  color: theme.onPrimaryContainer,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {isSyncing ? 'Syncing...' : 'Sync Now'}
              </Text>
            </Pressable>
            {accounts.length > 0 && hasIncompleteFullSync && (
              <Pressable
                onPress={() => void loadMoreForActiveView()}
                disabled={isSyncing}
                style={[
                  styles.actionPill,
                  { backgroundColor: theme.chipBackground },
                ]}
              >
                <Text
                  style={{
                    color: theme.textPrimary,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  Sync Older Mail
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* General Preferences */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            INBOX & APPEARANCE
          </Text>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Theme
          </Text>
          <View style={styles.pillRow}>
            {(['system', 'light', 'dark'] as const).map((t) => {
              const active = settings.theme === t;
              return (
                <Pressable
                  key={t}
                  onPress={() => updateSettings({ theme: t })}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active
                        ? theme.chipSelectedBackground
                        : theme.chipBackground,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.chipSelectedText
                        : theme.textSecondary,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>
              Enable Inbox Categories (Social, Updates, Forums, Promotions)
            </Text>
            <Switch
              value={settings.inboxCategoriesEnabled}
              onValueChange={(val) =>
                updateSettings({ inboxCategoriesEnabled: val })
              }
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: theme.textPrimary }]}>
              Block remote tracking images by default
            </Text>
            <Switch
              value={settings.blockRemoteImages}
              onValueChange={(val) =>
                updateSettings({ blockRemoteImages: val })
              }
            />
          </View>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Swipe Left Action
          </Text>
          <View style={styles.pillRow}>
            {SWIPE_OPTIONS.map((opt) => {
              const active = settings.swipeLeft === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => updateSettings({ swipeLeft: opt.id })}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active
                        ? theme.chipSelectedBackground
                        : theme.chipBackground,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.chipSelectedText
                        : theme.textSecondary,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Swipe Right Action
          </Text>
          <View style={styles.pillRow}>
            {SWIPE_OPTIONS.map((opt) => {
              const active = settings.swipeRight === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => updateSettings({ swipeRight: opt.id })}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active
                        ? theme.chipSelectedBackground
                        : theme.chipBackground,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.chipSelectedText
                        : theme.textSecondary,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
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
  title: { fontSize: 18, fontWeight: '700' },
  scrollContent: { padding: 14, gap: 14, paddingBottom: 40 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  subLabel: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  desc: { fontSize: 13, lineHeight: 19 },
  statusList: { gap: 3 },
  statusLine: { fontSize: 12 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  actionPill: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 16 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: { flex: 1, fontSize: 14, fontWeight: '500' },
  modelCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 10,
  },
  modelName: { fontSize: 13, fontWeight: '700' },
  modelMeta: { fontSize: 11 },
  modelDesc: { fontSize: 12 },
  modelBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  dlBadge: { alignItems: 'center', gap: 2 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  removeAccBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
