import {useState, type ReactNode} from "react";
import {type ReplayFiles, ReplayFilesContext} from "./useReplayFiles";

/** Keep File handles for this page session; never read the whole recording or
 * persist its contents. Decoder switches can reuse the same selected capture. */
interface IReplayFilesProviderProps {
  children: ReactNode;
}

export const ReplayFilesProvider: React.FC<IReplayFilesProviderProps> = ({
  children
}) => {
  const [files, setFiles] = useState<ReplayFiles>({
    format: "cu8",
    fast: false
  });

  return (
    <ReplayFilesContext.Provider
      value={{
        files,
        update: (patch) => setFiles((previous) => ({...previous, ...patch}))
      }}
    >
      {children}
    </ReplayFilesContext.Provider>
  );
};
