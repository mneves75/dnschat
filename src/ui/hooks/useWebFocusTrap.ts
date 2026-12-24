import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Platform } from "react-native";

const FOCUSABLE_SELECTOR = [
  "button",
  "[href]",
  "input",
  "select",
  "textarea",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container?.querySelectorAll) return [];
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true",
  );
}

function wrapTabFocus(event: KeyboardEvent, container: HTMLElement | null) {
  const targets = getFocusableElements(container);
  const first = targets[0];
  const last = targets[targets.length - 1];
  if (!first || !last) {
    event.preventDefault();
    container?.focus?.();
    return;
  }
  const edge = event.shiftKey ? first : last;
  if (document.activeElement === edge) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

/**
 * Browser dialog behavior React Native's Modal does not provide: focus moves
 * into the dialog, Tab stays inside it, Escape closes it, and focus returns to
 * the opener afterwards. Does nothing on native.
 */
export function useWebFocusTrap(
  containerRef: RefObject<unknown>,
  active: boolean,
  onEscape: () => void,
) {
  // The listener reads the latest callback without re-registering, which would
  // move focus back to the opener mid-dialog.
  const onEscapeRef = useRef(onEscape);
  useEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (Platform.OS !== "web" || !active || typeof document === "undefined") {
      return;
    }
    const getContainer = () => containerRef.current as HTMLElement | null;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const frameId = requestAnimationFrame(() => {
      const container = getContainer();
      (getFocusableElements(container)[0] ?? container)?.focus?.();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onEscapeRef.current();
      } else if (event.key === "Tab") {
        wrapTabFocus(event, getContainer());
      }
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener("keydown", handleKeyDown);
      opener?.focus?.();
    };
  }, [active, containerRef]);
}
