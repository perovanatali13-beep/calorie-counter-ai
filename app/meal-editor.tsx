'use client';

import { useState, type FormEvent } from 'react';
import type { Analysis } from '@/lib/analysis';

export type MealFields = { time: string; description: string; analysis: Analysis };

type Props = {
  meal: MealFields;
  today: string; // YYYY-MM-DD
  onSave: (fields: MealFields) => Promise<void>;
  onRecalculate: (description: string) => Promise<Analysis>;
  onCancel: () => void;
};

const pad = (n: number) => String(n).padStart(2, '0');

const NUMBERS = [
  { key: 'totalCalories', label: 'Калории, ккал', max: 100_000 },
  { key: 'totalProtein', label: 'Белки, г', max: 1000 },
  { key: 'totalFat', label: 'Жиры, г', max: 1000 },
  { key: 'totalCarbs', label: 'Углеводы, г', max: 1000 },
] as const;

type NumberKey = (typeof NUMBERS)[number]['key'];

const numbersOf = (a: Analysis) =>
  Object.fromEntries(NUMBERS.map(({ key }) => [key, String(Math.round(a[key]))])) as Record<
    NumberKey,
    string
  >;

export default function MealEditor({ meal, today, onSave, onRecalculate, onCancel }: Props) {
  const initial = new Date(meal.time);
  const initialDate = `${initial.getFullYear()}-${pad(initial.getMonth() + 1)}-${pad(initial.getDate())}`;
  const initialClock = `${pad(initial.getHours())}:${pad(initial.getMinutes())}`;

  // Основа правки: исходный разбор или новый после пересчёта.
  const [base, setBase] = useState(meal.analysis);
  const [dishName, setDishName] = useState(meal.analysis.dishName);
  const [numbers, setNumbers] = useState(() => numbersOf(meal.analysis));
  const [date, setDate] = useState(initialDate);
  const [clock, setClock] = useState(initialClock);
  const [description, setDescription] = useState(meal.description);
  const [busy, setBusy] = useState<'save' | 'recalculate' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const baseNumbers = numbersOf(base);
  const numbersChanged = NUMBERS.some(({ key }) => numbers[key] !== baseNumbers[key]);

  async function run(kind: 'save' | 'recalculate', action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Что-то пошло не так');
    }
    setBusy(null);
  }

  function recalculate() {
    return run('recalculate', async () => {
      const analysis = await onRecalculate(description.trim());
      setBase(analysis);
      setDishName(analysis.dishName);
      setNumbers(numbersOf(analysis));
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    return run('save', () => {
      const analysis: Analysis = { ...base, dishName: dishName.trim() || base.dishName };
      if (numbersChanged) {
        for (const { key } of NUMBERS) analysis[key] = Math.round(Number(numbers[key]));
        analysis.edited = true;
        // Прежние разбивка и комментарий больше не соответствуют числам.
        analysis.items = [];
        analysis.notes = '';
      }
      const moved = date !== initialDate || clock !== initialClock;
      return onSave({
        time: moved ? new Date(`${date}T${clock}`).toISOString() : meal.time,
        description: description.trim(),
        analysis,
      });
    });
  }

  return (
    <form className="meal-editor" onSubmit={submit}>
      <label>
        Название
        <input
          type="text"
          required
          maxLength={200}
          value={dishName}
          onChange={(e) => setDishName(e.target.value)}
        />
      </label>
      <label>
        Описание: состав, размер порции
        <textarea
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="btn secondary"
        disabled={busy !== null || !description.trim()}
        onClick={recalculate}
      >
        {busy === 'recalculate' ? 'Пересчитываю…' : 'Пересчитать по описанию'}
      </button>
      <div className="fields">
        {NUMBERS.map(({ key, label, max }) => (
          <label key={key}>
            {label}
            <input
              type="number"
              inputMode="numeric"
              required
              min={0}
              max={max}
              value={numbers[key]}
              onChange={(e) => setNumbers((prev) => ({ ...prev, [key]: e.target.value }))}
            />
          </label>
        ))}
        <label>
          Дата
          <input
            type="date"
            required
            max={today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label>
          Время
          <input
            type="time"
            required
            value={clock}
            onChange={(e) => setClock(e.target.value)}
          />
        </label>
      </div>
      {numbersChanged && base.items.length > 0 && (
        <div className="hint">Разбивка по продуктам исчезнет: она не совпадёт с вашими числами.</div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="row-actions">
        <button className="btn" disabled={busy !== null}>
          {busy === 'save' ? 'Сохраняю…' : 'Сохранить'}
        </button>
        <button type="button" className="btn secondary" disabled={busy !== null} onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}
