/** Loading rows with the same line boxes as the Logs screen's query rows. */

import { View, StyleSheet } from "react-native";
import { SkeletonBox, SkeletonLine, SkeletonRows } from "./SkeletonBase";

export function LogsSkeleton({ count }: { count: number }) {
  return (
    <SkeletonRows count={count} testID="logs-skeleton">
      <View style={styles.info}>
        <SkeletonLine
          width="80%"
          textStyle={styles.queryText}
          style={styles.query}
        />
        <View style={styles.meta}>
          <SkeletonLine width={60} textStyle={styles.metaText} />
          <SkeletonLine
            width={50}
            textStyle={styles.methodText}
            style={styles.method}
          />
          <SkeletonLine width={40} textStyle={styles.metaText} />
        </View>
      </View>
      <SkeletonBox
        width={32}
        height={32}
        borderRadius={16}
        style={styles.status}
      />
    </SkeletonRows>
  );
}

const styles = StyleSheet.create({
  info: {
    flex: 1,
    marginRight: 12,
  },
  query: {
    marginBottom: 8,
  },
  queryText: {
    fontSize: 16,
    lineHeight: 20,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metaText: {
    fontSize: 14,
  },
  method: {
    paddingVertical: 2,
  },
  methodText: {
    fontSize: 12,
    lineHeight: 16,
  },
  status: {
    alignSelf: "flex-start",
  },
});
