import { z } from 'zod/v4';
import { analysisSchema } from '@/lib/analysis';
import { requireUser } from '@/lib/auth';
import { getEnv, rateLimit, readBody, route, UserError } from '@/lib/server';

// Модель Workers AI с поддержкой изображений. Ключ не нужен: доступ даёт привязка AI.
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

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

const requestSchema = z.object({
  // Только встроенные изображения: сервер не должен ходить по чужим ссылкам.
  image: z.string().startsWith('data:image/').nullish(),
  description: z.string().max(2000).optional(),
});

type UserContent = Array<
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
>;

async function analyzeDish(userContent: UserContent) {
  const result = (await getEnv().AI.run(MODEL, {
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

export const POST = route('analyze', async (req) => {
  const user = await requireUser();
  const { image, description } = await readBody(req, requestSchema, 2_000_000);
  const text = description?.trim();
  if (!image && !text) {
    throw new UserError('Нужно фото блюда или его текстовое описание.', 400);
  }
  // Бесплатный лимит Workers AI общий на всех, поэтому ограничиваем каждого.
  await rateLimit(`analyze:${user.id}`, 30, 86_400, 'Лимит — 30 анализов в день. Попробуйте завтра.');

  const userContent: UserContent = [
    {
      type: 'text',
      text: text
        ? `Оцени калорийность блюда. Текстовое описание от пользователя: "${text}". Учитывай это описание как уточнение состава и размера порции.`
        : 'Оцени калорийность блюда на фото.',
    },
  ];
  if (image) userContent.push({ type: 'image_url', image_url: { url: image } });

  try {
    let analysis = await analyzeDish(userContent).catch((err) => {
      // Повтор помогает только при испорченном ответе модели, не при сбое сервиса.
      if (err instanceof SyntaxError || err instanceof z.ZodError) return null;
      throw err;
    });
    if (!analysis || !isPlausible(analysis)) {
      analysis = await analyzeDish(userContent);
    }
    return Response.json(analysis);
  } catch (err) {
    // Код 4006 — исчерпан дневной лимит Workers AI.
    if (err instanceof Error && /4006|neurons/i.test(err.message)) {
      throw new UserError('Дневной лимит анализов исчерпан. Попробуйте завтра.', 429);
    }
    throw err;
  }
});
