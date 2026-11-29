import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  completeOnboarding,
  getLegacyOnboardingComplete,
  hasCompletedOnboardingForUser,
  shouldShowOnboarding,
} from '@/utils/onboarding';

const LEGACY_KEY = 'hasOnboarded';
const userKey = (userId: string) => `hasOnboarded:user:${userId}`;

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('getLegacyOnboardingComplete', () => {
  it('is false when nothing is stored', async () => {
    expect(await getLegacyOnboardingComplete()).toBe(false);
  });

  it('is true when the device-wide flag is stored', async () => {
    await AsyncStorage.setItem(LEGACY_KEY, 'true');

    expect(await getLegacyOnboardingComplete()).toBe(true);
  });
});

describe('hasCompletedOnboardingForUser', () => {
  it('is true when that user has finished onboarding', async () => {
    await AsyncStorage.setItem(userKey('u1'), 'true');

    expect(await hasCompletedOnboardingForUser('u1')).toBe(true);
  });

  it('falls back to the device-wide flag for a user with no flag', async () => {
    await AsyncStorage.setItem(LEGACY_KEY, 'true');

    expect(await hasCompletedOnboardingForUser('u1')).toBe(true);
  });

  it('is false when neither flag is stored', async () => {
    expect(await hasCompletedOnboardingForUser('u1')).toBe(false);
  });

  it("does not count another user's flag", async () => {
    await AsyncStorage.setItem(userKey('u2'), 'true');

    expect(await hasCompletedOnboardingForUser('u1')).toBe(false);
  });
});

describe('shouldShowOnboarding', () => {
  it('shows onboarding to a signed-in user who has not finished it', async () => {
    expect(await shouldShowOnboarding('u1', false)).toBe(true);
  });

  it('skips onboarding for a signed-in user who has finished it', async () => {
    await AsyncStorage.setItem(userKey('u1'), 'true');

    expect(await shouldShowOnboarding('u1', false)).toBe(false);
  });

  it('shows onboarding to a guest on a fresh device', async () => {
    expect(await shouldShowOnboarding(null, true)).toBe(true);
  });

  it('skips onboarding for a guest once the device has seen it', async () => {
    await AsyncStorage.setItem(LEGACY_KEY, 'true');

    expect(await shouldShowOnboarding(null, true)).toBe(false);
  });

  it('shows onboarding to a signed-out visitor on a fresh device', async () => {
    expect(await shouldShowOnboarding(null, false)).toBe(true);
  });

  it('skips onboarding for a signed-out visitor once the device has seen it', async () => {
    await AsyncStorage.setItem(LEGACY_KEY, 'true');

    expect(await shouldShowOnboarding(null, false)).toBe(false);
  });
});

describe('completeOnboarding', () => {
  it('stores the device-wide flag when there is no user', async () => {
    await completeOnboarding(null);

    expect(await AsyncStorage.getItem(LEGACY_KEY)).toBe('true');
  });

  it('stores no user flag when there is no user', async () => {
    await completeOnboarding(null);

    expect(await AsyncStorage.getAllKeys()).toEqual([LEGACY_KEY]);
  });

  it('stores both the device-wide flag and the user flag for a user', async () => {
    await completeOnboarding('u1');

    expect(await AsyncStorage.getItem(LEGACY_KEY)).toBe('true');
    expect(await AsyncStorage.getItem(userKey('u1'))).toBe('true');
  });
});
