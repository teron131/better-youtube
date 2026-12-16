/** Owns loading, editing, and persistence for Better YouTube settings. */

import { RecommendationFilterSettings } from "@ui/components/RecommendationFilterSettings";
import { Input } from "@ui/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui/components/ui/tooltip";
import { isModelWithinCostLimit, useModelSelection } from "@ui/hooks/use-config";
import { useToast } from "@ui/hooks/use-toast";
import { useEffect, useMemo, useState } from "react";

import { loadConfig, normalizeModelCostLimit, normalizeModelSelection } from "@/core/config";
import { MESSAGE_ACTIONS } from "@/core/constants";
import { ensureLlmBaseUrlHostPermission } from "@/core/llmHostPermissions";
import { clearStoredDataExceptSettings, setStorageValue } from "@/core/storage";

import { applySummaryFontSize } from "../lib/font-size";
import { clampModelCostLimit, modelCostLimitBounds } from "./settings/modelCostLimit";
import {
  ApiConfigurationSection,
  CaptionSettingsSection,
  LanguageSettingsSection,
  SettingsLoadingView,
  SettingsTopbar,
  StorageSettingsSection,
  SummarySettingsSection,
} from "./settings/SettingsSections";
import {
  DEFAULT_MODEL_COST_LIMIT_INPUTS,
  DEFAULT_SETTINGS,
  type ModelCostLimitInputs,
  type ModelCostLimitKey,
  type ModelSelectorConfig,
  SETTINGS_STORAGE_KEYS,
  type SettingsState,
} from "./settings/settingsTypes";

const Settings = () => {
  const { toast } = useToast();
  const {
    allSummarizerModels,
    allRefinerModels,
    summarizerModelPriceRange,
    refinerModelPriceRange,
  } = useModelSelection();
  const [settings, setSettings] = useState<SettingsState>(DEFAULT_SETTINGS);
  const [modelCostLimitInputs, setModelCostLimitInputs] = useState<ModelCostLimitInputs>(
    DEFAULT_MODEL_COST_LIMIT_INPUTS,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isClearingStorage, setIsClearingStorage] = useState(false);
  const summarizerCostLimitBounds = modelCostLimitBounds(summarizerModelPriceRange);
  const refinerCostLimitBounds = modelCostLimitBounds(refinerModelPriceRange);
  const visibleSummarizerModels = useMemo(
    () =>
      allSummarizerModels.filter((model) =>
        isModelWithinCostLimit(model, settings.summarizerModelCostLimit),
      ),
    [allSummarizerModels, settings.summarizerModelCostLimit],
  );
  const visibleRefinerModels = useMemo(
    () =>
      allRefinerModels.filter((model) =>
        isModelWithinCostLimit(model, settings.refinerModelCostLimit),
      ),
    [allRefinerModels, settings.refinerModelCostLimit],
  );
  const modelSelectors = useMemo(
    () => ({
      summary: {
        modelKey: "summarizerModel" as const,
        costLimitKey: "summarizerModelCostLimit" as const,
        label: "Summary and chat model",
        options: visibleSummarizerModels,
        priceRange: summarizerModelPriceRange,
        costLimitBounds: summarizerCostLimitBounds,
        defaultSortMetric: "intelligence" as const,
        costLimitAriaLabel: "Summary and chat model cost limit",
      },
      caption: {
        modelKey: "refinerModel" as const,
        costLimitKey: "refinerModelCostLimit" as const,
        label: "Caption model",
        options: visibleRefinerModels,
        priceRange: refinerModelPriceRange,
        costLimitBounds: refinerCostLimitBounds,
        defaultSortMetric: "speed" as const,
        costLimitAriaLabel: "Caption model cost limit",
      },
    }),
    [
      refinerCostLimitBounds,
      refinerModelPriceRange,
      summarizerCostLimitBounds,
      summarizerModelPriceRange,
      visibleRefinerModels,
      visibleSummarizerModels,
    ],
  );

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const config = await loadConfig();
        const nextSettings: typeof DEFAULT_SETTINGS = {
          llmApiKey: config.llmApiKey ?? "",
          llmBaseUrl: config.llmBaseUrl ?? "",
          llmModelPrefixMode: config.llmModelPrefixMode,
          geminiApiKey: config.geminiApiKey ?? "",
          summarizerProvider: config.summarizerProvider,
          summarizerModel: config.summarizerModel,
          refinerModel: config.refinerModel,
          summarizerModelCostLimit: config.summarizerModelCostLimit,
          refinerModelCostLimit: config.refinerModelCostLimit,
          targetLanguage: config.targetLanguage,
          captionFontSize: config.captionFontSize,
          summaryFontSize: config.summaryFontSize,
          autoGenerate: config.autoGenerate,
        };
        setSettings(nextSettings);
        setModelCostLimitInputs({
          summarizerModelCostLimit: String(nextSettings.summarizerModelCostLimit),
          refinerModelCostLimit: String(nextSettings.refinerModelCostLimit),
        });
        applySummaryFontSize(nextSettings.summaryFontSize);
      } catch (error) {
        console.error("Failed to load settings:", error);
        toast({
          title: "Error",
          description: "Failed to load settings.",
          variant: "destructive",
        });
      } finally {
        setIsLoading(false);
      }
    };
    loadSettings();
  }, [toast]);

  const notifyCaptionFontSizeChange = (fontSize: number) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      tabs.forEach((tab) => {
        if (!tab.id) return;
        chrome.tabs.sendMessage(tab.id, {
          action: MESSAGE_ACTIONS.UPDATE_CAPTION_FONT_SIZE,
          fontSize,
        });
      });
    });
  };

  const commitModelCostLimit = async (
    key: ModelCostLimitKey,
    rawValue: string,
    priceRange: { min: number | null; max: number | null },
  ) => {
    const nextValue = clampModelCostLimit(normalizeModelCostLimit(rawValue), priceRange);
    await handleChange(key, nextValue);
  };

  const setModelCostLimitInput = (key: ModelCostLimitKey, value: string) => {
    setModelCostLimitInputs((currentInputs) =>
      currentInputs[key] === value ? currentInputs : { ...currentInputs, [key]: value },
    );
  };

  const handleModelCostLimitInputChange = (
    key: ModelCostLimitKey,
    rawValue: string,
    priceRange: { min: number | null; max: number | null },
  ) => {
    if (rawValue.trim() === "") {
      setModelCostLimitInput(key, rawValue);
      return;
    }

    const parsedValue = Number.parseFloat(rawValue);
    if (!Number.isFinite(parsedValue)) {
      setModelCostLimitInput(key, rawValue);
      return;
    }

    const nextValue = clampModelCostLimit(parsedValue, priceRange);
    const normalizedValue = Number.parseFloat(nextValue.toFixed(1));
    setModelCostLimitInput(key, String(normalizedValue));
    setSettings((currentSettings) =>
      currentSettings[key] === normalizedValue
        ? currentSettings
        : { ...currentSettings, [key]: normalizedValue },
    );
  };

  const renderModelCostLimitControl = (selectorConfig: ModelSelectorConfig) => (
    <>
      <span className="text-sm font-semibold text-muted-foreground">≤</span>
      <Tooltip delayDuration={0}>
        <TooltipTrigger asChild>
          <Input
            type="number"
            min={selectorConfig.costLimitBounds.min}
            max={selectorConfig.costLimitBounds.max}
            step="0.1"
            value={modelCostLimitInputs[selectorConfig.costLimitKey]}
            onChange={(event) =>
              handleModelCostLimitInputChange(
                selectorConfig.costLimitKey,
                event.target.value,
                selectorConfig.priceRange,
              )
            }
            onBlur={() => {
              void commitModelCostLimit(
                selectorConfig.costLimitKey,
                modelCostLimitInputs[selectorConfig.costLimitKey],
                selectorConfig.priceRange,
              );
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.currentTarget.blur();
            }}
            className="h-8 w-16 rounded-lg border-0 bg-transparent px-1.5 text-left text-sm font-semibold shadow-none hover:bg-transparent focus-visible:ring-1 focus-visible:ring-offset-0"
            aria-label={selectorConfig.costLimitAriaLabel}
          />
        </TooltipTrigger>
        <TooltipContent>
          <p>Max blended price</p>
        </TooltipContent>
      </Tooltip>
    </>
  );

  useEffect(() => {
    if (
      summarizerModelPriceRange.min == null ||
      summarizerModelPriceRange.max == null ||
      refinerModelPriceRange.min == null ||
      refinerModelPriceRange.max == null
    ) {
      return;
    }

    setSettings((currentSettings) => {
      const clampedSummarizerValue = clampModelCostLimit(
        currentSettings.summarizerModelCostLimit,
        summarizerModelPriceRange,
      );
      const clampedRefinerValue = clampModelCostLimit(
        currentSettings.refinerModelCostLimit,
        refinerModelPriceRange,
      );
      if (
        clampedSummarizerValue === currentSettings.summarizerModelCostLimit &&
        clampedRefinerValue === currentSettings.refinerModelCostLimit
      ) {
        return currentSettings;
      }
      return {
        ...currentSettings,
        summarizerModelCostLimit: clampedSummarizerValue,
        refinerModelCostLimit: clampedRefinerValue,
      };
    });

    setModelCostLimitInputs((currentInputs) => ({
      summarizerModelCostLimit: String(
        clampModelCostLimit(
          normalizeModelCostLimit(currentInputs.summarizerModelCostLimit),
          summarizerModelPriceRange,
        ),
      ),
      refinerModelCostLimit: String(
        clampModelCostLimit(
          normalizeModelCostLimit(currentInputs.refinerModelCostLimit),
          refinerModelPriceRange,
        ),
      ),
    }));
  }, [refinerModelPriceRange, summarizerModelPriceRange]);

  const handleChange = async <K extends keyof typeof DEFAULT_SETTINGS>(
    key: K,
    value: (typeof DEFAULT_SETTINGS)[K],
  ) => {
    const nextValue =
      (key === "summarizerModel" || key === "refinerModel") && typeof value === "string"
        ? (normalizeModelSelection(value) ?? DEFAULT_SETTINGS[key])
        : value;
    setSettings((prev) => ({ ...prev, [key]: nextValue }));
    try {
      await setStorageValue(SETTINGS_STORAGE_KEYS[key], nextValue);
      if (key === "summarizerModelCostLimit" || key === "refinerModelCostLimit") {
        const priceRange =
          key === "summarizerModelCostLimit" ? summarizerModelPriceRange : refinerModelPriceRange;
        const resolvedValue = clampModelCostLimit(normalizeModelCostLimit(nextValue), priceRange);
        setSettings((currentSettings) => ({
          ...currentSettings,
          [key]: resolvedValue,
        }));
        setModelCostLimitInput(key, String(resolvedValue));
      }
      if (key === "summaryFontSize") {
        applySummaryFontSize(nextValue as number);
      } else if (key === "captionFontSize") {
        notifyCaptionFontSizeChange(nextValue as number);
      }
    } catch (error) {
      console.error(`Failed to auto-save setting ${key}:`, error);
      toast({
        title: "Couldn't save setting",
        description: error instanceof Error ? error.message : "The setting was not saved.",
        variant: "destructive",
      });
    }
  };

  const ensureLlmBaseUrlPermission = async (baseUrl: string) => {
    try {
      const permissionStatus = await ensureLlmBaseUrlHostPermission(baseUrl);
      if (permissionStatus === "denied") {
        toast({
          title: "LLM domain not allowed",
          description: "Allow this domain so the extension can call the custom LLM endpoint.",
          variant: "destructive",
        });
      } else if (permissionStatus === "invalid") {
        toast({
          title: "Invalid LLM base URL",
          description: "Use a full URL like https://api.example.com/v1.",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Failed to request LLM host permission:", error);
      toast({
        title: "Couldn't allow LLM domain",
        description:
          error instanceof Error ? error.message : "The browser did not grant endpoint access.",
        variant: "destructive",
      });
    }
  };

  const handleClearStoredData = async () => {
    if (
      !window.confirm(
        "Clear saved transcripts, summaries, video details, and caches? API keys and settings will stay saved.",
      )
    ) {
      return;
    }

    setIsClearingStorage(true);
    try {
      const result = await clearStoredDataExceptSettings();
      const totalRemoved = result.localKeysRemoved + result.sessionKeysRemoved;
      toast({
        title: "Storage cleared",
        description: `${totalRemoved} cached item${totalRemoved === 1 ? "" : "s"} removed.`,
      });
    } catch (error) {
      console.error("Failed to clear stored data:", error);
      toast({
        title: "Couldn't clear storage",
        description: error instanceof Error ? error.message : "Cached data was not removed.",
        variant: "destructive",
      });
    } finally {
      setIsClearingStorage(false);
    }
  };

  if (isLoading) {
    return <SettingsLoadingView />;
  }

  return (
    <div className="settings-page pb-8">
      <SettingsTopbar />

      <main aria-label="Settings" className="sidepanel-container py-5">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <ApiConfigurationSection
            settings={settings}
            onChange={handleChange}
            onLlmBaseUrlBlur={(baseUrl) => {
              void ensureLlmBaseUrlPermission(baseUrl);
            }}
          />
          <LanguageSettingsSection settings={settings} onChange={handleChange} />
          <CaptionSettingsSection
            settings={settings}
            modelSelector={modelSelectors.caption}
            costLimitControl={renderModelCostLimitControl(modelSelectors.caption)}
            onChange={handleChange}
          />
          <SummarySettingsSection
            settings={settings}
            modelSelector={modelSelectors.summary}
            costLimitControl={renderModelCostLimitControl(modelSelectors.summary)}
            onChange={handleChange}
          />
          <RecommendationFilterSettings />
          <StorageSettingsSection
            isClearingStorage={isClearingStorage}
            onClearStoredData={() => {
              void handleClearStoredData();
            }}
          />
        </div>
      </main>
    </div>
  );
};

export default Settings;
