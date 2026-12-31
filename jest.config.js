/** @type {import('jest').Config} */
module.exports = {
  preset: undefined,
  testEnvironment: "node",
  roots: ["<rootDir>"],
  testMatch: ["<rootDir>/__tests__/**/*.spec.(ts|tsx|js)"],
  transform: {
    "^.+\\.(ts|tsx)$": [
      "ts-jest",
      { tsconfig: "<rootDir>/tsconfig.test.json" },
    ],
    // fast-check 5 ships only ES modules, which Jest cannot require as-is.
    "/node_modules/(fast-check|pure-rand)/.+\\.js$": [
      "ts-jest",
      {
        tsconfig: { allowJs: true, isolatedModules: true, module: "commonjs" },
      },
    ],
  },
  transformIgnorePatterns: [
    "/node_modules/(?!(\\.pnpm|fast-check|pure-rand)/)",
    "/node_modules/\\.pnpm/(?!(fast-check|pure-rand)@)",
  ],
  moduleNameMapper: {
    "^react-native$": "<rootDir>/__tests__/mocks/react-native.js",
    "^react-native-reanimated$":
      "<rootDir>/__tests__/mocks/react-native-reanimated.js",
    "^react-native-worklets$":
      "<rootDir>/__tests__/mocks/react-native-worklets.js",
    "^react-native-safe-area-context$":
      "<rootDir>/__tests__/mocks/react-native-safe-area-context.js",
    "^react-native-svg$": "<rootDir>/__tests__/mocks/react-native-svg.js",
    "^@expo/ui/community/menu$":
      "<rootDir>/__tests__/mocks/expo-ui-community-menu.js",
    "^@expo/ui/community/bottom-sheet$":
      "<rootDir>/__tests__/mocks/expo-ui-community-bottom-sheet.js",
    "^react-native-udp$": "<rootDir>/__tests__/mocks/react-native-udp.js",
    "^react-native-tcp-socket$":
      "<rootDir>/__tests__/mocks/react-native-tcp-socket.js",
    "^expo-localization$": "<rootDir>/__tests__/mocks/expo-localization.js",
    "^expo-haptics$": "<rootDir>/__tests__/mocks/expo-haptics.js",
    "^expo-constants$": "<rootDir>/__tests__/mocks/expo-constants.js",
    "^expo-router$": "<rootDir>/__tests__/mocks/expo-router.js",
    "^expo-router/react-navigation$":
      "<rootDir>/__tests__/mocks/expo-router-react-navigation.js",
    "\\.xml$": "<rootDir>/__tests__/mocks/fileMock.js",
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  moduleFileExtensions: ["ts", "tsx", "js", "jsx", "json", "node"],
  setupFiles: ["<rootDir>/__tests__/setup.jest.js"],
};
