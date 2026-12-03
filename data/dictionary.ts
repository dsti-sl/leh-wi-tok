import AsyncStorage from '@react-native-async-storage/async-storage';

import { getDatabase } from '@/db/schema';
import { getBaseUrl } from '@/utils';
import { fileDownloads } from '@/utils/filedownloads';

const TRANSLATION_PAGE_SIZE = 100;
const TRANSLATION_REQUEST_TIMEOUT_MS = 15000;
const ASSET_DOWNLOAD_CONCURRENCY = 4;
const LAST_DICTIONARY_SERVER_SYNC_KEY = 'lastDictionaryServerSync';

// Global sync lock to prevent concurrent sync operations
const progressListeners = new Set<(progress: DictionarySyncProgress) => void>();
let latestProgress: DictionarySyncProgress | null = null;
let activeSyncPromise: Promise<DictionarySyncResult> | null = null;
let activeSyncAbortController: AbortController | null = null;

const syncObservers = new Set<() => void>();
const savedWords = new Map<string, LocalDictionaryEntry>();

export const subscribeToDictionarySync = (listener: () => void) => {
  syncObservers.add(listener);
  return () => {
    syncObservers.delete(listener);
  };
};
export const getDictionarySyncProgress = () => latestProgress;
export const getSavedDictionaryWords = () => Array.from(savedWords.values());

interface ApiTranslationItem {
  id: string;
  phrase: string;
  description: string;
  updatedAt?: string;
  gesture?: {
    id: string;
    name: string;
    path: string;
    contentType: string;
    updatedAt?: string;
  }; // Assuming these have IDs now
  illustration?: {
    id: string;
    name: string;
    path: string;
    contentType: string;
    updatedAt?: string;
  };
  tags?: { category: string; title: string }[];
}

interface ApiTranslationResponse {
  data: ApiTranslationItem[];
  meta?: {
    count?: number;
    page?: number;
    pageSize?: number;
  };
}

type DownloadableAsset = {
  id: string;
  name: string;
  contentType?: string;
  updatedAt?: string;
};

export interface LocalDictionaryEntry {
  word: string;
  definition: string;
  illustration: string | null;
  image: string | null;
  partOfSpeech: string | null;
  categories: string[];
}

export interface DictionarySyncResult {
  syncedCount: number;
  changedCount: number;
  wasDeduplicated?: boolean;
}

export interface DictionarySyncProgress {
  preparedCount: number;
  fetchedCount: number;
  savedCount: number;
  totalCount: number | null;
  page: number;
  pageSize: number;
  percent: number;
}

type PersistDictionaryOptions = {
  replaceExisting?: boolean;
};

type DictionarySyncOptions = {
  full?: boolean;
  onProgress?: (progress: DictionarySyncProgress) => void;
};

/**
 * To check if a word already exists in the database.
 * @param word The word to check
 * @returns True if the word exists, false otherwise
 */
/*
const doesWordExist = async (word: string): Promise<boolean> => {
  try {
    const db = await getDatabase();
    const result = db.getAllSync<{ count: number }>
      'SELECT COUNT(*) as count FROM dictionary WHERE word = ?',
      [word],
    );
    return (result[0]?.count ?? 0) > 0;
  } catch (error) {
    console.error(`Error checking if word "${word}" exists:`, error);
    return false;
  }
};
*/

/**
 * Updates an existing word in the database.
 * @param word
 * @param data
 */
/*
const updateWord = async (
  word: string,
  data: {
    definition: string;
    illustration?: string | null;
    image?: string | null;
    partOfSpeech?: string;
    categories?: string[];
  },
): Promise<void> => {
  try {
    const db = await getDatabase();

    await db.runAsync(
      `UPDATE dictionary
       SET definition = ?, illustration = ?, image = ?, partOfSpeech = ?, categories = ?
       WHERE word = ?`,
      [
        data.definition ?? null,
        data.illustration ?? null,
        data.image ?? null,
        data.partOfSpeech ?? null,
        JSON.stringify(data.categories ?? []),
        word,
      ],
    );
  } catch (error) {
    console.error('Error updating word:', error);
  }
};
*/

const createRequestTimeoutSignal = (timeoutMs: number): AbortSignal => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
};

const getTranslationEndpoint = (
  baseUrl: string,
  page: number,
  options: { updatedAfter?: string | null } = {},
): string => {
  const baseUrlClean = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  const params = new URLSearchParams({
    select:
      'id,phrase,description,gesture(id,name,path,contentType,updatedAt),illustration(id,name,path,contentType,updatedAt),tags(category,title),updatedAt',
    page: String(page),
    'page-size': String(TRANSLATION_PAGE_SIZE),
    order: 'updatedAt',
  });

  if (options.updatedAfter) {
    params.set('updatedAt', `gt.${options.updatedAfter}`);
  }

  return `${baseUrlClean}/translation?${params.toString()}`;
};

const fetchTranslationPage = async (
  baseUrl: string,
  page: number,
  options: { updatedAfter?: string | null } = {},
): Promise<ApiTranslationResponse> => {
  const response = await fetch(getTranslationEndpoint(baseUrl, page, options), {
    signal: createRequestTimeoutSignal(TRANSLATION_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Failed to fetch translations page ${page}: ${response.status} ${response.statusText} - ${errorText}`,
    );
  }

  const payload = (await response.json()) as ApiTranslationResponse;
  if (!payload || !Array.isArray(payload.data)) {
    throw new Error(`Invalid translation response on page ${page}`);
  }

  return payload;
};

// Let all in-flight workers settle before releasing the global sync lock.
const runWithConcurrency = async <T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> => {
  let index = 0;
  let stopped = false;
  const consume = async () => {
    try {
      while (!stopped && index < items.length) {
        const item = items[index++];
        if (item !== undefined) await worker(item);
      }
    } catch (error) {
      stopped = true;
      throw error;
    }
  };
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(concurrency, items.length) }, consume),
  );
  for (const result of results) {
    if (result.status === 'rejected') throw result.reason;
  }
};

const normalizeCategories = (categories?: string[]): string[] => {
  return Array.from(
    new Set(
      (categories ?? []).map(category => category.trim()).filter(Boolean),
    ),
  );
};

const transformTranslation = async (
  item: ApiTranslationItem,
  getCachedAssetPath: (asset?: DownloadableAsset) => Promise<string | null>,
): Promise<LocalDictionaryEntry | null> => {
  const phrase = item.phrase?.trim();
  if (!phrase) {
    return null;
  }

  const tags = item.tags || [];
  const partOfSpeechTag = tags.find(tag => tag.category === 'part-of-speech');
  const categoryTags = tags
    .filter(tag => tag.category === 'categories')
    .map(tag => tag.title);

  const [illustration, image] = await Promise.all([
    getCachedAssetPath(item.illustration),
    getCachedAssetPath(item.gesture),
  ]);

  return {
    word: phrase,
    definition: item.description || 'No description available',
    illustration,
    image,
    partOfSpeech: partOfSpeechTag?.title || null,
    categories: normalizeCategories(categoryTags),
  };
};

/**
 * Don't mess this up.
 * Inserts or updates dictionary data in the database.
 * Downloads and stores illustrations and images locally,
 * then saves their file paths in the database.
 * @param data Array of dictionary entries (LocalDictionaryEntry) to insert or update
 * @throws Error if database write fails - caller MUST handle this to prevent data loss
 */
export const insertDictionaryData = async (
  data: LocalDictionaryEntry[],
  options: PersistDictionaryOptions = {},
): Promise<void> => {
  if (!data || data.length === 0) return;

  try {
    const db = await getDatabase();
    const validEntries = data.filter(item => {
      if (!item.word || !item.definition) {
        console.warn('Skipping invalid entry (missing word/definition):', item);
        return false;
      }

      return true;
    });

    if (validEntries.length === 0) {
      return;
    }

    const deleteDictionaryStatement = await db.prepareAsync(
      'DELETE FROM dictionary WHERE word = ? COLLATE NOCASE',
    );
    const insertDictionaryStatement = await db.prepareAsync(
      `INSERT INTO dictionary
        (word, definition, illustration, image, partOfSpeech, categories)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const deleteCategoriesStatement = await db.prepareAsync(
      'DELETE FROM dictionary_categories WHERE word = ?',
    );
    const insertCategoryStatement = await db.prepareAsync(
      `INSERT OR IGNORE INTO dictionary_categories (word, category)
       VALUES (?, ?)`,
    );

    try {
      await db.withTransactionAsync(async () => {
        if (options.replaceExisting) {
          await db.runAsync('DELETE FROM dictionary_categories');
          await db.runAsync('DELETE FROM dictionary');
        }

        for (const item of validEntries) {
          const categories = normalizeCategories(item.categories);

          await deleteCategoriesStatement.executeAsync(item.word);
          await deleteDictionaryStatement.executeAsync(item.word);
          await insertDictionaryStatement.executeAsync(
            item.word,
            item.definition,
            item.illustration,
            item.image,
            item.partOfSpeech || null,
            JSON.stringify(categories),
          );

          for (const category of categories) {
            await insertCategoryStatement.executeAsync(item.word, category);
          }
        }
      });
    } finally {
      await deleteDictionaryStatement.finalizeAsync();
      await insertDictionaryStatement.finalizeAsync();
      await deleteCategoriesStatement.finalizeAsync();
      await insertCategoryStatement.finalizeAsync();
    }
  } catch (error) {
    console.error('[DictionaryDB] CRITICAL: Database write failed:', error);
    // Re-throw to prevent silent data loss
    // Caller must handle this to avoid marking failed writes as successful
    throw new Error(
      `Failed to persist ${data.length} dictionary entries: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
  }
};

/**
 * Internal implementation of dictionary sync.
 * DO NOT call directly - use fetchAndInsertTranslations instead.
 */
const _fetchAndInsertTranslationsUnsafe = async (
  options: DictionarySyncOptions = {},
  abortSignal?: AbortSignal,
): Promise<DictionarySyncResult> => {
  const baseUrl = getBaseUrl();
  if (!baseUrl) {
    throw new Error('BASE_URL is not available');
  }

  try {
    const downloadCache = new Map<string, Promise<string>>();
    const getCachedAssetPath = async (
      asset?: DownloadableAsset,
    ): Promise<string | null> => {
      if (!asset?.id || !asset.name) {
        return null;
      }

      const downloadOptions: Parameters<typeof fileDownloads>[2] = {};
      if (asset.contentType) downloadOptions.contentType = asset.contentType;
      if (asset.updatedAt) downloadOptions.version = asset.updatedAt;

      const cachedDownload =
        downloadCache.get(asset.id) ??
        fileDownloads(asset.id, asset.name, downloadOptions).then(
          path => path || '',
        );

      downloadCache.set(asset.id, cachedDownload);

      const localPath = await cachedDownload;
      return localPath || null;
    };

    let page = 1;
    let syncedCount = 0;
    let changedCount = 0;
    let fetchedCount = 0;
    let expectedTotal: number | null = null;
    let preparedCount = 0;
    let shouldReplaceExisting = options.full === true;
    let hasMorePages = true;
    const emitProgress = (
      progressPage: number,
      progressPageSize = TRANSLATION_PAGE_SIZE,
      complete = false,
    ) => {
      const savedCount = syncedCount;
      const percent =
        expectedTotal && expectedTotal > 0
          ? Math.min(99, Math.floor((preparedCount / expectedTotal) * 100))
          : 0;

      options.onProgress?.({
        preparedCount,
        fetchedCount,
        savedCount,
        totalCount: expectedTotal,
        page: progressPage,
        pageSize: progressPageSize,
        percent: complete ? 100 : percent,
      });
    };

    emitProgress(0);
    const updatedAfter = options.full
      ? null
      : await AsyncStorage.getItem(LAST_DICTIONARY_SERVER_SYNC_KEY);
    let newestUpdatedAt = updatedAfter;

    while (hasMorePages) {
      // Check if sync was aborted
      if (abortSignal?.aborted) {
        throw new Error('Dictionary sync was aborted');
      }

      const payload = await fetchTranslationPage(baseUrl, page, {
        updatedAfter,
      });
      const pageItems = payload.data;
      fetchedCount += pageItems.length;

      if (expectedTotal === null && typeof payload.meta?.count === 'number') {
        expectedTotal = payload.meta.count;
      }

      emitProgress(page, payload.meta?.pageSize ?? TRANSLATION_PAGE_SIZE);

      // Keep updates for the same word in server order while other words download.
      const groups = new Map<string, ApiTranslationItem[]>();
      for (const item of pageItems) {
        const key = item.phrase?.trim().toLowerCase() ?? '';
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
      }

      let writeQueue = Promise.resolve();
      await runWithConcurrency(
        Array.from(groups.values()),
        ASSET_DOWNLOAD_CONCURRENCY,
        async group => {
          for (const item of group) {
            const entry = await transformTranslation(item, getCachedAssetPath);
            preparedCount += 1;
            emitProgress(page, payload.meta?.pageSize);
            if (!entry) continue;

            writeQueue = writeQueue.then(async () => {
              await insertDictionaryData([entry], {
                replaceExisting: shouldReplaceExisting,
              });
              shouldReplaceExisting = false;
              syncedCount++;
              changedCount++;
              savedWords.set(entry.word.toLowerCase(), entry);
              emitProgress(page, payload.meta?.pageSize);
            });
            await writeQueue;
          }
        },
      );

      for (const item of pageItems) {
        if (
          item.updatedAt &&
          (!newestUpdatedAt || item.updatedAt > newestUpdatedAt)
        ) {
          newestUpdatedAt = item.updatedAt;
        }
      }

      const reachedKnownTotal =
        expectedTotal !== null && fetchedCount >= expectedTotal;
      const reachedLastPage = pageItems.length < TRANSLATION_PAGE_SIZE;

      hasMorePages = !(reachedKnownTotal || reachedLastPage);
      page += 1;
    }

    // CRITICAL: Only update sync timestamp if ALL writes succeeded
    // If we update timestamp after failed writes, those records are lost forever
    if (newestUpdatedAt) {
      await AsyncStorage.setItem(
        LAST_DICTIONARY_SERVER_SYNC_KEY,
        newestUpdatedAt,
      );
    }

    emitProgress(page - 1, TRANSLATION_PAGE_SIZE, true);
    return { syncedCount, changedCount };
  } catch (error) {
    console.error('Error fetching translation data:', error);
    throw error;
  }
};

/**
 * Fetches dictionary data from the API and processes it with global sync locking.
 * This function ensures only one sync can run at a time across the entire application.
 *
 * @param options Sync options including full sync flag and progress callback
 * @returns Sync result with count of synced and changed records
 *
 * @throws Error if BASE_URL is not available or network/database errors occur
 *
 * Behavior:
 * - If no sync is running: starts a new sync immediately
 * - If a sync is already running: returns the existing sync promise (deduplicates requests)
 * - Uses application-level mutex to prevent database corruption from concurrent writes
 */
export const fetchAndInsertTranslations = async (
  options: DictionarySyncOptions = {},
): Promise<DictionarySyncResult> => {
  // If a sync is already in progress, return the existing promise
  // This deduplicates concurrent requests from multiple components
  if (options.onProgress) {
    progressListeners.add(options.onProgress);
    if (latestProgress) options.onProgress(latestProgress);
  }
  if (activeSyncPromise) {
    console.log(
      '[DictionarySync] Sync already in progress, returning existing promise',
    );
    const result = await activeSyncPromise;
    return { ...result, wasDeduplicated: true };
  }

  // Create abort controller for this sync operation
  activeSyncAbortController = new AbortController();

  // Start new sync and store the promise globally
  activeSyncPromise = (async () => {
    try {
      console.log('[DictionarySync] Starting new sync operation');
      const result = await _fetchAndInsertTranslationsUnsafe(
        {
          ...options,
          onProgress: progress => {
            latestProgress = progress;
            syncObservers.forEach(listener => listener());
            progressListeners.forEach(listener => listener(progress));
          },
        },
        activeSyncAbortController?.signal,
      );
      console.log(
        `[DictionarySync] Sync completed: ${result.syncedCount} records synced`,
      );
      return result;
    } finally {
      // Always clear the lock, even if sync fails
      progressListeners.clear();
      latestProgress = null;
      savedWords.clear();
      syncObservers.forEach(listener => listener());
      activeSyncPromise = null;
      activeSyncAbortController = null;
      console.log('[DictionarySync] Sync lock released');
    }
  })();

  return activeSyncPromise;
};

/**
 * Checks if the Dictionary need to be updated and updates it if necessary.
 */
export const checkAndUpdateTranslations = async (options?: {
  force?: boolean;
}): Promise<void> => {
  try {
    const lastUpdateKey = 'lastDictionaryUpdate';
    const currentTime = new Date().getTime();
    const lastUpdate = await AsyncStorage.getItem(lastUpdateKey);
    const shouldForceSync = options?.force === true;

    // Check for updates if last update was more than 24 hours ago or never
    if (
      shouldForceSync ||
      !lastUpdate ||
      currentTime - parseInt(lastUpdate) > 24 * 60 * 60 * 1000
    ) {
      await fetchAndInsertTranslations({ full: shouldForceSync });
      await AsyncStorage.setItem(lastUpdateKey, currentTime.toString());
    }
  } catch (error) {
    console.error('Error checking for dictionary updates:', error);
  }
};

export const fetchDictionaryData = async (): Promise<
  LocalDictionaryEntry[]
> => {
  try {
    const db = await getDatabase();
    const results = db.getAllSync<LocalDictionaryEntry>(
      'SELECT word, definition, illustration, image, partOfSpeech, categories FROM dictionary',
    );

    return results.map(row => ({
      ...row,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      categories: JSON.parse((row.categories as any) || '[]'),
    }));
  } catch (error) {
    console.error('Error fetching dictionary data from local DB:', error);
    return [];
  }
};
