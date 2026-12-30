import {AnalyzerWorkspace} from "./app/AnalyzerWorkspace";
import {AnalyzerContext} from "./app/useAnalyzer";
import {useAnalyzerModel} from "./app/useAnalyzerModel";

export const App: React.FC = () => {
  const model = useAnalyzerModel();

  return (
    <AnalyzerContext.Provider value={model}>
      <AnalyzerWorkspace />
    </AnalyzerContext.Provider>
  );
};
export default App;
