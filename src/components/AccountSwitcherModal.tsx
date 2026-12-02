import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';
import { useMailStore } from '@/store/mailStore';
import { getInitials } from '@/theme/colors';

interface AccountSwitcherModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

export function AccountSwitcherModal({
  visible,
  onClose,
  onOpenSettings,
}: AccountSwitcherModalProps) {
  const theme = useTheme();
  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const switchAccount = useMailStore((s) => s.switchAccount);
  const threads = useMailStore((s) => s.threads);

  const unreadByAccount = React.useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of Object.values(threads)) {
      if (
        t.isUnread &&
        t.labelIds.includes('INBOX') &&
        !t.labelIds.includes('TRASH') &&
        !t.labelIds.includes('SPAM')
      ) {
        map[t.accountId] = (map[t.accountId] ?? 0) + 1;
      }
    }
    return map;
  }, [threads]);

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
              Accounts
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <MaterialIcons name="close" size={20} color={theme.textSecondary} />
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              switchAccount('ALL');
              onClose();
            }}
            style={[
              styles.accRow,
              activeAccountId === 'ALL' && {
                backgroundColor: theme.drawerActivePill,
              },
            ]}
          >
            <View style={[styles.avatar, { backgroundColor: theme.primary }]}>
              <MaterialIcons name="all-inbox" size={18} color="#FFFFFF" />
            </View>
            <View style={styles.accInfo}>
              <Text style={[styles.accName, { color: theme.textPrimary }]}>
                All accounts
              </Text>
              <Text style={[styles.accEmail, { color: theme.textMuted }]}>
                Unified inbox
              </Text>
            </View>
            {activeAccountId === 'ALL' && (
              <MaterialIcons name="check" size={20} color={theme.primary} />
            )}
          </Pressable>

          {accounts.map((acc) => {
            const selected = activeAccountId === acc.id;
            const unread = unreadByAccount[acc.id] ?? 0;
            return (
              <Pressable
                key={acc.id}
                onPress={() => {
                  switchAccount(acc.id);
                  onClose();
                }}
                style={[
                  styles.accRow,
                  selected && { backgroundColor: theme.drawerActivePill },
                ]}
              >
                <View
                  style={[styles.avatar, { backgroundColor: acc.avatarColor }]}
                >
                  <Text style={styles.avatarText}>
                    {getInitials(acc.displayName, acc.email)}
                  </Text>
                </View>
                <View style={styles.accInfo}>
                  <Text style={[styles.accName, { color: theme.textPrimary }]}>
                    {acc.displayName}
                  </Text>
                  <Text style={[styles.accEmail, { color: theme.textMuted }]}>
                    {acc.email} · {acc.mode === 'oauth' ? 'Gmail Sync' : 'Demo'}
                  </Text>
                </View>
                {unread > 0 && (
                  <Text style={[styles.unreadCount, { color: theme.textSecondary }]}>
                    {unread}
                  </Text>
                )}
              </Pressable>
            );
          })}

          <View style={[styles.divider, { backgroundColor: theme.divider }]} />

          <Pressable
            onPress={() => {
              onClose();
              onOpenSettings();
            }}
            style={styles.manageBtn}
          >
            <MaterialIcons
              name="manage-accounts"
              size={20}
              color={theme.primary}
            />
            <Text style={[styles.manageText, { color: theme.primary }]}>
              Connect Gmail account & AI Settings
            </Text>
          </Pressable>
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
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  accRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 14,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  accInfo: {
    flex: 1,
  },
  accName: {
    fontSize: 14,
    fontWeight: '700',
  },
  accEmail: {
    fontSize: 12,
  },
  unreadCount: {
    fontSize: 13,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    marginVertical: 6,
  },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  manageText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
