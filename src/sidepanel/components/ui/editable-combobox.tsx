/** Editable combobox that accepts free-typed values and filters options by normalized substring match, ignoring punctuation, spacing, and provider prefixes such as `openai/`. */

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import { Check, ChevronDown } from "lucide-react";
import * as React from "react";

import { cn } from "@/core/utils/text";

export interface ComboboxOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  intelligenceScore?: number | null;
  speedMetric?: number | null;
  price?: number | null;
}

interface EditableComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  /** Swaps the field for a compact button: the field, headed by `label`, moves into the list, which opens above `anchor` at its width. */
  compact?: { label: string; anchor: React.RefObject<HTMLElement> };
  className?: string;
  inputClassName?: string;
  contentClassName?: string;
  onOpen?: () => void;
  type?: "text" | "url";
}

function findExactComboboxOption(options: ComboboxOption[], value: string): ComboboxOption | null {
  const trimmedValue = value.trim();
  if (!trimmedValue) {
    return null;
  }

  return (
    options.find((option) => option.value === trimmedValue || option.label === trimmedValue) ?? null
  );
}

function normalizeSearchValue(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function compactSearchValue(value: string): string {
  return normalizeSearchValue(value).replace(/\s+/g, "");
}

function stripTrailingScoreSuffix(value: string): string {
  return value.replace(/\s+\[[^\]]+\]$/, "").trim();
}

function stripProviderPrefix(value: string): string {
  if (value.includes(":")) {
    return value.split(":").slice(1).join(":").trim();
  }

  if (value.includes("/")) {
    return value.split("/").slice(1).join("/").trim();
  }

  return value;
}

function extractProviderPrefixes(option: ComboboxOption): string[] {
  const providers = new Set<string>();
  const labelProvider = option.label.split(":")[0]?.trim();
  const valueProvider = option.value.split("/")[0]?.trim();

  if (labelProvider && labelProvider !== option.label) {
    providers.add(normalizeSearchValue(labelProvider));
  }

  if (valueProvider && valueProvider !== option.value) {
    providers.add(normalizeSearchValue(valueProvider));
  }

  return [...providers].filter(Boolean);
}

function providerPrefixesFromOptions(options: ComboboxOption[]): string[] {
  return [...new Set(options.flatMap((option) => extractProviderPrefixes(option)))].sort(
    (left, right) => right.length - left.length,
  );
}

function searchVariants(value: string, providerPrefixes: string[]): string[] {
  const normalizedValue = normalizeSearchValue(value);
  if (!normalizedValue) return [];

  const variants = new Set<string>([normalizedValue]);

  for (const providerPrefix of providerPrefixes) {
    if (!providerPrefix) continue;
    if (!normalizedValue.startsWith(`${providerPrefix} `)) continue;

    const withoutProvider = normalizedValue.slice(providerPrefix.length).trim();
    if (withoutProvider.length > 0) {
      variants.add(withoutProvider);
    }
  }

  return [...variants].filter(Boolean);
}

/** Also tries the query without spaces and without a provider prefix, so "gpt5" and "openai gpt-5" both match "openai/gpt-5". */
function matchesNormalizedSearch(
  option: ComboboxOption,
  searchText: string,
  providerPrefixes: string[],
): boolean {
  const queryVariants = searchVariants(searchText, providerPrefixes);
  if (queryVariants.length === 0) return true;

  const searchCandidates = [
    option.label,
    option.value,
    stripProviderPrefix(option.label),
    stripProviderPrefix(option.value),
  ];

  const normalizedCandidates = searchCandidates.map(normalizeSearchValue);
  const compactCandidates = searchCandidates.map(compactSearchValue);

  return queryVariants.some((variant) => {
    const compactVariant = variant.replace(/\s+/g, "");

    return (
      normalizedCandidates.some((candidate) => candidate.includes(variant)) ||
      compactCandidates.some(
        (candidate) => compactVariant.length > 0 && candidate.includes(compactVariant),
      )
    );
  });
}

export function EditableCombobox({
  value,
  onChange,
  options,
  placeholder,
  compact,
  className,
  inputClassName,
  contentClassName,
  onOpen,
  type = "text",
}: EditableComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [searchText, setSearchText] = React.useState("");
  const [triggerWidth, setTriggerWidth] = React.useState<number | undefined>(undefined);
  const isCompact = compact !== undefined;
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const selectedOption = React.useMemo(
    () => findExactComboboxOption(options, value),
    [options, value],
  );
  const providerPrefixes = React.useMemo(() => providerPrefixesFromOptions(options), [options]);
  const matchesSelectedOptionQuery = React.useCallback(
    (query: string) => {
      if (!selectedOption) {
        return false;
      }

      const normalizedQuery = normalizeSearchValue(stripTrailingScoreSuffix(query));
      if (!normalizedQuery) {
        return false;
      }

      const normalizedOptionLabel = normalizeSearchValue(
        stripTrailingScoreSuffix(selectedOption.label),
      );
      const normalizedOptionValue = normalizeSearchValue(selectedOption.value);

      return normalizedQuery === normalizedOptionLabel || normalizedQuery === normalizedOptionValue;
    },
    [selectedOption],
  );

  // While closed, the input mirrors the selection; while open, it holds the user's query.
  React.useEffect(() => {
    if (!open) {
      setSearchText(selectedOption?.label || value || "");
    }
  }, [value, open, selectedOption]);

  React.useEffect(() => {
    if (open && matchesSelectedOptionQuery(searchText)) {
      setSearchText(selectedOption?.label || value || "");
    }
  }, [matchesSelectedOptionQuery, open, searchText, selectedOption, value]);

  // The portaled list cannot inherit the input's width.
  React.useEffect(() => {
    if (open && !isCompact && containerRef.current) {
      setTriggerWidth(containerRef.current.offsetWidth);
    }
  }, [open, isCompact]);

  const isSelectedOptionQuery = matchesSelectedOptionQuery(searchText);

  // A query equal to the current selection lists every option, so reopening the picker is not filtered down to one.
  const filteredOptions = React.useMemo(() => {
    if (!searchText) return options;

    if (isSelectedOptionQuery) return options;

    return options.filter((option) =>
      matchesNormalizedSearch(option, searchText, providerPrefixes),
    );
  }, [isSelectedOptionQuery, options, providerPrefixes, searchText]);

  const setOpenState = React.useCallback(
    (nextOpen: boolean) => {
      if (nextOpen && !open) {
        if (isCompact) setSearchText("");
        onOpen?.();
      }
      setOpen(nextOpen);
    },
    [onOpen, open, isCompact],
  );

  const openDropdown = () => {
    setSearchText("");
    setOpenState(true);
  };

  const closeDropdown = React.useCallback(() => {
    setOpenState(false);
    setSearchText(selectedOption?.label || value || "");
  }, [selectedOption, setOpenState, value]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setSearchText(newValue);
    if (!open) setOpenState(true);
  };

  const handleOptionSelect = (option: ComboboxOption) => {
    onChange(option.value);
    setSearchText(option.label);
    setOpenState(false);
  };

  const handleInputFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setOpenState(true);
    // Selecting the shown value keeps it visible while letting the first keystroke replace it.
    e.target.select();
  };

  const commitInputValue = React.useCallback(() => {
    const trimmedSearchText = searchText.trim();
    if (!trimmedSearchText) {
      closeDropdown();
      return;
    }

    const matchedOption = findExactComboboxOption(options, trimmedSearchText);
    onChange(matchedOption?.value ?? trimmedSearchText);
    setSearchText(matchedOption?.label ?? trimmedSearchText);
    setOpenState(false);
  }, [closeDropdown, onChange, options, searchText, setOpenState]);

  const toggleOpen = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (open) {
      closeDropdown();
    } else {
      openDropdown();
    }
  };

  const displayValue = open
    ? searchText || selectedOption?.label || value || ""
    : selectedOption?.label || value || "";

  const input = (
    <Input
      ref={inputRef}
      type={type}
      value={isCompact ? searchText : displayValue}
      aria-label={compact?.label}
      onChange={handleInputChange}
      onFocus={handleInputFocus}
      onClick={() => !open && setOpenState(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commitInputValue();
          return;
        }

        if (event.key === "Escape") {
          event.preventDefault();
          closeDropdown();
        }
      }}
      placeholder={isCompact ? "Search or enter model ID" : placeholder}
      className={cn(
        isCompact ? "text-sm" : "pr-10 transition-all duration-200",
        selectedOption?.icon && !isCompact ? "pl-10" : "pl-3",
        open ? "ring-1 ring-primary/20 border-primary/25" : "border-border/50",
        inputClassName,
      )}
      autoComplete="off"
    />
  );
  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <PopoverPrimitive.Root open={open} onOpenChange={setOpenState} modal={false}>
        {compact ? (
          <>
            <PopoverPrimitive.Trigger asChild>
              <Button
                type="button"
                variant="secondary"
                aria-label={compact.label + ": " + (selectedOption?.label || value)}
                title={selectedOption?.label || value}
                className="h-8 max-w-full gap-1.5 rounded-full px-2.5 font-semibold"
              >
                {selectedOption?.icon && (
                  <span className="size-4 shrink-0">{selectedOption.icon}</span>
                )}
                <span className="truncate">{selectedOption?.label || value || placeholder}</span>
                <ChevronDown className="text-muted-foreground" />
              </Button>
            </PopoverPrimitive.Trigger>
            {/* Must follow the trigger: until Radix sees a custom anchor, the trigger registers itself as the anchor, and the last to register on mount wins. */}
            <PopoverPrimitive.Anchor virtualRef={compact.anchor} />
          </>
        ) : (
          <PopoverPrimitive.Anchor asChild>
            <div className="relative flex items-center">
              {selectedOption?.icon && (
                <div className="absolute left-3 z-10 flex h-5 w-5 items-center justify-center overflow-hidden pointer-events-none [&_img]:h-full [&_img]:w-full [&_img]:object-contain">
                  {selectedOption.icon}
                </div>
              )}

              {input}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-0 top-0 h-full w-10 text-muted-foreground hover:text-foreground hover:bg-transparent"
                onClick={toggleOpen}
                aria-label="Toggle options"
              >
                <ChevronDown
                  className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180")}
                />
              </Button>
            </div>
          </PopoverPrimitive.Anchor>
        )}

        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            className={cn(
              "z-[9999] overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-xl animate-in fade-in-0 zoom-in-95",
              contentClassName,
            )}
            style={{ width: isCompact ? "var(--radix-popover-trigger-width)" : triggerWidth }}
            collisionPadding={isCompact ? 12 : 0}
            side={isCompact ? "top" : "bottom"}
            align="start"
            sideOffset={isCompact ? 8 : 4}
            onOpenAutoFocus={isCompact ? undefined : (e) => e.preventDefault()}
            onInteractOutside={(e) => {
              // The input sits outside the portaled list, so clicking it would otherwise close the list.
              if (containerRef.current?.contains(e.target as Node)) {
                e.preventDefault();
              }
            }}
          >
            {compact && (
              <div className="space-y-2 p-3 pb-1">
                <div className="text-sm font-semibold">{compact.label}</div>
                {input}
              </div>
            )}
            <div className="max-h-60 overflow-y-auto p-1 bg-popover border-border/60">
              {filteredOptions.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">
                  No options found. Type a custom value.
                </div>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {filteredOptions.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      className="relative flex w-full min-w-0 cursor-default select-none items-start gap-2 rounded-sm py-1.5 pl-8 pr-2 text-left text-sm outline-none focus-visible:bg-accent hover:bg-accent hover:text-accent-foreground transition-colors"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleOptionSelect(option)}
                    >
                      {value === option.value && (
                        <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                          <Check className="h-4 w-4" />
                        </span>
                      )}
                      {option.icon && (
                        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                          {option.icon}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 whitespace-normal">{option.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </div>
  );
}
