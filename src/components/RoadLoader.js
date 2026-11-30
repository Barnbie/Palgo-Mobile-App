import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { colors } from '../theme';
import { Text } from './ThemedText';
import { ErrandsBikeIcon } from './icons';

const TRACK = 190;
const BIKE = 34;

/** Loading indicator: a delivery moped riding along a straight road. */
export function RoadLoader({ label = 'Loading…', style }) {
  const x = useRef(new Animated.Value(0)).current;
  const [dots, setDots] = useState(0);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: 1,
        duration: 1800,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    const timer = setInterval(() => setDots((d) => (d + 1) % 3), 450);
    return () => {
      loop.stop();
      clearInterval(timer);
    };
  }, [x]);

  const translateX = x.interpolate({ inputRange: [0, 1], outputRange: [0, TRACK - BIKE] });
  const bob = x.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, -2, 0, -2, 0],
  });

  return (
    <View style={[{ alignItems: 'center', marginTop: 40 }, style]}>
      <View style={{ width: TRACK, height: BIKE + 6 }}>
        <Animated.View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: [{ translateX }, { translateY: bob }],
          }}
        >
          <ErrandsBikeIcon size={BIKE} color={colors.blue} />
        </Animated.View>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 2,
            height: 3,
            borderRadius: 2,
            backgroundColor: colors.line || colors.muted,
            opacity: 0.5,
          }}
        />
      </View>
      <Text style={{ color: colors.muted, fontSize: 13, marginTop: 10 }}>
        {label.replace('…', '')}
        {'.'.repeat(dots + 1)}
      </Text>
    </View>
  );
}
