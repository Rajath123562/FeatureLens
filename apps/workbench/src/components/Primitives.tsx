import React, { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  ColumnDef,
  SortingState,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import DiffViewerPkg from "react-diff-viewer-continued";
import { ArrowUpDown } from "lucide-react";

const ReactDiffViewer: any = (DiffViewerPkg as any)?.default || DiffViewerPkg;

export type StatusTone = "pass" | "fail" | "warn" | "unknown" | "accent";

const TONE_CLASSES: Record<StatusTone, string> = {
  pass: "fl-badge fl-badge--pass",
  fail: "fl-badge fl-badge--fail",
  warn: "fl-badge fl-badge--warn",
  unknown: "fl-badge fl-badge--unknown",
  accent: "fl-badge fl-badge--accent",
};

export function statusToneFromValue(value: string): StatusTone {
  const upper = String(value || "").toUpperCase();
  if (
    upper === "PASS" ||
    upper === "PASSED" ||
    upper === "PASSED_ALL" ||
    upper === "PASSED_SELECTED" ||
    upper === "APPROVED" ||
    upper === "TRUSTED" ||
    upper === "OBSERVED" ||
    upper === "COMPLETE" ||
    upper === "VALID" ||
    upper === "READY"
  ) {
    return "pass";
  }
  if (
    upper === "FAIL" ||
    upper === "FAILED" ||
    upper === "TAMPERED" ||
    upper === "REVOKED" ||
    upper === "BLOCKED" ||
    upper === "CRITICAL"
  ) {
    return "fail";
  }
  if (
    upper === "INCOMPLETE" ||
    upper === "UNTRUSTED" ||
    upper === "PAUSED" ||
    upper === "WARN" ||
    upper === "INFERRED" ||
    upper === "HIGH" ||
    upper === "MEDIUM"
  ) {
    return "warn";
  }
  return "unknown";
}

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone?: StatusTone;
}) {
  const resolved = tone ?? statusToneFromValue(label);
  return <span className={TONE_CLASSES[resolved]}>{label}</span>;
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="fl-row-between">
      <div>
        <h1 className="fl-h1">{title}</h1>
        <p className="fl-lead">{description}</p>
      </div>
      {actions && <div className="fl-row-wrap">{actions}</div>}
    </div>
  );
}

export function ActionButton({
  children,
  variant = "default",
  disabled,
  disabledReason,
  onClick,
  type = "button",
  testId,
  ariaLabel,
  className,
}: {
  children: React.ReactNode;
  variant?: "default" | "primary" | "subtle" | "danger";
  disabled?: boolean;
  disabledReason?: string;
  onClick?: () => void;
  type?: "button" | "submit";
  testId?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const baseCls =
    variant === "primary"
      ? "fl-btn fl-btn-primary"
      : variant === "subtle"
        ? "fl-btn fl-btn-subtle"
        : variant === "danger"
          ? "fl-btn fl-btn-danger"
          : "fl-btn";
  const cls = className ? `${baseCls} ${className}` : baseCls;
  return (
    <button
      type={type}
      className={cls}
      disabled={disabled}
      title={disabled && disabledReason ? disabledReason : undefined}
      aria-label={ariaLabel}
      data-testid={testId}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function InfoTooltip({
  content,
  children,
}: {
  content: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="fl-tooltip-content" sideOffset={4}>
          {content}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function GraphiteTabs({
  value,
  onValueChange,
  items,
  ariaLabel,
}: {
  value: string;
  onValueChange: (val: string) => void;
  items: Array<{ value: string; label: string }>;
  ariaLabel: string;
}) {
  return (
    <Tabs.Root value={value} onValueChange={onValueChange}>
      <Tabs.List className="fl-tabs-list" aria-label={ariaLabel}>
        {items.map((item) => (
          <Tabs.Trigger
            key={item.value}
            value={item.value}
            className="fl-tabs-trigger"
          >
            {item.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
    </Tabs.Root>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "danger",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: "primary" | "danger";
  onConfirm: () => void | Promise<void>;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fl-dialog-overlay" />
        <Dialog.Content className="fl-dialog-modal">
          <div className="fl-stack-md">
            <Dialog.Title className="fl-h2">{title}</Dialog.Title>
            <Dialog.Description className="fl-secondary-sm">
              {description}
            </Dialog.Description>
            <div className="fl-row-wrap">
              <ActionButton
                variant={confirmVariant}
                onClick={async () => {
                  await onConfirm();
                  onOpenChange(false);
                }}
              >
                {confirmLabel}
              </ActionButton>
              <Dialog.Close asChild>
                <ActionButton>Cancel</ActionButton>
              </Dialog.Close>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DataTable<T>({
  data,
  columns,
  emptyMessage,
  caption,
  getRowId,
}: {
  data: T[];
  columns: ColumnDef<T, any>[];
  emptyMessage: string;
  caption?: string;
  getRowId?: (row: T, index: number) => string;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: getRowId ? (row, idx) => getRowId(row, idx) : undefined,
  });

  if (data.length === 0) {
    return <div className="fl-card fl-muted-md">{emptyMessage}</div>;
  }

  return (
    <div className="fl-table-wrap">
      <table className="fl-table">
        {caption && <caption className="fl-sr-only">{caption}</caption>}
        <thead>
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((header) => {
                const canSort = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                return (
                  <th
                    key={header.id}
                    aria-sort={
                      sorted === "asc"
                        ? "ascending"
                        : sorted === "desc"
                          ? "descending"
                          : canSort
                            ? "none"
                            : undefined
                    }
                  >
                    {header.isPlaceholder ? null : canSort ? (
                      <button
                        type="button"
                        className="fl-sort-btn"
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                        <ArrowUpDown size={12} />
                      </button>
                    ) : (
                      flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <td key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SplitDiffView({
  oldValue,
  newValue,
  leftTitle = "Baseline",
  rightTitle = "Candidate",
  splitView = true,
}: {
  oldValue: string;
  newValue: string;
  leftTitle?: string;
  rightTitle?: string;
  splitView?: boolean;
}) {
  const isDark = useMemo(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.getAttribute("data-theme") === "dark",
    [],
  );

  return (
    <div className="fl-diff-viewer" role="region" aria-label="Code diff view">
      <ReactDiffViewer
        oldValue={oldValue}
        newValue={newValue}
        leftTitle={leftTitle}
        rightTitle={rightTitle}
        splitView={splitView}
        useDarkTheme={isDark}
        showDiffOnly={false}
      />
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="fl-card fl-stack-sm">
      <div className="fl-title-sm">{title}</div>
      <div className="fl-secondary-sm">{description}</div>
      {action && <div>{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="fl-banner-error">
      <span className="fl-title-sm">{message}</span>
      {onRetry && (
        <ActionButton variant="danger" onClick={onRetry}>
          Retry
        </ActionButton>
      )}
    </div>
  );
}

export class SurfaceErrorBoundary extends React.Component<
  { surfaceKey: string; onReset?: () => void; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: {
    surfaceKey: string;
    onReset?: () => void;
    children: React.ReactNode;
  }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error?.message || "Unexpected surface error",
    };
  }

  componentDidUpdate(prevProps: { surfaceKey: string }) {
    if (prevProps.surfaceKey !== this.props.surfaceKey && this.state.hasError) {
      this.setState({ hasError: false, message: "" });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorBanner
          message={`Surface crashed: ${this.state.message}`}
          onRetry={() => {
            this.setState({ hasError: false, message: "" });
            this.props.onReset?.();
          }}
        />
      );
    }
    return this.props.children;
  }
}
