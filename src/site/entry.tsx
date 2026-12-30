import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { HelmetProvider, type HelmetServerState } from "react-helmet-async";
import { StaticRouter } from "react-router-dom/server";
import { AuthContext } from "@/contexts/AuthContext";
import Index from "@/pages/Index";
import { certificatePages } from "./certificate-pages";
import { freePage } from "./free-page";
import { helpPages } from "./help-pages";
import legalPages from "./legal-pages";
import { SiteShell, type SitePage } from "./site";

// Pages waiting for sign-off sit in *.draft.tsx files, which Git ignores. They have to set draft: true until then.
const drafts = Object.values(import.meta.glob<{ default: SitePage | SitePage[] }>("./*.draft.tsx", { eager: true })).flatMap((module) => module.default);

export const pages: SitePage[] = [...certificatePages, ...helpPages, freePage, ...legalPages, ...drafts];

export const renderPage = (page: SitePage) =>
  renderToStaticMarkup(<StaticRouter location={page.path}><SiteShell>{page.body}</SiteShell></StaticRouter>);

/** The home page as a signed-out visitor sees it, for search engines and for the moment before the app starts. */
export function renderHome() {
  const context: { helmet?: HelmetServerState } = {};
  const html = renderToStaticMarkup(
    <HelmetProvider context={context}>
      <QueryClientProvider client={new QueryClient()}>
        <StaticRouter location="/">
          <AuthContext.Provider value={{ user: null, session: null, loading: false, signOut: async () => {} }}><Index /></AuthContext.Provider>
        </StaticRouter>
      </QueryClientProvider>
    </HelmetProvider>,
  );
  return { html, head: context.helmet?.script.toString() ?? "" };
}
