import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AIProviderKind, ThreadSummary } from '@/types/mail';
import { useTheme } from '@/theme/useTheme';

interface ThreadSummaryCardProps {
  summary?: ThreadSummary;
  isLoading: boolean;
  onRegenerate: () => void;
}

const PROVIDER_LABELS: Record<AIProviderKind, string> = {
  apple: 'Apple Intelligence',
  android: 'Gemini Nano',
  llama: 'Local Llama GGUF',
  heuristic: 'On-Device AI',
};

export function ThreadSummaryCard({
  summary,
  isLoading,
  onRegenerate,
}: ThreadSummaryCardProps) {
  const theme = useTheme();
  const [collapsed, setCollapsed] = React.useState(false);

  if (!summary && !isLoading) {
    return (
      <Pressable
        onPress={onRegenerate}
        style={[
          styles.emptyCard,
          { backgroundColor: theme.surfaceVariant, borderColor: theme.border },
        ]}
      >
        <MaterialIcons name="summarize" size={18} color={theme.primary} />
        <Text style={[styles.emptyText, { color: theme.primary }]}>
          Summarize this thread on device
        </Text>
      </Pressable>
    );
  }

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.surfaceVariant,
          borderColor: theme.border,
        },
      ]}
    >
      <Pressable
        onPress={() => setCollapsed((c) => !c)}
        style={styles.headerRow}
      >
        <View style={styles.headerLeft}>
          <MaterialIcons name="summarize" size={18} color={theme.primary} />
          <Text style={[styles.title, { color: theme.textPrimary }]}>
            On-Device Summary
          </Text>
          {summary && (
            <View
              style={[
                styles.providerPill,
                { backgroundColor: theme.primaryContainer },
              ]}
            >
              <Text
                style={[styles.providerText, { color: theme.onPrimaryContainer }]}
              >
                {PROVIDER_LABELS[summary.provider]}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.headerRight}>
          <Pressable
            onPress={onRegenerate}
            hitSlop={8}
            style={styles.refreshBtn}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <MaterialIcons name="refresh" size={18} color={theme.textSecondary} />
            )}
          </Pressable>
          <MaterialIcons
            name={collapsed ? 'expand-more' : 'expand-less'}
            size={20}
            color={theme.textSecondary}
          />
        </View>
      </Pressable>

      {!collapsed && summary && (
        <View style={styles.body}>
          <Text style={[styles.tldrText, { color: theme.textPrimary }]}>
            {summary.tldr}
          </Text>

          {summary.bullets.length > 0 && (
            <View style={styles.listGroup}>
              {summary.bullets.map((b, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <Text style={[styles.bulletDot, { color: theme.primary }]}>
                    •
                  </Text>
                  <Text style={[styles.bulletText, { color: theme.textSecondary }]}>
                    {b}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {summary.actionItems.length > 0 && (
            <View
              style={[
                styles.actionsBox,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.actionsHeading, { color: theme.warning }]}>
                ACTION ITEMS
              </Text>
              {summary.actionItems.map((act, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <MaterialIcons
                    name="check-circle-outline"
                    size={15}
                    color={theme.warning}
                    style={{ marginTop: 2 }}
                  />
                  <Text style={[styles.bulletText, { color: theme.textPrimary }]}>
                    {act}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  providerPill: {
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  providerText: {
    fontSize: 11,
    fontWeight: '700',
  },
  refreshBtn: {
    padding: 2,
  },
  body: {
    marginTop: 10,
    gap: 8,
  },
  tldrText: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  listGroup: {
    gap: 4,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  bulletDot: {
    fontSize: 15,
    lineHeight: 19,
  },
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  actionsBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 5,
  },
  actionsHeading: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
});
