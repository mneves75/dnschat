import React from "react";
import Svg, { Path } from "react-native-svg";

interface SendIconProps {
  size?: number;
  isActive?: boolean;
}

export function SendIcon({ size = 24, isActive = true }: SendIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 8v8M8 12l4-4 4 4"
        stroke="#FFFFFF"
        opacity={isActive ? 1 : 0.55}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
