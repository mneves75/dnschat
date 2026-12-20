import { Easing } from "react-native-reanimated";
import type {
  WithSpringConfig,
  WithTimingConfig,
} from "react-native-reanimated";

export const SpringConfig = {
  gentle: {
    damping: 20,
    stiffness: 100,
    mass: 1,
    overshootClamping: false,
  } as WithSpringConfig,

  bouncy: {
    damping: 12,
    stiffness: 180,
    mass: 1,
    overshootClamping: false,
  } as WithSpringConfig,

  stiff: {
    damping: 20,
    stiffness: 200,
    mass: 1,
    overshootClamping: true,
  } as WithSpringConfig,

  /** Critically damped press spring; never overshoots above 1.0. */
  press: {
    damping: 20,
    stiffness: 300,
    mass: 1,
    overshootClamping: true,
  } as WithSpringConfig,
};

export const TimingConfig = {
  quick: {
    duration: 200,
    easing: Easing.out(Easing.cubic),
  } as WithTimingConfig,

  normal: {
    duration: 300,
    easing: Easing.out(Easing.cubic),
  } as WithTimingConfig,
};

export const buttonPressScale = 0.96;

export const shimmerDuration = 1500;
