/** Loading rows with the same line boxes as GlassChatList's chat rows. */

import { View, StyleSheet } from "react-native";
import { SkeletonBox, SkeletonRows } from "./SkeletonBase";

export function ChatListSkeleton({ count }: { count: number }) {
  return (
    <SkeletonRows count={count} testID="chat-list-skeleton">
      <View style={styles.info}>
        <SkeletonBox width="70%" height={16} style={styles.title} />
        <SkeletonBox width="90%" height={14} style={styles.preview} />
        <View style={styles.meta}>
          <SkeletonBox width={88} height={12} />
          <SkeletonBox width={80} height={18} borderRadius={9} />
        </View>
      </View>
      <SkeletonBox width={10} height={16} style={styles.chevron} />
    </SkeletonRows>
  );
}

// Block height plus margins equals the row's line height plus its margin.
const styles = StyleSheet.create({
  info: {
    flex: 1,
  },
  title: {
    marginTop: 3,
    marginBottom: 3 + 4,
  },
  preview: {
    marginTop: 3,
    marginBottom: 3 + 8,
  },
  meta: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  chevron: {
    marginLeft: 12,
  },
});
