import { createContext, useContext, useState, type ReactNode } from "react";
import type { IqFormat } from "../meteor/model";

interface ReplayFiles {
  file?: File;
  metadata?: File;
  rate?: string;
  format: IqFormat;
  fast: boolean;
}
const ReplayFilesContext = createContext<{
  files: ReplayFiles;
  update: (patch: Partial<ReplayFiles>) => void;
} | null>(null);

/** Keep File handles for this page session; never read the whole recording or
 * persist its contents. Decoder switches can reuse the same selected capture. */
export function ReplayFilesProvider({ children }: { children: ReactNode }) {
  const [files, setFiles] = useState<ReplayFiles>({
    format: "cu8",
    fast: false,
  });
  return (
    <ReplayFilesContext.Provider
      value={{
        files,
        update: (patch) => setFiles((previous) => ({ ...previous, ...patch })),
      }}
    >
      {children}
    </ReplayFilesContext.Provider>
  );
}
export function useReplayFiles() {
  const value = useContext(ReplayFilesContext);
  if (!value) throw Error("Replay controls require ReplayFilesProvider");
  return value;
}
