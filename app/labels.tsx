import React from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { GMAIL_LABEL_COLORS, NamedLabelColor } from '@/theme/colors';
import { GmailLabel, LabelNotifyOverride } from '@/types/mail';

export default function LabelsScreen() {
  const router = useRouter();
  const theme = useTheme();

  const labels = useMailStore((s) => s.labels);
  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const createLabel = useMailStore((s) => s.createLabel);
  const updateLabel = useMailStore((s) => s.updateLabel);
  const deleteLabel = useMailStore((s) => s.deleteLabel);

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [selectedColor, setSelectedColor] = React.useState<NamedLabelColor>(
    GMAIL_LABEL_COLORS[12]
  );
  const [visibility, setVisibility] =
    React.useState<NonNullable<GmailLabel['labelListVisibility']>>('labelShow');
  const [notifyOverride, setNotifyOverride] =
    React.useState<LabelNotifyOverride>('default');

  const userLabels = labels
    .filter((l) => l.type === 'user')
    .sort((a, b) => a.name.localeCompare(b.name));

  const targetAccountId =
    activeAccountId === 'ALL' ? accounts[0]?.id ?? '' : activeAccountId;

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setSelectedColor(GMAIL_LABEL_COLORS[12]);
    setVisibility('labelShow');
    setNotifyOverride('default');
  };

  const handleSubmit = () => {
    const clean = name.trim();
    if (!clean) {
      Alert.alert('Label name required', 'Enter a label or nested path like Work/Legal.');
      return;
    }
    if (!editingId && !targetAccountId) {
      Alert.alert('No account connected', 'Connect a Gmail account in Settings first.');
      return;
    }

    if (editingId) {
      updateLabel(editingId, {
        name: clean,
        color: {
          backgroundColor: selectedColor.backgroundColor,
          textColor: selectedColor.textColor,
        },
        labelListVisibility: visibility,
        notifyOverride,
      });
    } else {
      createLabel({
        name: clean,
        accountId: targetAccountId,
        color: {
          backgroundColor: selectedColor.backgroundColor,
          textColor: selectedColor.textColor,
        },
        labelListVisibility: visibility,
        notifyOverride,
      });
    }
    resetForm();
  };

  const startEdit = (lbl: GmailLabel) => {
    setEditingId(lbl.id);
    setName(lbl.name);
    const matched =
      GMAIL_LABEL_COLORS.find(
        (c) => c.backgroundColor === lbl.color?.backgroundColor
      ) ?? GMAIL_LABEL_COLORS[12];
    setSelectedColor(matched);
    setVisibility(lbl.labelListVisibility ?? 'labelShow');
    setNotifyOverride(lbl.notifyOverride ?? 'default');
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
          Manage Labels
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View
          style={[
            styles.formCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: theme.primary }]}>
            {editingId ? 'EDIT LABEL' : 'CREATE NEW OR NESTED LABEL'}
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Label name (use / to nest, e.g. Work/Projects)"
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

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Color
          </Text>
          <View style={styles.colorGrid}>
            {GMAIL_LABEL_COLORS.map((c) => {
              const active = c.id === selectedColor.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setSelectedColor(c)}
                  style={[
                    styles.colorSwatch,
                    {
                      backgroundColor: c.backgroundColor,
                      borderColor: active ? c.textColor : 'transparent',
                      borderWidth: active ? 2.5 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.colorInnerDot,
                      { backgroundColor: c.textColor },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Drawer visibility
          </Text>
          <View style={styles.pillRow}>
            {(
              [
                { id: 'labelShow', label: 'Show' },
                { id: 'labelShowIfUnread', label: 'Show if unread' },
                { id: 'labelHide', label: 'Hide' },
              ] as const
            ).map((v) => {
              const active = visibility === v.id;
              return (
                <Pressable
                  key={v.id}
                  onPress={() => setVisibility(v.id)}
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
                    {v.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.subLabel, { color: theme.textSecondary }]}>
            Smart Notification override
          </Text>
          <View style={styles.pillRow}>
            {(
              [
                { id: 'default', label: 'Smart AI Default' },
                { id: 'always', label: 'Always notify' },
                { id: 'never', label: 'Never notify' },
              ] as const
            ).map((n) => {
              const active = notifyOverride === n.id;
              return (
                <Pressable
                  key={n.id}
                  onPress={() => setNotifyOverride(n.id)}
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
                    {n.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.formActions}>
            {editingId && (
              <Pressable
                onPress={resetForm}
                style={[styles.cancelBtn, { borderColor: theme.border }]}
              >
                <Text style={{ color: theme.textSecondary, fontWeight: '700' }}>
                  Cancel
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={handleSubmit}
              style={[styles.saveBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={{ color: theme.onPrimary, fontWeight: '700' }}>
                {editingId ? 'Save Changes' : 'Create Label'}
              </Text>
            </Pressable>
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
          YOUR LABELS ({userLabels.length})
        </Text>

        {userLabels.map((lbl) => (
          <View
            key={lbl.id}
            style={[
              styles.labelRow,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <View
              style={[
                styles.labelPreview,
                {
                  backgroundColor:
                    lbl.color?.backgroundColor ?? theme.chipBackground,
                },
              ]}
            >
              <MaterialIcons
                name="label"
                size={16}
                color={lbl.color?.textColor ?? theme.textPrimary}
              />
              <Text
                style={{
                  color: lbl.color?.textColor ?? theme.textPrimary,
                  fontSize: 13,
                  fontWeight: '700',
                }}
              >
                {lbl.name}
              </Text>
            </View>

            <View style={styles.rowRight}>
              {lbl.notifyOverride && lbl.notifyOverride !== 'default' && (
                <Text style={[styles.overrideTag, { color: theme.textMuted }]}>
                  {lbl.notifyOverride === 'always' ? '🔔 Always' : '🔕 Silent'}
                </Text>
              )}
              <Pressable onPress={() => startEdit(lbl)} hitSlop={8}>
                <MaterialIcons name="edit" size={18} color={theme.primary} />
              </Pressable>
              <Pressable onPress={() => deleteLabel(lbl.id)} hitSlop={8}>
                <MaterialIcons
                  name="delete-outline"
                  size={19}
                  color={theme.danger}
                />
              </Pressable>
            </View>
          </View>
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
  scrollContent: { padding: 14, gap: 12, paddingBottom: 40 },
  formCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  subLabel: { fontSize: 12, fontWeight: '600' },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  colorSwatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  saveBtn: {
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  labelPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    flexShrink: 1,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  overrideTag: {
    fontSize: 11,
    fontWeight: '600',
  },
});
