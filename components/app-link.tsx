"use client";
import { navigate } from "@/lib/routes";
export function AppLink({
  href,
  children,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        if (
          /^\/books\/[^/]+\/read(?:\?|$)/.test(href) &&
          document.fullscreenEnabled &&
          !document.fullscreenElement
        )
          void document.documentElement
            .requestFullscreen({ navigationUI: "hide" })
            .catch(() => {});
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}
