import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  GestureDetector,
  PanGestureConfig,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { MaterialIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { EmailThread, GmailLabel, MagicCueEntity, SwipeAction } from '@/types/mail';
import { useTheme } from '@/theme/useTheme';
import { getAvatarColor, getInitials } from '@/theme/colors';
import { formatParticipantList, formatThreadDate } from '@/utils/formatters';

interface ThreadRowProps {
  thread: EmailThread;
  labels: GmailLabel[];
  selfEmail?: string;
  isSelected: boolean;
  swipeLeft: SwipeAction;
  swipeRight: SwipeAction;
  onPress: () => void;
  onLongPress: () => void;
  onToggleSelect: () => void;
  onToggleStar: () => void;
  onSwipeAction: (action: SwipeAction) => void;
}

function getCueBadgeMeta(cue: MagicCueEntity): {
  icon: keyof typeof MaterialIcons.glyphMap;
  text: string;
} {
  switch (cue.type) {
    case 'flight':
      return {
        icon: 'flight-takeoff',
        text: cue.metadata.flightNumber || cue.title,
      };
    case 'hotel':
      return {
        icon: 'hotel',
        text: cue.metadata.hotelName || cue.title,
      };
    case 'package':
      return {
        icon: 'local-shipping',
        text: cue.statusBadge || 'Package',
      };
    case 'otp':
      return {
        icon: 'vpn-key',
        text: cue.confirmationCode || 'Code',
      };
    case 'bill':
      return {
        icon: 'receipt-long',
        text: cue.amount || 'Bill',
      };
    case 'event':
      return {
        icon: 'event',
        text: cue.eventDateText || 'Event',
      };
    default:
      return {
        icon: 'auto-awesome',
        text: cue.title,
      };
  }
}

const SWIPE_TRIGGER_THRESHOLD = 84;
const MAX_SWIPE_DISTANCE = 136;

export const ThreadRow = React.memo(function ThreadRow({
  thread,
  labels,
  selfEmail,
  isSelected,
  swipeLeft,
  swipeRight,
  onPress,
  onLongPress,
  onToggleSelect,
  onToggleStar,
  onSwipeAction,
}: ThreadRowProps) {
  const theme = useTheme();
  const translateX = useSharedValue(0);
  const crossedThreshold = useSharedValue(false);

  const primarySender = thread.participants[0] ?? {
    name: 'Unknown',
    email: 'unknown@example.com',
  };
  const avatarBg = getAvatarColor(primarySender.email);
  const initials = getInitials(primarySender.name, primarySender.email);
  const participantText = formatParticipantList(thread.participants, selfEmail);

  const userLabels = thread.labelIds
    .map((id) => labels.find((l) => l.id === id && l.type === 'user'))
    .filter((l): l is GmailLabel => Boolean(l))
    .slice(0, 2);

  const topCue = thread.magicCues[0];
  const topCueMeta = topCue ? getCueBadgeMeta(topCue) : null;

  const getSwipeVisual = (action: SwipeAction) => {
    switch (action) {
      case 'archive':
        return {
          color: theme.swipeArchive,
          icon: 'archive' as const,
          label: 'Archive',
        };
      case 'delete':
        return {
          color: theme.swipeDelete,
          icon: 'delete-outline' as const,
          label: 'Trash',
        };
      case 'snooze':
        return {
          color: theme.swipeSnooze,
          icon: 'schedule' as const,
          label: 'Snooze',
        };
      case 'toggle_read':
        return {
          color: theme.swipeRead,
          icon: (thread.isUnread
            ? 'mark-email-read'
            : 'mark-email-unread') as keyof typeof MaterialIcons.glyphMap,
          label: thread.isUnread ? 'Read' : 'Unread',
        };
      case 'move':
        return {
          color: theme.primary,
          icon: 'drive-file-move' as const,
          label: 'Move',
        };
      default:
        return null;
    }
  };

  const renderActionPanel = (action: SwipeAction, align: 'left' | 'right') => {
    const visual = getSwipeVisual(action);
    if (!visual) return null;
    return (
      <View
        style={[
          styles.swipePanel,
          {
            backgroundColor: visual.color,
            justifyContent: align === 'left' ? 'flex-start' : 'flex-end',
          },
        ]}
      >
        <MaterialIcons name={visual.icon} size={22} color="#FFFFFF" />
        <Text style={styles.swipeLabel}>{visual.label}</Text>
      </View>
    );
  };

  const fireHaptic = React.useCallback(() => {
    void Haptics.selectionAsync().catch(() => undefined);
  }, []);

  const triggerSwipeAction = React.useCallback(
    (direction: 'left' | 'right') => {
      const action = direction === 'right' ? swipeRight : swipeLeft;
      if (action !== 'none') {
        void Haptics.selectionAsync().catch(() => undefined);
        onSwipeAction(action);
      }
    },
    [swipeLeft, swipeRight, onSwipeAction]
  );

  const panConfig = React.useMemo<PanGestureConfig>(
    () => ({
      enabled: swipeLeft !== 'none' || swipeRight !== 'none',
      activeOffsetX: [
        swipeLeft !== 'none' ? -28 : -10000,
        swipeRight !== 'none' ? 28 : 10000,
      ],
      // Fail horizontal swipe immediately once vertical scroll moves >= 8px
      failOffsetY: [-8, 8],
      cancelsTouchesInView: true,
      onUpdate: (event) => {
        'worklet';
        const minX = swipeLeft !== 'none' ? -MAX_SWIPE_DISTANCE : 0;
        const maxX = swipeRight !== 'none' ? MAX_SWIPE_DISTANCE : 0;
        const clamped = Math.max(
          minX,
          Math.min(maxX, event.translationX * 0.85)
        );
        translateX.value = clamped;

        const isPast = Math.abs(clamped) >= SWIPE_TRIGGER_THRESHOLD;
        if (isPast && !crossedThreshold.value) {
          crossedThreshold.value = true;
          scheduleOnRN(fireHaptic);
        } else if (!isPast && crossedThreshold.value) {
          crossedThreshold.value = false;
        }
      },
      onDeactivate: (event) => {
        'worklet';
        const curX = translateX.value;
        const isFastFlick =
          Math.abs(event.velocityX) > 700 && Math.abs(curX) >= 44;
        if (
          !event.canceled &&
          (Math.abs(curX) >= SWIPE_TRIGGER_THRESHOLD || isFastFlick)
        ) {
          if (curX > 0 && swipeRight !== 'none') {
            scheduleOnRN(triggerSwipeAction, 'right');
          } else if (curX < 0 && swipeLeft !== 'none') {
            scheduleOnRN(triggerSwipeAction, 'left');
          }
        }
        crossedThreshold.value = false;
        translateX.value = withSpring(0, {
          damping: 24,
          stiffness: 280,
          overshootClamping: true,
        });
      },
      onFinalize: () => {
        'worklet';
        crossedThreshold.value = false;
        translateX.value = withSpring(0, {
          damping: 24,
          stiffness: 280,
          overshootClamping: true,
        });
      },
    }),
    [
      swipeLeft,
      swipeRight,
      translateX,
      crossedThreshold,
      fireHaptic,
      triggerSwipeAction,
    ]
  );

  const panGesture = usePanGesture(panConfig);

  const rowAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  const leftActionAnimatedStyle = useAnimatedStyle(() => ({
    opacity: translateX.value > 0 ? 1 : 0,
  }));

  const rightActionAnimatedStyle = useAnimatedStyle(() => ({
    opacity: translateX.value < 0 ? 1 : 0,
  }));

  const rowBody = (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: isSelected
            ? theme.primaryContainer
            : pressed
              ? theme.surfaceVariant
              : theme.surface,
          borderBottomColor: theme.divider,
        },
      ]}
    >
      <Pressable
        onPress={onToggleSelect}
        hitSlop={6}
        style={[
          styles.avatar,
          {
            backgroundColor: isSelected ? theme.primary : avatarBg,
          },
        ]}
      >
        {isSelected ? (
          <MaterialIcons name="check" size={20} color="#FFFFFF" />
        ) : (
          <Text style={styles.avatarText}>{initials}</Text>
        )}
      </Pressable>

      <View style={styles.content}>
        <View style={styles.topLine}>
          <View style={styles.senderRow}>
            {thread.isImportant && (
              <MaterialIcons
                name="label-important"
                size={15}
                color={theme.importantActive}
                style={styles.importantIcon}
              />
            )}
            <Text
              numberOfLines={1}
              style={[
                styles.senderText,
                {
                  color: thread.isUnread
                    ? theme.textPrimary
                    : theme.textSecondary,
                  fontWeight: thread.isUnread ? '700' : '500',
                },
              ]}
            >
              {participantText}
            </Text>
            {thread.messageCount > 1 && (
              <Text style={[styles.msgCount, { color: theme.textMuted }]}>
                {thread.messageCount}
              </Text>
            )}
          </View>
          <Text
            style={[
              styles.dateText,
              {
                color: thread.isUnread ? theme.primary : theme.textMuted,
                fontWeight: thread.isUnread ? '700' : '500',
              },
            ]}
          >
            {formatThreadDate(thread.lastMessageDate)}
          </Text>
        </View>

        <View style={styles.subjectLine}>
          <Text
            numberOfLines={1}
            style={[
              styles.subjectText,
              {
                color: thread.isUnread
                  ? theme.textPrimary
                  : theme.textSecondary,
                fontWeight: thread.isUnread ? '700' : '400',
              },
            ]}
          >
            {thread.subject}
          </Text>
          {thread.hasAttachments && (
            <MaterialIcons
              name="attach-file"
              size={14}
              color={theme.textMuted}
            />
          )}
        </View>

        <View style={styles.bottomLine}>
          <Text
            numberOfLines={1}
            style={[styles.snippetText, { color: theme.textMuted }]}
          >
            {thread.snippet}
          </Text>
          <Pressable
            onPress={onToggleStar}
            hitSlop={10}
            style={styles.starBtn}
          >
            <MaterialIcons
              name={thread.isStarred ? 'star' : 'star-border'}
              size={20}
              color={thread.isStarred ? theme.starActive : theme.textMuted}
            />
          </Pressable>
        </View>

        {(userLabels.length > 0 || topCueMeta || thread.snoozedUntil) && (
          <View style={styles.badgeRow}>
            {topCueMeta && (
              <View
                style={[
                  styles.cuePill,
                  {
                    backgroundColor: theme.cueSurface,
                    borderColor: theme.cueBorder,
                  },
                ]}
              >
                <MaterialIcons
                  name={topCueMeta.icon}
                  size={12}
                  color={theme.cueAccent}
                />
                <Text
                  numberOfLines={1}
                  style={[styles.cuePillText, { color: theme.cueAccent }]}
                >
                  {topCueMeta.text}
                </Text>
              </View>
            )}
            {thread.snoozedUntil && (
              <View
                style={[
                  styles.labelPill,
                  { backgroundColor: theme.warningContainer },
                ]}
              >
                <Text style={[styles.labelPillText, { color: theme.warning }]}>
                  Snoozed until {formatThreadDate(thread.snoozedUntil)}
                </Text>
              </View>
            )}
            {userLabels.map((lbl) => (
              <View
                key={lbl.id}
                style={[
                  styles.labelPill,
                  {
                    backgroundColor:
                      lbl.color?.backgroundColor ?? theme.chipBackground,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.labelPillText,
                    { color: lbl.color?.textColor ?? theme.textSecondary },
                  ]}
                >
                  {lbl.name}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );

  if (swipeLeft === 'none' && swipeRight === 'none') {
    return rowBody;
  }

  return (
    <GestureDetector gesture={panGesture} touchAction="pan-y">
      <View style={styles.swipeContainer}>
        {swipeRight !== 'none' && (
          <Animated.View
            pointerEvents="none"
            style={[styles.bgActionLayer, leftActionAnimatedStyle]}
          >
            {renderActionPanel(swipeRight, 'left')}
          </Animated.View>
        )}
        {swipeLeft !== 'none' && (
          <Animated.View
            pointerEvents="none"
            style={[styles.bgActionLayer, rightActionAnimatedStyle]}
          >
            {renderActionPanel(swipeLeft, 'right')}
          </Animated.View>
        )}
        <Animated.View style={rowAnimatedStyle}>{rowBody}</Animated.View>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  content: {
    flex: 1,
    gap: 2,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  senderRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  importantIcon: {
    marginRight: 1,
  },
  senderText: {
    fontSize: 14,
    flexShrink: 1,
  },
  msgCount: {
    fontSize: 12,
    marginLeft: 4,
  },
  dateText: {
    fontSize: 12,
  },
  subjectLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subjectText: {
    flex: 1,
    fontSize: 14,
  },
  bottomLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  snippetText: {
    flex: 1,
    fontSize: 13,
  },
  starBtn: {
    padding: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  cuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: 190,
  },
  cuePillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  labelPill: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: 160,
  },
  labelPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  swipeContainer: {
    position: 'relative',
    overflow: 'hidden',
  },
  bgActionLayer: {
    ...StyleSheet.absoluteFill,
  },
  swipePanel: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 8,
  },
  swipeLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
});
