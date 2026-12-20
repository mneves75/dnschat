import React from "react";
import Svg, { Circle, Path } from "react-native-svg";
import { useImessagePalette } from "../../ui/theme/imessagePalette";

interface PlusIconProps {
  size?: number;
  color?: string;
}

export function PlusIcon({ size = 24, color = "#FFFFFF" }: PlusIconProps) {
  const palette = useImessagePalette();

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="11" fill={palette.accentTint} />
      <Path
        d="M12 7v10M7 12h10"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </Svg>
  );
}
