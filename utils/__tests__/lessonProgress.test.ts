import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  clearAllLessonPositions,
  clearLessonSessionState,
  getLessonPosition,
  markLessonCompleted,
  saveLessonPosition,
} from '@/utils/lessonProgress';

const storageFailure = new Error('storage unavailable');
let errorLog: jest.SpyInstance;

const seed = async (entries: Record<string, string>) => {
  await AsyncStorage.multiSet(Object.entries(entries));
};

const storedKeys = async () => [...(await AsyncStorage.getAllKeys())].sort();

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  errorLog.mockRestore();
});

describe('saveLessonPosition', () => {
  it('stores the position under the lesson key', async () => {
    await saveLessonPosition('l1', 12.5);

    expect(await AsyncStorage.getItem('lesson_l1_position')).toBe('12.5');
  });

  it('logs and does not throw when storage fails', async () => {
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(storageFailure);

    await expect(saveLessonPosition('l1', 3)).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      'Error saving lesson position:',
      storageFailure,
    );
  });
});

describe('getLessonPosition', () => {
  it('returns the stored position as a number', async () => {
    await seed({ lesson_l1_position: '12.5' });

    expect(await getLessonPosition('l1')).toBe(12.5);
  });

  it('returns 0 when the lesson has no stored position', async () => {
    expect(await getLessonPosition('l1')).toBe(0);
  });

  it('returns 0 and logs when storage fails', async () => {
    jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(storageFailure);

    expect(await getLessonPosition('l1')).toBe(0);
    expect(errorLog).toHaveBeenCalledWith(
      'Error getting lesson position:',
      storageFailure,
    );
  });
});

describe('markLessonCompleted', () => {
  const completed = (lessons: object[]) => JSON.stringify({ lessons });

  it('removes the saved position of the lesson', async () => {
    await seed({ lesson_l1_position: '8' });

    await markLessonCompleted('l1');

    expect(await AsyncStorage.getItem('lesson_l1_position')).toBeNull();
  });

  it('adds one to the completed count of the matching lesson', async () => {
    await seed({
      completedLesson: completed([{ lessonId: 'l1', totalCompleted: 2 }]),
    });

    await markLessonCompleted('l1');

    expect(await AsyncStorage.getItem('completedLesson')).toBe(
      completed([{ lessonId: 'l1', totalCompleted: 3 }]),
    );
  });

  it('leaves the other lessons untouched', async () => {
    await seed({
      completedLesson: completed([
        { lessonId: 'l1', totalCompleted: 2 },
        { lessonId: 'l2', totalCompleted: 5 },
      ]),
    });

    await markLessonCompleted('l1');

    expect(await AsyncStorage.getItem('completedLesson')).toBe(
      completed([
        { lessonId: 'l1', totalCompleted: 3 },
        { lessonId: 'l2', totalCompleted: 5 },
      ]),
    );
  });

  // The app stores this list keyed by level (see `LessonData` in
  // utils/index.ts), with no `lessonId` on an entry, so today the count above
  // never moves for real data. This test pins that, so whoever fixes the
  // matching has a test to change.
  it('leaves a list keyed by level, the shape the app stores, unchanged', async () => {
    const storedByLevel = completed([
      {
        level: 'Beginner',
        totalCompleted: 2,
        totalLessons: 5,
        userId: 'u1',
        lessonsCompleted: ['l0'],
      },
    ]);
    await seed({ completedLesson: storedByLevel });

    await markLessonCompleted('l1');

    expect(await AsyncStorage.getItem('completedLesson')).toBe(storedByLevel);
  });

  it('writes no completed list when none was stored', async () => {
    await markLessonCompleted('l1');

    expect(await AsyncStorage.getItem('completedLesson')).toBeNull();
  });

  it('logs and does not throw when the stored list is not valid JSON', async () => {
    await seed({ completedLesson: 'not json' });

    await expect(markLessonCompleted('l1')).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      'Error marking lesson as completed:',
      expect.any(SyntaxError),
    );
  });
});

describe('clearAllLessonPositions', () => {
  it('removes positions, last selections and the completed list', async () => {
    await seed({
      lesson_l1_position: '4',
      lesson_gesture_position_l1: '2',
      lesson_last_selected_beginner: 'l1',
      completedLesson: '{"lessons":[]}',
    });

    await clearAllLessonPositions();

    expect(await storedKeys()).toEqual([]);
  });

  it('keeps keys that are not lesson tracking', async () => {
    await seed({ token: 'abc', lesson_l1_position: '4' });

    await clearAllLessonPositions();

    expect(await storedKeys()).toEqual(['token']);
  });

  it('logs and does not throw when storage fails', async () => {
    jest.mocked(AsyncStorage.getAllKeys).mockRejectedValueOnce(storageFailure);

    await expect(clearAllLessonPositions()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      'Error clearing lesson positions:',
      storageFailure,
    );
  });
});

describe('clearLessonSessionState', () => {
  it('removes positions, last selections and the resume marker', async () => {
    await seed({
      lesson_l1_position: '4',
      lesson_last_selected_beginner: 'l1',
      lesson_last_resume: 'l1',
    });

    await clearLessonSessionState();

    expect(await storedKeys()).toEqual([]);
  });

  it('keeps the completed list and unrelated keys', async () => {
    await seed({
      token: 'abc',
      completedLesson: '{"lessons":[]}',
      lesson_l1_position: '4',
    });

    await clearLessonSessionState();

    expect(await storedKeys()).toEqual(['completedLesson', 'token']);
  });

  it('removes nothing when there is no session state', async () => {
    await seed({ token: 'abc' });

    await clearLessonSessionState();

    expect(AsyncStorage.multiRemove).not.toHaveBeenCalled();
  });

  it('logs and does not throw when storage fails', async () => {
    jest.mocked(AsyncStorage.getAllKeys).mockRejectedValueOnce(storageFailure);

    await expect(clearLessonSessionState()).resolves.toBeUndefined();
    expect(errorLog).toHaveBeenCalledWith(
      'Error clearing lesson session state:',
      storageFailure,
    );
  });
});
