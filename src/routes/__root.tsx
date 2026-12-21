import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  redirect,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { getGateStatus } from "../lib/gate.functions";
import { useTheme } from "../lib/use-theme";

let gateUnlockedUntil = 0;
const SITE_GATE_DISABLED = true;

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ location }) => {
    // Sidans lösenordsskydd är tillfälligt avstängt på ägarens begäran.
    if (SITE_GATE_DISABLED) return;
    // Skip gate for the unlock page itself and internal Lovable routes.
    if (
      location.pathname === "/unlock" ||
      location.pathname.startsWith("/lovable/") ||
      location.pathname.startsWith("/api/public/")
    ) {
      return;
    }
    if (typeof window !== "undefined" && Date.now() < gateUnlockedUntil) return;
    const status = await getGateStatus();
    if (!status.unlocked) {
      const redirectPath = `${location.pathname}${location.searchStr ?? ""}` || "/";
      throw redirect({
        to: "/unlock",
        search: { redirect: redirectPath },
      });
    }
    if (typeof window !== "undefined") gateUnlockedUntil = Date.now() + 5 * 60_000;
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover",
      },

      { title: "Spoi" },
      {
        name: "description",
        content:
          "Spoi",
      },
      { property: "og:title", content: "Spoi" },
      {
        property: "og:description",
        content: "Spoi",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Spoi" },
      { name: "twitter:description", content: "Spoi" },
      { name: "theme-color", content: "#080f16" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { property: "og:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/YAJikNfynidymJVlNbtX3fh53Ia2/social-images/social-1785353159004-image.webp" },
      { name: "twitter:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/YAJikNfynidymJVlNbtX3fh53Ia2/social-images/social-1785353159004-image.webp" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/push-icon-192.png" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@400;500&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('matchping-theme')==='light'?'light':'dark';var r=document.documentElement;r.classList.remove('dark','light');r.classList.add(t);r.style.colorScheme=t;}catch(e){}})();",
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){var K='mp-asset-reload';var MAX=3;function recover(){var n=0;try{n=parseInt(sessionStorage.getItem(K)||'0',10)||0;if(n>=MAX)return;sessionStorage.setItem(K,String(n+1));}catch(e){}try{if(window.caches&&caches.keys){caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k)}))}).catch(function(){}).then(go)}else{go()}}catch(e){go()}function go(){setTimeout(function(){var u=new URL(window.location.href);u.searchParams.set('_r',String(Date.now()));window.location.replace(u.toString());},400*(n+1));}}window.addEventListener('error',function(e){var t=e&&e.target;if(t&&(t.tagName==='SCRIPT'||t.tagName==='LINK')&&t!==window){recover();}},true);window.addEventListener('unhandledrejection',function(e){var m=e&&e.reason&&(e.reason.message||e.reason);if(typeof m==='string'&&/Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(m)){recover();}});window.addEventListener('load',function(){setTimeout(function(){try{sessionStorage.removeItem(K);var u=new URL(window.location.href);if(u.searchParams.has('_r')){u.searchParams.delete('_r');window.history.replaceState({},'',u.pathname+(u.search||'')+u.hash);}}catch(e){}},4000);});})();",
          }}
        />

      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { theme } = useTheme();

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <Toaster theme={theme} position="top-right" richColors />
    </QueryClientProvider>
  );
}
