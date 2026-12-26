'use client';

import { useState, type FormEvent } from 'react';

type Props = { email: string; onDeleted: () => void; onSessionLost: () => void };

export default function DeleteAccount({ email, onDeleted, onSessionLost }: Props) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setPassword('');
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.status === 401) return onSessionLost();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Сервер не ответил. Попробуйте ещё раз.');
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить аккаунт');
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="delete-link">
        <button className="btn danger" onClick={() => setOpen(true)}>
          Удалить аккаунт
        </button>
      </div>
    );
  }

  return (
    <form className="card auth" onSubmit={submit}>
      <h2>Удалить аккаунт?</h2>
      <div>
        Аккаунт {email}, все записи о еде и фото удалятся навсегда. Восстановить их будет нельзя.
      </div>
      <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
      <label>
        Введите пароль, чтобы подтвердить
        <input
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          maxLength={200}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <button type="button" className="btn secondary" onClick={close} disabled={busy}>
        Отмена
      </button>
      <button className="btn destructive" disabled={busy}>
        {busy && <span className="spinner" />}
        Удалить навсегда
      </button>
    </form>
  );
}
