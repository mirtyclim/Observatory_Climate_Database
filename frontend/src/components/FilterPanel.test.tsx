import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ObservationCatalogs } from "../api/client";
import { FilterPanel } from "./FilterPanel";

afterEach(cleanup);

const catalogs: ObservationCatalogs = {
  sources: [
    { code: "ledesma", name: "Ledesma" },
    { code: "inta", name: "INTA" },
  ],
  stations: [
    {
      source_code: "ledesma",
      site_code: "1101",
      site_name: "San Antonio",
    },
    {
      source_code: "ledesma",
      site_code: "1102",
      site_name: "El Pongo",
    },
    {
      source_code: "inta",
      site_code: "1101",
      site_name: "Campo Norte",
    },
  ],
  variables: [
    {
      code: "daily_air_temperature_maximum",
      name: "Temperatura máxima diaria",
      unit: "degC",
      availability: [{ source_code: "ledesma", site_code: "1101" }],
    },
    {
      code: "daily_precipitation",
      name: "Precipitación diaria",
      unit: "mm",
      availability: [
        { source_code: "ledesma", site_code: "1101" },
        { source_code: "ledesma", site_code: "1102" },
        { source_code: "inta", site_code: "1101" },
      ],
    },
    {
      code: "daily_soil_moisture",
      name: "Humedad del suelo diaria",
      unit: "%",
      availability: [{ source_code: "inta", site_code: "1101" }],
    },
  ],
};

describe("observation filters", () => {
  it("selects multiple source-scoped stations and canonical variables", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();

    render(
      <FilterPanel
        filters={{}}
        catalogs={catalogs}
        catalogsLoading={false}
        onRetryCatalogs={vi.fn()}
        onApply={onApply}
        onClear={vi.fn()}
      />,
    );

    await user.click(screen.getByText("Todas las fuentes"));
    await user.click(screen.getByRole("checkbox", { name: "Ledesma (ledesma)" }));
    await user.click(screen.getByRole("checkbox", { name: "INTA (inta)" }));

    await user.click(screen.getByText("Todas las estaciones"));
    await user.click(
      screen.getByRole("checkbox", {
        name: "San Antonio (1101) — Ledesma",
      }),
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: "Campo Norte (1101) — INTA",
      }),
    );

    await user.click(screen.getByText("Todas las variables"));
    await user.click(
      screen.getByRole("checkbox", { name: "Temperatura máxima diaria (degC)" }),
    );
    await user.click(
      screen.getByRole("checkbox", { name: "Humedad del suelo diaria (%)" }),
    );
    await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));

    expect(onApply).toHaveBeenCalledWith({
      sources: ["ledesma", "inta"],
      stations: [
        JSON.stringify(["ledesma", "1101"]),
        JSON.stringify(["inta", "1101"]),
      ],
      variables: ["daily_air_temperature_maximum", "daily_soil_moisture"],
    });
  });

  it("shows only variables available to the selected station", async () => {
    const user = userEvent.setup();

    render(
      <FilterPanel
        filters={{
          stations: [JSON.stringify(["inta", "1101"])],
        }}
        catalogs={catalogs}
        catalogsLoading={false}
        onRetryCatalogs={vi.fn()}
        onApply={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    await user.click(screen.getByText("Todas las variables"));

    expect(
      screen.getByRole("checkbox", { name: "Humedad del suelo diaria (%)" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: "Temperatura máxima diaria (degC)",
      }),
    ).not.toBeInTheDocument();
  });
});
