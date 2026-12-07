-- Output fidelity controls shared by the editor, live preview, and PDF renderer.
ALTER TABLE public.templates
  ADD COLUMN IF NOT EXISTS qr_size integer NOT NULL DEFAULT 80
  CHECK (qr_size BETWEEN 24 AND 240);

ALTER TABLE public.template_fields
  ADD COLUMN IF NOT EXISTS fit_mode text NOT NULL DEFAULT 'shrink_wrap'
    CHECK (fit_mode IN ('shrink', 'wrap', 'shrink_wrap')),
  ADD COLUMN IF NOT EXISTS min_font_size integer NOT NULL DEFAULT 8
    CHECK (min_font_size BETWEEN 6 AND 72),
  ADD COLUMN IF NOT EXISTS max_lines integer NOT NULL DEFAULT 1
    CHECK (max_lines BETWEEN 1 AND 6);

-- Recipient names need a second line by default. Other fields keep one line
-- until an issuer explicitly opts into wrapping.
UPDATE public.template_fields
SET max_lines = 2
WHERE field_key = 'recipient_name';

UPDATE public.template_fields
SET max_width = 600
WHERE field_key = 'recipient_name' AND max_width IS NULL;
