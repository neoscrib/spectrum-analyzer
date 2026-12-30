import {useEffect, useRef, useState} from "react";
import {activeWorker, askWorker, type InstallPrompt} from "../pwa/client";

export interface AppUpdatesState {
  status: "error" | "preparing" | "ready" | "unsupported";
  online: boolean;
  installed: boolean;
  prompt: InstallPrompt | null;
  install: () => Promise<void>;
  waiting: boolean;
  updating: boolean;
  error: string;
  retry: () => Promise<void>;
  update: () => Promise<void>;
}

interface AppUpdatesOptions {
  canUpdate: boolean;
}

export const useAppUpdates = ({
  canUpdate
}: AppUpdatesOptions): AppUpdatesState => {
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const applying = useRef(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(
    () => matchMedia("(display-mode: standalone)").matches
  );
  const [status, setStatus] = useState<
    "preparing" | "ready" | "error" | "unsupported"
  >("preparing");
  const [waiting, setWaiting] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");
  const [online, setOnline] = useState(navigator.onLine);
  const supported = "serviceWorker" in navigator && globalThis.isSecureContext;

  useEffect(() => {
    if (!supported) {
      setStatus("unsupported");
      return;
    }
    let disposed = false;
    const fail = (error: unknown) => {
      if (disposed) {
        return;
      }
      setStatus("error");
      setError(
        error instanceof Error
          ? error.message
          : "Offline setup failed. Reconnect and retry."
      );
    };
    const refresh = async () => {
      const worker = registration.current?.active;
      if (!worker) {
        return;
      }
      try {
        const saved = await askWorker(worker, "STATUS");
        if (!disposed) {
          setStatus(saved.ready ? "ready" : "error");
        }
      } catch (error) {
        fail(error);
      }
    };
    const controllerChanged = () => {
      if (applying.current) {
        location.reload();
      } else {
        void refresh();
      }
    };
    const beforeInstall = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const appInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    const networkChanged = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) {
        void registration.current?.update().catch(() => {});
      }
    };
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", appInstalled);
    window.addEventListener("online", networkChanged);
    window.addEventListener("offline", networkChanged);
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      controllerChanged
    );
    void navigator.serviceWorker
      .register("/sw.js", {updateViaCache: "none"})
      .then((reg) => {
        if (disposed) {
          return;
        }
        registration.current = reg;
        setWaiting(!!reg.waiting);
        const observe = () => {
          const worker = reg.installing;
          worker?.addEventListener("statechange", () => {
            if (disposed) {
              return;
            }
            setWaiting(!!reg.waiting);
            if (worker.state === "redundant" && !reg.active) {
              fail(
                Error("Offline files could not be saved. Reconnect and retry.")
              );
            }
            if (worker.state === "activated") {
              void refresh();
            }
          });
        };
        observe();
        reg.addEventListener("updatefound", observe);
        void refresh();
        void navigator.serviceWorker.ready.then(() => {
          if (!disposed) {
            void refresh();
          }
        });
      })
      .catch(fail);
    return () => {
      disposed = true;
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", appInstalled);
      window.removeEventListener("online", networkChanged);
      window.removeEventListener("offline", networkChanged);
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        controllerChanged
      );
    };
  }, [supported]);

  const install = async () => {
    if (!prompt) {
      return;
    }
    setError("");
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      setError("Use your browser’s Install app menu to install Spectrum.");
    } finally {
      setPrompt(null);
    }
  };
  const retry = async () => {
    setError("");
    setStatus("preparing");
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none"
      });
      registration.current = reg;
      const active = await activeWorker(reg);
      if (!(await askWorker(active, "STATUS")).ready) {
        await askWorker(active, "SAVE_OFFLINE");
      }
      setStatus("ready");
    } catch (error) {
      setStatus("error");
      setError(
        error instanceof Error ? error.message : "Offline setup failed."
      );
    }
  };
  const update = async () => {
    const worker = registration.current?.waiting;
    if (!worker || !canUpdate || applying.current) {
      return;
    }
    setError("");
    applying.current = true;
    setUpdating(true);
    try {
      await askWorker(worker, "APPLY_UPDATE");
    } catch (error) {
      applying.current = false;
      setUpdating(false);
      setError(
        error instanceof Error
          ? error.message
          : "The update could not be applied."
      );
    }
  };

  return {
    status,
    online,
    installed,
    prompt,
    install,
    waiting,
    updating,
    error,
    retry,
    update
  };
};
