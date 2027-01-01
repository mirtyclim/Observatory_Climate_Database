import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ObservationCatalogs } from "../api/client";
import { FilterPanel } from "./FilterPanel";

const catalogs: ObservationCatalogs = {
  sources: [{ code: "ledesma", name: "Ledesma" }],
  stations: [
    {
      source_code: "ledesma",
      site_code: "1101",
      site_name: "San Antonio",
    },
  ],
  variables: [
    {
      source_code: "ledesma",
      code: "daily_air_temperature_maximum",
      name: "Temperatura máxima diaria",
      unit: "degC",
    },
    {
      source_code: "ledesma",
      code: "daily_precipitation",
      name: "Precipitación diaria",
      unit: "mm",
    },
  ],
};

describe("observation filters", () => {
  it("selects source, station, and a canonical variable from the API catalog", async () => {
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

    await user.selectOptions(screen.getByLabelText("Fuente (código)"), "ledesma");
    await user.selectOptions(
      screen.getByLabelText("Estación"),
      JSON.stringify(["ledesma", "1101"]),
    );
    const variableSelect = screen.getByLabelText("Variable");
    expect(
      screen.getByRole("option", { name: "Temperatura máxima diaria (degC)" }),
    ).toBeInTheDocument();
    await user.selectOptions(
      variableSelect,
      "daily_air_temperature_maximum",
    );
    fireEvent.click(screen.getByRole("button", { name: "Aplicar filtros" }));

    expect(onApply).toHaveBeenCalledWith({
      source: "ledesma",
      site_code: "1101",
      variable: "daily_air_temperature_maximum",
    });
  });
});
