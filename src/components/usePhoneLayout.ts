import {useSyncExternalStore} from "react";

export const PHONE_QUERY = "(max-width: 580px)";

const phone =
  typeof window === "undefined" ? null : window.matchMedia?.(PHONE_QUERY);

const subscribe = (listener: () => void) => {
  phone?.addEventListener("change", listener);
  return () => phone?.removeEventListener("change", listener);
};

export const usePhoneLayout = (): boolean => {
  return useSyncExternalStore(
    subscribe,
    () => phone?.matches ?? false,
    () => false
  );
};
