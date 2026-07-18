import type { Metadata } from 'next';
import './globals.css';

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
      <body>{children}</body>
    </html>
  );
}
