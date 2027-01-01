import { NavLink, Route, Routes } from "react-router-dom";
import { ThemeToggle } from "./components/ThemeToggle";
import { DataPage } from "./pages/DataPage";

export default function App() {
  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Base de Datos Climática de Jujuy">
          <span className="brand-mark" aria-hidden="true">
            BC
          </span>
          <span>
            <strong>Base de Datos Climática</strong>
            <small>Provincia de Jujuy</small>
          </span>
        </a>
        <nav aria-label="Navegación principal">
          <NavLink to="/" end>
            Datos
          </NavLink>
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
        <Route path="*" element={<DataPage />} />
      </Routes>
      <footer>
        <span>Base de Datos Climática de Jujuy</span>
        <span>Consulta de observaciones normalizadas</span>
      </footer>
    </div>
  );
}
