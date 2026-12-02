import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';

export function InAppNotificationBanner() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const activeBanner = useMailStore((s) => s.activeBanner);
  const dismissBanner = useMailStore((s) => s.dismissBanner);

  React.useEffect(() => {
    if (!activeBanner) return;
    const t = setTimeout(() => {
      dismissBanner();
    }, 6500);
    return () => clearTimeout(t);
  }, [activeBanner?.id]);

  if (!activeBanner) return null;

  const isUrgent = activeBanner.priority === 'urgent';

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { top: Math.max(insets.top, 8) + 6 }]}
    >
      <Pressable
        onPress={() => {
          const tid = activeBanner.threadId;
          dismissBanner();
          router.push(`/thread/${tid}`);
        }}
        style={[
          styles.banner,
          {
            backgroundColor: theme.surfaceElevated,
            borderColor: isUrgent ? theme.warning : theme.primary,
          },
        ]}
      >
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: isUrgent
                ? theme.warningContainer
                : theme.primaryContainer,
            },
          ]}
        >
          <MaterialIcons
            name={isUrgent ? 'priority-high' : 'notifications-active'}
            size={20}
            color={isUrgent ? theme.warning : theme.primary}
          />
        </View>
        <View style={styles.textWrap}>
          <View style={styles.topRow}>
            <Text
              numberOfLines={1}
              style={[styles.sender, { color: theme.textPrimary }]}
            >
              {activeBanner.senderName}
            </Text>
            <View
              style={[
                styles.scorePill,
                {
                  backgroundColor: isUrgent
                    ? theme.warningContainer
                    : theme.primaryContainer,
                },
              ]}
            >
              <Text
                style={[
                  styles.scoreText,
                  { color: isUrgent ? theme.warning : theme.onPrimaryContainer },
                ]}
              >
                {isUrgent ? 'URGENT' : 'SMART'} · {activeBanner.score}
              </Text>
            </View>
          </View>
          <Text
            numberOfLines={1}
            style={[styles.subject, { color: theme.textPrimary }]}
          >
            {activeBanner.subject}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.reason, { color: theme.textSecondary }]}
          >
            {activeBanner.aiPreview || activeBanner.reason}
          </Text>
        </View>
        <Pressable onPress={dismissBanner} hitSlop={8}>
          <MaterialIcons name="close" size={18} color={theme.textMuted} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 12,
    right: 12,
    alignItems: 'center',
    zIndex: 100,
  },
  banner: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 8,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sender: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  scorePill: {
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  scoreText: {
    fontSize: 10,
    fontWeight: '800',
  },
  subject: {
    fontSize: 13,
    fontWeight: '600',
  },
  reason: {
    fontSize: 11,
  },
});
