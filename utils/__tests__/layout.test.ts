import {
  getHeroImageSize,
  getHorizontalPadding,
  getOtpCellSize,
  isTabletLayout,
  LARGE_TABLET_BREAKPOINT,
  TABLET_BREAKPOINT,
} from '@/utils/layout';

describe('isTabletLayout', () => {
  it('is false for a phone in portrait', () => {
    expect(isTabletLayout(390, 844)).toBe(false);
  });

  it('is false for a phone in landscape, where only the width is large', () => {
    expect(isTabletLayout(844, 390)).toBe(false);
  });

  it('is true when the shorter side reaches the tablet breakpoint', () => {
    expect(isTabletLayout(TABLET_BREAKPOINT, 1024)).toBe(true);
  });

  it('is false one pixel below the tablet breakpoint', () => {
    expect(isTabletLayout(TABLET_BREAKPOINT - 1, 1024)).toBe(false);
  });
});

describe('getHorizontalPadding', () => {
  it('returns the phone padding below the tablet breakpoint', () => {
    expect(getHorizontalPadding(TABLET_BREAKPOINT - 1)).toBe(20);
  });

  it('returns the tablet padding at the tablet breakpoint', () => {
    expect(getHorizontalPadding(TABLET_BREAKPOINT)).toBe(32);
  });

  it('returns the large tablet padding at the large breakpoint', () => {
    expect(getHorizontalPadding(LARGE_TABLET_BREAKPOINT)).toBe(40);
  });
});

describe('getHeroImageSize', () => {
  it('returns the phone size below the tablet breakpoint', () => {
    expect(getHeroImageSize(TABLET_BREAKPOINT - 1)).toBe(160);
  });

  it('returns the tablet size at the tablet breakpoint', () => {
    expect(getHeroImageSize(TABLET_BREAKPOINT)).toBe(200);
  });

  it('returns the large tablet size at the large breakpoint', () => {
    expect(getHeroImageSize(LARGE_TABLET_BREAKPOINT)).toBe(220);
  });
});

describe('getOtpCellSize', () => {
  it('returns the smallest cell on a narrow phone', () => {
    expect(getOtpCellSize(389)).toBe(44);
  });

  it('returns the regular cell on a phone 390 wide or more', () => {
    expect(getOtpCellSize(390)).toBe(50);
  });

  it('returns the tablet cell at the tablet breakpoint', () => {
    expect(getOtpCellSize(TABLET_BREAKPOINT)).toBe(64);
  });

  it('returns the large tablet cell at the large breakpoint', () => {
    expect(getOtpCellSize(LARGE_TABLET_BREAKPOINT)).toBe(72);
  });
});
