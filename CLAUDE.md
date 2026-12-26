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
- **Cloudflare D1** (привязка `DB`, база `calorie-counter`) — аккаунты и записи о еде

## Структура

- `app/page.tsx` — проверка сессии: экран входа (`app/auth-form.tsx`) или дневник.
- `app/tracker.tsx` — дневник. Основное окно показывает день, выбранный в календаре
  (`pastDate`, `null` — сегодня), и на него же записывает блюда. Здесь же фото, анализ
  и перенос старых записей из localStorage.
- `app/delete-account.tsx` — удаление аккаунта с подтверждением паролем.
- `app/calendar.tsx` — месячный календарь с калориями по дням.
- `lib/server.ts` — привязки Cloudflare, обёртка `route` (проверка Origin, ошибки), лимиты.
- `lib/auth.ts` — пароли (PBKDF2), сессии (cookie, в базе только хеш токена).
- `lib/analysis.ts` — zod-схемы и тип `Analysis`, общие для сервера и клиента.
- `app/api/auth/*`, `app/api/meals/*` — вход и записи о еде.
- `migrations/` — схема D1.
- `app/api/analyze/route.ts` — серверный маршрут: принимает `{ image, description }`,
  вызывает модель Workers AI, возвращает структурированный разбор блюда (zod-схема).
- `app/globals.css` — стили (тема light/dark через `prefers-color-scheme`).
- `AGENTS.md` — описание ИИ-агента: роль, вход/выход, промпт.

## Ключевые решения

- Фото сжимаются на клиенте (`resizeImage`): 768px для анализа, 320px для хранения,
  чтобы уложиться в бесплатный объём D1.
- Каждый запрос к `meals` фильтруется по `user_id` из сессии, а не из запроса.
- Анализ доступен только после входа, лимит — 30 в день на человека.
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
- Меняешь схему ответа модели — правь `lib/analysis.ts` и пример в `SYSTEM_PROMPT` в `route.ts`.
  В базе уже лежат записи старого формата: новые поля делай необязательными.
- Новая таблица с данными пользователя — с `REFERENCES users(id) ON DELETE CASCADE`,
  иначе они останутся после удаления аккаунта.
- Меняешь таблицы — добавь новый файл в `migrations/`, старые не правь. `npm run deploy`
  применяет миграции сам. Preview-версии работают с той же базой, что и прод.
- Не логируй изображения и описания в прод-логи (персональные данные о питании).
