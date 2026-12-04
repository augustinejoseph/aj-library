"use client";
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
      <label>
        Provider
        <select
          value={provider}
          disabled={!models.length}
          onChange={(e) => {
            const first = models.find(
              (m) => modelProvider(m.id) === e.target.value,
            );
            if (first) onChange(first.id);
          }}
        >
          {!provider && <option value="">Select a provider</option>}
          {providerOptions(models, model).map((id) => (
            <option key={id} value={id}>
              {providerName(id)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Model
        <select
          value={model}
          disabled={!available.length}
          onChange={(e) => onChange(e.target.value)}
        >
          {!available.some((m) => m.id === model) && (
            <option value={model}>{model || "Select a model"}</option>
          )}
          {available.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {!models.length && (
        <p className="muted">
          Model catalog unavailable. Your saved selection is preserved;
          reconnect and reopen to try again.
        </p>
      )}
    </>
  );
}
