import {createContext, useContext} from "react";
import type {AnalyzerModel} from "./useAnalyzerModel";

export const AnalyzerContext = createContext<AnalyzerModel | null>(null);
export const useAnalyzer = (): AnalyzerModel => {
  const model = useContext(AnalyzerContext);
  if (!model) {
    throw Error("Analyzer controls require the active radio session.");
  }
  return model;
};
