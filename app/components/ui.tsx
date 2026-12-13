import type { ReactNode } from "react";

const icons = {
  support: "message-question",
  back: "arrow-left3",
  chat: "message-text",
  send: "send-2",
  refresh: "refresh",
  inbox: "direct-inbox",
  info: "info-circle",
  close: "close-circle",
  logout: "logout",
  chevron: "arrow-right4",
  loading: "rotate-right",
} as const;

export function Icon({ name, size = 18, className }: {
  name: keyof typeof icons;
  size?: number;
  className?: string;
}) {
  return (
    <svg aria-hidden="true" focusable="false" className={className} width={size} height={size} viewBox="0 0 24 24">
      <use href={`/iconsax.svg#${icons[name]}`} />
    </svg>
  );
}

export function Header({ subtitle, children, wide = false }: {
  subtitle: string;
  children?: ReactNode;
  wide?: boolean;
}) {
  return (
    <header className="topbar">
      <div className={wide ? "topbar-inner frame wide" : "topbar-inner frame"}>
        <div className="brand">
          <span className="symbol"><Icon name="support" size={20} /></span>
          <div><strong>Support Operations Console</strong><p className="muted small">{subtitle}</p></div>
        </div>
        {children}
      </div>
    </header>
  );
}

export function Notice({ children, tone = "neutral" }: {
  children: ReactNode;
  tone?: "neutral" | "error" | "warning" | "success";
}) {
  return (
    <div className={`notice ${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon name="info" /> <span>{children}</span>
    </div>
  );
}
