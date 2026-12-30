import { useCallback, useEffect, useMemo, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import type { ThemeColors } from '../theme/colors';
import { Card } from '../components/Card';
import { Dropdown } from '../components/Dropdown';
import { GradientButton } from '../components/GradientButton';
import { TextField } from '../components/TextField';
import { ScreenHeader, useScreenHeaderHeight } from '../components/ScreenHeader';
import { ScreenGradient } from '../components/ScreenGradient';
import {
  assignMounter,
  getJobProviderWorklist,
  getMounters,
  type JobProviderWorklistType,
} from '../services/api';

const SEARCH_DEBOUNCE_MS = 400;

function fieldOf(item: any, keys: string[]): string | undefined {
  for (const key of keys) {
    if (item?.[key] !== undefined && item[key] !== null && item[key] !== '') {
      return String(item[key]);
    }
  }
  return undefined;
}

export default function JobProviderWorklist() {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const headerHeight = useScreenHeaderHeight();
  const { type, vendorId, label } = useLocalSearchParams<{
    type: JobProviderWorklistType;
    vendorId: string;
    label: string;
  }>();

  const [items, setItems] = useState<any[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const insets = useSafeAreaInsets();

  // Multi-select: cart ids of unassigned tasks picked for bulk assignment.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mounterOptions, setMounterOptions] = useState<{ id: string; name: string }[]>([]);
  const [mountersError, setMountersError] = useState<string | null>(null);
  const [mounter, setMounter] = useState<{ id: string; name: string } | null>(null);
  const [assigning, setAssigning] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    getMounters()
      .then((list) => setMounterOptions(list.map((m) => ({ id: String(m.mounterId), name: m.mounterName }))))
      .catch((err) => setMountersError(err instanceof Error ? err.message : 'Could not load mounters.'));
  }, []);

  const loadFirstPage = useCallback(() => {
    if (!type || !vendorId) return;
    setLoading(true);
    setError(null);
    getJobProviderWorklist(type, vendorId, 1, search)
      .then((result) => {
        setItems(result.items);
        setCount(result.count);
        setPage(result.page);
        setTotalPages(result.totalPages);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load worklist.'))
      .finally(() => setLoading(false));
  }, [type, vendorId, search]);

  useFocusEffect(
    useCallback(() => {
      loadFirstPage();
    }, [loadFirstPage])
  );

  // Clear the selection whenever the list is re-queried (search, refocus).
  useEffect(() => {
    setSelected(new Set());
  }, [search]);

  const selectableIds = useMemo(
    () =>
      items
        .filter((item) => !fieldOf(item, ['mounter_name']))
        .map((item) => fieldOf(item, ['cart_id', 'id']))
        .filter((id): id is string => !!id),
    [items]
  );

  // Drop ids that are no longer selectable (e.g. assigned elsewhere, list reloaded).
  useEffect(() => {
    setSelected((prev) => {
      const allowed = new Set(selectableIds);
      const next = new Set([...prev].filter((id) => allowed.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableIds]);

  const toggleSelected = (cartId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(cartId)) next.delete(cartId);
      else next.add(cartId);
      return next;
    });
  };

  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));
  const toggleSelectAll = () => setSelected(allSelected ? new Set() : new Set(selectableIds));

  const onBulkAssign = async () => {
    if (!mounter || selected.size === 0) return;
    setAssigning(true);
    const ids = [...selected];
    const failed: string[] = [];
    let lastError = '';
    // One request per task: the backend only exposes a single-cart assign endpoint.
    for (const cartId of ids) {
      try {
        await assignMounter(cartId, mounter.id);
      } catch (err) {
        failed.push(cartId);
        lastError = err instanceof Error ? err.message : 'Unknown error';
      }
    }
    setAssigning(false);
    const done = ids.length - failed.length;
    setSelected(new Set(failed));
    if (failed.length === 0) {
      Alert.alert('Tasks assigned', `${done} task${done === 1 ? '' : 's'} assigned to ${mounter.name}.`);
      setMounter(null);
    } else {
      Alert.alert(
        'Some tasks were not assigned',
        `${done} of ${ids.length} assigned to ${mounter.name}. ${failed.length} failed (still selected).\n\n${lastError}`
      );
    }
    loadFirstPage();
  };

  const selectionMode = selected.size > 0;

  const loadMore = () => {
    if (!type || !vendorId || loadingMore || page >= totalPages) return;
    setLoadingMore(true);
    getJobProviderWorklist(type, vendorId, page + 1, search)
      .then((result) => {
        setItems((prev) => [...prev, ...result.items]);
        setPage(result.page);
        setTotalPages(result.totalPages);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  };

  return (
    <ScreenGradient style={styles.container}>
      <ScreenHeader title={label ?? 'Worklist'} />

      <View style={[styles.searchWrap, { marginTop: headerHeight + spacing.md }]}>
        <TextField
          icon="search-outline"
          placeholder="Search worklist..."
          value={searchInput}
          onChangeText={setSearchInput}
          autoCapitalize="none"
        />
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primaryStart} style={styles.loading} />
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item, index) => fieldOf(item, ['cart_id', 'id']) ?? String(index)}
          contentContainerStyle={[styles.content, selectionMode && { paddingBottom: 240 + insets.bottom }]}
          extraData={selected}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              <Text style={styles.countText}>
                {selectionMode ? `${selected.size} selected · ` : ''}
                {count} tasks
              </Text>
              {selectableIds.length > 0 ? (
                <Pressable onPress={toggleSelectAll} hitSlop={8} style={styles.selectAll}>
                  <Ionicons
                    name={allSelected ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={colors.white}
                  />
                  <Text style={styles.selectAllText}>{allSelected ? 'Clear' : 'Select all'}</Text>
                </Pressable>
              ) : null}
            </View>
          }
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.primaryStart} /> : null}
          renderItem={({ item }) => {
            const title = fieldOf(item, ['media_name', 'title', 'campaignname', 'name']) ?? 'Untitled';
            const campaignName = fieldOf(item, ['campaign_name', 'campaignname']);
            const locationName = fieldOf(item, ['location', 'address', 'site_location', 'site_address']);
            const mediaName = fieldOf(item, ['media_name']);
            const orderNumber = fieldOf(item, ['order_number']);
            const mounterName = fieldOf(item, ['mounter_name']);
            const cartId = fieldOf(item, ['cart_id', 'id']);
            const isAssigned = !!mounterName;
            const selectable = !isAssigned && !!cartId;
            const isSelected = selectable && selected.has(cartId!);

            const detailLines = (
              [
                campaignName ? { text: `Campaign Name: ${campaignName}`, bold: true } : null,
                locationName ? { text: `Location Name: ${locationName}`, bold: false } : null,
                mediaName ? { text: `Media Name: ${mediaName}`, bold: false } : null,
                orderNumber ? { text: `Ref No: ${orderNumber}`, bold: false } : null,
              ] as ({ text: string; bold: boolean } | null)[]
            ).filter((line): line is { text: string; bold: boolean } => line !== null);

            const row = (
              <Card elevated padding={0} style={[styles.row, isSelected && styles.rowSelected]}>
                {selectable ? (
                  <Pressable
                    onPress={() => toggleSelected(cartId!)}
                    hitSlop={10}
                    style={[styles.iconBadge, isSelected && styles.checkboxSelected]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                  >
                    <Ionicons
                      name={isSelected ? 'checkmark' : 'square-outline'}
                      size={isSelected ? 24 : 22}
                      color={isSelected ? colors.white : colors.primaryStart}
                    />
                  </Pressable>
                ) : (
                  <View style={styles.iconBadge}>
                    <Ionicons name="document-text-outline" size={20} color={colors.primaryStart} />
                  </View>
                )}
                <View style={styles.info}>
                  <Text style={styles.title} numberOfLines={1}>
                    {title}
                  </Text>
                  {detailLines.map((line) => (
                    <Text
                      key={line.text}
                      style={[styles.subtitle, line.bold && styles.subtitleBold]}
                      numberOfLines={1}
                    >
                      {line.text}
                    </Text>
                  ))}
                  {mounterName ? (
                    <Text style={styles.subtitle} numberOfLines={1}>
                      Mounter: {mounterName}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.statusBadge, { backgroundColor: isAssigned ? colors.success : colors.day }]}>
                  <Ionicons name={isAssigned ? 'checkmark' : 'time-outline'} size={18} color={colors.white} />
                </View>
              </Card>
            );

            if (!cartId) return row;

            return (
              <Pressable
                onPress={() =>
                  // While selecting, tapping an unassigned card toggles it instead of opening it.
                  selectionMode && selectable
                    ? toggleSelected(cartId)
                    : isAssigned
                    ? router.push({ pathname: '/job-provider-task-detail', params: { cartId } })
                    : router.push({
                        pathname: '/assign-mounter',
                        params: {
                          cartId,
                          title,
                          subtitle: detailLines.map((l) => l.text).join('  ·  '),
                          type,
                        },
                      })
                }
              >
                {row}
              </Pressable>
            );
          }}
          ListEmptyComponent={<Text style={styles.emptyText}>No records found.</Text>}
        />
      )}

      {selectionMode ? (
        <Card elevated style={[styles.assignPanel, { paddingBottom: spacing.md + insets.bottom }]}>
          <View style={styles.assignPanelHeader}>
            <Text style={styles.assignPanelTitle}>
              Assign {selected.size} task{selected.size === 1 ? '' : 's'}
            </Text>
            <Pressable onPress={() => setSelected(new Set())} hitSlop={8} disabled={assigning}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
          <Dropdown
            icon="person-outline"
            placeholder="Select mounter"
            value={mounter}
            options={mounterOptions}
            onSelect={setMounter}
            searchable
          />
          {mountersError ? <Text style={styles.panelErrorText}>{mountersError}</Text> : null}
          <GradientButton
            label={`Assign ${selected.size} Task${selected.size === 1 ? '' : 's'}`}
            icon="checkmark"
            onPress={onBulkAssign}
            loading={assigning}
            disabled={!mounter}
            style={styles.assignButton}
          />
        </Card>
      ) : null}
    </ScreenGradient>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    searchWrap: {
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.md,
    },
    content: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xl,
    },
    loading: {
      alignSelf: 'center',
    },
    errorText: {
      fontSize: 14,
      color: colors.danger,
      textAlign: 'center',
      paddingHorizontal: spacing.lg,
    },
    listHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.md,
    },
    countText: {
      fontSize: 14,
      color: colors.onBackgroundMuted,
    },
    selectAll: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    selectAllText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.white,
    },
    rowSelected: {
      borderWidth: 2,
      borderColor: colors.primaryStart,
    },
    checkboxSelected: {
      backgroundColor: colors.primaryStart,
    },
    assignPanel: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    },
    assignPanelHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    assignPanelTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.text,
    },
    cancelText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textMuted,
    },
    panelErrorText: {
      marginTop: spacing.xs,
      fontSize: 13,
      color: colors.danger,
    },
    assignButton: {
      marginTop: spacing.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
      marginBottom: spacing.md,
      overflow: 'hidden',
    },
    iconBadge: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.cardBlue,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: spacing.md,
      alignSelf: 'center',
    },
    info: {
      flex: 1,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
      justifyContent: 'center',
    },
    title: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.text,
    },
    subtitle: {
      marginTop: 2,
      fontSize: 13,
      color: colors.textMuted,
    },
    subtitleBold: {
      fontWeight: '700',
      color: colors.text,
    },
    statusBadge: {
      width: 56,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyText: {
      textAlign: 'center',
      fontSize: 14,
      color: colors.onBackgroundMuted,
      marginTop: spacing.xl,
    },
  });
}
