import { useEffect, useId, useRef } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
import { clsx as cn } from 'clsx';
import { XIcon } from './icons/x.tsx';
import { ActionIcon } from './icons/actions.tsx';
import type { ActionIconName } from './icons/actions.tsx';

// Local shadcn-style primitives: semantic tokens, data slots, variants and composition.
// Native form controls and dialog retain browser accessibility without a second UI runtime.
const buttonVariants = cva('button', {
  variants: { variant: { default: 'button-primary', outline: 'button-outline', ghost: 'button-ghost' },
    size: { default: 'button-md', sm: 'button-sm', icon: 'button-icon' } },
  defaultVariants: { variant: 'default', size: 'default' },
});

/** @summary Shared action variants. */
export function Button({ className, variant, size, type = 'button', ...props }: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return <button data-slot="button" type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
/** @summary Compact named action with a native tooltip and keyboard-accessible label. */
export function IconButton({icon,label,variant='outline',...props}:Omit<ComponentProps<typeof Button>,'size'|'children'|'aria-label'|'title'> & {icon:ActionIconName;label:string}) {
  return <Button {...props} variant={variant} size="icon" aria-label={label} title={label}><ActionIcon name={icon}/></Button>;
}
export function Card({ className, ...props }: ComponentProps<'article'>) {
  return <article data-slot="card" className={cn('card', className)} {...props} />;
}
export function CardHeader(props: ComponentProps<'header'>) { return <header data-slot="card-header" {...props} />; }
export function CardTitle(props: ComponentProps<'h3'>) { return <h3 data-slot="card-title" {...props} />; }
export function CardDescription(props: ComponentProps<'p'>) { return <p data-slot="card-description" {...props} />; }
export function CardContent(props: ComponentProps<'div'>) { return <div data-slot="card-content" {...props} />; }
export function CardFooter(props: ComponentProps<'footer'>) { return <footer data-slot="card-footer" {...props} />; }
export function Badge(props: ComponentProps<'span'>) { return <span data-slot="badge" {...props} />; }
export function FieldGroup(props: ComponentProps<'div'>) { return <div data-slot="field-group" {...props} />; }
export function Field(props: ComponentProps<'div'>) { return <div data-slot="field" {...props} />; }
export function FieldLabel(props: ComponentProps<'label'>) { return <label data-slot="field-label" {...props} />; }
export function FieldSet(props: ComponentProps<'fieldset'>) { return <fieldset data-slot="field-set" {...props} />; }
export function FieldLegend(props: ComponentProps<'legend'>) { return <legend data-slot="field-legend" {...props} />; }
export function Input(props: ComponentProps<'input'>) { return <input data-slot="input" {...props} />; }
export function Textarea(props: ComponentProps<'textarea'>) { return <textarea data-slot="textarea" {...props} />; }
export function Checkbox(props: Omit<ComponentProps<'input'>, 'type'>) { return <input data-slot="checkbox" type="checkbox" {...props} />; }
export function Select(props: ComponentProps<'select'>) { return <select data-slot="select" {...props} />; }
export function Alert({ children }: { children: ReactNode }) { return <div data-slot="alert" role="alert">{children}</div>; }
export function Empty({ children }: { children: ReactNode }) { return <div data-slot="empty">{children}</div>; }
export function Separator() { return <hr data-slot="separator" />; }
export function Skeleton() { return <div data-slot="skeleton" role="status">读取中…</div>; }

/** @summary Single modal content with native inert backdrop, no light dismiss, and explicit close. */
export function Dialog({ title, busy, onClose, children, className }: { title: string; busy: boolean; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} data-slot="dialog" className={className} aria-labelledby={titleId} onCancel={event => event.preventDefault()}>
    <header data-slot="dialog-header" className="dialog-header">
      <h2 id={titleId} data-slot="dialog-title">{title}</h2>
      <Button variant="ghost" size="icon" aria-label="关闭弹窗" title="关闭弹窗" disabled={busy} onClick={onClose}>
        <XIcon />
      </Button>
    </header>
    <div data-slot="dialog-content" className="dialog-content">{children}</div>
  </dialog>;
}
