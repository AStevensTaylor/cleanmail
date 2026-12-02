import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/useTheme';
import { useMailStore } from '@/store/mailStore';
import { getInitials } from '@/theme/colors';
import { aiEngine } from '@/services/ai/aiEngine';
import {
  collectContactHints,
  looksLikeNaturalLanguage,
} from '@/services/ai/naturalLanguageSearch';

interface SearchHeaderProps {
  showMenuButton: boolean;
  onOpenMenu: () => void;
  onOpenAccountSwitcher: () => void;
  onOpenMagicCueHub: () => void;
  onOpenLabelPickerForSelection: () => void;
  onOpenSnoozeForSelection: () => void;
  onCreateFilterFromSearch?: () => void;
}

export function SearchHeader({
  showMenuButton,
  onOpenMenu,
  onOpenAccountSwitcher,
  onOpenMagicCueHub,
  onOpenLabelPickerForSelection,
  onOpenSnoozeForSelection,
  onCreateFilterFromSearch,
}: SearchHeaderProps) {
  const theme = useTheme();
  const searchQuery = useMailStore((s) => s.searchQuery);
  const setSearchQuery = useMailStore((s) => s.setSearchQuery);
  const searchChips = useMailStore((s) => s.searchChips);
  const setSearchChips = useMailStore((s) => s.setSearchChips);
  const searchSortOrder = useMailStore((s) => s.searchSortOrder);
  const toggleSearchSortOrder = useMailStore((s) => s.toggleSearchSortOrder);
  const addRecentSearch = useMailStore((s) => s.addRecentSearch);
  const selectedThreadIds = useMailStore((s) => s.selectedThreadIds);
  const clearSelection = useMailStore((s) => s.clearSelection);
  const archiveThreads = useMailStore((s) => s.archiveThreads);
  const trashThreads = useMailStore((s) => s.trashThreads);
  const setThreadsRead = useMailStore((s) => s.setThreadsRead);
  const threads = useMailStore((s) => s.threads);
  const labels = useMailStore((s) => s.labels);
  const settings = useMailStore((s) => s.settings);
  const accounts = useMailStore((s) => s.accounts);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const searchRemoteGmail = useMailStore((s) => s.searchRemoteGmail);

  const [isSearchFocused, setIsSearchFocused] = React.useState(false);
  const [aiParsing, setAiParsing] = React.useState(false);
  const [aiTranslation, setAiTranslation] = React.useState<{
    originalText: string;
    gmailQuery: string;
    explanation: string;
    provider: string;
  } | null>(null);

  const handleAiSearch = async (rawInput?: string) => {
    const input = (rawInput ?? searchQuery).trim();
    if (!input || aiParsing) return;
    setAiParsing(true);
    try {
      const contacts = collectContactHints(threads, input);
      const res = await aiEngine.parseNaturalLanguageSearch(
        input,
        { labels, contacts },
        {
          preferredProvider: settings.aiPreferredProvider,
          activeLlamaModelPath: settings.activeLlamaModelPath,
        }
      );
      setSearchChips({});
      setSearchQuery(res.gmailQuery);
      setAiTranslation({
        originalText: res.originalText,
        gmailQuery: res.gmailQuery,
        explanation: res.explanation,
        provider: res.provider,
      });
      addRecentSearch(res.gmailQuery);
      void searchRemoteGmail(res.gmailQuery);
    } finally {
      setAiParsing(false);
    }
  };

  const activeAccount =
    accounts.find((a) => a.id === activeAccountId) ?? accounts[0];
  const hasSearch =
    searchQuery.trim().length > 0 ||
    Boolean(
      searchChips.from ||
        searchChips.hasAttachment ||
        searchChips.isUnread ||
        searchChips.label ||
        searchChips.dateRange ||
        searchChips.hasCue
    );

  const cueCount = React.useMemo(
    () =>
      Object.values(threads)
        .filter(
          (t) => !t.labelIds.includes('TRASH') && !t.labelIds.includes('SPAM')
        )
        .reduce((sum, t) => sum + t.magicCues.length, 0),
    [threads]
  );

  // Contextual action bar when threads are multi-selected
  if (selectedThreadIds.length > 0) {
    const anyUnread = selectedThreadIds.some((id) => threads[id]?.isUnread);
    return (
      <View
        style={[
          styles.selectionBar,
          {
            backgroundColor: theme.surfaceVariant,
            borderColor: theme.border,
          },
        ]}
      >
        <View style={styles.selectionLeft}>
          <Pressable onPress={clearSelection} hitSlop={10}>
            <MaterialIcons
              name="arrow-back"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>
          <Text style={[styles.selectionCount, { color: theme.textPrimary }]}>
            {selectedThreadIds.length}
          </Text>
        </View>

        <View style={styles.selectionActions}>
          <Pressable
            onPress={() => archiveThreads(selectedThreadIds)}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name="archive"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>
          <Pressable
            onPress={() => trashThreads(selectedThreadIds)}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name="delete-outline"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>
          <Pressable
            onPress={() => setThreadsRead(selectedThreadIds, !anyUnread)}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name={anyUnread ? 'mark-email-read' : 'mark-email-unread'}
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>
          <Pressable
            onPress={onOpenSnoozeForSelection}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name="schedule"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>
          <Pressable
            onPress={onOpenLabelPickerForSelection}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <MaterialIcons
              name="label-outline"
              size={22}
              color={theme.textPrimary}
            />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.searchPill,
          {
            backgroundColor: theme.surfaceVariant,
            borderColor: isSearchFocused ? theme.primary : theme.border,
          },
        ]}
      >
        {showMenuButton && (
          <Pressable
            onPress={onOpenMenu}
            hitSlop={10}
            style={styles.menuBtn}
            accessibilityLabel="Open navigation drawer"
          >
            <MaterialIcons name="menu" size={23} color={theme.textPrimary} />
          </Pressable>
        )}

        <TextInput
          value={searchQuery}
          onChangeText={(txt) => {
            setSearchQuery(txt);
            if (!txt.trim()) {
              setAiTranslation(null);
            }
          }}
          onFocus={() => setIsSearchFocused(true)}
          onBlur={() => setIsSearchFocused(false)}
          onSubmitEditing={() => {
            if (
              looksLikeNaturalLanguage(searchQuery) &&
              searchQuery.trim() !== aiTranslation?.gmailQuery
            ) {
              void handleAiSearch(searchQuery);
            } else {
              addRecentSearch(searchQuery);
              void searchRemoteGmail(searchQuery);
            }
          }}
          placeholder="Search mail or ask in plain English..."
          placeholderTextColor={theme.textMuted}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.searchInput, { color: theme.textPrimary }]}
        />

        {searchQuery.trim().length > 0 && (
          <Pressable
            onPress={() => void handleAiSearch()}
            disabled={aiParsing}
            hitSlop={6}
            style={[
              styles.aiSearchBtn,
              {
                backgroundColor: theme.cueSurface,
                borderColor: theme.cueBorder,
              },
            ]}
            accessibilityLabel="Translate plain English search with AI"
          >
            {aiParsing ? (
              <ActivityIndicator size="small" color={theme.cueAccent} />
            ) : (
              <>
                <MaterialIcons
                  name="auto-awesome"
                  size={14}
                  color={theme.cueAccent}
                />
                <Text style={[styles.aiSearchText, { color: theme.cueAccent }]}>
                  AI
                </Text>
              </>
            )}
          </Pressable>
        )}

        {hasSearch && (
          <Pressable
            onPress={() => {
              setSearchQuery('');
              setSearchChips({});
              setAiTranslation(null);
            }}
            hitSlop={8}
            style={styles.clearBtn}
          >
            <MaterialIcons name="close" size={20} color={theme.textSecondary} />
          </Pressable>
        )}

        <Pressable
          onPress={onOpenMagicCueHub}
          hitSlop={8}
          style={[styles.cueQuickBtn, { backgroundColor: theme.cueSurface }]}
          accessibilityLabel="Open Magic Cue Hub"
        >
          <MaterialIcons name="auto-awesome" size={16} color={theme.cueAccent} />
          {cueCount > 0 && (
            <Text style={[styles.cueQuickText, { color: theme.cueAccent }]}>
              {cueCount}
            </Text>
          )}
        </Pressable>

        <Pressable
          onPress={onOpenAccountSwitcher}
          style={[
            styles.avatarBtn,
            { backgroundColor: activeAccount?.avatarColor ?? theme.primary },
          ]}
          accessibilityLabel="Switch account"
        >
          {accounts.length === 0 ? (
            <MaterialIcons name="person-outline" size={18} color="#FFFFFF" />
          ) : (
            <Text style={styles.avatarText}>
              {activeAccountId === 'ALL'
                ? 'ALL'
                : getInitials(
                    activeAccount?.displayName ?? 'A',
                    activeAccount?.email ?? 'a@b'
                  )}
            </Text>
          )}
        </Pressable>
      </View>

      {aiTranslation && searchQuery.trim().length > 0 && (
        <View
          style={[
            styles.aiTranslationBar,
            {
              backgroundColor: theme.cueSurface,
              borderColor: theme.cueBorder,
            },
          ]}
        >
          <MaterialIcons
            name="auto-awesome"
            size={14}
            color={theme.cueAccent}
          />
          <Text
            numberOfLines={2}
            style={[styles.aiTranslationText, { color: theme.textPrimary }]}
          >
            AI filter ({aiTranslation.provider.toUpperCase()}):{' '}
            {aiTranslation.explanation}
          </Text>
          <Pressable
            onPress={() => {
              const orig = aiTranslation.originalText;
              setAiTranslation(null);
              setSearchQuery(orig);
              void searchRemoteGmail(orig);
            }}
            hitSlop={6}
            style={[
              styles.literalBtn,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.literalBtnText, { color: theme.primary }]}>
              Use literal
            </Text>
          </Pressable>
        </View>
      )}

      {(isSearchFocused || hasSearch) && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <Pressable
            onPress={toggleSearchSortOrder}
            style={[
              styles.chip,
              {
                backgroundColor: theme.primaryContainer,
                borderColor: theme.primary,
              },
            ]}
          >
            <MaterialIcons
              name="schedule"
              size={14}
              color={theme.onPrimaryContainer}
            />
            <Text
              style={[
                styles.chipText,
                { color: theme.onPrimaryContainer, fontWeight: '700' },
              ]}
            >
              {searchSortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() =>
              setSearchChips({
                ...searchChips,
                isUnread: !searchChips.isUnread,
              })
            }
            style={[
              styles.chip,
              {
                backgroundColor: searchChips.isUnread
                  ? theme.chipSelectedBackground
                  : theme.chipBackground,
                borderColor: theme.border,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: searchChips.isUnread
                    ? theme.chipSelectedText
                    : theme.textSecondary,
                },
              ]}
            >
              Unread
            </Text>
          </Pressable>

          <Pressable
            onPress={() =>
              setSearchChips({
                ...searchChips,
                hasAttachment: !searchChips.hasAttachment,
              })
            }
            style={[
              styles.chip,
              {
                backgroundColor: searchChips.hasAttachment
                  ? theme.chipSelectedBackground
                  : theme.chipBackground,
                borderColor: theme.border,
              },
            ]}
          >
            <MaterialIcons
              name="attach-file"
              size={14}
              color={
                searchChips.hasAttachment
                  ? theme.chipSelectedText
                  : theme.textSecondary
              }
            />
            <Text
              style={[
                styles.chipText,
                {
                  color: searchChips.hasAttachment
                    ? theme.chipSelectedText
                    : theme.textSecondary,
                },
              ]}
            >
              Has attachment
            </Text>
          </Pressable>

          <Pressable
            onPress={() =>
              setSearchChips({
                ...searchChips,
                hasCue: !searchChips.hasCue,
              })
            }
            style={[
              styles.chip,
              {
                backgroundColor: searchChips.hasCue
                  ? theme.cueSurface
                  : theme.chipBackground,
                borderColor: searchChips.hasCue ? theme.cueAccent : theme.border,
              },
            ]}
          >
            <MaterialIcons
              name="auto-awesome"
              size={14}
              color={searchChips.hasCue ? theme.cueAccent : theme.textSecondary}
            />
            <Text
              style={[
                styles.chipText,
                {
                  color: searchChips.hasCue
                    ? theme.cueAccent
                    : theme.textSecondary,
                },
              ]}
            >
              Magic Cue
            </Text>
          </Pressable>

          <Pressable
            onPress={() =>
              setSearchChips({
                ...searchChips,
                dateRange: searchChips.dateRange === '7d' ? undefined : '7d',
              })
            }
            style={[
              styles.chip,
              {
                backgroundColor:
                  searchChips.dateRange === '7d'
                    ? theme.chipSelectedBackground
                    : theme.chipBackground,
                borderColor: theme.border,
              },
            ]}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color:
                    searchChips.dateRange === '7d'
                      ? theme.chipSelectedText
                      : theme.textSecondary,
                },
              ]}
            >
              Last 7 days
            </Text>
          </Pressable>

          {hasSearch && onCreateFilterFromSearch && (
            <Pressable
              onPress={onCreateFilterFromSearch}
              style={[
                styles.chip,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.primary,
                },
              ]}
            >
              <MaterialIcons
                name="filter-alt"
                size={14}
                color={theme.primary}
              />
              <Text style={[styles.chipText, { color: theme.primary }]}>
                Create filter
              </Text>
            </Pressable>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 8,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 10,
    gap: 8,
  },
  menuBtn: {
    padding: 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 6,
  },
  clearBtn: {
    padding: 4,
  },
  aiSearchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  aiSearchText: {
    fontSize: 11,
    fontWeight: '800',
  },
  aiTranslationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
  },
  aiTranslationText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  literalBtn: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
  },
  literalBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cueQuickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    gap: 4,
  },
  cueQuickText: {
    fontSize: 12,
    fontWeight: '700',
  },
  avatarBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
    paddingHorizontal: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  selectionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  selectionCount: {
    fontSize: 17,
    fontWeight: '700',
  },
  selectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    padding: 6,
  },
});
