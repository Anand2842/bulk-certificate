import { describe, expect, it } from "vitest";
import { offerLink, whatsAppLink } from "./scan-offer";
import { shareTargets, wrapText } from "./recipient-share";

describe("sharing links", () => {
  const link = "https://site.example/verify/a?b=c&d";
  it("carries the recipient's own words and the whole link", () => {
    const href = (platform: string) => new URL(shareTargets.find((target) => target.platform === platform)!.href("मेरा प्रमाणपत्र & more", link));
    expect(href("whatsapp").searchParams.get("text")).toBe(`मेरा प्रमाणपत्र & more\n${link}`);
    expect(href("x").searchParams.get("url")).toBe(link);
    expect(href("telegram").searchParams.get("text")).toBe("मेरा प्रमाणपत्र & more");
    expect(href("facebook").searchParams.get("u")).toBe(link);
    expect(href("linkedin_post").searchParams.get("url")).toBe(link);
  });
});

describe("text on share pictures", () => {
  const fits = (line: string) => line.length <= 12;
  it("breaks lines between words and marks what is cut", () => {
    expect(wrapText("Diploma in Tally Prime", fits, 2)).toEqual(["Diploma in", "Tally Prime"]);
    expect(wrapText("Diploma in Tally Prime with GST", fits, 2)).toEqual(["Diploma in", "Tally Prime…"]);
    expect(wrapText("Electroencephalography", fits, 2)).toEqual(["Electroence…"]);
    expect(wrapText("", fits, 2)).toEqual([]);
  });
});

describe("offer links", () => {
  it("adds labels for the issuer's analytics and keeps the ones already there", () => {
    const url = new URL(offerLink("https://institute.example/join?utm_source=poster#fees", "abc")!);
    expect(Object.fromEntries(url.searchParams)).toEqual({ utm_source: "poster", utm_medium: "verification_page", utm_campaign: "abc" });
    expect(url.hash).toBe("#fees");
  });
  it("opens nothing that is not a secure web address", () => {
    expect(offerLink("javascript:alert(1)")).toBeUndefined();
    expect(offerLink("http://institute.example")).toBeUndefined();
  });
  it("starts a WhatsApp chat with the offer named", () => {
    expect(new URL(whatsAppLink("919812345678", "Tally Prime")).searchParams.get("text")).toContain("“Tally Prime”");
  });
});
