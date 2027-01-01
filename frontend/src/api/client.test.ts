import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadObservations, fetchObservations } from "./client";
import {
  filtersToSearchParams,
  getExportParams,
  readDateOrder,
  readFilters,
} from "./filters";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("observation URL filters", () => {
  it("reads only supported filters and ignores pagination", () => {
    expect(
      readFilters(
        "?source=ledesma&site_code=1101&variable=daily_precipitation&limit=50",
      ),
    ).toEqual({
      source: "ledesma",
      site_code: "1101",
      variable: "daily_precipitation",
    });
  });

  it("keeps the date order in shared links without treating it as a filter", () => {
    expect(readDateOrder("?source=ledesma&date_order=asc")).toBe("asc");
    expect(readDateOrder("?date_order=invalid")).toBe("desc");
    expect(
      filtersToSearchParams({ source: "ledesma" }, undefined, "asc").toString(),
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
        { source: "ledesma", start_date: "2026-05-01", end_date: "2026-05-31" },
        "csv",
        "wide",
      );

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/observations/export.csv?source=ledesma&start_date=2026-05-01&end_date=2026-05-31&layout=wide",
        { headers: { Accept: "*/*" } },
      );
      expect(file.filename).toBe("observaciones_fuente_ledesma.csv");
      expect(await file.blob.text()).toContain("2026-05-24");
    });
  });

  it("uses the same active filters for export without pagination", () => {
    const filters = {
      source: "ledesma",
      variable: "daily_air_temperature_minimum",
      start_date: "2026-05-01",
      end_date: "2026-05-31",
    };
    const tableParams = filtersToSearchParams(filters, {
      limit: 50,
      offset: 100,
    });
    const exportParams = getExportParams(filters);

    expect(exportParams.toString()).toBe(
      "source=ledesma&variable=daily_air_temperature_minimum&start_date=2026-05-01&end_date=2026-05-31",
    );
    expect(tableParams.get("limit")).toBe("50");
    expect(tableParams.get("offset")).toBe("100");
  });
});
