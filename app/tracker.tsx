'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Analysis } from '@/lib/analysis';
import Calendar from './calendar';

type Meal = {
  id: string;
  time: string; // ISO
  description: string;
  analysis: Analysis;
  hasImage: boolean;
};

// Записи из версии без аккаунтов: лежат в браузере, пока их не перенесут.
type OldMeal = Omit<Meal, 'hasImage'> & { image?: string };
const OLD_STORAGE_KEY = 'calorie-counter-meals-v1';
const THUMBNAIL_SIZE = 320;

function readOldMeals(): OldMeal[] {
  try {
    const data = JSON.parse(localStorage.getItem(OLD_STORAGE_KEY) ?? '[]');
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

class SessionLostError extends Error {}

async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new SessionLostError();
  if (!res.ok) throw new Error(data.error || 'Сервер не ответил. Попробуйте ещё раз.');
  return data as T;
}

// Локальная дата в формате YYYY-MM-DD (без сдвига часового пояса).
function todayKey(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function dateKeyOf(iso: string): string {
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

// Сжимает изображение до макс. стороны maxSize и возвращает JPEG data URL.
function resizeImage(src: string, maxSize = 768, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas недоступен'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    img.src = src;
  });
}

const confidenceLabel: Record<Analysis['confidence'], string> = {
  low: 'низкая точность',
  medium: 'средняя точность',
  high: 'высокая точность',
};

function MealCard({ meal, onRemove }: { meal: Meal; onRemove: () => void }) {
  return (
    <div className="meal">
      {meal.hasImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/meals/${meal.id}/image`}
          alt={meal.analysis.dishName}
          loading="lazy"
        />
      )}
      <div className="meal-body">
        <div className="meal-title">
          <strong>
            {meal.analysis.dishName}
            <span className="badge">
              {confidenceLabel[meal.analysis.confidence]}
            </span>
          </strong>
          <span className="kcal">
            {Math.round(meal.analysis.totalCalories)} ккал
          </span>
        </div>
        {meal.description && <div className="desc">«{meal.description}»</div>}
        <div className="items">
          {meal.analysis.items
            .map((it) => `${it.name} — ${it.calories} ккал (${it.portion})`)
            .join(' · ')}
          <br />Б {Math.round(meal.analysis.totalProtein)} · Ж{' '}
          {Math.round(meal.analysis.totalFat)} · У{' '}
          {Math.round(meal.analysis.totalCarbs)} г
          {meal.analysis.notes ? ` · ${meal.analysis.notes}` : ''}
        </div>
        <div className="row-actions">
          <button
            className="btn danger"
            onClick={onRemove}
          >
            Удалить
          </button>
          <span className="sub">
            {new Date(meal.time).toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
      </div>
    </div>
  );
}

// Суммарные калории и БЖУ за день.
function DayTotals({ meals }: { meals: Meal[] }) {
  const sum = (key: 'totalCalories' | 'totalProtein' | 'totalFat' | 'totalCarbs') =>
    Math.round(meals.reduce((acc, m) => acc + (m.analysis[key] || 0), 0));
  return (
    <>
      <div className="total-banner">
        <span className="kcal">{sum('totalCalories')}</span>
        <span className="sub">ккал за день · приёмов пищи: {meals.length}</span>
      </div>
      <div className="macros">
        <span>Белки: {sum('totalProtein')} г</span>
        <span>Жиры: {sum('totalFat')} г</span>
        <span>Углеводы: {sum('totalCarbs')} г</span>
      </div>
    </>
  );
}

function shortDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
  });
}

// Время записи: сейчас или, для прошедшего дня, то же время суток в тот день.
function mealTime(day: string | null): string {
  const d = new Date();
  if (day) {
    const [y, m, date] = day.split('-').map(Number);
    d.setFullYear(y, m - 1, date);
  }
  return d.toISOString();
}

function formatDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export default function Tracker({ onSessionLost }: { onSessionLost: () => void }) {
  const [meals, setMeals] = useState<Meal[]>([]);
  // Пусто до загрузки: страница собирается заранее, и дата сборки не равна сегодняшней.
  const [today, setToday] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // День, на который записывается блюдо; null — сегодня.
  const [pastDate, setPastDate] = useState<string | null>(null);
  const addCardRef = useRef<HTMLDivElement>(null);

  const [image, setImage] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oldMeals, setOldMeals] = useState<OldMeal[]>([]);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const showError = useCallback(
    (e: unknown) => {
      if (e instanceof SessionLostError) onSessionLost();
      else setError(e instanceof Error ? e.message : 'Что-то пошло не так');
    },
    // onSessionLost только сбрасывает состояние родителя
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Загружает записи за месяц (YYYY-MM) и добавляет к уже загруженным.
  const loadMonth = useCallback(
    async (month: string) => {
      const [y, m] = month.split('-').map(Number);
      const from = new Date(y, m - 1, 1).toISOString();
      const to = new Date(y, m, 1).toISOString();
      try {
        const data = await api<{ meals: Meal[] }>(
          `/api/meals?${new URLSearchParams({ from, to })}`
        );
        setMeals((prev) => [
          ...prev.filter((p) => p.time < from || p.time >= to),
          ...data.meals,
        ]);
      } catch (e) {
        showError(e);
      }
    },
    [showError]
  );

  useEffect(() => setOldMeals(readOldMeals()), []);

  const currentMonth = today.slice(0, 7);
  useEffect(() => {
    if (currentMonth) loadMonth(currentMonth);
  }, [currentMonth, loadMonth]);

  // Текущая дата: обновляется, если вкладка осталась открытой после полуночи.
  useEffect(() => {
    const update = () => setToday(todayKey());
    update();
    const timer = setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  // Записи по дням, внутри дня — по времени.
  const mealsByDay = useMemo(() => {
    const byDay: Record<string, Meal[]> = {};
    for (const m of [...meals].sort((a, b) => a.time.localeCompare(b.time))) {
      (byDay[dateKeyOf(m.time)] ??= []).push(m);
    }
    return byDay;
  }, [meals]);

  const kcalByDay = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(mealsByDay).map(([day, list]) => [
          day,
          list.reduce((acc, m) => acc + (m.analysis.totalCalories || 0), 0),
        ])
      ),
    [mealsByDay]
  );

  const todayMeals = mealsByDay[today] ?? [];
  const selectedMeals = selectedDate ? (mealsByDay[selectedDate] ?? []) : [];

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const url = URL.createObjectURL(file);
      try {
        setImage(await resizeImage(url));
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      showError(e);
    }
  }

  function chooseAddDate(day: string) {
    setPastDate(day && day < today ? day : null);
  }

  async function analyze() {
    if (!image && !description.trim()) {
      setError('Добавьте фото или описание блюда.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const analysis = await api<Analysis>('/api/analyze', 'POST', { image, description });
      const meal = {
        id: crypto.randomUUID(),
        time: mealTime(pastDate),
        description: description.trim(),
        analysis,
      };
      const thumbnail = image ? await resizeImage(image, THUMBNAIL_SIZE) : undefined;
      await api('/api/meals', 'POST', { ...meal, image: thumbnail });
      setMeals((prev) => [...prev, { ...meal, hasImage: Boolean(thumbnail) }]);
      if (pastDate) {
        // Показываем результат в календаре; месяц мог быть ещё не загружен.
        setSelectedDate(pastDate);
        loadMonth(pastDate.slice(0, 7));
      }
      setImage(null);
      setDescription('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  async function removeMeal(id: string) {
    setError(null);
    try {
      await api(`/api/meals/${id}`, 'DELETE');
      setMeals((prev) => prev.filter((m) => m.id !== id));
    } catch (e) {
      showError(e);
    }
  }

  // Переносит записи по одной. Из браузера убирает только уже сохранённые в аккаунте.
  async function importOldMeals() {
    setImporting(true);
    setError(null);
    let rest = oldMeals;
    try {
      for (const { id, time, description, analysis, image } of oldMeals) {
        const thumbnail = image
          ? await resizeImage(image, THUMBNAIL_SIZE).catch(() => undefined)
          : undefined;
        await api('/api/meals', 'POST', { id, time, description, analysis, image: thumbnail });
        rest = rest.filter((m) => m.id !== id);
        localStorage.setItem(OLD_STORAGE_KEY, JSON.stringify(rest));
      }
      localStorage.removeItem(OLD_STORAGE_KEY);
    } catch (e) {
      showError(e);
    } finally {
      setOldMeals(rest);
      setImporting(false);
      const months = new Set(oldMeals.map((m) => dateKeyOf(m.time).slice(0, 7)));
      await Promise.all([...months].map(loadMonth));
    }
  }

  return (
    <>
      {oldMeals.length > 0 && (
        <div className="card">
          <p className="section-title">Записи в этом браузере</p>
          <div>
            Здесь остались записи без аккаунта: {oldMeals.length}. Если они ваши, перенесите их
            к себе.
          </div>
          <div className="row-actions">
            <button className="btn" onClick={importOldMeals} disabled={importing}>
              {importing && <span className="spinner" />}
              {importing ? 'Переношу…' : 'Перенести в мой аккаунт'}
            </button>
          </div>
        </div>
      )}
      {error && (
        <div className="card error" role="alert">
          {error}
        </div>
      )}
      <div className="layout">
        <main>
          {/* Сегодня: суммарный итог */}
          <div className="card">
            <p className="section-title">Сегодня{today && `, ${formatDay(today)}`}</p>
            <DayTotals meals={todayMeals} />
          </div>

          {/* Добавление блюда */}
          <div className="card" ref={addCardRef}>
            <p className="section-title">Добавить блюдо</p>
            <label className="date-row">
              День
              <input
                type="date"
                value={pastDate ?? today}
                max={today}
                disabled={busy}
                onChange={(e) => chooseAddDate(e.target.value)}
              />
              {pastDate && (
                <button
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => setPastDate(null)}
                >
                  Вернуть на сегодня
                </button>
              )}
            </label>
            <div
              className="uploader"
              onClick={() => fileRef.current?.click()}
              role="button"
            >
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              {image ? '📷 Фото загружено — нажмите, чтобы заменить' : '📷 Нажмите, чтобы сделать или выбрать фото'}
            </div>

            {image && (
              <div className="preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image} alt="Превью блюда" />
                <button
                  className="btn secondary"
                  onClick={() => {
                    setImage(null);
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                >
                  Убрать фото
                </button>
              </div>
            )}

            <textarea
              style={{ marginTop: 12 }}
              placeholder="Описание блюда (необязательно): состав, размер порции, способ приготовления…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <div className="row-actions">
              <button className="btn" onClick={analyze} disabled={busy}>
                {busy && <span className="spinner" />}
                {busy
                  ? 'Анализирую…'
                  : pastDate
                    ? `Посчитать и записать на ${shortDay(pastDate)}`
                    : 'Посчитать калории'}
              </button>
            </div>
          </div>

          {/* Блюда за сегодня */}
          <div className="card">
            <p className="section-title">Блюда за сегодня</p>
            {todayMeals.length === 0 ? (
              <div className="empty">
                Сегодня пока нет записей.<br />
                Сфотографируйте блюдо и нажмите «Посчитать калории».
              </div>
            ) : (
              todayMeals.map((m) => (
                <MealCard key={m.id} meal={m} onRemove={() => removeMeal(m.id)} />
              ))
            )}
          </div>
        </main>

        {/* Календарь и еда за выбранный день */}
        <aside className="card">
          <p className="section-title">Календарь</p>
          {today && (
            <Calendar
              today={today}
              selected={selectedDate}
              kcalByDay={kcalByDay}
              onSelect={setSelectedDate}
              onMonthChange={loadMonth}
            />
          )}
          <div className="cal-details">
            {selectedDate ? (
              <>
                <p className="section-title">{formatDay(selectedDate)}</p>
                {selectedMeals.length === 0 ? (
                  <div className="empty">В этот день записей нет.</div>
                ) : (
                  <>
                    <DayTotals meals={selectedMeals} />
                    {selectedMeals.map((m) => (
                      <MealCard key={m.id} meal={m} onRemove={() => removeMeal(m.id)} />
                    ))}
                  </>
                )}
                {selectedDate < today && (
                  <div className="row-actions">
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => {
                        chooseAddDate(selectedDate);
                        addCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                    >
                      Добавить в этот день
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="empty">Нажмите на день, чтобы увидеть, что вы ели.</div>
            )}
          </div>
        </aside>
      </div>

      <div className="sub" style={{ textAlign: 'center', marginTop: 8 }}>
        Записи хранятся в вашем аккаунте. Оценки калорий приблизительные.
      </div>
    </>
  );
}
