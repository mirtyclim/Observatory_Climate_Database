# Integraciones por organismo

Esta carpeta reúne la documentación operativa y semántica de cada proveedor. La API y las tablas compartidas centralizan las observaciones; el adaptador de cada organismo interpreta su formato y transforma sus nombres, unidades y períodos al esquema común.

## Integraciones disponibles

- [Ledesma (informes PDF)](ledesma/README.md)

## Organización para futuras integraciones

Crear una carpeta `docs/organismos/<codigo>/` con un `README.md` por proveedor. Documentar allí:

- formatos de entrada, origen y mecanismo de actualización;
- nombres originales, variables canónicas, unidades y conversiones;
- fechas, frecuencias, períodos y significado de agregados;
- tratamiento de faltantes, rechazos, correcciones e idempotencia;
- pasos de carga, verificación y resolución de errores;
- pruebas que cubren ejemplos reales anonimizados o fixtures controlados.

El código específico se mantiene en `backend/app/ingestion/`, reutilizando documentos, lotes, alias, variables y observaciones comunes. No almacenar archivos de datos, credenciales ni exportaciones en esta carpeta de documentación. Los archivos de entrada locales deben quedar fuera de Git.
