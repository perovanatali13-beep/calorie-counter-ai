import type { Metadata } from 'next';
import UpdateNotice from './update-notice';
import './globals.css';

// Без кеширования страницы: иначе после публикации люди видят старую версию.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Счётчик калорий · ИИ-агент',
  description:
    'ИИ-агент подсчёта калорий по фото и описанию блюда с суммарным итогом за день.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <body>
        <UpdateNotice />
        {children}
      </body>
    </html>
  );
}
