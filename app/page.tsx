'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Calendar from './calendar';

type AnalysisItem = { name: string; portion: string; calories: number };

type Analysis = {
  dishName: string;
  totalCalories: number;
  totalProtein: number;
  totalFat: number;
  totalCarbs: number;
  confidence: 'low' | 'medium' | 'high';
  items: AnalysisItem[];
  notes: string;
};

type Meal = {
  id: string;
  time: string; // ISO
  image?: string; // сжатый data URL
  description: string;
  analysis: Analysis;
};

const STORAGE_KEY = 'calorie-counter-meals-v1';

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

// Сохраняет записи. Если место кончилось, убирает фото у самых старых записей
// (калории и описание остаются). Возвращает сохранённый список или null.
function saveMeals(meals: Meal[]): Meal[] | null {
  let current = meals;
  for (;;) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
      return current;
    } catch {
      const oldest = current
        .filter((m) => m.image)
        .sort((a, b) => a.time.localeCompare(b.time))[0];
      if (!oldest) return null;
      current = current.map((m) =>
        m.id === oldest.id ? { ...m, image: undefined } : m
      );
    }
  }
}

// Сжимает изображение до макс. стороны maxSize и возвращает JPEG data URL.
function resizeImage(file: File, maxSize = 768, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else if (height > maxSize) {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas недоступен'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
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
      {meal.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={meal.image} alt={meal.analysis.dishName} />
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

function formatDay(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export default function Home() {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Пусто до загрузки: страница собирается заранее, и дата сборки не равна сегодняшней.
  const [today, setToday] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [image, setImage] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Загрузка из localStorage.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setMeals(JSON.parse(raw));
    } catch {
      // игнорируем повреждённые данные
    }
    setLoaded(true);
  }, []);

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

  // Сохранение в localStorage.
  useEffect(() => {
    if (!loaded) return;
    const saved = saveMeals(meals);
    if (!saved) {
      setError('Не удалось сохранить записи: хранилище браузера недоступно или заполнено.');
    } else if (saved !== meals) {
      setMeals(saved);
      setError('Память браузера заполнена: фото у самых старых записей удалены, калории сохранены.');
    }
  }, [meals, loaded]);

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
      const resized = await resizeImage(file);
      setImage(resized);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка обработки фото');
    }
  }

  async function analyze() {
    if (!image && !description.trim()) {
      setError('Добавьте фото или описание блюда.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, description }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка анализа');

      const meal: Meal = {
        id: crypto.randomUUID(),
        time: new Date().toISOString(),
        image: image || undefined,
        description: description.trim(),
        analysis: data as Analysis,
      };
      setMeals((prev) => [...prev, meal]);
      setImage(null);
      setDescription('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ошибка анализа');
    } finally {
      setBusy(false);
    }
  }

  function removeMeal(id: string) {
    setMeals((prev) => prev.filter((m) => m.id !== id));
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>🥗 Счётчик калорий</h1>
          <div className="sub">ИИ-агент считает калории по фото и описанию</div>
        </div>
      </div>

      <div className="layout">
        <main>
          {/* Сегодня: суммарный итог */}
          <div className="card">
            <p className="section-title">Сегодня{today && `, ${formatDay(today)}`}</p>
            <DayTotals meals={todayMeals} />
          </div>

          {/* Добавление блюда */}
          <div className="card">
            <p className="section-title">Добавить блюдо</p>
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
                {busy ? 'Анализирую…' : 'Посчитать калории'}
              </button>
            </div>
            {error && <div className="error">{error}</div>}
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
              </>
            ) : (
              <div className="empty">Нажмите на день, чтобы увидеть, что вы ели.</div>
            )}
          </div>
        </aside>
      </div>

      <div className="sub" style={{ textAlign: 'center', marginTop: 8 }}>
        Данные хранятся локально в вашем браузере. Оценки калорий приблизительные.
      </div>
    </div>
  );
}
