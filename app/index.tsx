import React from 'react';
import {
  ActivityIndicator,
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
  const syncActiveAccount = useMailStore((s) => s.syncActiveAccount);

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [accountModalOpen, setAccountModalOpen] = React.useState(false);
  const [snoozeTargetIds, setSnoozeTargetIds] = React.useState<string[] | null>(
    null
  );
  const [labelTargetIds, setLabelTargetIds] = React.useState<string[] | null>(
    null
  );
  const [filterModalOpen, setFilterModalOpen] = React.useState(false);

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

          <FlatList
            data={displayedThreads}
            keyExtractor={(item) => item.id}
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
            ListEmptyComponent={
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
                    ? 'Try operators like from:, label:, has:attachment, or is:unread.'
                    : 'All caught up.'}
                </Text>
              </View>
            }
          />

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
          combinedSearch ? { query: combinedSearch } : undefined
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
});
