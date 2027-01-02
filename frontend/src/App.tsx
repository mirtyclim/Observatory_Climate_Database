import { NavLink, Route, Routes } from "react-router-dom";
import { ThemeToggle } from "./components/ThemeToggle";
import { AboutPage } from "./pages/AboutPage";
import { DataPage } from "./pages/DataPage";
import { SourcesPage } from "./pages/SourcesPage";
import { ViewerPage } from "./pages/ViewerPage";

export default function App() {
  return (
    <div className="app">
      <header className="topbar">
        <NavLink className="brand" to="/" aria-label="Base de Datos Climática de Jujuy">
          <span className="brand-mark" aria-hidden="true">
            OC
          </span>
          <span>
            <strong>Observatorio Climático</strong>
            <small>Provincia de Jujuy</small>
          </span>
        </NavLink>
        <nav aria-label="Navegación principal">
          <NavLink to="/" end>
            Base de datos
          </NavLink>
          <NavLink to="/visor">Visor</NavLink>
          <NavLink to="/fuentes">Fuentes</NavLink>
          <NavLink to="/acerca">Acerca de</NavLink>
        </nav>
        <ThemeToggle />
        <span className="read-only-badge">Solo lectura</span>
      </header>
      <div className="development-notice" role="status">
        API sin autenticación: entorno de desarrollo únicamente. No publicar ni
        compartir este servicio hasta incorporar permisos en el backend.
      </div>
      <Routes>
        <Route path="/" element={<DataPage />} />
        <Route path="/visor" element={<ViewerPage />} />
        <Route path="/fuentes" element={<SourcesPage />} />
        <Route path="/acerca" element={<AboutPage />} />
        <Route path="*" element={<DataPage />} />
      </Routes>
      <footer>
        <span>Observatorio Climático de Jujuy</span>
        <span>Base de datos y visor de observaciones normalizadas</span>
      </footer>
    </div>
  );
}
