import { getCloudflareContext } from '@opennextjs/cloudflare';
import { z } from 'zod/v4';

// Модель Workers AI с поддержкой изображений. Ключ не нужен: доступ даёт привязка AI.
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

type AiBinding = {
  run(model: string, input: unknown): Promise<unknown>;
};

const SYSTEM_PROMPT =
  'Ты — нутрициолог-ассистент. По фото и/или текстовому описанию блюда оцениваешь его калорийность и БЖУ. ' +
  'Оцениваешь размеры порций визуально и по описанию. Если данных мало — делаешь разумное допущение и указываешь это в notes. ' +
  'Всегда возвращаешь числовые оценки (не ноль, если блюдо распознано). ' +
  'Сумма калорий всех items согласуется с БЖУ (белки и углеводы — 4 ккал/г, жиры — 9 ккал/г). ' +
  'Отвечаешь на русском языке.\n' +
  // Пример обязателен: без него модель путает формат чисел (52.0 превращалось в 520).
  'Верни только JSON без пояснений и без markdown, числа округляй до целых, например: ' +
  JSON.stringify({
    dishName: 'Овсянка с бананом',
    items: [
      { name: 'Овсянка на молоке', portion: '250 г', calories: 255 },
      { name: 'Банан', portion: '100 г', calories: 89 },
    ],
    totalProtein: 11,
    totalFat: 9,
    totalCarbs: 54,
    confidence: 'medium',
    notes: 'Короткий комментарий: допущения при оценке и что уточнить.',
  }) +
  '. confidence — low, medium или high.';

const amount = (max: number) => z.number().min(0).max(max).transform(Math.round);

// Схема ответа модели. При изменении правь и пример в SYSTEM_PROMPT.
const analysisSchema = z.object({
  dishName: z.string(),
  items: z
    .array(
      z.object({
        name: z.string(),
        portion: z.string(),
        calories: amount(5000), // ккал
      })
    )
    .min(1),
  totalProtein: amount(1000), // граммы на всю порцию
  totalFat: amount(1000),
  totalCarbs: amount(1000),
  confidence: z.enum(['low', 'medium', 'high']),
  notes: z.string(),
});

type UserContent = Array<
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
>;

// Ошибка с текстом, который можно показать пользователю.
class UserError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

function getAi(): AiBinding {
  let ai: AiBinding | undefined;
  try {
    ai = (getCloudflareContext().env as { AI?: AiBinding }).AI;
  } catch {
    // вне Cloudflare (next dev) контекста нет
  }
  if (!ai) throw new UserError('Анализ доступен только на Cloudflare.', 503);
  return ai;
}

async function analyzeDish(ai: AiBinding, userContent: UserContent) {
  const result = (await ai.run(MODEL, {
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_object' },
    chat_template_kwargs: { enable_thinking: false },
    max_completion_tokens: 1500,
    temperature: 0.2,
  })) as { choices?: Array<{ message?: { content?: string | null } }> };

  const content = result.choices?.[0]?.message?.content ?? '';
  const analysis = analysisSchema.parse(JSON.parse(content));
  // Итог считаем сами, чтобы он всегда совпадал с разбивкой.
  const totalCalories = analysis.items.reduce((sum, i) => sum + i.calories, 0);
  return { ...analysis, totalCalories };
}

// Калории и БЖУ не должны расходиться больше чем вдвое (кроме совсем лёгких блюд).
// У алкоголя расхождение законно, поэтому это повод для повтора, а не для отказа.
function isPlausible(a: Awaited<ReturnType<typeof analyzeDish>>): boolean {
  const fromMacros = 4 * a.totalProtein + 9 * a.totalFat + 4 * a.totalCarbs;
  const [low, high] = [fromMacros, a.totalCalories].sort((x, y) => x - y);
  return high - low < 50 || high <= low * 2;
}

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

    // Только встроенные изображения: сервер не должен ходить по чужим ссылкам.
    if (image && !image.startsWith('data:image/')) {
      return Response.json({ error: 'Неверный формат фото.' }, { status: 400 });
    }

    const userContent: UserContent = [];

    const promptText = description?.trim()
      ? `Оцени калорийность блюда. Текстовое описание от пользователя: "${description.trim()}". Учитывай это описание как уточнение состава и размера порции.`
      : 'Оцени калорийность блюда на фото.';

    userContent.push({ type: 'text', text: promptText });

    if (image) {
      userContent.push({ type: 'image_url', image_url: { url: image } });
    }

    const ai = getAi();
    let analysis = await analyzeDish(ai, userContent).catch((err) => {
      // Повтор помогает только при испорченном ответе модели, не при сбое сервиса.
      if (err instanceof SyntaxError || err instanceof z.ZodError) return null;
      throw err;
    });
    if (!analysis || !isPlausible(analysis)) {
      analysis = await analyzeDish(ai, userContent);
    }
    return Response.json(analysis);
  } catch (err) {
    // Только тип: сама ошибка может содержать фото и описание пользователя.
    console.error('analyze error', err instanceof Error ? err.name : 'unknown');
    if (err instanceof UserError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    // Код 4006 — исчерпан дневной лимит Workers AI.
    if (err instanceof Error && /4006|neurons/i.test(err.message)) {
      return Response.json(
        { error: 'Дневной лимит анализов исчерпан. Попробуйте завтра.' },
        { status: 429 }
      );
    }
    return Response.json(
      { error: 'Не удалось проанализировать блюдо. Попробуйте ещё раз.' },
      { status: 500 }
    );
  }
}
