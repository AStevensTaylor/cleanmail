import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { SIMULATOR_PRESETS } from '@/services/notifications/simulatorPresets';
import { requestNotificationPermissions } from '@/services/notifications/notificationService';
import { NotificationMode } from '@/types/mail';

const MODE_OPTIONS: Array<{
  id: NotificationMode;
  title: string;
  desc: string;
}> = [
  {
    id: 'smart',
    title: 'Smart AI Selective',
    desc: 'Notifies on direct people, VIPs, security codes, travel alerts, and urgent mail. Silences promotions & noise.',
  },
  {
    id: 'vip_urgent',
    title: 'VIP & Urgent Only',
    desc: 'Only breaks through for VIP senders, 2FA codes, flight delays, and score ≥ 80.',
  },
  {
    id: 'primary_only',
    title: 'Primary Only',
    desc: 'All non-bulk Primary inbox messages.',
  },
  { id: 'all', title: 'All Mail', desc: 'Notify for every incoming email.' },
  { id: 'off', title: 'Off', desc: 'Mute all incoming email alerts.' },
];

export default function NotificationsScreen() {
  const router = useRouter();
  const theme = useTheme();

  const notificationSettings = useMailStore((s) => s.notificationSettings);
  const updateNotificationSettings = useMailStore(
    (s) => s.updateNotificationSettings
  );
  const vipSenders = useMailStore((s) => s.vipSenders);
  const addVipSender = useMailStore((s) => s.addVipSender);
  const removeVipSender = useMailStore((s) => s.removeVipSender);
  const notificationLog = useMailStore((s) => s.notificationLog);
  const simulateIncomingEmail = useMailStore((s) => s.simulateIncomingEmail);
  const submitNotificationFeedback = useMailStore(
    (s) => s.submitNotificationFeedback
  );

  const [newVip, setNewVip] = React.useState('');

  const notifiedCount = notificationLog.filter((n) => n.shouldNotify).length;
  const silencedCount = notificationLog.filter((n) => !n.shouldNotify).length;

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
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            Smart Notifications
          </Text>
          <Text style={[styles.sub, { color: theme.textMuted }]}>
            {notifiedCount} surfaced · {silencedCount} promos & noise silenced
          </Text>
        </View>
        <Pressable
          onPress={() => void requestNotificationPermissions()}
          style={[styles.permBtn, { backgroundColor: theme.primaryContainer }]}
        >
          <Text style={{ color: theme.onPrimaryContainer, fontSize: 11, fontWeight: '700' }}>
            OS Permission
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Live Incoming Email Simulator */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.cueSurface, borderColor: theme.cueBorder },
          ]}
        >
          <View style={styles.rowHeader}>
            <MaterialIcons name="science" size={18} color={theme.cueAccent} />
            <Text style={[styles.cardHeading, { color: theme.cueAccent }]}>
              LIVE SMART NOTIFICATION SIMULATOR
            </Text>
          </View>
          <Text style={[styles.desc, { color: theme.textSecondary }]}>
            Test how CleanMail’s on-device triage handles incoming emails in real time:
          </Text>
          <View style={styles.simGrid}>
            {SIMULATOR_PRESETS.map((preset) => (
              <Pressable
                key={preset.id}
                onPress={() => void simulateIncomingEmail(preset.id)}
                style={[
                  styles.simBtn,
                  {
                    backgroundColor: theme.surface,
                    borderColor:
                      preset.expectedOutcome === 'silence'
                        ? theme.border
                        : theme.primary,
                  },
                ]}
              >
                <Text style={[styles.simTitle, { color: theme.textPrimary }]}>
                  {preset.label}
                </Text>
                <Text style={[styles.simSub, { color: theme.textMuted }]}>
                  {preset.expectedOutcome === 'silence'
                    ? 'Expected: Silenced'
                    : preset.expectedOutcome === 'notify_urgent'
                      ? 'Expected: Urgent Alert'
                      : 'Expected: Important Alert'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Mode Picker */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            NOTIFICATION MODE
          </Text>
          {MODE_OPTIONS.map((m) => {
            const active = notificationSettings.mode === m.id;
            return (
              <Pressable
                key={m.id}
                onPress={() => updateNotificationSettings({ mode: m.id })}
                style={[
                  styles.modeRow,
                  active && { backgroundColor: theme.drawerActivePill },
                ]}
              >
                <MaterialIcons
                  name={active ? 'radio-button-checked' : 'radio-button-unchecked'}
                  size={20}
                  color={active ? theme.primary : theme.textMuted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modeTitle, { color: theme.textPrimary }]}>
                    {m.title}
                  </Text>
                  <Text style={[styles.modeDesc, { color: theme.textSecondary }]}>
                    {m.desc}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {/* Category Toggles + Quiet Hours */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            QUIET HOURS & CATEGORIES
          </Text>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchTitle, { color: theme.textPrimary }]}>
                Quiet Hours ({notificationSettings.quietHoursStart} –{' '}
                {notificationSettings.quietHoursEnd})
              </Text>
              <Text style={[styles.modeDesc, { color: theme.textMuted }]}>
                Hold routine mail for digest; allow VIP & Urgent breakthroughs
              </Text>
            </View>
            <Switch
              value={notificationSettings.quietHoursEnabled}
              onValueChange={(val) =>
                updateNotificationSettings({ quietHoursEnabled: val })
              }
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={[styles.switchTitle, { color: theme.textPrimary }]}>
              On-device AI tie-breaker for borderline mail
            </Text>
            <Switch
              value={notificationSettings.useOnDeviceAITieBreaker}
              onValueChange={(val) =>
                updateNotificationSettings({ useOnDeviceAITieBreaker: val })
              }
            />
          </View>

          {(
            [
              { key: 'primary', label: 'Notify for Primary mail' },
              { key: 'updates', label: 'Notify for routine Updates' },
              { key: 'social', label: 'Notify for Social' },
              { key: 'forums', label: 'Notify for Forums' },
              { key: 'promotions', label: 'Notify for Promotions (Not recommended)' },
            ] as const
          ).map((cat) => (
            <View key={cat.key} style={styles.switchRow}>
              <Text style={[styles.switchTitle, { color: theme.textPrimary }]}>
                {cat.label}
              </Text>
              <Switch
                value={notificationSettings.notifyCategories[cat.key]}
                onValueChange={(val) =>
                  updateNotificationSettings({
                    notifyCategories: {
                      ...notificationSettings.notifyCategories,
                      [cat.key]: val,
                    },
                  })
                }
              />
            </View>
          ))}
        </View>

        {/* VIP Senders */}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
            VIP SENDERS ({vipSenders.length})
          </Text>
          <View
            style={[
              styles.vipInputRow,
              { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
            ]}
          >
            <TextInput
              value={newVip}
              onChangeText={setNewVip}
              placeholder="Add VIP email (always prioritized)..."
              placeholderTextColor={theme.textMuted}
              autoCapitalize="none"
              keyboardType="email-address"
              style={[styles.vipInput, { color: theme.textPrimary }]}
            />
            <Pressable
              onPress={() => {
                if (!newVip.trim()) return;
                addVipSender(newVip);
                setNewVip('');
              }}
              style={[styles.vipAddBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={{ color: theme.onPrimary, fontSize: 12, fontWeight: '700' }}>
                Add VIP
              </Text>
            </Pressable>
          </View>

          <View style={styles.vipChips}>
            {vipSenders.map((v) => (
              <View
                key={v}
                style={[
                  styles.vipChip,
                  { backgroundColor: theme.primaryContainer },
                ]}
              >
                <Text
                  style={{
                    color: theme.onPrimaryContainer,
                    fontSize: 12,
                    fontWeight: '600',
                  }}
                >
                  ★ {v}
                </Text>
                <Pressable onPress={() => removeVipSender(v)}>
                  <MaterialIcons
                    name="close"
                    size={15}
                    color={theme.onPrimaryContainer}
                  />
                </Pressable>
              </View>
            ))}
          </View>
        </View>

        {/* Triage Decisions Log */}
        <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
          RECENT TRIAGE DECISIONS ({notificationLog.length})
        </Text>

        {notificationLog.map((d) => (
          <Pressable
            key={d.id}
            onPress={() => router.push(`/thread/${d.threadId}`)}
            style={[
              styles.card,
              {
                backgroundColor: theme.surface,
                borderColor: d.shouldNotify ? theme.primary : theme.border,
              },
            ]}
          >
            <View style={styles.logTop}>
              <View
                style={[
                  styles.decisionPill,
                  {
                    backgroundColor: d.shouldNotify
                      ? d.priority === 'urgent'
                        ? theme.warningContainer
                        : theme.successContainer
                      : theme.chipBackground,
                  },
                ]}
              >
                <Text
                  style={{
                    color: d.shouldNotify
                      ? d.priority === 'urgent'
                        ? theme.warning
                        : theme.success
                      : theme.textMuted,
                    fontSize: 11,
                    fontWeight: '800',
                  }}
                >
                  {d.shouldNotify
                    ? `NOTIFIED (${d.priority.toUpperCase()})`
                    : `SILENCED (${d.priority.toUpperCase()})`}
                </Text>
              </View>
              <Text style={[styles.scoreNum, { color: theme.textSecondary }]}>
                Score {d.score}/100
              </Text>
            </View>

            <Text style={[styles.logSender, { color: theme.textPrimary }]}>
              {d.senderName} — {d.subject}
            </Text>
            <Text style={[styles.logReason, { color: theme.textSecondary }]}>
              {d.reason}
            </Text>

            <View style={styles.signalsRow}>
              {d.signals.slice(0, 4).map((sig, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.sigChip,
                    { backgroundColor: theme.surfaceVariant },
                  ]}
                >
                  <Text
                    style={{
                      color:
                        sig.delta > 0
                          ? theme.success
                          : sig.delta < 0
                            ? theme.danger
                            : theme.textMuted,
                      fontSize: 11,
                      fontWeight: '600',
                    }}
                  >
                    {sig.label} ({sig.delta > 0 ? `+${sig.delta}` : sig.delta})
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.feedbackRow}>
              <Text style={[styles.feedbackPrompt, { color: theme.textMuted }]}>
                Train sender affinity:
              </Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  submitNotificationFeedback(d.id, 'wanted');
                }}
                style={[
                  styles.fbBtn,
                  {
                    backgroundColor:
                      d.userFeedback === 'wanted'
                        ? theme.successContainer
                        : theme.chipBackground,
                  },
                ]}
              >
                <Text
                  style={{
                    color:
                      d.userFeedback === 'wanted'
                        ? theme.success
                        : theme.textSecondary,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  👍 Wanted
                </Text>
              </Pressable>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  submitNotificationFeedback(d.id, 'unwanted');
                }}
                style={[
                  styles.fbBtn,
                  {
                    backgroundColor:
                      d.userFeedback === 'unwanted'
                        ? theme.dangerContainer
                        : theme.chipBackground,
                  },
                ]}
              >
                <Text
                  style={{
                    color:
                      d.userFeedback === 'unwanted'
                        ? theme.danger
                        : theme.textSecondary,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  👎 Don’t notify
                </Text>
              </Pressable>
            </View>
          </Pressable>
        ))}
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
  sub: { fontSize: 11, marginTop: 1 },
  permBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  scrollContent: { padding: 14, gap: 12, paddingBottom: 40 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 8,
  },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardHeading: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  desc: { fontSize: 13, lineHeight: 18 },
  simGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  simBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 8,
    minWidth: 150,
    flexGrow: 1,
    gap: 2,
  },
  simTitle: { fontSize: 13, fontWeight: '700' },
  simSub: { fontSize: 11 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 10,
    borderRadius: 12,
  },
  modeTitle: { fontSize: 14, fontWeight: '700' },
  modeDesc: { fontSize: 12, lineHeight: 17 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  switchTitle: { fontSize: 14, fontWeight: '500', flexShrink: 1 },
  vipInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 8,
  },
  vipInput: { flex: 1, fontSize: 14, paddingVertical: 6 },
  vipAddBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  vipChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  vipChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  logTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  decisionPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  scoreNum: { fontSize: 12, fontWeight: '700' },
  logSender: { fontSize: 14, fontWeight: '700' },
  logReason: { fontSize: 12 },
  signalsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sigChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  feedbackPrompt: { fontSize: 12, fontWeight: '600' },
  fbBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
});
