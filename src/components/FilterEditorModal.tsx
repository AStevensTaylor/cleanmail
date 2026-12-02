import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';
import { useMailStore } from '@/store/mailStore';
import { findThreadsMatchingFilter } from '@/services/filters/filterEngine';
import {
  FilterAction,
  FilterCriteria,
  GmailFilter,
  LabelNotifyOverride,
} from '@/types/mail';

interface FilterEditorModalProps {
  visible: boolean;
  initialCriteria?: FilterCriteria;
  editingFilter?: GmailFilter;
  onClose: () => void;
}

const CATEGORY_OPTIONS: Array<{
  id: NonNullable<FilterAction['category']>;
  label: string;
}> = [
  { id: 'CATEGORY_PERSONAL', label: 'Primary' },
  { id: 'CATEGORY_SOCIAL', label: 'Social' },
  { id: 'CATEGORY_UPDATES', label: 'Updates' },
  { id: 'CATEGORY_FORUMS', label: 'Forums' },
  { id: 'CATEGORY_PROMOTIONS', label: 'Promotions' },
];

export function FilterEditorModal({
  visible,
  initialCriteria,
  editingFilter,
  onClose,
}: FilterEditorModalProps) {
  const theme = useTheme();
  const labels = useMailStore((s) => s.labels);
  const threads = useMailStore((s) => s.threads);
  const messages = useMailStore((s) => s.messages);
  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const createFilter = useMailStore((s) => s.createFilter);
  const updateFilter = useMailStore((s) => s.updateFilter);

  const accountId =
    editingFilter?.accountId ??
    (activeAccountId === 'ALL' ? accounts[0]?.id : activeAccountId) ??
    'acc_personal';

  const [name, setName] = React.useState('');
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [negatedQuery, setNegatedQuery] = React.useState('');
  const [hasAttachment, setHasAttachment] = React.useState(false);

  const [skipInbox, setSkipInbox] = React.useState(false);
  const [markAsRead, setMarkAsRead] = React.useState(false);
  const [star, setStar] = React.useState(false);
  const [markImportant, setMarkImportant] = React.useState(false);
  const [neverSpam, setNeverSpam] = React.useState(false);
  const [deleteIt, setDeleteIt] = React.useState(false);
  const [selectedLabelId, setSelectedLabelId] = React.useState<string>('');
  const [category, setCategory] = React.useState<FilterAction['category']>();
  const [notifyOverride, setNotifyOverride] =
    React.useState<LabelNotifyOverride>('default');
  const [applyRetroactively, setApplyRetroactively] = React.useState(true);

  React.useEffect(() => {
    if (!visible) return;
    const crit = editingFilter?.criteria ?? initialCriteria ?? {};
    const act = editingFilter?.action ?? {};
    setName(editingFilter?.name ?? '');
    setFrom(crit.from ?? '');
    setTo(crit.to ?? '');
    setSubject(crit.subject ?? '');
    setQuery(crit.query ?? '');
    setNegatedQuery(crit.negatedQuery ?? '');
    setHasAttachment(Boolean(crit.hasAttachment));
    setSkipInbox(Boolean(act.skipInbox));
    setMarkAsRead(Boolean(act.markAsRead));
    setStar(Boolean(act.star));
    setMarkImportant(Boolean(act.markImportant));
    setNeverSpam(Boolean(act.neverSpam));
    setDeleteIt(Boolean(act.deleteIt));
    setSelectedLabelId(
      act.addLabelIds?.find((id) => !id.startsWith('CATEGORY_') && id !== 'STARRED' && id !== 'IMPORTANT') ?? ''
    );
    setCategory(act.category);
    setNotifyOverride(act.notifyOverride ?? 'default');
    setApplyRetroactively(true);
  }, [visible, editingFilter, initialCriteria]);

  const currentCriteria: FilterCriteria = React.useMemo(
    () => ({
      ...(from.trim() ? { from: from.trim() } : {}),
      ...(to.trim() ? { to: to.trim() } : {}),
      ...(subject.trim() ? { subject: subject.trim() } : {}),
      ...(query.trim() ? { query: query.trim() } : {}),
      ...(negatedQuery.trim() ? { negatedQuery: negatedQuery.trim() } : {}),
      ...(hasAttachment ? { hasAttachment: true } : {}),
    }),
    [from, to, subject, query, negatedQuery, hasAttachment]
  );

  const hasAnyCriteria = Object.keys(currentCriteria).length > 0;

  const liveMatchCount = React.useMemo(() => {
    if (!hasAnyCriteria) return 0;
    return findThreadsMatchingFilter(
      Object.values(threads),
      messages,
      currentCriteria,
      labels,
      'ALL'
    ).length;
  }, [hasAnyCriteria, threads, messages, currentCriteria, labels]);

  const userLabels = labels.filter((l) => l.type === 'user');

  const handleSave = () => {
    if (!hasAnyCriteria) return;
    const action: FilterAction = {
      skipInbox,
      markAsRead,
      star,
      markImportant,
      neverSpam,
      deleteIt,
      ...(selectedLabelId ? { addLabelIds: [selectedLabelId] } : {}),
      ...(category ? { category } : {}),
      notifyOverride,
    };

    if (editingFilter) {
      updateFilter(editingFilter.id, {
        name: name.trim() || undefined,
        criteria: currentCriteria,
        action,
      });
    } else {
      createFilter({
        accountId,
        name: name.trim() || undefined,
        criteria: currentCriteria,
        action,
        applyRetroactively,
      });
    }
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.header}>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={22} color={theme.textSecondary} />
            </Pressable>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              {editingFilter ? 'Edit Gmail Filter' : 'Create Gmail Filter'}
            </Text>
            <Pressable
              onPress={handleSave}
              disabled={!hasAnyCriteria}
              style={[
                styles.saveBtn,
                {
                  backgroundColor: hasAnyCriteria
                    ? theme.primary
                    : theme.chipBackground,
                },
              ]}
            >
              <Text
                style={[
                  styles.saveBtnText,
                  {
                    color: hasAnyCriteria ? theme.onPrimary : theme.textMuted,
                  },
                ]}
              >
                Save
              </Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <Text style={[styles.sectionLabel, { color: theme.primary }]}>
              MATCH CRITERIA
            </Text>

            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Filter name (optional)"
              placeholderTextColor={theme.textMuted}
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.surfaceVariant,
                  borderColor: theme.border,
                },
              ]}
            />
            <TextInput
              value={from}
              onChangeText={setFrom}
              placeholder="From (e.g. @ba.com OR receipts@stripe.com)"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="none"
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.surfaceVariant,
                  borderColor: theme.border,
                },
              ]}
            />
            <TextInput
              value={to}
              onChangeText={setTo}
              placeholder="To"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="none"
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.surfaceVariant,
                  borderColor: theme.border,
                },
              ]}
            />
            <TextInput
              value={subject}
              onChangeText={setSubject}
              placeholder="Subject contains"
              placeholderTextColor={theme.textMuted}
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.surfaceVariant,
                  borderColor: theme.border,
                },
              ]}
            />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Has the words (supports OR, quotes)"
              placeholderTextColor={theme.textMuted}
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.surfaceVariant,
                  borderColor: theme.border,
                },
              ]}
            />
            <TextInput
              value={negatedQuery}
              onChangeText={setNegatedQuery}
              placeholder="Doesn't have"
              placeholderTextColor={theme.textMuted}
              style={[
                styles.input,
                {
                  color: theme.textPrimary,
                  backgroundColor: theme.surfaceVariant,
                  borderColor: theme.border,
                },
              ]}
            />

            <View style={styles.switchRow}>
              <Text style={[styles.switchText, { color: theme.textPrimary }]}>
                Has attachment
              </Text>
              <Switch value={hasAttachment} onValueChange={setHasAttachment} />
            </View>

            <Text
              style={[
                styles.sectionLabel,
                { color: theme.primary, marginTop: 12 },
              ]}
            >
              ACTIONS WHEN A MESSAGE MATCHES
            </Text>

            {[
              { label: 'Skip the Inbox (Archive it)', val: skipInbox, set: setSkipInbox },
              { label: 'Mark as read', val: markAsRead, set: setMarkAsRead },
              { label: 'Star it', val: star, set: setStar },
              { label: 'Always mark it as important', val: markImportant, set: setMarkImportant },
              { label: 'Never send it to Spam', val: neverSpam, set: setNeverSpam },
              { label: 'Delete it (Move to Trash)', val: deleteIt, set: setDeleteIt },
            ].map((item) => (
              <View key={item.label} style={styles.switchRow}>
                <Text style={[styles.switchText, { color: theme.textPrimary }]}>
                  {item.label}
                </Text>
                <Switch value={item.val} onValueChange={item.set} />
              </View>
            ))}

            <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
              Apply label:
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillRow}
            >
              <Pressable
                onPress={() => setSelectedLabelId('')}
                style={[
                  styles.pill,
                  {
                    backgroundColor: !selectedLabelId
                      ? theme.chipSelectedBackground
                      : theme.chipBackground,
                  },
                ]}
              >
                <Text
                  style={{
                    color: !selectedLabelId
                      ? theme.chipSelectedText
                      : theme.textSecondary,
                    fontSize: 12,
                    fontWeight: '600',
                  }}
                >
                  None
                </Text>
              </Pressable>
              {userLabels.map((lbl) => {
                const active = selectedLabelId === lbl.id;
                return (
                  <Pressable
                    key={lbl.id}
                    onPress={() => setSelectedLabelId(lbl.id)}
                    style={[
                      styles.pill,
                      {
                        backgroundColor: active
                          ? theme.chipSelectedBackground
                          : lbl.color?.backgroundColor ?? theme.chipBackground,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active
                          ? theme.chipSelectedText
                          : lbl.color?.textColor ?? theme.textPrimary,
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {lbl.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
              Categorize as:
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillRow}
            >
              <Pressable
                onPress={() => setCategory(undefined)}
                style={[
                  styles.pill,
                  {
                    backgroundColor: !category
                      ? theme.chipSelectedBackground
                      : theme.chipBackground,
                  },
                ]}
              >
                <Text
                  style={{
                    color: !category
                      ? theme.chipSelectedText
                      : theme.textSecondary,
                    fontSize: 12,
                    fontWeight: '600',
                  }}
                >
                  Keep default
                </Text>
              </Pressable>
              {CATEGORY_OPTIONS.map((c) => {
                const active = category === c.id;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCategory(c.id)}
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
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
              Smart Notification rule:
            </Text>
            <View style={styles.pillRow}>
              {(
                [
                  { id: 'default', label: 'Smart AI Default' },
                  { id: 'always', label: 'Always Notify' },
                  { id: 'never', label: 'Never Notify' },
                ] as const
              ).map((opt) => {
                const active = notifyOverride === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => setNotifyOverride(opt.id)}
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

            {!editingFilter && (
              <View
                style={[
                  styles.retroBox,
                  {
                    backgroundColor: theme.surfaceVariant,
                    borderColor: theme.border,
                  },
                ]}
              >
                <Text style={[styles.switchText, { color: theme.textPrimary, flex: 1 }]}>
                  Also apply filter to {liveMatchCount} matching conversation
                  {liveMatchCount === 1 ? '' : 's'}
                </Text>
                <Switch
                  value={applyRetroactively}
                  onValueChange={setApplyRetroactively}
                />
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  saveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    paddingHorizontal: 16,
    gap: 10,
    paddingBottom: 28,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  switchText: {
    fontSize: 14,
    fontWeight: '500',
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 2,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  retroBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: 8,
    gap: 8,
  },
});
