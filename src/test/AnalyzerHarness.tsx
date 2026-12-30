import "fake-indexeddb/auto";
import {createRef, useImperativeHandle, type ReactNode, type Ref} from "react";
import {afterEach, vi} from "vitest";
import {cleanup, render, type RenderResult} from "@testing-library/react";
import {useAnalyzerModel, type AnalyzerModel} from "../app/useAnalyzerModel";
import {AnalyzerContext} from "../app/useAnalyzer";
import {ReplayFilesProvider} from "../recording/ReplayFilesProvider";

interface IAnalyzerHarnessProps {
  children: ReactNode;
  ref: Ref<AnalyzerModel>;
}

const AnalyzerHarness: React.FC<IAnalyzerHarnessProps> = ({children, ref}) => {
  const value = useAnalyzerModel();
  useImperativeHandle(ref, () => value, [value]);

  return (
    <AnalyzerContext.Provider value={value}>
      {children}
    </AnalyzerContext.Provider>
  );
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

export const mountAnalyzer = (
  panel: ReactNode = null
): RenderResult & {model: () => AnalyzerModel} => {
  const ref = createRef<AnalyzerModel>();
  const ui = render(
    <ReplayFilesProvider>
      <AnalyzerHarness ref={ref}>{panel}</AnalyzerHarness>
    </ReplayFilesProvider>
  );
  return {
    ...ui,
    model: () => {
      if (!ref.current) {
        throw Error("Analyzer unmounted");
      }
      return ref.current;
    }
  };
};
