import React from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import { NavigationDrawer } from '@/components/NavigationDrawer';
import { SearchHeader } from '@/components/SearchHeader';
import { ThreadRow } from '@/components/ThreadRow';
import { CleanMailLogo } from '@/components/CleanMailLogo';
import { SnoozeModal } from '@/components/SnoozeModal';
import { LabelPickerModal } from '@/components/LabelPickerModal';
import { AccountSwitcherModal } from '@/components/AccountSwitcherModal';
import { FilterEditorModal } from '@/components/FilterEditorModal';
import {
  getThreadsForMailbox,
  getViewTitle,
} from '@/services/labels/labelUtils';
import {
  buildQueryFromChips,
  searchThreadsChronologically,
} from '@/services/search/gmailQueryParser';
import { gmailQueryToFilterCriteria } from '@/services/ai/naturalLanguageSearch';
import { EmailThread, SwipeAction } from '@/types/mail';

export default function MailboxScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const isPermanentSidebar = width >= 900;

  const hydrated = useMailStore((s) => s.hydrated);
  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const activeView = useMailStore((s) => s.activeView);
  const setActiveView = useMailStore((s) => s.setActiveView);
  const labels = useMailStore((s) => s.labels);
  const threadsMap = useMailStore((s) => s.threads);
  const messages = useMailStore((s) => s.messages);
  const settings = useMailStore((s) => s.settings);
  const searchQuery = useMailStore((s) => s.searchQuery);
  const searchChips = useMailStore((s) => s.searchChips);
  const searchSortOrder = useMailStore((s) => s.searchSortOrder);
  const selectedThreadIds = useMailStore((s) => s.selectedThreadIds);
  const toggleSelectThread = useMailStore((s) => s.toggleSelectThread);
  const toggleStar = useMailStore((s) => s.toggleStar);
  const archiveThreads = useMailStore((s) => s.archiveThreads);
  const trashThreads = useMailStore((s) => s.trashThreads);
  const setThreadsRead = useMailStore((s) => s.setThreadsRead);
  const snoozeThreads = useMailStore((s) => s.snoozeThreads);
  const emptyMailbox = useMailStore((s) => s.emptyMailbox);
  const isSyncing = useMailStore((s) => s.isSyncing);
  const syncError = useMailStore((s) => s.syncError);
  const syncProgress = useMailStore((s) => s.syncProgress);
  const viewPageTokens = useMailStore((s) => s.viewPageTokens);
  const syncActiveAccount = useMailStore((s) => s.syncActiveAccount);
  const connectGmailAccount = useMailStore((s) => s.connectGmailAccount);
  const loadMoreForActiveView = useMailStore((s) => s.loadMoreForActiveView);
  const searchRemoteGmail = useMailStore((s) => s.searchRemoteGmail);

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [accountModalOpen, setAccountModalOpen] = React.useState(false);
  const [connectingGmail, setConnectingGmail] = React.useState(false);
  const [snoozeTargetIds, setSnoozeTargetIds] = React.useState<string[] | null>(
    null
  );
  const [labelTargetIds, setLabelTargetIds] = React.useState<string[] | null>(
    null
  );
  const [filterModalOpen, setFilterModalOpen] = React.useState(false);

  const handleConnectGmail = async () => {
    setConnectingGmail(true);
    try {
      await connectGmailAccount();
    } catch (err) {
      Alert.alert(
        'Gmail Sign-In',
        err instanceof Error ? err.message : 'Unable to connect Gmail account'
      );
    } finally {
      setConnectingGmail(false);
    }
  };

  const targetAccountsForView = React.useMemo(
    () =>
      activeView === 'ALL_INBOXES' || activeAccountId === 'ALL'
        ? accounts
        : accounts.filter((a) => a.id === activeAccountId),
    [accounts, activeAccountId, activeView]
  );

  const hasMoreForView = React.useMemo(
    () =>
      targetAccountsForView.some(
        (acc) =>
          Boolean(viewPageTokens[`${acc.id}:${activeView}`]) ||
          !acc.fullSyncComplete
      ),
    [targetAccountsForView, viewPageTokens, activeView]
  );

  const allThreads = React.useMemo(
    () => Object.values(threadsMap),
    [threadsMap]
  );

  const combinedSearch = React.useMemo(
    () => buildQueryFromChips(searchQuery, searchChips),
    [searchQuery, searchChips]
  );

  const isSearching = combinedSearch.length > 0;

  const displayedThreads = React.useMemo(() => {
    if (isSearching) {
      return searchThreadsChronologically(
        allThreads,
        messages,
        combinedSearch,
        labels,
        {
          sortOrder: searchSortOrder,
          accountId: activeAccountId,
        }
      );
    }
    return getThreadsForMailbox(
      allThreads,
      activeView,
      activeAccountId,
      settings,
      labels
    );
  }, [
    isSearching,
    allThreads,
    messages,
    combinedSearch,
    labels,
    searchSortOrder,
    activeAccountId,
    activeView,
    settings,
  ]);

  const viewTitle = isSearching
    ? `Search results (${displayedThreads.length})`
    : getViewTitle(activeView, labels);

  const handleThreadPress = (thread: EmailThread) => {
    if (selectedThreadIds.length > 0) {
      toggleSelectThread(thread.id);
      return;
    }
    router.push(`/thread/${thread.id}`);
  };

  const handleSwipe = (thread: EmailThread, action: SwipeAction) => {
    switch (action) {
      case 'archive':
        archiveThreads([thread.id]);
        break;
      case 'delete':
        trashThreads([thread.id]);
        break;
      case 'toggle_read':
        setThreadsRead([thread.id], !thread.isUnread);
        break;
      case 'snooze':
        setSnoozeTargetIds([thread.id]);
        break;
      case 'move':
        setLabelTargetIds([thread.id]);
        break;
      default:
        break;
    }
  };

  const activeAccount =
    accounts.find((a) => a.id === activeAccountId) ?? accounts[0];

  if (!hydrated) {
    return (
      <SafeAreaView
        style={[styles.loadingWrap, { backgroundColor: theme.background }]}
      >
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
          Loading CleanMail...
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.root, { backgroundColor: theme.background }]}
    >
      <View style={styles.layout}>
        <NavigationDrawer
          visible={drawerOpen}
          isPermanentSidebar={isPermanentSidebar}
          onClose={() => setDrawerOpen(false)}
          onSelectView={setActiveView}
          onNavigateRoute={(route) => router.push(route)}
        />

        <View style={styles.mainPane}>
          <SearchHeader
            showMenuButton={!isPermanentSidebar}
            onOpenMenu={() => setDrawerOpen(true)}
            onOpenAccountSwitcher={() => setAccountModalOpen(true)}
            onOpenMagicCueHub={() => router.push('/magic-cue')}
            onOpenLabelPickerForSelection={() =>
              setLabelTargetIds([...selectedThreadIds])
            }
            onOpenSnoozeForSelection={() =>
              setSnoozeTargetIds([...selectedThreadIds])
            }
            onCreateFilterFromSearch={() => setFilterModalOpen(true)}
          />

          <View style={styles.subHeader}>
            <Text style={[styles.viewTitle, { color: theme.textSecondary }]}>
              {viewTitle.toUpperCase()}
            </Text>

            <View style={styles.subHeaderRight}>
              {(activeView === 'SPAM' || activeView === 'TRASH') &&
                !isSearching &&
                displayedThreads.length > 0 && (
                  <Pressable
                    onPress={() =>
                      emptyMailbox(activeView as 'SPAM' | 'TRASH')
                    }
                    style={[
                      styles.emptyBtn,
                      { backgroundColor: theme.dangerContainer },
                    ]}
                  >
                    <Text
                      style={[styles.emptyBtnText, { color: theme.danger }]}
                    >
                      Empty {activeView === 'SPAM' ? 'Spam' : 'Trash'} now
                    </Text>
                  </Pressable>
                )}
            </View>
          </View>

          {syncProgress && (
            <View
              style={[
                styles.statusStrip,
                {
                  backgroundColor: theme.surfaceVariant,
                  borderBottomColor: theme.divider,
                },
              ]}
            >
              <ActivityIndicator size="small" color={theme.primary} />
              <Text
                numberOfLines={1}
                style={[styles.statusStripText, { color: theme.textSecondary }]}
              >
                {syncProgress.phase}
                {syncProgress.total
                  ? ` (${syncProgress.synced} / ~${syncProgress.total})`
                  : syncProgress.synced > 0
                    ? ` (${syncProgress.synced} synced)`
                    : ''}
              </Text>
            </View>
          )}

          {syncError && (
            <View
              style={[
                styles.statusStrip,
                {
                  backgroundColor: theme.dangerContainer,
                  borderBottomColor: theme.divider,
                },
              ]}
            >
              <MaterialIcons name="error-outline" size={16} color={theme.danger} />
              <Text
                numberOfLines={2}
                style={[styles.statusStripText, { color: theme.danger }]}
              >
                {syncError}
              </Text>
              <Pressable
                onPress={() => void syncActiveAccount()}
                style={[styles.retryBtn, { backgroundColor: theme.surface }]}
              >
                <Text style={[styles.retryText, { color: theme.primary }]}>
                  Retry
                </Text>
              </Pressable>
            </View>
          )}

          <FlatList
            data={displayedThreads}
            keyExtractor={(item) => item.id}
            initialNumToRender={16}
            maxToRenderPerBatch={10}
            windowSize={9}
            keyboardDismissMode="on-drag"
            onEndReached={() => {
              if (!isSearching && accounts.length > 0) {
                void loadMoreForActiveView();
              }
            }}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={isSyncing}
                onRefresh={() => void syncActiveAccount()}
                tintColor={theme.primary}
              />
            }
            renderItem={({ item }) => {
              const accEmail =
                accounts.find((a) => a.id === item.accountId)?.email ??
                activeAccount?.email;
              return (
                <ThreadRow
                  thread={item}
                  labels={labels}
                  selfEmail={accEmail}
                  isSelected={selectedThreadIds.includes(item.id)}
                  swipeLeft={settings.swipeLeft}
                  swipeRight={settings.swipeRight}
                  onPress={() => handleThreadPress(item)}
                  onLongPress={() => toggleSelectThread(item.id)}
                  onToggleSelect={() => toggleSelectThread(item.id)}
                  onToggleStar={() => toggleStar(item.id)}
                  onSwipeAction={(action) => handleSwipe(item, action)}
                />
              );
            }}
            contentContainerStyle={
              displayedThreads.length === 0 ? styles.emptyContainer : styles.listPad
            }
            ListFooterComponent={
              accounts.length > 0 && isSearching ? (
                <View style={styles.footerWrap}>
                  <Pressable
                    onPress={() => void searchRemoteGmail(combinedSearch)}
                    disabled={isSyncing}
                    style={[
                      styles.footerBtn,
                      {
                        backgroundColor: theme.surfaceVariant,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    {isSyncing ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <MaterialIcons
                        name="cloud-download"
                        size={16}
                        color={theme.primary}
                      />
                    )}
                    <Text
                      style={[styles.footerBtnText, { color: theme.primary }]}
                    >
                      Search all mail on Gmail
                    </Text>
                  </Pressable>
                </View>
              ) : accounts.length > 0 &&
                !isSearching &&
                hasMoreForView &&
                displayedThreads.length > 0 ? (
                <View style={styles.footerWrap}>
                  <Pressable
                    onPress={() => void loadMoreForActiveView()}
                    disabled={isSyncing}
                    style={[
                      styles.footerBtn,
                      {
                        backgroundColor: theme.surfaceVariant,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    {isSyncing || syncProgress ? (
                      <ActivityIndicator size="small" color={theme.primary} />
                    ) : (
                      <MaterialIcons
                        name="history"
                        size={16}
                        color={theme.primary}
                      />
                    )}
                    <Text
                      style={[styles.footerBtnText, { color: theme.primary }]}
                    >
                      Load older mail from Gmail
                    </Text>
                  </Pressable>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              accounts.length === 0 ? (
                <View style={styles.emptyState}>
                  <CleanMailLogo size={72} />
                  <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
                    Connect your Gmail account
                  </Text>
                  <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                    Sign in with Google to sync your Primary inbox, labels, and
                    filters locally on your device.
                  </Text>
                  <Pressable
                    onPress={() => void handleConnectGmail()}
                    disabled={connectingGmail}
                    style={[
                      styles.connectBtn,
                      { backgroundColor: theme.primary },
                    ]}
                  >
                    {connectingGmail ? (
                      <ActivityIndicator size="small" color={theme.onPrimary} />
                    ) : (
                      <Text
                        style={[styles.connectBtnText, { color: theme.onPrimary }]}
                      >
                        Sign in with Google
                      </Text>
                    )}
                  </Pressable>
                </View>
              ) : (
                <View style={styles.emptyState}>
                  <MaterialIcons
                    name={isSearching ? 'search-off' : 'mark-email-read'}
                    size={44}
                    color={theme.textMuted}
                  />
                  <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
                    {isSearching
                      ? 'No conversations match your query'
                      : `Nothing in ${viewTitle}`}
                  </Text>
                  <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                    {isSearching
                      ? 'Try operators like from:, label:, has:attachment, or search all mail on Gmail.'
                      : 'Pull down to refresh or all caught up.'}
                  </Text>
                  {isSearching && (
                    <Pressable
                      onPress={() => void searchRemoteGmail(combinedSearch)}
                      disabled={isSyncing}
                      style={[
                        styles.footerBtn,
                        {
                          backgroundColor: theme.surfaceVariant,
                          borderColor: theme.border,
                          marginTop: 8,
                        },
                      ]}
                    >
                      <Text
                        style={[styles.footerBtnText, { color: theme.primary }]}
                      >
                        Search all mail on Gmail
                      </Text>
                    </Pressable>
                  )}
                </View>
              )
            }
          />

          {accounts.length > 0 && (
            <Pressable
              onPress={() => router.push('/compose')}
              style={({ pressed }) => [
                styles.fab,
                {
                  backgroundColor: theme.fabBackground,
                  opacity: pressed ? 0.9 : 1,
                },
              ]}
            >
              <MaterialIcons
                name="edit"
                size={22}
                color={theme.fabForeground}
              />
              <Text style={[styles.fabText, { color: theme.fabForeground }]}>
                Compose
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      <SnoozeModal
        visible={Boolean(snoozeTargetIds)}
        onClose={() => setSnoozeTargetIds(null)}
        onSelectTime={(ts) => {
          if (snoozeTargetIds) {
            snoozeThreads(snoozeTargetIds, ts);
          }
        }}
      />

      <LabelPickerModal
        visible={Boolean(labelTargetIds)}
        threadIds={labelTargetIds ?? []}
        onClose={() => setLabelTargetIds(null)}
      />

      <AccountSwitcherModal
        visible={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        onOpenSettings={() => router.push('/settings')}
      />

      <FilterEditorModal
        visible={filterModalOpen}
        initialCriteria={
          combinedSearch ? gmailQueryToFilterCriteria(combinedSearch) : undefined
        }
        onClose={() => setFilterModalOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 15,
    fontWeight: '600',
  },
  layout: {
    flex: 1,
    flexDirection: 'row',
  },
  mainPane: {
    flex: 1,
    position: 'relative',
  },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  viewTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    flexShrink: 1,
  },
  subHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emptyBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  emptyBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  listPad: {
    paddingBottom: 92,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    padding: 32,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    maxWidth: 320,
    lineHeight: 19,
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 18,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  fabText: {
    fontSize: 14,
    fontWeight: '700',
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  statusStripText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
  },
  connectBtn: {
    marginTop: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 22,
  },
  connectBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  footerWrap: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  footerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
  },
  footerBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
