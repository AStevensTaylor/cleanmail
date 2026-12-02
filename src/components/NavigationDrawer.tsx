import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMailStore } from '@/store/mailStore';
import { useTheme } from '@/theme/useTheme';
import {
  buildLabelTree,
  computeUnreadCounts,
  SYSTEM_LABEL_REGISTRY,
} from '@/services/labels/labelUtils';
import { LabelTreeNode, MailboxViewId } from '@/types/mail';

interface NavigationDrawerProps {
  visible: boolean;
  isPermanentSidebar: boolean;
  onClose: () => void;
  onSelectView: (viewId: MailboxViewId) => void;
  onNavigateRoute: (
    route: '/magic-cue' | '/notifications' | '/filters' | '/labels' | '/settings'
  ) => void;
}

export function NavigationDrawer({
  visible,
  isPermanentSidebar,
  onClose,
  onSelectView,
  onNavigateRoute,
}: NavigationDrawerProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const activeView = useMailStore((s) => s.activeView);
  const activeAccountId = useMailStore((s) => s.activeAccountId);
  const accounts = useMailStore((s) => s.accounts);
  const labels = useMailStore((s) => s.labels);
  const threadsMap = useMailStore((s) => s.threads);
  const settings = useMailStore((s) => s.settings);
  const expandedLabelPaths = useMailStore((s) => s.expandedLabelPaths);
  const toggleExpandedLabelPath = useMailStore(
    (s) => s.toggleExpandedLabelPath
  );
  const notificationLog = useMailStore((s) => s.notificationLog);

  const threads = React.useMemo(
    () => Object.values(threadsMap),
    [threadsMap]
  );

  const visibleLabels = React.useMemo(
    () =>
      activeAccountId === 'ALL'
        ? labels
        : labels.filter((l) => l.accountId === activeAccountId),
    [labels, activeAccountId]
  );

  const unreadCounts = React.useMemo(
    () => computeUnreadCounts(threads, activeAccountId, settings, visibleLabels),
    [threads, activeAccountId, settings, visibleLabels]
  );

  const labelTree = React.useMemo(
    () => buildLabelTree(visibleLabels, unreadCounts),
    [visibleLabels, unreadCounts]
  );

  const totalMagicCues = React.useMemo(
    () =>
      threads
        .filter(
          (t) => !t.labelIds.includes('TRASH') && !t.labelIds.includes('SPAM')
        )
        .reduce((acc, t) => acc + t.magicCues.length, 0),
    [threads]
  );

  const silencedCount = React.useMemo(
    () => notificationLog.filter((n) => !n.shouldNotify).length,
    [notificationLog]
  );

  const activeAccount = accounts.find((a) => a.id === activeAccountId);

  const renderLabelNode = (node: LabelTreeNode) => {
    const isActive = activeView === node.id;
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedLabelPaths[node.fullPath] ?? true;
    const dotColor = node.label.color?.textColor ?? theme.textSecondary;

    return (
      <View key={node.fullPath}>
        <Pressable
          onPress={() => {
            onSelectView(node.id);
            if (!isPermanentSidebar) onClose();
          }}
          style={[
            styles.navItem,
            { paddingLeft: 16 + node.depth * 16 },
            isActive && { backgroundColor: theme.drawerActivePill },
          ]}
        >
          {hasChildren ? (
            <Pressable
              onPress={() => toggleExpandedLabelPath(node.fullPath)}
              hitSlop={8}
              style={styles.expandChevron}
            >
              <MaterialIcons
                name={isExpanded ? 'keyboard-arrow-down' : 'keyboard-arrow-right'}
                size={18}
                color={theme.textMuted}
              />
            </Pressable>
          ) : (
            <View style={styles.expandChevronSpacer} />
          )}
          <MaterialIcons
            name="label"
            size={19}
            color={isActive ? theme.drawerActiveText : dotColor}
          />
          <Text
            numberOfLines={1}
            style={[
              styles.navLabel,
              {
                color: isActive ? theme.drawerActiveText : theme.textPrimary,
                fontWeight: isActive ? '700' : '500',
              },
            ]}
          >
            {node.segment}
          </Text>
          {node.totalUnread > 0 && (
            <Text
              style={[
                styles.countText,
                {
                  color: isActive
                    ? theme.drawerActiveText
                    : theme.textSecondary,
                },
              ]}
            >
              {node.totalUnread}
            </Text>
          )}
        </Pressable>
        {hasChildren && isExpanded && node.children.map(renderLabelNode)}
      </View>
    );
  };

  const renderMailboxItem = (
    id: MailboxViewId,
    title: string,
    icon: string,
    accentColor?: string
  ) => {
    const isActive = activeView === id;
    const count = unreadCounts[id] ?? 0;
    const isCategoryBadge = Boolean(accentColor && count > 0);

    return (
      <Pressable
        key={id}
        onPress={() => {
          onSelectView(id);
          if (!isPermanentSidebar) onClose();
        }}
        style={[
          styles.navItem,
          isActive && { backgroundColor: theme.drawerActivePill },
        ]}
      >
        <MaterialIcons
          name={icon as keyof typeof MaterialIcons.glyphMap}
          size={20}
          color={
            isActive
              ? theme.drawerActiveText
              : accentColor ?? theme.textSecondary
          }
        />
        <Text
          numberOfLines={1}
          style={[
            styles.navLabel,
            {
              color: isActive ? theme.drawerActiveText : theme.textPrimary,
              fontWeight: isActive || count > 0 ? '700' : '500',
            },
          ]}
        >
          {title}
        </Text>
        {count > 0 && (
          <View
            style={
              isCategoryBadge
                ? [styles.categoryBadge, { backgroundColor: accentColor }]
                : undefined
            }
          >
            <Text
              style={[
                styles.countText,
                {
                  color: isCategoryBadge
                    ? '#FFFFFF'
                    : isActive
                      ? theme.drawerActiveText
                      : theme.textSecondary,
                  fontWeight: '700',
                },
              ]}
            >
              {isCategoryBadge ? `${count} new` : count}
            </Text>
          </View>
        )}
      </Pressable>
    );
  };

  const inboxItems = SYSTEM_LABEL_REGISTRY.filter(
    (s) => s.section === 'inbox'
  );
  const categoryItems = SYSTEM_LABEL_REGISTRY.filter((s) => {
    if (s.section !== 'category') return false;
    if (!settings.inboxCategoriesEnabled) return false;
    if (s.id === 'CATEGORY_SOCIAL') return settings.enabledCategories.social;
    if (s.id === 'CATEGORY_UPDATES') return settings.enabledCategories.updates;
    if (s.id === 'CATEGORY_FORUMS') return settings.enabledCategories.forums;
    if (s.id === 'CATEGORY_PROMOTIONS')
      return settings.enabledCategories.promotions;
    return true;
  });
  const systemItems = SYSTEM_LABEL_REGISTRY.filter(
    (s) => s.section === 'system'
  );

  const drawerContent = (
    <View
      style={[
        styles.drawerContainer,
        {
          backgroundColor: theme.drawerBackground,
          paddingTop: isPermanentSidebar ? 14 : Math.max(insets.top, 14),
          paddingBottom: Math.max(insets.bottom, 16),
          borderRightColor: theme.border,
          borderRightWidth: isPermanentSidebar ? 1 : 0,
        },
      ]}
    >
      <View style={styles.brandHeader}>
        <View style={[styles.brandLogo, { backgroundColor: theme.primary }]}>
          <MaterialIcons name="mail-outline" size={20} color={theme.onPrimary} />
        </View>
        <View style={styles.brandTextWrap}>
          <Text style={[styles.brandTitle, { color: theme.textPrimary }]}>
            CleanMail
          </Text>
          <Text style={[styles.brandSub, { color: theme.textMuted }]}>
            {activeAccount
              ? activeAccount.email
              : `${accounts.length} accounts`}
          </Text>
        </View>
        {!isPermanentSidebar && (
          <Pressable onPress={onClose} hitSlop={10}>
            <MaterialIcons name="close" size={22} color={theme.textSecondary} />
          </Pressable>
        )}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.sectionBlock}>
          {inboxItems.map((item) =>
            renderMailboxItem(item.id, item.title, item.icon)
          )}
          {categoryItems.map((item) =>
            renderMailboxItem(
              item.id,
              item.title,
              item.icon,
              item.accentColor
            )
          )}
        </View>

        <View style={[styles.divider, { backgroundColor: theme.divider }]} />

        <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
          ALL LABELS
        </Text>
        <View style={styles.sectionBlock}>
          {systemItems.map((item) =>
            renderMailboxItem(item.id, item.title, item.icon)
          )}
        </View>

        <View style={[styles.divider, { backgroundColor: theme.divider }]} />

        <View style={styles.customHeaderRow}>
          <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
            CUSTOM LABELS
          </Text>
          <Pressable
            onPress={() => {
              onNavigateRoute('/labels');
              if (!isPermanentSidebar) onClose();
            }}
            hitSlop={8}
          >
            <Text style={[styles.manageLink, { color: theme.primary }]}>
              Manage
            </Text>
          </Pressable>
        </View>
        <View style={styles.sectionBlock}>
          {labelTree.length === 0 ? (
            <Text style={[styles.emptyLabelHint, { color: theme.textMuted }]}>
              No custom labels yet
            </Text>
          ) : (
            labelTree.map(renderLabelNode)
          )}
        </View>

        <View style={[styles.divider, { backgroundColor: theme.divider }]} />

        <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
          ON-DEVICE AI & RULES
        </Text>
        <View style={styles.sectionBlock}>
          <Pressable
            onPress={() => {
              onNavigateRoute('/magic-cue');
              if (!isPermanentSidebar) onClose();
            }}
            style={styles.navItem}
          >
            <MaterialIcons
              name="auto-awesome"
              size={20}
              color={theme.cueAccent}
            />
            <Text style={[styles.navLabel, { color: theme.textPrimary }]}>
              Magic Cue Hub
            </Text>
            {totalMagicCues > 0 && (
              <View
                style={[
                  styles.categoryBadge,
                  { backgroundColor: theme.cueAccent },
                ]}
              >
                <Text style={[styles.countText, { color: '#FFFFFF' }]}>
                  {totalMagicCues}
                </Text>
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              onNavigateRoute('/notifications');
              if (!isPermanentSidebar) onClose();
            }}
            style={styles.navItem}
          >
            <MaterialIcons
              name="notifications-active"
              size={20}
              color={theme.textSecondary}
            />
            <Text style={[styles.navLabel, { color: theme.textPrimary }]}>
              Smart Notifications
            </Text>
            {silencedCount > 0 && (
              <Text style={[styles.countText, { color: theme.success }]}>
                {silencedCount} muted
              </Text>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              onNavigateRoute('/filters');
              if (!isPermanentSidebar) onClose();
            }}
            style={styles.navItem}
          >
            <MaterialIcons
              name="filter-list"
              size={20}
              color={theme.textSecondary}
            />
            <Text style={[styles.navLabel, { color: theme.textPrimary }]}>
              Filters & Blocked
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              onNavigateRoute('/settings');
              if (!isPermanentSidebar) onClose();
            }}
            style={styles.navItem}
          >
            <MaterialIcons
              name="settings"
              size={20}
              color={theme.textSecondary}
            />
            <Text style={[styles.navLabel, { color: theme.textPrimary }]}>
              Settings & Local AI
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );

  if (isPermanentSidebar) {
    return <View style={styles.permanentSidebar}>{drawerContent}</View>;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View style={styles.modalDrawer}>{drawerContent}</View>
        <Pressable style={styles.modalScrim} onPress={onClose} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  permanentSidebar: {
    width: 286,
    height: '100%',
  },
  modalBackdrop: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  modalDrawer: {
    width: Platform.OS === 'web' ? 300 : '82%',
    maxWidth: 320,
    height: '100%',
  },
  modalScrim: {
    flex: 1,
  },
  drawerContainer: {
    flex: 1,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  brandLogo: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTextWrap: {
    flex: 1,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  brandSub: {
    fontSize: 11,
    marginTop: 1,
  },
  scrollContent: {
    paddingHorizontal: 8,
    paddingBottom: 24,
  },
  sectionBlock: {
    gap: 2,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 24,
    gap: 12,
  },
  navLabel: {
    flex: 1,
    fontSize: 14,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
  },
  categoryBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  divider: {
    height: 1,
    marginVertical: 10,
    marginHorizontal: 12,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  customHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 16,
  },
  manageLink: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyLabelHint: {
    fontSize: 12,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  expandChevron: {
    marginLeft: -6,
    marginRight: -4,
    padding: 2,
  },
  expandChevronSpacer: {
    width: 14,
  },
});
