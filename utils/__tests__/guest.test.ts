import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  clearGuestMode,
  enterGuestMode,
  getGuestMode,
  GUEST_MODE_KEY,
  setGuestMode,
} from '@/utils/guest';

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

describe('getGuestMode', () => {
  it('is false when nothing is stored', async () => {
    expect(await getGuestMode()).toBe(false);
  });

  it('is true when the flag is stored as "true"', async () => {
    await AsyncStorage.setItem(GUEST_MODE_KEY, 'true');

    expect(await getGuestMode()).toBe(true);
  });

  it('is false when the flag holds any other value', async () => {
    await AsyncStorage.setItem(GUEST_MODE_KEY, 'yes');

    expect(await getGuestMode()).toBe(false);
  });

  it('is false when storage cannot be read', async () => {
    jest
      .mocked(AsyncStorage.getItem)
      .mockRejectedValueOnce(new Error('storage unavailable'));

    expect(await getGuestMode()).toBe(false);
  });
});

describe('setGuestMode', () => {
  it('stores the flag when turned on', async () => {
    await setGuestMode(true);

    expect(await AsyncStorage.getItem(GUEST_MODE_KEY)).toBe('true');
  });

  it('removes the flag when turned off', async () => {
    await AsyncStorage.setItem(GUEST_MODE_KEY, 'true');

    await setGuestMode(false);

    expect(await AsyncStorage.getItem(GUEST_MODE_KEY)).toBeNull();
  });
});

describe('clearGuestMode', () => {
  it('removes the flag', async () => {
    await AsyncStorage.setItem(GUEST_MODE_KEY, 'true');

    await clearGuestMode();

    expect(await AsyncStorage.getItem(GUEST_MODE_KEY)).toBeNull();
  });
});

describe('enterGuestMode', () => {
  it('turns guest mode on', async () => {
    await enterGuestMode();

    expect(await getGuestMode()).toBe(true);
  });

  it('signs out any stored account', async () => {
    await AsyncStorage.setItem('token', 'abc');
    await AsyncStorage.setItem('user', JSON.stringify({ id: 'u1' }));

    await enterGuestMode();

    expect(await AsyncStorage.getItem('token')).toBeNull();
    expect(await AsyncStorage.getItem('user')).toBeNull();
  });
});
