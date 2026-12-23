import type { ReactNode } from 'react';

interface Props { name: string; title: string; isOpen: boolean; onToggle: () => void; children: ReactNode }

/** A section of the side panel that can be closed to a single line. */
export function Fold({ name, title, isOpen, onToggle, children }: Props) {
  return (
    <section aria-label={name}>
      <h3><button type="button" className="fold" aria-expanded={isOpen} onClick={onToggle}>{title}</button></h3>
      {isOpen && children}
    </section>
  );
}
