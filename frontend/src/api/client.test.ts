import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadObservations, fetchObservations } from "./client";
import {
  encodeStationIdentity,
  filtersToSearchParams,
  getExportParams,
  readDateOrder,
  readFilters,
} from "./filters";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("observation URL filters", () => {
  it("reads existing single-value links and ignores pagination", () => {
    expect(
      readFilters(
        "?source=ledesma&site_code=1101&variable=daily_precipitation&limit=50",
      ),
    ).toEqual({
      sources: ["ledesma"],
      stations: [encodeStationIdentity({ source_code: "ledesma", site_code: "1101" })],
      variables: ["daily_precipitation"],
    });
  });

  it("round-trips repeated sources, source-scoped stations, and variables", () => {
    const filters = {
      sources: ["ledesma", "inta"],
      stations: [
        encodeStationIdentity({ source_code: "ledesma", site_code: "1101" }),
        encodeStationIdentity({ source_code: "inta", site_code: "1101" }),
      ],
      variables: ["daily_precipitation", "daily_air_temperature_minimum"],
    };
    const params = filtersToSearchParams(filters);

    expect(readFilters(`?${params.toString()}`)).toEqual(filters);
    expect(params.getAll("source")).toEqual(["ledesma", "inta"]);
    expect(params.getAll("station")).toHaveLength(2);
    expect(params.getAll("variable")).toEqual(filters.variables);
  });

  it("keeps the date order in shared links without treating it as a filter", () => {
    expect(readDateOrder("?source=ledesma&date_order=asc")).toBe("asc");
    expect(readDateOrder("?date_order=invalid")).toBe("desc");
    expect(
      filtersToSearchParams({ sources: ["ledesma"] }, undefined, "asc").toString(),
    ).toBe("source=ledesma&date_order=asc");
  });

  it("requests observations in the selected server-side date order", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("[]", {
        headers: { "X-Total-Count": "0" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchObservations({ date_order: "asc", limit: 50, offset: 0 });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/observations?limit=50&offset=0&date_order=asc",
      { headers: { Accept: "application/json" } },
    );
  });

  describe("observation downloads", () => {
    it("requests the full filtered export and returns its server filename", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response("source,date\nledesma,2026-05-24\n", {
          headers: {
            "Content-Disposition": 'attachment; filename="observaciones_fuente_ledesma.csv"',
            "Content-Type": "text/csv; charset=utf-8",
          },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const file = await downloadObservations(
        {
          sources: ["ledesma", "inta"],
          variables: ["daily_precipitation", "daily_air_temperature_minimum"],
          start_date: "2026-05-01",
          end_date: "2026-05-31",
        },
        "csv",
        "wide",
      );

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/observations/export.csv?source=ledesma&source=inta&variable=daily_precipitation&variable=daily_air_temperature_minimum&start_date=2026-05-01&end_date=2026-05-31&layout=wide",
        { headers: { Accept: "*/*" } },
      );
      expect(file.filename).toBe("observaciones_fuente_ledesma.csv");
      expect(await file.blob.text()).toContain("2026-05-24");
    });
  });

  it("uses the same active filters for export without pagination", () => {
    const filters = {
      sources: ["ledesma", "inta"],
      stations: [
        encodeStationIdentity({ source_code: "ledesma", site_code: "1101" }),
      ],
      variables: ["daily_air_temperature_minimum", "daily_precipitation"],
      start_date: "2026-05-01",
      end_date: "2026-05-31",
    };
    const tableParams = filtersToSearchParams(filters, {
      limit: 50,
      offset: 100,
    });
    const exportParams = getExportParams(filters);

    expect(exportParams.toString()).toBe(
      "source=ledesma&source=inta&station=%5B%22ledesma%22%2C%221101%22%5D&variable=daily_air_temperature_minimum&variable=daily_precipitation&start_date=2026-05-01&end_date=2026-05-31",
    );
    expect(tableParams.get("limit")).toBe("50");
    expect(tableParams.get("offset")).toBe("100");
  });
});
