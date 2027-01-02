export function AboutPage() {
  return (
    <main className="page-shell info-page">
      <section className="page-heading">
        <div>
          <p className="eyebrow">Observatorio Climático de Jujuy</p>
          <h1>Acerca de esta aplicación</h1>
          <p>
            Plataforma integrada de consulta y visualización de observaciones
            meteorológicas normalizadas de la provincia de Jujuy.
          </p>
        </div>
      </section>

      <section className="info-card">
        <h2>Enfoque: base de datos primero, visor como segunda vía</h2>
        <p>
          La prioridad del sistema es preservar y exponer datos meteorológicos
          con trazabilidad documental, unidades normalizadas y control de
          versiones en PostgreSQL/PostGIS. El <strong>Visor</strong> funciona
          como una segunda vía visual e intuitiva para localizar estaciones,
          inspeccionar resúmenes y saltar directamente a los registros filtrados
          en la <strong>Base de datos</strong>.
        </p>
      </section>

      <section className="info-card">
        <h2>Metodología del climograma</h2>
        <ul className="about-list">
          <li>
            Representa un <strong>año observado</strong>, no una normal
            climática (que requiere alrededor de 30 años de serie continua).
          </li>
          <li>
            Las barras muestran precipitación mensual acumulada (mm) y las
            líneas muestran la media mensual de temperaturas máximas y mínimas
            diarias (°C). No se promedian ambas como temperatura media medida.
          </li>
          <li>
            Los valores faltantes y malos se excluyen; los dudosos se excluyen
            por defecto (pueden activarse explícitamente).
          </li>
          <li>
            Todo mes con menos del <strong>80 % de días válidos</strong> se
            informa como <em>datos insuficientes</em>, nunca como cero. El mes
            en curso y el total anual incompleto se marcan como parciales.
          </li>
        </ul>
      </section>

      <section className="info-card">
        <h2>Política de publicación y coordenadas</h2>
        <p>
          Los endpoints de solo lectura del visor respetan el nivel de
          publicación configurado por fuente y por estación en el backend
          (`publication_level`). En entorno de desarrollo se muestran
          ubicaciones provisorias claramente etiquetadas; antes de publicar el
          servicio debe confirmarse la autorización de cada organismo y la
          precisión GPS definitiva.
        </p>
      </section>
    </main>
  );
}
