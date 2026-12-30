import {createRoot} from "react-dom/client";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./styles.css";
import App from "./App";
import {ReplayFilesProvider} from "./recording/ReplayFilesProvider";

const root = document.getElementById("root");
if (!root) {
  throw Error("Missing analyzer mount point.");
}
createRoot(root).render(
  <ReplayFilesProvider>
    <App />
  </ReplayFilesProvider>
);
