import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LottieView from 'lottie-react-native';

const logoAnim = require('../assets/json/logoanimation.json');

// The animation runs 5.4s. If its finish event never arrives, open the app anyway.
const FALLBACK_MS = 7000;

const LAST_SHOWN_KEY = 'splash_last_shown';

interface Props {
  onDone: () => void;
}

// Plays once per calendar day on this phone; later opens go straight to the app.
export default function AnimatedSplashScreen({ onDone }: Props) {
  const [play, setPlay] = useState(false);

  useEffect(() => {
    const timer = setTimeout(onDone, FALLBACK_MS);
    const today = new Date().toDateString();
    AsyncStorage.getItem(LAST_SHOWN_KEY)
      .then(last => {
        if (last === today) {
          onDone();
          return;
        }
        setPlay(true);
        return AsyncStorage.setItem(LAST_SHOWN_KEY, today);
      })
      .catch(() => setPlay(true));
    return () => clearTimeout(timer);
    // Run once on mount: onDone is a new function on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.container} accessible accessibilityLabel="NestHR">
      {play && (
        <LottieView
          source={logoAnim}
          autoPlay
          loop={false}
          resizeMode="contain"
          onAnimationFinish={onDone}
          onAnimationFailure={onDone}
          style={styles.animation}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  animation: {
    width: '100%',
    maxWidth: 420,
    aspectRatio: 1,
  },
});
