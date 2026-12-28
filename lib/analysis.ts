import { z } from 'zod/v4';

const amount = (max: number) => z.number().min(0).max(max).transform(Math.round);

const itemSchema = z.object({
  name: z.string(),
  portion: z.string(),
  calories: amount(5000), // ккал
});

// Схема ответа модели. При изменении правь и пример в SYSTEM_PROMPT (api/analyze).
export const analysisSchema = z.object({
  dishName: z.string(),
  items: z.array(itemSchema).min(1),
  totalProtein: amount(1000), // граммы на всю порцию
  totalFat: amount(1000),
  totalCarbs: amount(1000),
  confidence: z.enum(['low', 'medium', 'high']),
  notes: z.string(),
});

// То, что хранится в базе: с итогом, который посчитал сервер.
export const storedAnalysisSchema = analysisSchema.extend({
  items: z.array(itemSchema).max(100),
  totalCalories: amount(100_000),
  edited: z.boolean().optional(), // числа исправлены вручную
});

// Поля записи, которые можно менять.
export const mealFieldsSchema = z.object({
  time: z.iso.datetime(),
  description: z.string().max(2000),
  analysis: storedAnalysisSchema,
});

export type Analysis = z.infer<typeof storedAnalysisSchema>;
