'use client';

import { useEffect, useState } from 'react';

// Предлагает обновить страницу, если вкладка открыта со старой версией сайта.
export default function UpdateNotice() {
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    async function check() {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const { build } = await res.json();
        if (build) setOutdated(build !== process.env.APP_BUILD);
      } catch {
        // нет сети — проверим в следующий раз
      }
    }
    check();
    const timer = setInterval(check, 5 * 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  if (!outdated) return null;
  return (
    <div className="update-notice" role="status">
      Вышла новая версия сайта.
      <button className="btn" onClick={() => location.reload()}>
        Обновить
      </button>
    </div>
  );
}
