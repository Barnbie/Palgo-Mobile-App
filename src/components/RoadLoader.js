import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { colors } from '../theme';
import { Text } from './ThemedText';

const TRACK = 200;
const SIZE = 54;

function Walker({ step, color }) {
  // Two poses of a person walking while carrying a parcel.
  const legs = step
    ? [
        [32, 38, 24, 55],
        [32, 38, 41, 54],
      ]
    : [
        [32, 38, 29, 55],
        [32, 38, 36, 55],
      ];
  return (
    <Svg width={SIZE} height={SIZE} viewBox="0 0 64 64">
      <Circle cx={32} cy={12} r={6.5} fill={color} />
      <Line x1={32} y1={19} x2={32} y2={38} stroke={color} strokeWidth={5} strokeLinecap="round" />
      {legs.map(([x1, y1, x2, y2], index) => (
        <Line
          key={index}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={color}
          strokeWidth={4.5}
          strokeLinecap="round"
        />
      ))}
      <Line x1={32} y1={23} x2={42} y2={30} stroke={color} strokeWidth={4} strokeLinecap="round" />
      <G>
        <Rect x={40} y={25} width={14} height={13} rx={2} fill="#F59E0B" />
        <Path d="M47 25 V38" stroke="#B45309" strokeWidth={1.6} />
        <Path d="M40 31 H54" stroke="#B45309" strokeWidth={1.6} />
      </G>
    </Svg>
  );
}

/** Loading indicator: a person walking along a line, carrying a parcel. */
export function RoadLoader({ label = 'Loading…', style }) {
  const x = useRef(new Animated.Value(0)).current;
  const [step, setStep] = useState(false);
  const [dots, setDots] = useState(0);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: 1,
        duration: 2600,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    const stride = setInterval(() => setStep((value) => !value), 260);
    const dotTimer = setInterval(() => setDots((value) => (value + 1) % 3), 450);
    return () => {
      loop.stop();
      clearInterval(stride);
      clearInterval(dotTimer);
    };
  }, [x]);

  const translateX = x.interpolate({ inputRange: [0, 1], outputRange: [-SIZE, TRACK] });

  return (
    <View style={[{ alignItems: 'center', marginTop: 48 }, style]}>
      <View style={{ width: TRACK, height: SIZE + 6, overflow: 'hidden' }}>
        <Animated.View
          style={{ position: 'absolute', left: 0, top: 0, transform: [{ translateX }] }}
        >
          <Walker step={step} color={colors.blue} />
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
            opacity: 0.6,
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
