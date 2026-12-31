import { describe, expect, it } from "vitest";
import { certificateDesigns } from "@/lib/certificate-designs";
import { pages, renderHome, renderPage } from "./entry";

const legal = pages.filter(({ path }) => ["/terms", "/privacy", "/refunds", "/about", "/contact"].includes(path));
const published = pages.filter(({ draft }) => !draft);
const html = new Map(published.map((page) => [page.path, renderPage(page)]));

describe("public pages", () => {
  it("has ten certificate pages under the hub", () => {
    expect(published.filter(({ path }) => path.startsWith("/certificate-templates/"))).toHaveLength(10);
  });

  it("gives every page its own title and description, short enough for search results", () => {
    expect(new Set(published.map(({ title }) => title)).size).toBe(published.length);
    expect(new Set(published.map(({ description }) => description)).size).toBe(published.length);
    for (const { path, title, description } of published) {
      expect(title.length, path).toBeLessThanOrEqual(75);
      expect(description.length, path).toBeLessThanOrEqual(160);
    }
  });

  it("only links to pages, designs and files that exist", () => {
    const app = ["/", "/login", "/verify", "/qertiva-sample-sheet.csv"];
    for (const [path, markup] of html) {
      for (const [, href] of markup.matchAll(/href="(\/[^"]*)"/g)) {
        const url = new URL(href.replace(/&amp;/g, "&"), "https://example.com");
        expect(html.has(url.pathname) || app.includes(url.pathname), `${path} links to ${href}`).toBe(true);
        const design = url.searchParams.get("design");
        if (design) expect(certificateDesigns.some(({ id }) => id === design), `${path} uses ${design}`).toBe(true);
      }
    }
  });

  it("holds the policies, About and Contact back until they are approved", () => {
    for (const page of legal) expect(page.draft, page.path).toBe(true); // Until VITE_POLICIES_APPROVED is "true".
    expect(html.get("/help")).not.toContain('href="/terms"');
  });

  it("makes no claim that is ruled out: old free allowance, one-year codes, GST added, demos or speed", () => {
    const text = (markup: string) => markup.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ");
    const ruledOut = /250 (certificates )?free|250 free|one[- ]year (validity|verification)|valid for (one|1) year|extension credit|\+ ?GST|plus GST|book a demo|in seconds|instant(ly)? verif/i;
    const surfaces = [renderHome().html, ...published.map(renderPage), ...legal.map(renderPage)];
    for (const markup of surfaces) expect(text(markup).match(ruledOut)?.[0]).toBeUndefined();
  });

  it("ends every certificate page in the generator", () => {
    for (const [path, markup] of html) {
      if (path.startsWith("/certificate-templates")) expect(markup, path).toContain("Open the certificate generator");
    }
  });
});
