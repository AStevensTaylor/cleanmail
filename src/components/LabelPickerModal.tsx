import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';
import { useMailStore } from '@/store/mailStore';

interface LabelPickerModalProps {
  visible: boolean;
  threadIds: string[];
  onClose: () => void;
}

const CATEGORIES = [
  { id: 'CATEGORY_PERSONAL', name: 'Primary' },
  { id: 'CATEGORY_SOCIAL', name: 'Social' },
  { id: 'CATEGORY_UPDATES', name: 'Updates' },
  { id: 'CATEGORY_FORUMS', name: 'Forums' },
  { id: 'CATEGORY_PROMOTIONS', name: 'Promotions' },
];

export function LabelPickerModal({
  visible,
  threadIds,
  onClose,
}: LabelPickerModalProps) {
  const theme = useTheme();
  const labels = useMailStore((s) => s.labels);
  const threads = useMailStore((s) => s.threads);
  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const setThreadLabels = useMailStore((s) => s.setThreadLabels);
  const createLabel = useMailStore((s) => s.createLabel);

  const [newLabelName, setNewLabelName] = React.useState('');

  const primaryThread = threads[threadIds[0]];
  const accountId =
    primaryThread?.accountId ??
    (activeAccountId === 'ALL' ? accounts[0]?.id : activeAccountId) ??
    'acc_personal';

  const userLabels = labels.filter((l) => l.type === 'user');

  const isLabelChecked = (labelId: string) =>
    threadIds.length > 0 &&
    threadIds.every((tid) => threads[tid]?.labelIds.includes(labelId));

  const toggleLabel = (labelId: string) => {
    const checked = isLabelChecked(labelId);
    for (const tid of threadIds) {
      if (checked) {
        setThreadLabels(tid, [], [labelId]);
      } else {
        setThreadLabels(tid, [labelId], []);
      }
    }
  };

  const handleQuickCreate = () => {
    const clean = newLabelName.trim();
    if (!clean) return;
    const created = createLabel({ name: clean, accountId });
    for (const tid of threadIds) {
      setThreadLabels(tid, [created.id], []);
    }
    setNewLabelName('');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.textPrimary }]}>
              Change labels
            </Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Text style={[styles.doneText, { color: theme.primary }]}>
                Done
              </Text>
            </Pressable>
          </View>

          <View
            style={[
              styles.createRow,
              { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
            ]}
          >
            <TextInput
              value={newLabelName}
              onChangeText={setNewLabelName}
              placeholder="New label (e.g. Travel/Japan)"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.textPrimary }]}
              onSubmitEditing={handleQuickCreate}
            />
            <Pressable
              onPress={handleQuickCreate}
              style={[styles.addBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={[styles.addBtnText, { color: theme.onPrimary }]}>
                Add
              </Text>
            </Pressable>
          </View>

          <ScrollView style={styles.list}>
            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              CUSTOM LABELS
            </Text>
            {userLabels.map((lbl) => {
              const checked = isLabelChecked(lbl.id);
              return (
                <Pressable
                  key={lbl.id}
                  onPress={() => toggleLabel(lbl.id)}
                  style={styles.row}
                >
                  <MaterialIcons
                    name={checked ? 'check-box' : 'check-box-outline-blank'}
                    size={22}
                    color={checked ? theme.primary : theme.textMuted}
                  />
                  <MaterialIcons
                    name="label"
                    size={19}
                    color={lbl.color?.textColor ?? theme.textSecondary}
                  />
                  <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
                    {lbl.name}
                  </Text>
                </Pressable>
              );
            })}

            <Text
              style={[
                styles.sectionTitle,
                { color: theme.textMuted, marginTop: 10 },
              ]}
            >
              INBOX CATEGORY
            </Text>
            {CATEGORIES.map((cat) => {
              const checked = isLabelChecked(cat.id);
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => {
                    for (const tid of threadIds) {
                      setThreadLabels(tid, [cat.id], []);
                    }
                  }}
                  style={styles.row}
                >
                  <MaterialIcons
                    name={
                      checked ? 'radio-button-checked' : 'radio-button-unchecked'
                    }
                    size={20}
                    color={checked ? theme.primary : theme.textMuted}
                  />
                  <Text style={[styles.rowLabel, { color: theme.textPrimary }]}>
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '80%',
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  doneText: {
    fontSize: 15,
    fontWeight: '700',
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 6,
  },
  addBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  list: {
    maxHeight: 340,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  rowLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
});
