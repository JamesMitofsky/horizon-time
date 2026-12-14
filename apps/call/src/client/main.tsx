import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { isSlug } from "../shared/ids.ts";
import { Gate } from "./Gate.tsx";
import { Home } from "./Home.tsx";
import { supported } from "./media.ts";
import { RoomPage } from "./RoomPage.tsx";
import "./styles.css";

/** Client-side navigation: the Worker serves index.html for every page. */
export function navigate(path: string): void {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
}

function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  if (!supported())
    return (
      <main className="page narrow">
        <h1>This browser can't join calls</h1>
        <p>Use a current version of Chrome, Edge, Firefox or Safari.</p>
      </main>
    );
  const slug = path.match(/^\/r\/([^/]+)$/)?.[1];
  if (slug && isSlug(slug)) return <RoomPage key={slug} slug={slug} />;
  return (
    <Gate>
      <Home />
    </Gate>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
