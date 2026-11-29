import Constants from 'expo-constants';

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  accumulateLessonCounts,
  calculateOverallDataForLevels,
  getBaseUrl,
  getFirstWord,
  getGuestMode,
  getStoredCompletedLessons,
  getStoredUserId,
  getToken,
  LessonCount,
  LessonData,
  normalizePhoneNumber,
  parseArrayObjectToSelectables,
  parseArrayStringsToSelectableObjects,
  setGuestMode,
  setToken,
  storeCompletedLessons,
  validatePhoneNumber,
  validateSierraLeonePhoneNumber,
} from '@/utils';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

const expoExtra = Constants.expoConfig?.extra as Record<string, unknown>;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

describe('parseArrayStringsToSelectableObjects', () => {
  it('turns each string into an option numbered from 1', () => {
    expect(parseArrayStringsToSelectableObjects(['Bo', 'Kenema'])).toEqual([
      { key: 1, label: 'Bo', value: 'Bo' },
      { key: 2, label: 'Kenema', value: 'Kenema' },
    ]);
  });

  it('returns an empty list for an empty list', () => {
    expect(parseArrayStringsToSelectableObjects([])).toEqual([]);
  });
});

describe('parseArrayObjectToSelectables', () => {
  it('reads the label and the value from the named keys', () => {
    expect(
      parseArrayObjectToSelectables(
        [{ name: 'Bo', id: 'loc-1' }],
        'name',
        'id',
      ),
    ).toEqual([{ key: 1, label: 'Bo', value: 'loc-1' }]);
  });

  it('uses an empty string where a key is missing', () => {
    expect(
      parseArrayObjectToSelectables([{ name: 'Bo' }], 'title', 'id'),
    ).toEqual([{ key: 1, label: '', value: '' }]);
  });
});

describe('getFirstWord', () => {
  it('returns the text before the first space', () => {
    expect(getFirstWord('Aminata Kamara')).toBe('Aminata');
  });

  it('returns the whole text when there is no space', () => {
    expect(getFirstWord('Aminata')).toBe('Aminata');
  });
});

describe('accumulateLessonCounts', () => {
  it('adds up the count of every level', () => {
    expect(accumulateLessonCounts({ Beginner: 4, Advanced: 6 })).toBe(10);
  });

  it('is 0 when there are no levels', () => {
    expect(accumulateLessonCounts({})).toBe(0);
  });
});

describe('getToken', () => {
  it('returns the stored token', async () => {
    await AsyncStorage.setItem('token', 'abc');

    expect(await getToken()).toBe('abc');
  });

  it('returns null when no token is stored', async () => {
    expect(await getToken()).toBeNull();
  });
});

describe('setToken', () => {
  it('stores the token', async () => {
    await setToken('abc');

    expect(await AsyncStorage.getItem('token')).toBe('abc');
  });

  it('leaves guest mode, because the visitor is now signed in', async () => {
    await setGuestMode(true);

    await setToken('abc');

    expect(await getGuestMode()).toBe(false);
  });
});

describe('getStoredUserId', () => {
  let warnLog: jest.SpyInstance;

  beforeEach(() => {
    warnLog = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnLog.mockRestore();
  });

  it('returns the id of the stored user', async () => {
    await AsyncStorage.setItem('token', 'abc');
    await AsyncStorage.setItem('user', JSON.stringify({ id: 'u1' }));

    expect(await getStoredUserId()).toBe('u1');
  });

  it('returns null when there is no token, even with a stored user', async () => {
    await AsyncStorage.setItem('user', JSON.stringify({ id: 'u1' }));

    expect(await getStoredUserId()).toBeNull();
  });

  it('returns null when there is a token but no stored user', async () => {
    await AsyncStorage.setItem('token', 'abc');

    expect(await getStoredUserId()).toBeNull();
  });

  it('returns null when the stored id is not a string', async () => {
    await AsyncStorage.setItem('token', 'abc');
    await AsyncStorage.setItem('user', JSON.stringify({ id: 7 }));

    expect(await getStoredUserId()).toBeNull();
  });

  it('returns null when the stored user is not valid JSON', async () => {
    await AsyncStorage.setItem('token', 'abc');
    await AsyncStorage.setItem('user', 'not json');

    expect(await getStoredUserId()).toBeNull();
  });

  it('clears the session when the stored user is not valid JSON', async () => {
    await AsyncStorage.setItem('token', 'abc');
    await AsyncStorage.setItem('user', 'not json');

    await getStoredUserId();

    expect(await AsyncStorage.getItem('token')).toBeNull();
    expect(await AsyncStorage.getItem('user')).toBeNull();
  });
});

describe('getStoredCompletedLessons', () => {
  it('returns an empty list when nothing is stored', async () => {
    expect(await getStoredCompletedLessons()).toEqual({ lessons: [] });
  });

  it('returns what storeCompletedLessons saved', async () => {
    const lessons: LessonData[] = [
      {
        level: 'Beginner',
        totalCompleted: 2,
        totalLessons: 5,
        userId: 'u1',
        lessonsCompleted: ['l1', 'l2'],
      },
    ];

    await storeCompletedLessons(lessons);

    expect(await getStoredCompletedLessons()).toEqual({ lessons });
  });
});

describe('calculateOverallDataForLevels', () => {
  const lessonCount: LessonCount = {
    Beginner: 10,
    'Basic Elementary': 8,
    Intermediate: 6,
    Advanced: 4,
  };

  const progress = (
    level: string,
    totalCompleted: number,
    totalLessons: number,
  ): LessonData => ({
    level,
    totalCompleted,
    totalLessons,
    userId: 'u1',
    lessonsCompleted: [],
  });

  it('counts the three summary levels from the lesson counts when there is no progress', () => {
    expect(calculateOverallDataForLevels([], lessonCount)).toEqual({
      accumulatedLessons: 20,
      accumulatedCompletedLessons: 0,
    });
  });

  it("prefers a level's own total over the lesson count", () => {
    expect(
      calculateOverallDataForLevels([progress('Beginner', 3, 12)], lessonCount),
    ).toEqual({
      accumulatedLessons: 22,
      accumulatedCompletedLessons: 3,
    });
  });

  it('never counts more completed lessons than the level holds', () => {
    expect(
      calculateOverallDataForLevels([progress('Advanced', 9, 4)], lessonCount),
    ).toEqual({
      accumulatedLessons: 20,
      accumulatedCompletedLessons: 4,
    });
  });

  it('leaves Basic Elementary out of the default summary', () => {
    expect(
      calculateOverallDataForLevels(
        [progress('Basic Elementary', 5, 8)],
        lessonCount,
      ),
    ).toEqual({
      accumulatedLessons: 20,
      accumulatedCompletedLessons: 0,
    });
  });

  it('counts only the levels it is given', () => {
    expect(
      calculateOverallDataForLevels(
        [progress('Basic Elementary', 5, 8)],
        lessonCount,
        ['Basic Elementary'],
      ),
    ).toEqual({
      accumulatedLessons: 8,
      accumulatedCompletedLessons: 5,
    });
  });

  it('counts a level with no progress and no lesson count as 0', () => {
    expect(
      calculateOverallDataForLevels([], {} as LessonCount, ['Beginner']),
    ).toEqual({
      accumulatedLessons: 0,
      accumulatedCompletedLessons: 0,
    });
  });
});

describe('getBaseUrl', () => {
  const envUrl = process.env.EXPO_PUBLIC_BASE_URL;

  beforeEach(() => {
    delete expoExtra['API_URL'];
    delete process.env.EXPO_PUBLIC_BASE_URL;
  });

  afterAll(() => {
    if (envUrl === undefined) {
      delete process.env.EXPO_PUBLIC_BASE_URL;
    } else {
      process.env.EXPO_PUBLIC_BASE_URL = envUrl;
    }
  });

  it('returns the URL from the Expo config', () => {
    expoExtra['API_URL'] = 'https://config.example/api';

    expect(getBaseUrl()).toBe('https://config.example/api');
  });

  it('prefers the Expo config over the environment variable', () => {
    expoExtra['API_URL'] = 'https://config.example/api';
    process.env.EXPO_PUBLIC_BASE_URL = 'https://env.example/api';

    expect(getBaseUrl()).toBe('https://config.example/api');
  });

  it('falls back to the environment variable', () => {
    process.env.EXPO_PUBLIC_BASE_URL = 'https://env.example/api';

    expect(getBaseUrl()).toBe('https://env.example/api');
  });

  it('throws when no URL is configured anywhere', () => {
    expect(() => getBaseUrl()).toThrow('[getBaseUrl] No API URL found');
  });
});

describe('validateSierraLeonePhoneNumber', () => {
  const sierraLeoneError =
    'Sierra Leone numbers must be 9 digits locally starting with 0.';

  it('accepts a local number and normalizes it to 232 form', () => {
    expect(validateSierraLeonePhoneNumber('076123456')).toEqual({
      isValid: true,
      normalized: '23276123456',
      localNumber: '076123456',
    });
  });

  it('accepts a number written with +232', () => {
    expect(validateSierraLeonePhoneNumber('+23276123456')).toEqual({
      isValid: true,
      normalized: '23276123456',
      localNumber: '076123456',
    });
  });

  it('accepts a number written with 232 and no plus', () => {
    expect(validateSierraLeonePhoneNumber('23276123456')).toEqual({
      isValid: true,
      normalized: '23276123456',
      localNumber: '076123456',
    });
  });

  it('ignores spaces, dashes and brackets', () => {
    expect(validateSierraLeonePhoneNumber(' (076) 123-456 ')).toEqual({
      isValid: true,
      normalized: '23276123456',
      localNumber: '076123456',
    });
  });

  it('accepts the lowest network prefix, 11', () => {
    expect(validateSierraLeonePhoneNumber('011123456').isValid).toBe(true);
  });

  it('rejects a local number whose prefix is below 11', () => {
    expect(validateSierraLeonePhoneNumber('010123456')).toEqual({
      isValid: false,
      normalized: '',
      localNumber: '010123456',
      error: sierraLeoneError,
    });
  });

  it('rejects a +232 number whose prefix is below 11', () => {
    expect(validateSierraLeonePhoneNumber('+23205123456')).toEqual({
      isValid: false,
      normalized: '',
      localNumber: '005123456',
      error: sierraLeoneError,
    });
  });

  it('asks for a number when the input is empty', () => {
    expect(validateSierraLeonePhoneNumber('')).toEqual({
      isValid: false,
      normalized: '',
      localNumber: '',
      error: 'Phone number is required.',
    });
  });

  it('asks for a number when the input holds no digits', () => {
    expect(validateSierraLeonePhoneNumber('abc').error).toBe(
      'Phone number is required.',
    );
  });

  it('rejects a number shorter than 7 digits', () => {
    const result = validateSierraLeonePhoneNumber('123456');

    expect(result.isValid).toBe(false);
    expect(result.error).toContain('Enter a valid international phone number.');
  });

  it('rejects a number longer than 15 digits', () => {
    const result = validateSierraLeonePhoneNumber('1234567890123456');

    expect(result.isValid).toBe(false);
    expect(result.error).toContain('Enter a valid international phone number.');
  });

  it('accepts a foreign number and strips its formatting', () => {
    expect(validateSierraLeonePhoneNumber('+44 7911 123456')).toEqual({
      isValid: true,
      normalized: '447911123456',
      localNumber: '',
    });
  });

  it('accepts a 7 digit number, the shortest international length', () => {
    expect(validateSierraLeonePhoneNumber('1234567').isValid).toBe(true);
  });

  it('accepts a 15 digit number, the longest international length', () => {
    expect(validateSierraLeonePhoneNumber('123456789012345').isValid).toBe(
      true,
    );
  });
});

describe('validatePhoneNumber', () => {
  it('is the Sierra Leone validator under its general name', () => {
    expect(validatePhoneNumber).toBe(validateSierraLeonePhoneNumber);
  });
});

describe('normalizePhoneNumber', () => {
  it('returns the 232 form of a valid Sierra Leone number', () => {
    expect(normalizePhoneNumber('076 123 456')).toBe('23276123456');
  });

  it('returns the digits of a valid foreign number', () => {
    expect(normalizePhoneNumber('+44 7911 123456')).toBe('447911123456');
  });

  it('returns only the digits of a number that is not valid', () => {
    expect(normalizePhoneNumber('12-34')).toBe('1234');
  });
});
