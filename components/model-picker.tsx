"use client";
import { SelectDropdown } from "./dropdown";
import {
  modelProvider,
  providerName,
  providerOptions,
  type ModelOption,
} from "@/lib/model-options";

export function ModelPicker({
  model,
  models,
  onChange,
}: {
  model: string;
  models: ModelOption[];
  onChange: (model: string) => void;
}) {
  const provider = modelProvider(model);
  const available = models.filter((m) => modelProvider(m.id) === provider);
  return (
    <>
      <div className="field">
        <span>Provider</span>
        <SelectDropdown
          label="Provider"
          value={provider}
          disabled={!models.length}
          options={providerOptions(models, model).map((id) => ({
            value: id,
            label: providerName(id),
          }))}
          onChange={(value) => {
            const first = models.find((m) => modelProvider(m.id) === value);
            if (first) onChange(first.id);
          }}
        />
      </div>
      <div className="field">
        <span>Model</span>
        <SelectDropdown
          label="Model"
          value={model}
          disabled={!available.length}
          options={[
            ...(!available.some((m) => m.id === model)
              ? [{ value: model, label: model || "Select a model" }]
              : []),
            ...available.map((m) => ({ value: m.id, label: m.name })),
          ]}
          onChange={onChange}
        />
      </div>
      {!models.length && (
        <p className="muted">
          Model catalog unavailable. Your saved selection is preserved;
          reconnect and reopen to try again.
        </p>
      )}
    </>
  );
}
