import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import {
  EmailMessage,
  MagicCueEntity,
  MagicCueSuggestion,
  MagicCueType,
} from '@/types/mail';
import { useTheme } from '@/theme/useTheme';
import { resolveMagicCueAction } from '@/services/ai/localHeuristicEngine';

interface MagicCueCardProps {
  extractedCues: MagicCueEntity[];
  crossEmailSuggestions: MagicCueSuggestion[];
  messagesById?: Record<string, EmailMessage>;
  onInsertReplyText?: (text: string) => void;
  onOpenSourceThread?: (threadId: string) => void;
  onDismissCue?: (cueId: string) => void;
}

function getCueIcon(type: MagicCueType): keyof typeof MaterialIcons.glyphMap {
  switch (type) {
    case 'flight':
      return 'flight-takeoff';
    case 'hotel':
      return 'hotel';
    case 'package':
      return 'local-shipping';
    case 'otp':
      return 'vpn-key';
    case 'bill':
      return 'receipt-long';
    case 'event':
      return 'event';
    case 'reservation':
      return 'restaurant';
    case 'deadline':
      return 'flag';
  }
}

export function MagicCueCard({
  extractedCues,
  crossEmailSuggestions,
  messagesById,
  onInsertReplyText,
  onOpenSourceThread,
  onDismissCue,
}: MagicCueCardProps) {
  const theme = useTheme();
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  if (extractedCues.length === 0 && crossEmailSuggestions.length === 0) {
    return null;
  }

  const handleCopy = async (id: string, value: string) => {
    await Clipboard.setStringAsync(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.cueSurface,
          borderColor: theme.cueBorder,
        },
      ]}
    >
      <View style={styles.header}>
        <MaterialIcons name="auto-awesome" size={17} color={theme.cueAccent} />
        <Text style={[styles.headerText, { color: theme.cueAccent }]}>
          Magic Cue · On-Device Context
        </Text>
      </View>

      {extractedCues.map((cue) => {
        const cueAction = resolveMagicCueAction(
          cue,
          messagesById?.[cue.sourceMessageId]
        );
        return (
        <View
          key={cue.id}
          style={[
            styles.itemCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={styles.itemRow}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: theme.cueSurface },
              ]}
            >
              <MaterialIcons
                name={getCueIcon(cue.type)}
                size={18}
                color={theme.cueAccent}
              />
            </View>
            <View style={styles.itemBody}>
              <View style={styles.titleRow}>
                <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>
                  {cue.title}
                </Text>
                {cue.statusBadge && (
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: cue.isUrgent
                          ? theme.warningContainer
                          : theme.primaryContainer,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        {
                          color: cue.isUrgent
                            ? theme.warning
                            : theme.onPrimaryContainer,
                        },
                      ]}
                    >
                      {cue.statusBadge}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.itemSub, { color: theme.textSecondary }]}>
                {cue.subtitle}
              </Text>
            </View>
            {onDismissCue && (
              <Pressable
                onPress={() => onDismissCue(cue.id)}
                hitSlop={8}
                accessibilityLabel="Dismiss Magic Cue"
                style={styles.dismissBtn}
              >
                <MaterialIcons name="close" size={16} color={theme.textMuted} />
              </Pressable>
            )}
          </View>

          {(cueAction || cue.copyValue) && (
            <View style={styles.actionRow}>
              {cueAction && (
                <Pressable
                  onPress={() => void Linking.openURL(cueAction.url).catch(() => undefined)}
                  style={[styles.actionBtn, { backgroundColor: theme.primary }]}
                >
                  <MaterialIcons
                    name={
                      cue.type === 'package'
                        ? 'local-shipping'
                        : cue.type === 'event'
                          ? 'videocam'
                          : 'open-in-new'
                    }
                    size={14}
                    color={theme.onPrimary}
                  />
                  <Text style={[styles.actionBtnText, { color: theme.onPrimary }]}>
                    {cueAction.label}
                  </Text>
                </Pressable>
              )}
              {cue.copyValue && (
                <Pressable
                  onPress={() => handleCopy(cue.id, cue.copyValue!)}
                  style={[
                    styles.actionBtn,
                    { backgroundColor: theme.primaryContainer },
                  ]}
                >
                  <MaterialIcons
                    name={copiedId === cue.id ? 'check' : 'content-copy'}
                    size={14}
                    color={theme.onPrimaryContainer}
                  />
                  <Text
                    style={[
                      styles.actionBtnText,
                      { color: theme.onPrimaryContainer },
                    ]}
                  >
                    {copiedId === cue.id
                      ? 'Copied!'
                      : cue.type === 'otp'
                        ? `Copy code ${cue.copyValue}`
                        : `Copy ${cue.copyValue}`}
                  </Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        );
      })}

      {crossEmailSuggestions.map((sug) => (
        <View
          key={sug.id}
          style={[
            styles.itemCard,
            { backgroundColor: theme.surface, borderColor: theme.cueBorder },
          ]}
        >
          <View style={styles.itemRow}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: theme.cueSurface },
              ]}
            >
              <MaterialIcons
                name={getCueIcon(sug.entity.type)}
                size={18}
                color={theme.cueAccent}
              />
            </View>
            <View style={styles.itemBody}>
              <Text style={[styles.reasonText, { color: theme.cueAccent }]}>
                {sug.reason}
              </Text>
              <Text style={[styles.itemTitle, { color: theme.textPrimary }]}>
                {sug.entity.title}
              </Text>
              <Text style={[styles.itemSub, { color: theme.textSecondary }]}>
                {sug.entity.subtitle}
              </Text>
            </View>
            {onDismissCue && (
              <Pressable
                onPress={() => onDismissCue(sug.entity.id)}
                hitSlop={8}
                accessibilityLabel="Dismiss Magic Cue suggestion"
                style={styles.dismissBtn}
              >
                <MaterialIcons name="close" size={16} color={theme.textMuted} />
              </Pressable>
            )}
          </View>

          <View style={styles.actionRow}>
            {onInsertReplyText && (
              <Pressable
                onPress={() => onInsertReplyText(sug.insertText)}
                style={[styles.actionBtn, { backgroundColor: theme.primary }]}
              >
                <MaterialIcons name="reply" size={14} color={theme.onPrimary} />
                <Text style={[styles.actionBtnText, { color: theme.onPrimary }]}>
                  Insert into reply
                </Text>
              </Pressable>
            )}
            {onOpenSourceThread && (
              <Pressable
                onPress={() => onOpenSourceThread(sug.entity.sourceThreadId)}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: theme.surfaceVariant,
                    borderColor: theme.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <MaterialIcons
                  name="open-in-new"
                  size={14}
                  color={theme.textSecondary}
                />
                <Text
                  style={[
                    styles.actionBtnText,
                    { color: theme.textSecondary },
                  ]}
                >
                  Open source email
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
    gap: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  itemCard: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  itemSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  reasonText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusPill: {
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dismissBtn: {
    padding: 2,
    borderRadius: 8,
  },
});
