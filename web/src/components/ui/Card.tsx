import React from 'react';

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[22px] border border-[var(--border-subtle)] bg-[var(--surface-card)] shadow-[var(--card-shadow)] transition-shadow duration-200 ${className}`}
    >
      {children}
    </section>
  );
}
