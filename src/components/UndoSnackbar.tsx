import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';

export function UndoSnackbar() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const undoAction = useMailStore((s) => s.undoAction);
  const performUndo = useMailStore((s) => s.performUndo);
  const dismissUndo = useMailStore((s) => s.dismissUndo);

  React.useEffect(() => {
    if (!undoAction) return;
    const delay = Math.max(1000, undoAction.expiresAt - Date.now());
    const timer = setTimeout(() => {
      dismissUndo();
    }, delay);
    return () => clearTimeout(timer);
  }, [undoAction?.id]);

  if (!undoAction) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.container,
        { bottom: Math.max(insets.bottom, 16) + 64 },
      ]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.isDark ? '#E3E3E3' : '#202124',
          },
        ]}
      >
        <Text
          style={[
            styles.label,
            { color: theme.isDark ? '#1F1F1F' : '#FFFFFF' },
          ]}
        >
          {undoAction.label}
        </Text>
        <View style={styles.actions}>
          <Pressable onPress={performUndo} hitSlop={8}>
            <Text
              style={[
                styles.undoText,
                { color: theme.isDark ? '#0B57D0' : '#8AB4F8' },
              ]}
            >
              UNDO
            </Text>
          </Pressable>
          <Pressable onPress={dismissUndo} hitSlop={8}>
            <Text
              style={[
                styles.dismissText,
                { color: theme.isDark ? '#5F6368' : '#9AA0A6' },
              ]}
            >
              ✕
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 90,
  },
  bar: {
    width: '100%',
    maxWidth: 460,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  undoText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  dismissText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
