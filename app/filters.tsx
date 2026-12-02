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
import { FilterEditorModal } from '@/components/FilterEditorModal';
import { GmailFilter } from '@/types/mail';

export default function FiltersScreen() {
  const router = useRouter();
  const theme = useTheme();

  const filters = useMailStore((s) => s.filters);
  const labels = useMailStore((s) => s.labels);
  const blockedSenders = useMailStore((s) => s.blockedSenders);
  const updateFilter = useMailStore((s) => s.updateFilter);
  const deleteFilter = useMailStore((s) => s.deleteFilter);
  const blockSender = useMailStore((s) => s.blockSender);
  const unblockSender = useMailStore((s) => s.unblockSender);

  const [editorVisible, setEditorVisible] = React.useState(false);
  const [editingFilter, setEditingFilter] = React.useState<
    GmailFilter | undefined
  >();
  const [newBlockEmail, setNewBlockEmail] = React.useState('');

  const describeCriteria = (f: GmailFilter): string => {
    const parts: string[] = [];
    if (f.criteria.from) parts.push(`from:(${f.criteria.from})`);
    if (f.criteria.to) parts.push(`to:(${f.criteria.to})`);
    if (f.criteria.subject) parts.push(`subject:(${f.criteria.subject})`);
    if (f.criteria.query) parts.push(`matches:(${f.criteria.query})`);
    if (f.criteria.negatedQuery) parts.push(`-${f.criteria.negatedQuery}`);
    if (f.criteria.hasAttachment) parts.push('has:attachment');
    return parts.join('  ') || 'All mail';
  };

  const describeActions = (f: GmailFilter): string => {
    const acts: string[] = [];
    if (f.action.skipInbox) acts.push('Skip Inbox');
    if (f.action.markAsRead) acts.push('Mark as read');
    if (f.action.star) acts.push('Star');
    if (f.action.markImportant) acts.push('Mark important');
    if (f.action.neverSpam) acts.push('Never Spam');
    if (f.action.deleteIt) acts.push('Delete');
    if (f.action.category) acts.push(`Category: ${f.action.category.replace('CATEGORY_', '')}`);
    for (const lid of f.action.addLabelIds ?? []) {
      const lbl = labels.find((l) => l.id === lid);
      acts.push(`Apply label "${lbl?.name ?? lid}"`);
    }
    if (f.action.notifyOverride === 'always') acts.push('Always Notify');
    if (f.action.notifyOverride === 'never') acts.push('Never Notify');
    return acts.join(' · ') || 'No actions';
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
          Filters & Blocked Addresses
        </Text>
        <Pressable
          onPress={() => {
            setEditingFilter(undefined);
            setEditorVisible(true);
          }}
          style={[styles.newBtn, { backgroundColor: theme.primary }]}
        >
          <MaterialIcons name="add" size={16} color={theme.onPrimary} />
          <Text style={[styles.newBtnText, { color: theme.onPrimary }]}>
            New Filter
          </Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
          GMAIL FILTER RULES ({filters.length})
        </Text>

        {filters.map((f) => (
          <View
            key={f.id}
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <View style={styles.cardTop}>
              <Text
                numberOfLines={1}
                style={[styles.filterTitle, { color: theme.textPrimary }]}
              >
                {f.name || 'Custom Filter'}
              </Text>
              <Switch
                value={f.enabled}
                onValueChange={(val) => updateFilter(f.id, { enabled: val })}
              />
            </View>

            <Text style={[styles.criteriaText, { color: theme.primary }]}>
              Matches: {describeCriteria(f)}
            </Text>
            <Text style={[styles.actionsText, { color: theme.textSecondary }]}>
              Do this: {describeActions(f)}
            </Text>

            <View style={styles.cardActions}>
              <Pressable
                onPress={() => {
                  setEditingFilter(f);
                  setEditorVisible(true);
                }}
                style={styles.textBtn}
              >
                <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 13 }}>
                  Edit
                </Text>
              </Pressable>
              <Pressable
                onPress={() => deleteFilter(f.id)}
                style={styles.textBtn}
              >
                <Text style={{ color: theme.danger, fontWeight: '700', fontSize: 13 }}>
                  Delete
                </Text>
              </Pressable>
            </View>
          </View>
        ))}

        <Text
          style={[
            styles.sectionTitle,
            { color: theme.textMuted, marginTop: 14 },
          ]}
        >
          BLOCKED SENDERS ({blockedSenders.length})
        </Text>

        <View
          style={[
            styles.blockInputRow,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <TextInput
            value={newBlockEmail}
            onChangeText={setNewBlockEmail}
            placeholder="Block an email address..."
            placeholderTextColor={theme.textMuted}
            autoCapitalize="none"
            keyboardType="email-address"
            style={[styles.blockInput, { color: theme.textPrimary }]}
          />
          <Pressable
            onPress={() => {
              if (!newBlockEmail.trim()) return;
              blockSender(newBlockEmail);
              setNewBlockEmail('');
            }}
            style={[styles.blockBtn, { backgroundColor: theme.dangerContainer }]}
          >
            <Text style={[styles.blockBtnText, { color: theme.danger }]}>
              Block
            </Text>
          </Pressable>
        </View>

        {blockedSenders.map((email) => (
          <View
            key={email}
            style={[
              styles.blockedRow,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <MaterialIcons name="block" size={18} color={theme.danger} />
            <Text style={[styles.blockedEmail, { color: theme.textPrimary }]}>
              {email}
            </Text>
            <Pressable onPress={() => unblockSender(email)}>
              <Text style={{ color: theme.primary, fontWeight: '700', fontSize: 13 }}>
                Unblock
              </Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>

      <FilterEditorModal
        visible={editorVisible}
        editingFilter={editingFilter}
        onClose={() => setEditorVisible(false)}
      />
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
  title: { flex: 1, fontSize: 18, fontWeight: '700' },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  newBtnText: { fontSize: 12, fontWeight: '700' },
  scrollContent: { padding: 14, gap: 10, paddingBottom: 40 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  filterTitle: { flex: 1, fontSize: 15, fontWeight: '700' },
  criteriaText: { fontSize: 13, fontWeight: '600' },
  actionsText: { fontSize: 13 },
  cardActions: { flexDirection: 'row', gap: 16, marginTop: 4 },
  textBtn: { paddingVertical: 4 },
  blockInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  blockInput: { flex: 1, fontSize: 14, paddingVertical: 6 },
  blockBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  blockBtnText: { fontSize: 12, fontWeight: '700' },
  blockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 10,
  },
  blockedEmail: { flex: 1, fontSize: 14, fontWeight: '500' },
});
