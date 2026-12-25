'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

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

export default function Home() {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedDate, setSelectedDate] = useState(todayKey());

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

  const dayMeals = useMemo(
    () =>
      meals
        .filter((m) => dateKeyOf(m.time) === selectedDate)
        .sort((a, b) => a.time.localeCompare(b.time)),
    [meals, selectedDate]
  );

  const dayTotals = useMemo(() => {
    return dayMeals.reduce(
      (acc, m) => {
        acc.kcal += m.analysis.totalCalories || 0;
        acc.protein += m.analysis.totalProtein || 0;
        acc.fat += m.analysis.totalFat || 0;
        acc.carbs += m.analysis.totalCarbs || 0;
        return acc;
      },
      { kcal: 0, protein: 0, fat: 0, carbs: 0 }
    );
  }, [dayMeals]);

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

      // Время приёма пищи — в рамках выбранной даты (текущее время дня).
      const now = new Date();
      const time =
        selectedDate === todayKey()
          ? now.toISOString()
          : new Date(`${selectedDate}T${now.toTimeString().slice(0, 8)}`).toISOString();

      const meal: Meal = {
        id: crypto.randomUUID(),
        time,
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

  const dateLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString(
    'ru-RU',
    { weekday: 'long', day: 'numeric', month: 'long' }
  );

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>🥗 Счётчик калорий</h1>
          <div className="sub">ИИ-агент считает калории по фото и описанию</div>
        </div>
      </div>

      {/* Выбор даты + суммарный итог */}
      <div className="card">
        <div className="date-row">
          <label htmlFor="date">Дата:</label>
          <input
            id="date"
            type="date"
            value={selectedDate}
            max={todayKey()}
            onChange={(e) => setSelectedDate(e.target.value)}
          />
          <span className="sub" style={{ textTransform: 'capitalize' }}>
            {dateLabel}
          </span>
        </div>
        <div className="total-banner">
          <span className="kcal">{Math.round(dayTotals.kcal)}</span>
          <span className="sub">ккал за день · приёмов пищи: {dayMeals.length}</span>
        </div>
        <div className="macros">
          <span>Белки: {Math.round(dayTotals.protein)} г</span>
          <span>Жиры: {Math.round(dayTotals.fat)} г</span>
          <span>Углеводы: {Math.round(dayTotals.carbs)} г</span>
        </div>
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

      {/* Список блюд за день */}
      <div className="card">
        <p className="section-title">Блюда за день</p>
        {dayMeals.length === 0 ? (
          <div className="empty">
            Пока нет записей за этот день.<br />
            Сфотографируйте блюдо и нажмите «Посчитать калории».
          </div>
        ) : (
          dayMeals.map((m) => (
            <div className="meal" key={m.id}>
              {m.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.image} alt={m.analysis.dishName} />
              )}
              <div className="meal-body">
                <div className="meal-title">
                  <strong>
                    {m.analysis.dishName}
                    <span className="badge">
                      {confidenceLabel[m.analysis.confidence]}
                    </span>
                  </strong>
                  <span className="kcal">
                    {Math.round(m.analysis.totalCalories)} ккал
                  </span>
                </div>
                {m.description && <div className="desc">«{m.description}»</div>}
                <div className="items">
                  {m.analysis.items
                    .map((it) => `${it.name} — ${it.calories} ккал (${it.portion})`)
                    .join(' · ')}
                  <br />Б {Math.round(m.analysis.totalProtein)} · Ж{' '}
                  {Math.round(m.analysis.totalFat)} · У{' '}
                  {Math.round(m.analysis.totalCarbs)} г
                  {m.analysis.notes ? ` · ${m.analysis.notes}` : ''}
                </div>
                <div className="row-actions">
                  <button
                    className="btn danger"
                    onClick={() => removeMeal(m.id)}
                  >
                    Удалить
                  </button>
                  <span className="sub">
                    {new Date(m.time).toLocaleTimeString('ru-RU', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="sub" style={{ textAlign: 'center', marginTop: 8 }}>
        Данные хранятся локально в вашем браузере. Оценки калорий приблизительные.
      </div>
    </div>
  );
}
