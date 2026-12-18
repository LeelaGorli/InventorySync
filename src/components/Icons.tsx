import React from "react";

export type IconName =
  | "image"
  | "grid"
  | "box"
  | "layers"
  | "file"
  | "transfer"
  | "chart"
  | "bell"
  | "factory"
  | "refresh"
  | "menu"
  | "x"
  | "alert"
  | "wallet"
  | "check"
  | "plus"
  | "search"
  | "download"
  | "upload"
  | "info"
  | "clipboard"
  | "edit"
  | "clock"
  | "flag"
  | "calendarClock"
  | "boxX"
  | "recycle"
  | "trendingUp"
  | "briefcase"
  | "cart"
  | "cards"
  | "list"
  | "trash"
  | "users"
  | "shield"
  | "folder"
  | "login";

export function Icon({ name, className = "icon" }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      {name === "image" && (
        <>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <path d="m21 15-5-5L5 21" />
        </>
      )}
      {name === "grid" && (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </>
      )}
      {name === "box" && (
        <>
          <path d="M21 8v8l-9 5-9-5V8l9-5 9 5Z" />
          <path d="m3 8 9 5 9-5M12 13v8M7.5 5.5l9 5" />
        </>
      )}
      {name === "layers" && (
        <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />
      )}
      {name === "file" && (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 12h8M8 16h8" />
        </>
      )}
      {name === "transfer" && (
        <path d="M4 7h16l-4-4m4 4-4 4M20 17H4l4-4m-4 4 4 4" />
      )}
      {name === "chart" && (
        <path d="M3 3v18h18M7 16v-4M12 16V8M17 16V5" />
      )}
      {name === "bell" && (
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      )}
      {name === "factory" && (
        <path d="M3 21V10l6 3V8l6 4V3h4l2 18H3ZM7 17h2m3 0h2m3 0h1" />
      )}
      {name === "refresh" && (
        <path d="M20 7v5h-5M4 17v-5h5M6 7a8 8 0 0 1 13 1m-1 9a8 8 0 0 1-13-1" />
      )}
      {name === "menu" && <path d="M4 6h16M4 12h16M4 18h16" />}
      {name === "x" && <path d="m6 6 12 12M18 6 6 18" />}
      {name === "alert" && <path d="M12 3 2 20h20L12 3Zm0 6v5m0 3v.1" />}
      {name === "wallet" && (
        <>
          <rect x="3" y="5" width="18" height="15" rx="2" />
          <path d="M3 8V6l14-3M21 11h-6a2 2 0 0 0 0 4h6" />
        </>
      )}
      {name === "check" && <path d="m5 12 4 4L19 6" />}
      {name === "plus" && <path d="M12 5v14M5 12h14" />}
      {name === "search" && (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4 4" />
        </>
      )}
      {name === "download" && <path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5" />}
      {name === "upload" && <path d="M12 15V3m-4 4 4-4 4 4M4 16v5h16v-5" />}
      {name === "info" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5m0-8v.1" />
        </>
      )}
      {name === "clipboard" && (
        <>
          <rect x="5" y="4" width="14" height="17" rx="2" />
          <rect x="9" y="2" width="6" height="4" rx="1" />
          <path d="m9 14 2 2 4-5" />
        </>
      )}
      {name === "edit" && <path d="m15 4 5 5M4 20l5-1 12-12-5-5L4 14v6Z" />}
      {name === "clock" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      )}
      {name === "flag" && <path d="M5 21V4c6-4 9 4 14 0v11c-5 4-8-4-14 0" />}
      {name === "calendarClock" && (
        <>
          <rect x="3" y="5" width="16" height="15" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h16" />
          <circle cx="17.5" cy="17.5" r="4.5" fill="#fff" />
          <path d="M17.5 15.5v2l1.2 1" />
        </>
      )}
      {name === "boxX" && (
        <>
          <path d="M21 8v5M21 8l-9 5-9-5 9-5 9 5ZM3 8v8l9 5 2-1.1M12 13v8" />
          <path d="m16 16 5 5m0-5-5 5" />
        </>
      )}
      {name === "recycle" && (
        <path d="M7 19H4.8a1.5 1.5 0 0 1-1.3-2.2l1.6-2.8M11 4.2a1.5 1.5 0 0 1 2.6 0l1.8 3.1M19.5 13.8l1.2 2.1A1.5 1.5 0 0 1 19.4 18H15M8 7l-1.5 2.6M16 7l-2.3 1.3M15 18l-2-2m2 2-2 2" />
      )}
      {name === "trendingUp" && (
        <>
          <path d="M3 17l6-6 4 4 8-8" />
          <path d="M16 7h5v5" />
        </>
      )}
      {name === "briefcase" && (
        <>
          <rect x="3" y="7" width="18" height="13" rx="2" />
          <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" />
        </>
      )}
      {name === "cart" && (
        <>
          <circle cx="9" cy="20" r="1.5" />
          <circle cx="18" cy="20" r="1.5" />
          <path d="M2 3h3l2.6 11.5a1 1 0 0 0 1 .8h9.8a1 1 0 0 0 1-.8L21 7H6" />
        </>
      )}
      {name === "cards" && (
        <>
          <rect x="3" y="4" width="8" height="7" rx="1.5" />
          <rect x="13" y="4" width="8" height="7" rx="1.5" />
          <rect x="3" y="13" width="8" height="7" rx="1.5" />
          <rect x="13" y="13" width="8" height="7" rx="1.5" />
        </>
      )}
      {name === "list" && <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />}
      {name === "trash" && (
        <>
          <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6M14 11v6" />
        </>
      )}
      {name === "users" && (
        <>
          <circle cx="9" cy="7" r="4" />
          <path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75M21 21v-2a4 4 0 0 0-3-3.85" />
        </>
      )}
      {name === "shield" && (
        <>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
          <path d="m9 12 2 2 4-4" />
        </>
      )}
      {name === "folder" && (
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      )}
      {name === "login" && (
        <>
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
          <path d="m10 17 5-5-5-5M15 12H3" />
        </>
      )}
    </svg>
  );
}
