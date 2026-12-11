import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { WitnessApp } from "./witness/WitnessApp";

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
// `/` is the Witness page; `?explorer` keeps the full multi-tab explorer (and its e2e suite).
const explorer = new URLSearchParams(window.location.search).has("explorer");
createRoot(root).render(<StrictMode>{explorer ? <App /> : <WitnessApp />}</StrictMode>);
