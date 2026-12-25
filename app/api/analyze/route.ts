import { generateObject } from 'ai';
import { z } from 'zod';

export const maxDuration = 60;

// Схема ответа модели — структурированный разбор блюда.
const analysisSchema = z.object({
  dishName: z.string().describe('Краткое название блюда на русском языке'),
  totalCalories: z
    .number()
    .describe('Итоговая оценка калорийности всей порции, ккал'),
  totalProtein: z.number().describe('Белки всей порции, граммы'),
  totalFat: z.number().describe('Жиры всей порции, граммы'),
  totalCarbs: z.number().describe('Углеводы всей порции, граммы'),
  confidence: z
    .enum(['low', 'medium', 'high'])
    .describe('Уверенность в оценке'),
  items: z
    .array(
      z.object({
        name: z.string().describe('Название компонента блюда'),
        portion: z.string().describe('Оценка размера порции, напр. "150 г"'),
        calories: z.number().describe('Калории компонента, ккал'),
      })
    )
    .describe('Разбивка блюда по компонентам'),
  notes: z
    .string()
    .describe(
      'Короткий комментарий: допущения при оценке и что уточнить для точности'
    ),
});

export async function POST(req: Request) {
  try {
    const { image, description } = (await req.json()) as {
      image?: string;
      description?: string;
    };

    if (!image && !description) {
      return Response.json(
        { error: 'Нужно фото блюда или его текстовое описание.' },
        { status: 400 }
      );
    }

    const userContent: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; image: string }
    > = [];

    const promptText = description?.trim()
      ? `Оцени калорийность блюда. Текстовое описание от пользователя: "${description.trim()}". Учитывай это описание как уточнение состава и размера порции.`
      : 'Оцени калорийность блюда на фото.';

    userContent.push({ type: 'text', text: promptText });

    if (image) {
      userContent.push({ type: 'image', image });
    }

    const { object } = await generateObject({
      model: 'anthropic/claude-sonnet-5',
      schema: analysisSchema,
      system:
        'Ты — нутрициолог-ассистент. По фото и/или текстовому описанию блюда оцениваешь его калорийность и БЖУ. ' +
        'Оцениваешь размеры порций визуально и по описанию. Если данных мало — делаешь разумное допущение и указываешь это в notes. ' +
        'Всегда возвращаешь числовые оценки (не ноль, если блюдо распознано). Отвечаешь на русском языке.',
      messages: [{ role: 'user', content: userContent }],
    });

    return Response.json(object);
  } catch (err) {
    // Только тип и код: сама ошибка может содержать фото и описание пользователя.
    console.error('analyze error', {
      name: err instanceof Error ? err.name : 'unknown',
      statusCode: (err as { statusCode?: number } | null)?.statusCode,
    });
    const message =
      err instanceof Error ? err.message : 'Не удалось проанализировать блюдо.';
    return Response.json({ error: message }, { status: 500 });
  }
}
