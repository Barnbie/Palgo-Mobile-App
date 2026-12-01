import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

const COLORS = ['#10B981', '#2563EB', '#F59E0B', '#EF4444', '#8B5CF6', '#34D399'];

/** The glossy green tick used for every "done" screen: pops in with a little confetti. */
export function DoneBadge({ size = 110, celebrate = true }) {
  const pop = useRef(new Animated.Value(celebrate ? 0 : 1)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const pieces = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const angle = (i / 16) * Math.PI * 2 + (i % 3) * 0.2;
        const reach = size * (0.75 + ((i * 37) % 10) / 20);
        return {
          dx: Math.cos(angle) * reach,
          dy: Math.sin(angle) * reach - size * 0.15,
          color: COLORS[i % COLORS.length],
          w: 6 + (i % 3) * 2,
          h: 9 + (i % 2) * 3,
          spin: (i % 2 ? 1 : -1) * (180 + i * 20),
        };
      }),
    [size],
  );

  useEffect(() => {
    if (!celebrate) return;
    Animated.sequence([
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 90, useNativeDriver: true }),
    ]).start();
    Animated.timing(burst, {
      toValue: 1,
      duration: 1100,
      delay: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [celebrate, pop, burst]);

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {celebrate &&
        pieces.map((piece, index) => (
          <Animated.View
            key={index}
            pointerEvents="none"
            style={{
              position: 'absolute',
              width: piece.w,
              height: piece.h,
              borderRadius: 2,
              backgroundColor: piece.color,
              opacity: burst.interpolate({
                inputRange: [0, 0.15, 0.8, 1],
                outputRange: [0, 1, 1, 0],
              }),
              transform: [
                {
                  translateX: burst.interpolate({ inputRange: [0, 1], outputRange: [0, piece.dx] }),
                },
                {
                  translateY: burst.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, piece.dy + size * 0.45],
                  }),
                },
                {
                  rotate: burst.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0deg', `${piece.spin}deg`],
                  }),
                },
              ],
            }}
          />
        ))}
      <Animated.View style={{ transform: [{ scale: pop }] }}>
        <Svg width={size} height={size} viewBox="0 0 140 140">
          <Defs>
            <LinearGradient id="dbBody" x1="0.1" y1="0" x2="0.9" y2="1">
              <Stop offset="0" stopColor="#4ADE9F" />
              <Stop offset="0.55" stopColor="#10B981" />
              <Stop offset="1" stopColor="#047857" />
            </LinearGradient>
            <LinearGradient id="dbShine" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.55" />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </LinearGradient>
            <LinearGradient id="dbTick" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" />
              <Stop offset="1" stopColor="#D1FAE5" />
            </LinearGradient>
          </Defs>
          <G rotation="-8" origin="70, 70">
            <Rect x="22" y="26" width="100" height="100" rx="42" fill="#064E3B" opacity="0.28" />
            <Rect x="18" y="16" width="104" height="104" rx="44" fill="url(#dbBody)" />
            <Rect x="26" y="20" width="88" height="46" rx="34" fill="url(#dbShine)" />
            <Path
              d="M44 73 L62 91 L100 48"
              stroke="#065F46"
              strokeOpacity="0.35"
              strokeWidth="17"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              transform="translate(2 4)"
            />
            <Path
              d="M44 73 L62 91 L100 48"
              stroke="url(#dbTick)"
              strokeWidth="16"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </G>
        </Svg>
      </Animated.View>
    </View>
  );
}
