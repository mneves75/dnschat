import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useTranslation } from "../../src/i18n";

export default function TabsLayout() {
  const { t } = useTranslation();

  // No labelStyle color override: iOS applies the accent tint to the selected
  // tab and the secondary (gray) color to unselected tabs automatically. Forcing
  // a single gray color defeated the selected-state accent, hiding which tab is
  // active (HIG "recognition over recall").
  //
  // Android icons are vectors in android/app/src/main/res/drawable. The `md` names
  // crash the app at launch without expo-symbols, which brings a 19 MB font set.
  return (
    <NativeTabs>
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
