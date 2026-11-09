import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Check, ChevronRight, CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useStore, useT } from "../store";

// ── 按钮 ────────────────────────────────────────────────────────────────────

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "primary" | "ghost" | "danger";
  size?: "md" | "sm";
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "default", size = "md", icon, className, children, type, ...rest }, ref) {
  const classes = ["btn", variant !== "default" && `btn-${variant}`, size === "sm" && "btn-sm", className].filter(Boolean).join(" ");
  return (
    <button ref={ref} type={type ?? "button"} className={classes} {...rest}>
      {icon}
      {children}
    </button>
  );
});

export function Tip({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <TooltipPrimitive.Root delayDuration={350}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content className="tooltip" sideOffset={6}>
          {label}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton({ label, icon, className, type, ...rest }, ref) {
  return (
    <Tip label={label}>
      <button ref={ref} type={type ?? "button"} aria-label={label} className={["icon-btn", className].filter(Boolean).join(" ")} {...rest}>
        {icon}
      </button>
    </Tip>
  );
});

export const TooltipProvider = TooltipPrimitive.Provider;

// ── 菜单 ────────────────────────────────────────────────────────────────────

export type MenuEntry =
  | { type?: "item"; label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean; checked?: boolean }
  | { type: "separator" }
  | { type: "label"; label: string }
  | { type: "sub"; label: string; icon?: ReactNode; items: MenuEntry[]; disabled?: boolean };

function renderEntries(items: MenuEntry[], keyPrefix = "") {
  return items.map((entry, index) => {
    const key = `${keyPrefix}${index}`;
    if (entry.type === "separator") return <DropdownMenu.Separator key={key} className="menu-sep" />;
    if (entry.type === "label") {
      return (
        <DropdownMenu.Label key={key} className="menu-label">
          {entry.label}
        </DropdownMenu.Label>
      );
    }
    if (entry.type === "sub") {
      return (
        <DropdownMenu.Sub key={key}>
          <DropdownMenu.SubTrigger className="menu-item" disabled={entry.disabled}>
            {entry.icon}
            {entry.label}
            <ChevronRight size={14} className="menu-check" />
          </DropdownMenu.SubTrigger>
          <DropdownMenu.Portal>
            <DropdownMenu.SubContent className="menu" sideOffset={4}>
              {renderEntries(entry.items, `${key}.`)}
            </DropdownMenu.SubContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Sub>
      );
    }
    return (
      <DropdownMenu.Item key={key} className={["menu-item", entry.danger && "menu-item-danger"].filter(Boolean).join(" ")} disabled={entry.disabled} onSelect={entry.onSelect}>
        {entry.icon}
        {entry.label}
        {entry.checked && <Check size={14} className="menu-check" />}
      </DropdownMenu.Item>
    );
  });
}

export function Menu({ trigger, items, align = "end" }: { trigger: ReactNode; items: MenuEntry[]; align?: "start" | "end" | "center" }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align={align} sideOffset={6} collisionPadding={8}>
          {renderEntries(items)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// ── 对话框 ──────────────────────────────────────────────────────────────────

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  children?: ReactNode;
}

export function Modal({ open, onOpenChange, title, description, footer, wide, children }: ModalProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="overlay" />
        <DialogPrimitive.Content className={["dialog", wide && "dialog-wide"].filter(Boolean).join(" ")} aria-describedby={description ? undefined : undefined}>
          <div className="dialog-head">
            <DialogPrimitive.Title className="dialog-title">{title}</DialogPrimitive.Title>
            {description && <DialogPrimitive.Description className="dialog-desc">{description}</DialogPrimitive.Description>}
          </div>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-foot">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, description, confirmLabel, danger, busy, onConfirm, onCancel }: ConfirmProps) {
  const t = useT();
  return (
    <Modal
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t("action.cancel")}
          </Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}

// ── 表单 ────────────────────────────────────────────────────────────────────

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string }) {
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} role="tab" aria-selected={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ── 状态展示 ────────────────────────────────────────────────────────────────

export function Badge({ tone, children, title }: { tone?: "accent" | "warn" | "danger" | "ok"; children: ReactNode; title?: string }) {
  return (
    <span className={["badge", tone && `badge-${tone}`].filter(Boolean).join(" ")} title={title}>
      {children}
    </span>
  );
}

export function Spinner() {
  return <span className="spinner" role="progressbar" aria-label="loading" />;
}

export function EmptyState({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <div>{children}</div>}
      {actions && <div className="empty-actions">{actions}</div>}
    </div>
  );
}

export function Callout({ tone = "warn", children }: { tone?: "warn" | "danger" | "info"; children: ReactNode }) {
  const Icon = tone === "info" ? Info : CircleAlert;
  return (
    <div className={["callout", tone !== "warn" && `callout-${tone}`].filter(Boolean).join(" ")}>
      <Icon size={16} />
      <div className="callout-text">{children}</div>
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((state) => state.toasts);
  const dismiss = useStore((state) => state.dismissToast);
  const t = useT();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((item) => (
        <div key={item.id} className={`toast toast-${item.kind}`}>
          {item.kind === "success" ? <CircleCheck size={16} color="var(--ok)" /> : item.kind === "error" ? <CircleAlert size={16} color="var(--danger)" /> : <Info size={16} color="var(--accent)" />}
          <div className="toast-text">{item.text}</div>
          <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={t("action.close")} onClick={() => dismiss(item.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** 搜索命中处高亮。 */
export function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (let index = lower.indexOf(target); index >= 0; index = lower.indexOf(target, cursor)) {
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(<mark key={index}>{text.slice(index, index + target.length)}</mark>);
    cursor = index + target.length;
  }
  parts.push(text.slice(cursor));
  return <>{parts}</>;
}
