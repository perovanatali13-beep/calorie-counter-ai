'use client';

import { useEffect, useState } from 'react';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const pad = (n: number) => String(n).padStart(2, '0');

type Props = {
  today: string; // YYYY-MM-DD
  selected: string | null;
  kcalByDay: Record<string, number>;
  onSelect: (day: string) => void;
  onMonthChange: (month: string) => void; // YYYY-MM
};

// Месячная сетка: под числом — калории за день, если есть записи.
export default function Calendar({ today, selected, kcalByDay, onSelect, onMonthChange }: Props) {
  const [month, setMonth] = useState(today.slice(0, 7)); // YYYY-MM
  // День могли выбрать и вне календаря — показываем его месяц.
  useEffect(() => {
    if (selected) setMonth(selected.slice(0, 7));
  }, [selected]);

  const [year, monthNumber] = month.split('-').map(Number);

  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  // Сдвиг первого числа: неделя начинается с понедельника.
  const offset = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const title = new Date(year, monthNumber - 1, 1).toLocaleDateString('ru-RU', {
    month: 'long',
    year: 'numeric',
  });

  function shiftMonth(delta: number) {
    const d = new Date(year, monthNumber - 1 + delta, 1);
    const next = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    setMonth(next);
    onMonthChange(next);
  }

  return (
    <div>
      <div className="cal-head">
        <button
          className="cal-nav"
          onClick={() => shiftMonth(-1)}
          aria-label="Предыдущий месяц"
        >
          ‹
        </button>
        <strong aria-live="polite">{title}</strong>
        <button
          className="cal-nav"
          onClick={() => shiftMonth(1)}
          disabled={month >= today.slice(0, 7)}
          aria-label="Следующий месяц"
        >
          ›
        </button>
      </div>
      <div className="cal-grid">
        {WEEKDAYS.map((d) => (
          <span className="cal-weekday" key={d}>
            {d}
          </span>
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = `${month}-${pad(i + 1)}`;
          const kcal = kcalByDay[day];
          const label = new Date(year, monthNumber - 1, i + 1).toLocaleDateString(
            'ru-RU',
            { day: 'numeric', month: 'long' }
          );
          return (
            <button
              key={day}
              className={`cal-day${day === today ? ' today' : ''}${
                kcal !== undefined ? ' has-meals' : ''
              }`}
              style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
              disabled={day > today}
              aria-pressed={day === selected}
              aria-label={
                kcal !== undefined ? `${label}, ${Math.round(kcal)} ккал` : label
              }
              onClick={() => onSelect(day)}
            >
              {i + 1}
              <small>{kcal !== undefined ? Math.round(kcal) : ''}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
