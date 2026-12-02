import React from "react";
import ReactDOM from "react-dom/client";
import "antd/dist/reset.css";

import App from "./App";

// Covers were all kept in one cache before they were split by whether their
// site allows CORS (see vite.config.ts). Its copies of the Cover Art
// Archive's can't answer the requests made now, and the rest are few.
window.caches?.delete("album-covers").catch(() => {});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
