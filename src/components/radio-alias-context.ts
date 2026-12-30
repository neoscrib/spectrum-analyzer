import {createContext} from "react";
import type {RadioAlias} from "../p25/radio-aliases";

export const RadioAliases = createContext<{
  resolve: (id: number) => RadioAlias | undefined;
  edit: (id: number) => void;
} | null>(null);
