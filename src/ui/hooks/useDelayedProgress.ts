import { useEffect, useState } from "react";

/** Delay only the visual indicator. Busy state and submission locks are immediate. */
export function useDelayedProgress(busy: boolean) {
  const [shown, setShown] = useState(false);
  if (!busy && shown) setShown(false);

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setShown(true), 180);
    return () => clearTimeout(timer);
  }, [busy]);

  return busy && shown;
}
