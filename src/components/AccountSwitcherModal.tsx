import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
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
  const connectGmailAccount = useMailStore((s) => s.connectGmailAccount);
  const removeAccount = useMailStore((s) => s.removeAccount);
  const threads = useMailStore((s) => s.threads);

  const [connecting, setConnecting] = React.useState(false);

  const handleAddAccount = async () => {
    setConnecting(true);
    try {
      await connectGmailAccount();
      onClose();
    } catch (err) {
      Alert.alert(
        'Gmail Sign-In',
        err instanceof Error ? err.message : 'Unable to connect Gmail account'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleRemoveAccount = (accountId: string, email: string) => {
    const message = `Remove ${email} from CleanMail? Local synced messages and tokens for this account will be deleted from this device.`;
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        typeof window.confirm === 'function' &&
        !window.confirm(message)
      ) {
        return;
      }
      void removeAccount(accountId);
      return;
    }

    Alert.alert('Remove account', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void removeAccount(accountId);
        },
      },
    ]);
  };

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

          {accounts.length > 1 && (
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
          )}

          {accounts.length === 0 ? (
            <Text style={[styles.emptyAccountsText, { color: theme.textMuted }]}>
              No Gmail accounts connected yet.
            </Text>
          ) : (
            accounts.map((acc) => {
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
                      {acc.email} · {acc.syncedThreadsCount ?? 0} synced
                    </Text>
                  </View>
                  {unread > 0 && (
                    <Text style={[styles.unreadCount, { color: theme.textSecondary }]}>
                      {unread}
                    </Text>
                  )}
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      handleRemoveAccount(acc.id, acc.email);
                    }}
                    hitSlop={8}
                    accessibilityLabel={`Remove ${acc.email}`}
                    style={styles.removeIconBtn}
                  >
                    <MaterialIcons
                      name="delete-outline"
                      size={20}
                      color={theme.danger}
                    />
                  </Pressable>
                </Pressable>
              );
            })
          )}

          <View style={[styles.divider, { backgroundColor: theme.divider }]} />

          <Pressable
            onPress={() => void handleAddAccount()}
            disabled={connecting}
            style={styles.manageBtn}
          >
            {connecting ? (
              <ActivityIndicator size="small" color={theme.primary} />
            ) : (
              <MaterialIcons
                name="person-add-alt-1"
                size={20}
                color={theme.primary}
              />
            )}
            <Text style={[styles.manageText, { color: theme.primary }]}>
              {connecting ? 'Connecting Gmail…' : 'Add Gmail account'}
            </Text>
          </Pressable>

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
              color={theme.textSecondary}
            />
            <Text style={[styles.manageText, { color: theme.textPrimary }]}>
              Accounts & AI Settings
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
  emptyAccountsText: {
    fontSize: 13,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  removeIconBtn: {
    padding: 6,
  },
});
