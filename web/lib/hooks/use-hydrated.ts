"use client";

import { useSyncExternalStore } from "react";

const emptySubscribe = (): (() => void) => () => {};
const getClientSnapshot = (): boolean => true;
const getServerSnapshot = (): boolean => false;

// Returns false during SSR and the initial hydration pass so buttons do not accept dropped clicks before handlers attach.
export function useHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
}
