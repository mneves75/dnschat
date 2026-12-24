import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Platform } from "react-native";
import { useTranslation } from "../../src/i18n";
import { useImessagePalette } from "../../src/ui/theme/imessagePalette";

export default function TabsLayout() {
  const { t } = useTranslation();
  const palette = useImessagePalette();

  // No labelStyle color override: iOS applies the accent tint to the selected
  // tab and the secondary (gray) color to unselected tabs automatically. Forcing
  // a single gray color defeated the selected-state accent, hiding which tab is
  // active (HIG "recognition over recall").
  //
  // Android icons are vectors in android/app/src/main/res/drawable. The `md` names
  // crash the app at launch without expo-symbols, which brings a 19 MB font set.
  //
  // Android's default colors follow the system theme and wallpaper, so an app set to
  // dark kept a light bar. iOS already follows the theme chosen in the app.
  const androidColors = Platform.OS === "android" && {
    backgroundColor: palette.backgroundSecondary,
    iconColor: { default: palette.textSecondary, selected: palette.accentText },
    labelStyle: {
      default: { color: palette.textSecondary },
      selected: { color: palette.accentText },
    },
    indicatorColor: palette.highlight,
    rippleColor: palette.highlight,
  };

  return (
    <NativeTabs {...androidColors}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon
          sf="bubble.left.and.bubble.right.fill"
          drawable="tab_chat"
        />
        <NativeTabs.Trigger.Label>
          {t("navigation.tabs.chat")}
        </NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="logs">
        <NativeTabs.Trigger.Icon
          sf="list.bullet.rectangle"
          drawable="tab_logs"
        />
        <NativeTabs.Trigger.Label>
          {t("navigation.tabs.logs")}
        </NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="about">
        <NativeTabs.Trigger.Icon sf="info.circle.fill" drawable="tab_about" />
        <NativeTabs.Trigger.Label>
          {t("navigation.tabs.about")}
        </NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
