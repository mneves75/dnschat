/** Loading rows with the same line boxes as the Logs screen's query rows. */

import { View, StyleSheet } from "react-native";
import { SkeletonBox, SkeletonRows } from "./SkeletonBase";

export function LogsSkeleton({ count }: { count: number }) {
  return (
    <SkeletonRows count={count} testID="logs-skeleton">
      <View style={styles.info}>
        <SkeletonBox width="80%" height={14} style={styles.query} />
        <View style={styles.meta}>
          <SkeletonBox width={60} height={12} />
          <SkeletonBox width={50} height={20} borderRadius={6} />
          <SkeletonBox width={40} height={12} />
        </View>
      </View>
      <SkeletonBox width={32} height={32} borderRadius={16} />
    </SkeletonRows>
  );
}

// Block height plus margins equals the row's line height plus its margin.
const styles = StyleSheet.create({
  info: {
    flex: 1,
    marginRight: 12,
  },
  query: {
    marginTop: 3,
    marginBottom: 3 + 8,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});
