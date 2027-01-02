/**
 * Regression: the markdown renderer's `markdownit`, `topLevelMaxExceededItem`
 * and `allowedImageHandlers` props are DEFAULT PARAMETERS in the library, so
 * omitting them re-evaluates them on every render: a fresh MarkdownIt parser, a
 * fresh element and a fresh array. That invalidates the library's own
 * `useMemo`, rebuilding the AstRenderer and a ~50-key StyleSheet per assistant
 * bubble per render. SafeMarkdown must hand over stable module-scope values.
 *
 * The renderer package ships untransformed ESM, so it is mocked here rather
 * than loaded; `project-rules/astgrep-safe-markdown*.yml` exempts this file.
 */
import type React from "react";

jest.mock("react-native-markdown-display", () => ({
  __esModule: true,
  default: () => null,
  MarkdownIt: jest.requireActual("markdown-it"),
}));

const stableTranslate = (key: string, params?: { url?: string }) =>
  params?.url ?? key;

jest.mock("../src/i18n", () => ({
  useTranslation: () => ({
    t: stableTranslate,
  }),
}));
jest.mock("../src/utils/appAlert", () => ({ appAlert: jest.fn() }));
jest.mock("../src/utils/externalLinks", () => ({
  ...jest.requireActual("../src/utils/externalLinks"),
  openExternalLink: jest.fn(),
}));

import { SafeMarkdown } from "../src/components/SafeMarkdown";
import { appAlert } from "../src/utils/appAlert";
import { openExternalLink } from "../src/utils/externalLinks";

interface RendererProps {
  markdownit?: unknown;
  topLevelMaxExceededItem?: unknown;
  allowedImageHandlers?: unknown;
  onLinkPress: (url: string) => boolean;
  rules: { image: () => unknown };
}

// SafeMarkdown's only hook is the mocked useTranslation, so calling it directly
// yields the element it hands to the markdown renderer, props included.
const renderProps = (): RendererProps =>
  (
    SafeMarkdown({
      children: "**hello** world",
    }) as React.ReactElement<RendererProps>
  ).props;

describe("SafeMarkdown untrusted content", () => {
  it("never renders an image", () => {
    expect(renderProps().rules.image()).toBeNull();
  });

  it("asks before opening a link and names the host it really opens", () => {
    const url = "https://bank.example@evil.example/login";
    // The renderer opens the link itself unless this returns false.
    expect(renderProps().onLinkPress(url)).toBe(false);
    expect(openExternalLink).not.toHaveBeenCalled();

    const [, message, buttons] = jest.mocked(appAlert).mock.calls[0]!;
    expect(message).toBe("https://evil.example");
    buttons?.[1]?.onPress?.();
    expect(openExternalLink).toHaveBeenCalledWith(url);
  });
});

describe("SafeMarkdown render engine stability", () => {
  it("passes an explicit markdown parser instead of the per-render default", () => {
    const first = renderProps();
    const second = renderProps();

    expect(first.markdownit).toBeDefined();
    expect(second.markdownit).toBe(first.markdownit);
  });

  it("passes stable overflow and image-handler values", () => {
    const first = renderProps();
    const second = renderProps();

    expect(first.topLevelMaxExceededItem).toBeDefined();
    expect(second.topLevelMaxExceededItem).toBe(first.topLevelMaxExceededItem);

    expect(first.allowedImageHandlers).toBeDefined();
    expect(second.allowedImageHandlers).toBe(first.allowedImageHandlers);
  });

  it("does not widen the allowed image handlers", () => {
    expect(renderProps().allowedImageHandlers).toEqual([]);
  });

  it("keeps onLinkPress referentially stable across renders for the same translator", () => {
    const first = renderProps();
    const second = renderProps();

    expect(first.onLinkPress).toBe(second.onLinkPress);
  });
});
