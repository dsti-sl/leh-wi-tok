import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useFocusEffect, useRouter } from 'expo-router';

import { Ionicons } from '@expo/vector-icons';

import ProgressBar from '@/components/common/ProgressBar';
import { Colors } from '@/constants/Colors';
import {
  fetchAndInsertTranslations,
  subscribeToDictionarySync,
  getDictionarySyncProgress,
  getSavedDictionaryWords,
  LocalDictionaryEntry,
} from '@/data/dictionary';
import {
  DictionaryCategorySummary,
  searchDictionaryByWord,
  fetchDictionaryCategories,
  hasDictionaryRecords,
} from '@/db/retrivedata';

const Dictionary = () => {
  const router = useRouter();
  const [categories, setCategories] = useState<DictionaryCategorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchResults, setSearchResults] = useState<LocalDictionaryEntry[]>(
    [],
  );
  const [query, setQuery] = useState('');
  const syncProgress = useSyncExternalStore(
    subscribeToDictionarySync,
    getDictionarySyncProgress,
  );
  const syncing = syncProgress !== null;
  const savedCount = syncProgress?.savedCount;
  const savedWords = useMemo(getSavedDictionaryWords, [savedCount]);
  const searchTerm = query.trim().toLowerCase();

  useEffect(() => {
    const seedIfEmpty = async () => {
      if (!(await hasDictionaryRecords())) await fetchAndInsertTranslations();
    };
    seedIfEmpty().catch(error =>
      console.error('Error syncing dictionary data:', error),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      let current = true;
      fetchDictionaryCategories().then(rows => {
        if (current) {
          setCategories(rows);
          setLoading(false);
        }
      });
      return () => {
        current = false;
      };
    }, [syncing]),
  );

  useEffect(() => {
    let current = true;
    setSearchResults([]);
    if (searchTerm) {
      searchDictionaryByWord(searchTerm).then(rows => {
        if (current) setSearchResults(rows);
      });
    }
    return () => {
      current = false;
    };
  }, [searchTerm, syncing]);

  const visibleWords = useMemo(() => {
    if (!searchTerm) return savedWords;
    const matches = new Map(
      searchResults.map(entry => [entry.word.toLowerCase(), entry]),
    );
    for (const entry of savedWords) {
      const key = entry.word.toLowerCase();
      if (key.includes(searchTerm)) matches.set(key, entry);
    }
    return Array.from(matches.values()).sort((a, b) =>
      a.word.localeCompare(b.word),
    );
  }, [savedWords, searchResults, searchTerm]);

  return (
    <View style={styles.outerContainer}>
      <View style={styles.viewContainer}>
        {syncing && (
          <View style={styles.syncBanner}>
            <View style={styles.syncBannerHeader}>
              <Ionicons
                name="cloud-download-outline"
                size={20}
                color={Colors.primary}
              />
              <Text style={styles.syncBannerText}>
                Downloading dictionary updates...
              </Text>
            </View>
            <View style={styles.syncProgressContainer}>
              {syncProgress.totalCount === null ? (
                <ActivityIndicator
                  color={Colors.primary}
                  style={{ alignSelf: 'flex-start' }}
                />
              ) : (
                <ProgressBar
                  progress={syncProgress.percent}
                  width={100}
                  height={6}
                  progressColor={Colors.primary}
                />
              )}
              <Text style={styles.syncProgressText}>
                {syncProgress.fetchedCount === 0
                  ? 'Checking for dictionary updates…'
                  : `Prepared ${syncProgress.preparedCount}${syncProgress.totalCount === null ? '' : ` of ${syncProgress.totalCount}`} · ${syncProgress.savedCount} saved${syncProgress.totalCount ? ` (${syncProgress.percent}%)` : ''}`}
              </Text>
            </View>
          </View>
        )}

        <View style={styles.searchBarContainer}>
          <Ionicons
            name="search"
            size={20}
            color={Colors.secondary}
            style={styles.searchIcon}
          />
          <TextInput
            style={styles.searchBarInput}
            placeholder="Search..."
            value={query}
            onChangeText={setQuery}
          />
          {query?.length ? (
            <TouchableOpacity
              onPress={() => setQuery('')}
              style={styles.clearButton}
            >
              <Ionicons name="close" size={20} color={Colors.secondary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {searchTerm || (syncing && visibleWords.length > 0) ? (
          <FlatList
            data={visibleWords}
            style={
              !searchTerm && categories.length ? styles.liveWords : undefined
            }
            ListHeaderComponent={
              searchTerm ? null : (
                <Text style={styles.categoriesTitle}>Downloaded words</Text>
              )
            }
            keyExtractor={(item: LocalDictionaryEntry) => item.word}
            contentContainerStyle={styles.searchResultsContainer}
            renderItem={({ item }) => (
              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/dictionary/definition',
                    params: { word: item.word },
                  })
                }
                style={styles.searchResultItem}
              >
                <Text style={styles.searchResultText}>{item.word}</Text>
                <Text style={styles.searchResultCategories}>
                  {item.categories.join(', ')}
                </Text>
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                No words found matching your search.
              </Text>
            }
          />
        ) : null}
        {!searchTerm && categories.length > 0 ? (
          <FlatList
            data={categories}
            keyExtractor={item => item.name}
            contentContainerStyle={styles.categoriesListContent}
            ListHeaderComponent={
              <Text style={styles.categoriesTitle}>
                Categories ({categories.length})
              </Text>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.categoryChip}
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/dictionary/category',
                    params: { categoryName: item.name },
                  })
                }
              >
                {item.imageSource ? (
                  <Image
                    source={{ uri: item.imageSource }}
                    style={styles.categoryImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={styles.categoryImagePlaceholder}>
                    <Text style={styles.categoryImagePlaceholderText}>
                      {item.name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
                <Text style={styles.categoryName}>{item.name}</Text>
              </TouchableOpacity>
            )}
          />
        ) : (
          !searchTerm &&
          !syncing && (
            <Text style={styles.emptyText}>
              {loading ? 'Loading dictionary…' : 'No categories available.'}
            </Text>
          )
        )}
      </View>
    </View>
  );
};

export default Dictionary;

const styles = StyleSheet.create({
  outerContainer: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingTop: Platform.OS === 'ios' ? 30 : 30,
  },
  container: {
    flex: 1,
    backgroundColor: '#fff',
    padding: Platform.OS === 'ios' ? 30 : 30,
  },
  viewContainer: {
    flex: 1,
    paddingHorizontal: 20,
    paddingVertical: 20,
    paddingBottom: 40,
  },
  syncBanner: {
    backgroundColor: '#f0f9ff',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  syncBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  syncBannerText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e40af',
    marginLeft: 8,
  },
  syncProgressContainer: {
    gap: 6,
  },
  syncProgressText: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 4,
  },
  initialLoadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    marginBottom: 16,
    marginTop: 16,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchBarInput: {
    flex: 1,
    fontSize: 16,
  },
  clearButton: {
    padding: 6,
    marginLeft: 6,
  },
  categoriesTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  categoriesListContent: {
    flexGrow: 1,
    paddingBottom: 32,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  categoryImage: {
    width: 44,
    height: 44,
    borderRadius: 8,
    marginRight: 12,
    backgroundColor: '#e2e8f0',
  },
  categoryImagePlaceholder: {
    width: 44,
    height: 44,
    borderRadius: 8,
    marginRight: 12,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryImagePlaceholderText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#475569',
  },
  categoryName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  searchResultItem: {
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  searchResultText: {
    fontSize: 16,
    color: '#333',
    fontWeight: '600',
    marginBottom: 4,
  },
  searchResultDefinition: {
    fontSize: 14,
    color: '#64748b',
    lineHeight: 20,
  },
  searchResultCategories: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 4,
  },
  liveWords: { maxHeight: '45%' },
  searchResultsContainer: {
    paddingBottom: 20,
  },
  emptyText: {
    fontSize: 16,
    color: '#888',
    textAlign: 'center',
    marginTop: 20,
  },
  loadingText: {
    fontSize: 18,
    color: '#333',
    textAlign: 'center',
    marginTop: '50%',
  },
});
