-- Carga idempotente de ubicaciones PROVISORIAS de estaciones de Ledesma (EPSG:4326).
-- Nota: en la planilla original las coordenadas venian sin separador decimal
-- (formato #,##0). Se normalizaron a grados decimales WGS 84 (latitud -23.x, longitud -64.x).
-- En PostGIS ST_MakePoint recibe (longitud, latitud).

BEGIN;

CREATE TEMP TABLE _ledesma_stations_seed (
    finca text NOT NULL,
    casilla text NOT NULL,
    sector text NOT NULL,
    ue text,
    latitud double precision NOT NULL,
    longitud double precision NOT NULL
) ON COMMIT DROP;

INSERT INTO _ledesma_stations_seed (finca, casilla, sector, ue, latitud, longitud) VALUES
    ('Paulina', '1101', 'San Antonio', '5', -23.8439, -64.7389),
    ('Paulina', '1102', 'Prediliana', '11', -23.8414, -64.7374),
    ('Paulina', '1104', 'Paulina', '18', -23.8459, -64.7361),
    ('Paulina', '1105', 'Canitas', '26', -23.8401, -64.7411),
    ('Paulina', '1106', 'Palmitas', '31', -23.8474, -64.7407),
    ('Florencia', '1201', 'Florencia', '9', -23.94257, -64.80234),
    ('Florencia', '1203', 'Palo Blanco', '3', -23.94007, -64.80084),
    ('Florencia', '1204', 'Fraile', '16', -23.94457, -64.79954),
    ('Florencia', '1205', 'Fraile', '17', -23.93877, -64.80454),
    ('Florencia', '1206', 'Fraile Mecanizado', '29', -23.94607, -64.80414),
    ('Florencia', '1209', 'Enrique', '24', -23.94157, -64.80634),
    ('Florencia', '1210', 'Palo Blanco', '5', -23.94707, -64.80184),
    ('Florencia', '1211', 'Florencia Mecanizado', '30', -23.93777, -64.79914),
    ('Florencia', '1212', 'Fraile', '16', -23.94357, -64.79734),
    ('Florencia', '1213', 'Fraile Goteo', '18', -23.94757, -64.80534),
    ('S.Lorenzo', '2101', 'Yapeyu "A"', '14', -23.77423, -64.77019),
    ('S.Lorenzo', '2102', 'Yapeyu "B"', '16', -23.77173, -64.76869),
    ('S.Lorenzo', '2103', 'Las Penas "B" Goteo', '9', -23.77623, -64.76739),
    ('S.Lorenzo', '2104', 'Yapeyu "A"', '21', -23.77043, -64.77239),
    ('S.Lorenzo', '2105', 'Bermejo "A" Mecaniza', '27', -23.77773, -64.77199),
    ('S.Lorenzo', '2106', 'Bermejo "B"', '32', -23.77323, -64.77419),
    ('Caiman', '2201', 'Sora Caiman', '16', -23.74155, -64.59382),
    ('Caiman', '2202', 'Jaramillo', '21', -23.73905, -64.59232),
    ('Caiman', '2203', 'Zegada', '2', -23.74355, -64.59102),
    ('Caiman', '2204', 'Zegada', '5', -23.73775, -64.59602),
    ('Caiman', '2205', 'La Union', '7', -23.74505, -64.59562),
    ('Caiman', '2206', 'La Jujeña', NULL, -23.74055, -64.59782),
    ('Talar', '3101', 'Las Maravillas', '1', -23.5576, -64.36155),
    ('Talar', '3102', 'San Francisco', '11', -23.5551, -64.36005),
    ('Talar', '3103', 'Talar Norte', '12', -23.5596, -64.35875),
    ('Talar', '3104', 'Talar Norte', '15', -23.5538, -64.36375),
    ('Talar', '3105', 'Quince Palmas', '22', -23.5611, -64.36335),
    ('Talar', '3106', 'El Ucumar', '26', -23.5566, -64.36555),
    ('Talar', '3107', 'Talar Este', '33', -23.5621, -64.36105),
    ('Talar', '3108', 'Talar Norte', '35', -23.5528, -64.35835),
    ('Talar', '3109', 'San Patricio', '38', -23.5586, -64.35655),
    ('Herminio', '6101', 'Morita', '3', -23.95063, -64.77362),
    ('Herminio', '6102', 'Moises', '13', -23.94813, -64.77212),
    ('Herminio', '6103', 'Piquete Norte', '11', -23.95263, -64.77082),
    ('Herminio', '6104', 'Secano', '15', -23.94683, -64.77582),
    ('Herminio', '6105', 'Semi Secano', '16', -23.95413, -64.77542),
    ('Herminio', '6106', 'Lobaton', '25', -23.94963, -64.77762),
    ('Herminio', '6107', 'Agua blanca', '18', -23.95513, -64.77312),
    ('Herminio', '6108', 'Finca Jure', '27', -23.94583, -64.77042),
    ('Herminio', '6109', 'FRANZINI', '40', -23.95163, -64.76862);

DO $$
DECLARE
    v_source_id uuid;
    v_station_id uuid;
    v_row record;
    v_location geography(Point, 4326);
BEGIN
    SELECT id INTO v_source_id
    FROM data_sources
    WHERE code = 'ledesma';

    IF v_source_id IS NULL THEN
        RAISE EXCEPTION 'No existe la fuente data_sources.code = ''ledesma''.';
    END IF;

    FOR v_row IN SELECT * FROM _ledesma_stations_seed ORDER BY casilla LOOP
        v_location := ST_SetSRID(ST_MakePoint(v_row.longitud, v_row.latitud), 4326)::geography;

        SELECT station_id INTO v_station_id
        FROM station_identifiers
        WHERE data_source_id = v_source_id
          AND external_code = v_row.casilla;

        IF v_station_id IS NULL THEN
            v_station_id := gen_random_uuid();

            INSERT INTO stations (
                id,
                name,
                station_type,
                location,
                location_status,
                location_source,
                is_active
            ) VALUES (
                v_station_id,
                v_row.sector,
                'casilla',
                v_location,
                'provisional',
                'estaciones_ledesma_provisorias',
                true
            );

            INSERT INTO station_identifiers (
                id,
                station_id,
                data_source_id,
                external_code,
                display_name,
                source_metadata
            ) VALUES (
                gen_random_uuid(),
                v_station_id,
                v_source_id,
                v_row.casilla,
                v_row.sector,
                jsonb_strip_nulls(jsonb_build_object(
                    'finca', v_row.finca,
                    'sector', v_row.sector,
                    'ue', v_row.ue
                ))
            );
        ELSE
            UPDATE stations
            SET name = v_row.sector,
                location = v_location,
                location_status = 'provisional',
                location_source = 'estaciones_ledesma_provisorias',
                updated_at = now()
            WHERE id = v_station_id;

            UPDATE station_identifiers
            SET display_name = v_row.sector,
                source_metadata = jsonb_strip_nulls(jsonb_build_object(
                    'finca', v_row.finca,
                    'sector', v_row.sector,
                    'ue', v_row.ue
                ))
            WHERE data_source_id = v_source_id
              AND external_code = v_row.casilla;
        END IF;
    END LOOP;
END $$;

COMMIT;
