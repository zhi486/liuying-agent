import type { ReactNode, Ref } from 'react';
import styles from './ActionDialog.module.css';

export function ActionDialog({
  ref,
  title,
  busy,
  children,
  actions,
}: {
  ref: Ref<HTMLDialogElement>;
  title: string;
  busy: boolean;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label={title}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <strong>{title}</strong>
      <div className={styles.body}>{children}</div>
      <div className={styles.actions}>{actions}</div>
    </dialog>
  );
}
