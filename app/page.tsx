'use client';

import { useCallback, useEffect, useState } from 'react';
import AuthForm from './auth-form';
import Tracker from './tracker';

export default function Home() {
  // undefined — ещё не знаем, вошёл ли пользователь.
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const checkSession = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setEmail(data.user?.email ?? null);
    } catch {
      setError('Не удалось связаться с сервером.');
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  async function logout() {
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) throw new Error();
      setEmail(null);
    } catch {
      setError('Не удалось выйти. Попробуйте ещё раз.');
    }
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>🥗 Счётчик калорий</h1>
          <div className="sub">ИИ-агент считает калории по фото и описанию</div>
        </div>
        {email && (
          <div className="account">
            <span className="sub">{email}</span>
            <button className="btn secondary" onClick={logout}>
              Выйти
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="card">
          <div className="error" role="alert">
            {error}
          </div>
          {email === undefined && (
            <div className="row-actions">
              <button className="btn" onClick={checkSession}>
                Повторить
              </button>
            </div>
          )}
        </div>
      )}
      {email === undefined && !error && <div className="empty">Загрузка…</div>}
      {email === null && <AuthForm onDone={setEmail} />}
      {email && <Tracker key={email} onSessionLost={() => setEmail(null)} />}
    </div>
  );
}
