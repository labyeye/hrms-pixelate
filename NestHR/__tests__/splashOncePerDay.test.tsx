import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStore[k] = v;
    }),
  },
}));
jest.mock('lottie-react-native', () => ({
  __esModule: true,
  default: 'LottieView',
}));

import AnimatedSplashScreen from '../src/screens/AnimatedSplashScreen';

async function open() {
  const onDone = jest.fn();
  let tree: any;
  await act(async () => {
    tree = renderer.create(<AnimatedSplashScreen onDone={onDone} />);
  });
  const played = tree.root.findAllByType('LottieView').length > 0;
  await act(async () => tree.unmount());
  return { played, skipped: onDone.mock.calls.length > 0 };
}

test('splash plays on the first open of each day only', async () => {
  expect(await open()).toEqual({ played: true, skipped: false });
  expect(await open()).toEqual({ played: false, skipped: true });
  mockStore.splash_last_shown = new Date(Date.now() - 864e5).toDateString();
  expect(await open()).toEqual({ played: true, skipped: false });
});
