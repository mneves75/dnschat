/** Loading rows with the same line boxes as GlassChatList's chat rows. */

import { View, StyleSheet } from "react-native";
import { useTypography } from "../../ui/hooks/useTypography";
import { SkeletonBox, SkeletonLine, SkeletonRows } from "./SkeletonBase";

export function ChatListSkeleton({ count }: { count: number }) {
  const typography = useTypography();

  return (
    <SkeletonRows count={count} testID="chat-list-skeleton">
      <View style={styles.info}>
        <SkeletonLine
          width="70%"
          textStyle={typography.headline}
          style={styles.title}
        />
        <SkeletonLine
          width="90%"
          textStyle={typography.subheadline}
          style={styles.preview}
        />
        <View style={styles.meta}>
          <SkeletonLine width={88} textStyle={typography.caption1} />
          <SkeletonLine
            width={80}
            textStyle={styles.badgeText}
            style={styles.badge}
          />
        </View>
      </View>
      <SkeletonBox width={10} height={16} style={styles.chevron} />
    </SkeletonRows>
  );
}

const styles = StyleSheet.create({
  info: {
    flex: 1,
  },
  title: {
    marginBottom: 4,
  },
  preview: {
    marginBottom: 8,
  },
  meta: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  badge: {
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 14,
  },
  chevron: {
    marginLeft: 12,
  },
});
