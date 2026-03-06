import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import ModulesPage from "./pages/Modules";
import ModuleConfigPage from "./pages/ModuleConfig";
import ToolConsolePage from "./pages/ToolConsole";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Navigate to="/modules" replace />} />
          <Route path="/modules" element={<ModulesPage />} />
          <Route path="/modules/:name" element={<ModuleConfigPage />} />
          <Route path="/tools" element={<ToolConsolePage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);

