# CLAUDE.md

Руководство для Claude Code при работе с этим репозиторием.

## О проекте

Веб-приложение — ИИ-агент подсчёта калорий. Пользователь загружает фото блюда
(3–4 раза в день) и опционально добавляет текстовое описание. Агент распознаёт
блюдо по изображению **и** тексту, оценивает калорийность и БЖУ, ведёт список
приёмов пищи по дням и показывает суммарный итог за выбранную дату (выбор через
календарь).

## Стек

- **Next.js 15** (App Router) + React 19 + TypeScript
- **Cloudflare Workers AI**, модель `@cf/google/gemma-4-26b-a4b-it` (vision) через привязку `AI`
- **Структурированный ответ**: JSON-режим + пример в промпте + проверка zod-схемой
- Хранение истории — `localStorage` на стороне клиента (одно устройство, без БД)

## Структура

- `app/page.tsx` — весь UI и клиентская логика: загрузка/сжатие фото, вызов API,
  хранение в localStorage, экран «сегодня», еда за день, выбранный в календаре.
- `app/calendar.tsx` — месячный календарь с калориями по дням.
- `app/api/analyze/route.ts` — серверный маршрут: принимает `{ image, description }`,
  вызывает модель Workers AI, возвращает структурированный разбор блюда (zod-схема).
- `app/globals.css` — стили (тема light/dark через `prefers-color-scheme`).
- `AGENTS.md` — описание ИИ-агента: роль, вход/выход, промпт.

## Ключевые решения

- Изображения сжимаются на клиенте (`resizeImage`, макс. сторона 768px, JPEG)
  перед отправкой и хранением — чтобы не переполнять localStorage и снизить трафик.
- Даты нормализуются к локальному `YYYY-MM-DD` без сдвига таймзоны (`todayKey`,
  `dateKeyOf`).
- Модель всегда отвечает на русском, возвращает числовые оценки и `notes` с
  допущениями.

## Окружение

- Ключи и `.env` не нужны: доступ к модели даёт привязка `AI` в `wrangler.jsonc`.
- В `next dev` анализ недоступен (привязки нет, ответ 503). Проверять на preview-версии,
  она не затрагивает прод: `npx opennextjs-cloudflare build`, затем
  `OPEN_NEXT_DEPLOY=true npx wrangler versions upload`.

## Команды

```bash
npm install      # установка зависимостей
npm run dev      # локальная разработка (http://localhost:3000)
npm run build    # прод-сборка
npm run deploy   # сборка и деплой на Cloudflare Workers (OpenNext)
```

## Деплой на Cloudflare

- Адаптер `@opennextjs/cloudflare`, конфиг — `wrangler.jsonc` и `open-next.config.ts`.
  Воркер `calorie-counter-ai`: https://calorie-counter-ai.calorie-counter-ai.workers.dev
- На Windows `opennextjs-cloudflare deploy` падает (локальный workerd крашится),
  поэтому `npm run deploy` (`scripts/deploy.mjs`) делает два шага: `opennextjs-cloudflare build`,
  затем `wrangler deploy` с `OPEN_NEXT_DEPLOY=true` (отключает делегирование в OpenNext).
  Проверка без публикации: `npm run deploy -- --dry-run`.

## При доработке

- Не включай `response_format: json_schema` с целыми числами: модель пишет `52.0`,
  и получается 520. Меняешь промпт или модель — прогони один запрос несколько раз.
- Меняешь схему ответа модели — правь `analysisSchema` и пример в `SYSTEM_PROMPT` в `route.ts` **и** типы
  `Analysis`/`AnalysisItem` в `page.tsx` синхронно.
- Не логируй изображения и описания в прод-логи (персональные данные о питании).
