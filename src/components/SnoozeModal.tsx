import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';

interface SnoozeModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectTime: (snoozedUntilMs: number) => void;
}

function getSnoozePresets(now = Date.now()) {
  const laterToday = new Date(now + 3 * 3600_000);
  laterToday.setMinutes(0, 0, 0);

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const weekend = new Date(now);
  const daysUntilSat = (6 - weekend.getDay() + 7) % 7 || 7;
  weekend.setDate(weekend.getDate() + daysUntilSat);
  weekend.setHours(9, 0, 0, 0);

  const nextWeek = new Date(now);
  const daysUntilMon = (1 - nextWeek.getDay() + 7) % 7 || 7;
  nextWeek.setDate(nextWeek.getDate() + daysUntilMon);
  nextWeek.setHours(8, 0, 0, 0);

  const fmt = (d: Date) =>
    d.toLocaleString([], {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });

  return [
    {
      id: 'later_today',
      title: 'Later today',
      sub: fmt(laterToday),
      icon: 'wb-sunny' as const,
      ts: laterToday.getTime(),
    },
    {
      id: 'tomorrow',
      title: 'Tomorrow morning',
      sub: fmt(tomorrow),
      icon: 'wb-twilight' as const,
      ts: tomorrow.getTime(),
    },
    {
      id: 'weekend',
      title: 'This weekend',
      sub: fmt(weekend),
      icon: 'weekend' as const,
      ts: weekend.getTime(),
    },
    {
      id: 'next_week',
      title: 'Next week',
      sub: fmt(nextWeek),
      icon: 'event' as const,
      ts: nextWeek.getTime(),
    },
  ];
}

export function SnoozeModal({
  visible,
  onClose,
  onSelectTime,
}: SnoozeModalProps) {
  const theme = useTheme();
  const presets = React.useMemo(() => getSnoozePresets(), [visible]);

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
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            Snooze until...
          </Text>
          {presets.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => {
                onSelectTime(p.ts);
                onClose();
              }}
              style={({ pressed }) => [
                styles.option,
                pressed && { backgroundColor: theme.surfaceVariant },
              ]}
            >
              <MaterialIcons name={p.icon} size={22} color={theme.primary} />
              <Text style={[styles.optTitle, { color: theme.textPrimary }]}>
                {p.title}
              </Text>
              <Text style={[styles.optSub, { color: theme.textMuted }]}>
                {p.sub}
              </Text>
            </Pressable>
          ))}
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
    maxWidth: 380,
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  optTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  optSub: {
    fontSize: 13,
  },
});
