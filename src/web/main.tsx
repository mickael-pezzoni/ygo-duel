import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import "@fontsource-variable/cinzel/wght.css";
import "./styles.css";
import "./shell.css";
import { setupPwa } from "./pwa.ts";

setupPwa();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
