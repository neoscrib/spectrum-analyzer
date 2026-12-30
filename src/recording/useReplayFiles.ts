import {createContext, useContext} from "react";
import type {IqFormat} from "../meteor/model";

export interface ReplayFilesState {
  files: ReplayFiles;
  update: (patch: Partial<ReplayFiles>) => void;
}

export interface ReplayFiles {
  file?: File | undefined;
  metadata?: File | undefined;
  rate?: string;
  format: IqFormat;
  fast: boolean;
}

export const ReplayFilesContext = createContext<{
  files: ReplayFiles;
  update: (patch: Partial<ReplayFiles>) => void;
} | null>(null);

export const useReplayFiles = (): ReplayFilesState => {
  const value = useContext(ReplayFilesContext);
  if (!value) {
    throw Error("Replay controls require ReplayFilesProvider");
  }
  return value;
};
