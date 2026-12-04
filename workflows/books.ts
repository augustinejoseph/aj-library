import {
  inspectStep,
  rangeStep,
  finishStep,
  failImportStep,
  prepareStep,
  generateStep,
  publishStep,
  failGenerationStep,
} from "./steps";
export async function importBook(id: string) {
  "use workflow";
  try {
    const count = await inspectStep(id);
    if (!count) return;
    for (let n = 0; n < count; n += 20)
      if (!(await rangeStep(id, n, Math.min(n + 20, count)))) return;
    await finishStep(id);
  } catch (error) {
    await failImportStep(id, String(error));
  }
}
export async function generateBook(id: string) {
  "use workflow";
  try {
    const total = await prepareStep(id);
    for (let n = 0; n < total; n++) {
      if (!(await generateStep(id, n))) return;
    }
    await publishStep(id);
  } catch (error) {
    await failGenerationStep(id, String(error));
  }
}
