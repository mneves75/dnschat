const React = require("react");

const createNavigator = () => {
  const Navigator = ({ children }) =>
    React.createElement(React.Fragment, null, children);
  Navigator.Screen = ({ children }) =>
    React.createElement(React.Fragment, null, children);
  return Navigator;
};

module.exports = {
  Stack: createNavigator(),
  Tabs: createNavigator(),
  Slot: ({ children }) => React.createElement(React.Fragment, null, children),
  Redirect: () => React.createElement(React.Fragment, null),
  Link: ({ children }) => React.createElement(React.Fragment, null, children),
  useIsFocused: () => true,
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
  useSegments: () => [],
  useRootNavigationState: () => ({ key: "test" }),
  useNavigation: () => ({
    goBack: jest.fn(),
    setOptions: jest.fn(),
    navigate: jest.fn(),
  }),
  useTheme: () => ({
    colors: {
      text: "#000",
      border: "#444",
      background: "#fff",
      card: "#fafafa",
    },
  }),
};
