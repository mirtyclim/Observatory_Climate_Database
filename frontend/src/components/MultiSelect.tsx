import { useId, useState } from "react";

export interface MultiSelectOption {
  value: string;
  label: string;
}

interface MultiSelectProps {
  label: string;
  placeholder: string;
  options: MultiSelectOption[];
  selected: string[];
  open: boolean;
  disabled?: boolean;
  onChange: (selected: string[]) => void;
  onOpenChange: (open: boolean) => void;
}

export function MultiSelect({
  label,
  placeholder,
  options,
  selected,
  open,
  disabled = false,
  onChange,
  onOpenChange,
}: MultiSelectProps) {
  const id = useId();
  const [search, setSearch] = useState("");
  const selectedLabel =
    options.find((option) => option.value === selected[0])?.label ??
    "1 seleccionada";
  const summary =
    selected.length === 0
      ? placeholder
      : selected.length === 1
        ? selectedLabel
        : `${selected.length} seleccionadas`;
  const normalizedSearch = search.trim().toLocaleLowerCase("es-AR");
  const visibleOptions = options.filter((option) =>
    option.label.toLocaleLowerCase("es-AR").includes(normalizedSearch),
  );

  function toggle(value: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(value);
    else next.delete(value);
    onChange([...next]);
  }

  return (
    <div className="multi-select-field">
      <span className="multi-select-label" id={`${id}-label`}>
        {label}
      </span>
      <details
        className="multi-select"
        open={open}
        onToggle={(event) => onOpenChange(event.currentTarget.open)}
      >
        <summary
          aria-label={`${label}: ${summary}`}
          aria-disabled={disabled}
          tabIndex={disabled ? -1 : undefined}
          onClick={(event) => {
            if (disabled) event.preventDefault();
          }}
        >
          <span className="multi-select-summary" title={summary}>
            {summary}
          </span>
          <span aria-hidden="true">▾</span>
        </summary>
        <div className="multi-select-menu">
          <input
            type="search"
            aria-label={`Buscar ${label.toLocaleLowerCase("es-AR")}`}
            placeholder={`Buscar ${label.toLocaleLowerCase("es-AR")}`}
            value={search}
            disabled={disabled}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="multi-select-options" role="group" aria-labelledby={`${id}-label`}>
            {visibleOptions.map((option) => (
              <label className="multi-select-option" key={option.value}>
                <input
                  type="checkbox"
                  checked={selected.includes(option.value)}
                  disabled={disabled}
                  onChange={(event) => toggle(option.value, event.target.checked)}
                />
                <span>{option.label}</span>
              </label>
            ))}
            {visibleOptions.length === 0 && (
              <p className="multi-select-empty">No hay opciones disponibles.</p>
            )}
          </div>
          <button
            className="button button-quiet multi-select-clear"
            type="button"
            disabled={disabled || selected.length === 0}
            onClick={() => onChange([])}
          >
            Limpiar selección
          </button>
        </div>
      </details>
    </div>
  );
}
