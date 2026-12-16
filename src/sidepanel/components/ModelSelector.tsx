/**
 * Model picker on the editable combobox, with optional intelligence, speed, or price sorting that appends the active score to each label.
 */

import { type ComboboxOption, EditableCombobox } from "@ui/components/ui/editable-combobox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/ui/tooltip";
import { Brain, DollarSign, type LucideIcon, Rocket } from "lucide-react";
import { type MouseEvent, type PointerEvent, type ReactNode, useMemo, useState } from "react";

import {
  decorateModelSortLabel,
  defaultModelSortDirection,
  type ModelSortMetric,
  sortModelsByMetric,
} from "../lib/model-sort";

const MODEL_SORT_OPTIONS: Array<{
  metric: ModelSortMetric;
  icon: LucideIcon;
  label: string;
}> = [
  { metric: "intelligence", icon: Brain, label: "Sort by intelligence" },
  { metric: "speed", icon: Rocket, label: "Sort by speed" },
  { metric: "price", icon: DollarSign, label: "Sort by price" },
];

interface ModelSelectorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder: string;
  enableSorting?: boolean;
  defaultSortMetric?: ModelSortMetric;
  sortControlsTrailing?: ReactNode;
}

export function ModelSelector({
  label,
  value,
  onChange,
  options,
  placeholder,
  enableSorting = false,
  defaultSortMetric = "intelligence",
  sortControlsTrailing,
}: ModelSelectorProps) {
  const [sortMetric, setSortMetric] = useState<ModelSortMetric>(defaultSortMetric);
  const effectiveSortMetric = MODEL_SORT_OPTIONS.some(({ metric }) => metric === sortMetric)
    ? sortMetric
    : (MODEL_SORT_OPTIONS[0]?.metric ?? sortMetric);
  const sortedOptions = useMemo(
    () =>
      enableSorting
        ? sortModelsByMetric(
            options,
            effectiveSortMetric,
            defaultModelSortDirection(effectiveSortMetric),
          )
        : options,
    [effectiveSortMetric, enableSorting, options],
  );
  const visibleOptions = useMemo(
    () =>
      enableSorting
        ? sortedOptions.map((option) => ({
            ...option,
            label: decorateModelSortLabel(option, effectiveSortMetric),
          }))
        : sortedOptions,
    [effectiveSortMetric, enableSorting, sortedOptions],
  );

  const handleSortClick = (event: MouseEvent<HTMLButtonElement>, metric: ModelSortMetric) => {
    event.preventDefault();
    event.stopPropagation();
    setSortMetric(metric);
  };

  const handleSortPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="text-sm font-semibold text-foreground">{label}</div>

        {enableSorting && (
          <div className="settings-control ml-auto flex shrink-0 items-center p-0.5">
            {MODEL_SORT_OPTIONS.map(({ metric, icon: MetricIcon, label }) => (
              <Tooltip key={metric} delayDuration={0}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onPointerDown={handleSortPointerDown}
                    onClick={(event) => handleSortClick(event, metric)}
                    className={`flex size-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      effectiveSortMetric === metric
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                    aria-label={label}
                    aria-pressed={effectiveSortMetric === metric}
                  >
                    <MetricIcon />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{label}</p>
                </TooltipContent>
              </Tooltip>
            ))}
            {sortControlsTrailing && (
              <div className="ml-1 flex items-center border-l border-white/15 pl-2">
                {sortControlsTrailing}
              </div>
            )}
          </div>
        )}
      </div>

      <EditableCombobox
        value={value}
        onChange={onChange}
        options={visibleOptions}
        placeholder={placeholder}
        inputClassName="settings-control text-[13px] min-[360px]:text-sm hover:border-primary/30 focus:border-primary/50"
      />
    </div>
  );
}
