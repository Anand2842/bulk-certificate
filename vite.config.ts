import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

const PRODUCTION_SUPABASE_REF = "bynzdodoqpandvfjfyrr";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  if (mode === "staging") {
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_PUBLISHABLE_KEY) {
      throw new Error("Staging builds require VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
    }
    if (env.VITE_SUPABASE_URL.includes(PRODUCTION_SUPABASE_REF)) {
      throw new Error("Staging builds must not target the production Supabase project.");
    }
  }

  // index.html needs an absolute URL for the social image. Vercel supplies the domain when VITE_SITE_URL is unset.
  const vercelDomain = env.VERCEL_PROJECT_PRODUCTION_URL;
  process.env.VITE_SITE_URL = env.VITE_SITE_URL || (vercelDomain ? `https://${vercelDomain}` : "");

  return {
    server: {
      host: "127.0.0.1",
      port: 5173,
      hmr: {
        overlay: false,
      },
    },
    plugins: [
      react(),
      mode === "development" && componentTagger(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
    },
  };
});
