# Font licences

Every font Qertiva ships, and what its licence allows. Add a line here before adding a font.

| Font | Used for | Licence | Licence file | May be in the public repository |
|---|---|---|---|---|
| Noto Sans Devanagari | Hindi and Marathi names on certificates | SIL Open Font License 1.1 | `public/fonts/noto-sans-devanagari-OFL.txt` | Yes |
| Noto Sans Bengali | Bengali names on certificates | SIL Open Font License 1.1 | `public/fonts/noto-sans-bengali-OFL.txt` | Yes |
| Noto Sans Tamil | Tamil names on certificates | SIL Open Font License 1.1 | `public/fonts/noto-sans-tamil-OFL.txt` | Yes |
| Noto Sans Telugu | Telugu names on certificates | SIL Open Font License 1.1 | `public/fonts/noto-sans-telugu-OFL.txt` | Yes |
| Noto Sans Kannada | Kannada names on certificates | SIL Open Font License 1.1 | `public/fonts/noto-sans-kannada-OFL.txt` | Yes |
| Noto Sans Malayalam | Malayalam names on certificates | SIL Open Font License 1.1 | `public/fonts/noto-sans-malayalam-OFL.txt` | Yes |
| Noto Sans (print) | Print Desk files | SIL Open Font License 1.1 | `public/fonts/noto-sans-print-OFL.txt` | Yes |
| Cormorant Garamond | Headings | SIL Open Font License 1.1 | `public/fonts/cormorant-garamond-OFL.txt` | Yes |
| DM Sans | Website text | SIL Open Font License 1.1 | `public/fonts/dm-sans-OFL.txt` | Yes |
| IBM Plex Mono | Codes | SIL Open Font License 1.1 | `public/fonts/ibm-plex-mono-OFL.txt` | Yes |
| Satoshi, Clash Display | Website text and headings | Fontshare licence | Not kept here | **No.** `scripts/fetch-fonts.mjs` downloads them at build time |

`scripts/render-sector-designs.mjs` also uses Tiro Devanagari Hindi and the Noto Serif fonts for Bengali, Tamil, Telugu, Kannada and Malayalam. They come from Google Fonts when the artwork is drawn. Only the finished pictures are shipped, not those fonts.

# Adding or signing off a language

1. Run `node scripts/language-review.mjs`. It writes one page for each Indian language to `output/language-review`.
2. Send the page to a native speaker. They read every line, type corrections into the page and send back the file that its button saves. Every line still waiting is listed in `docs/language-sign-off-<language>.md`, and `docs/languages.md` shows what each language has.
3. Put their corrections in `src/lib/sector-designs.json`, `src/lib/verify-languages.ts`, `supabase/functions/_shared/delivery-languages.ts`, `src/lib/extra-pages.ts`, `src/lib/share-captions.ts`, `src/lib/report-labels.ts`, `src/lib/transliterate.ts`, `src/site/certificate-pages.tsx` (Hindi), `docs/support-replies.md` and `docs/sender-replies.md`. Run `npx vitest run src/lib/language-sign-off.test.ts -u`, make the page again and have them approve it. The Hindi and Marathi designs have been public, so a changed one needs a new id. A changed design that was never public can keep its id: delete its picture in `public/designs/sectors` and its sample in `public/samples`, then run both drawing scripts again.
4. Never write down who reviewed it. Put the date and the wording fingerprint from the file they sent in `supabase/functions/_shared/languages.ts`. That switches the language on, with its designs and website pages. If a line changes later, a test fails until they have read it again. For Hindi, also remove the redirect from the Hindi page in `vercel.json`. The test in `src/lib/languages.test.tsx` lists the languages that are switched on, so update it too.
