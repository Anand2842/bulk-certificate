# Filing new artwork

Every background and element made in January gets one row in a spreadsheet, `intake.csv`. Nothing is uploaded or published.

1. Put the original PNG or JPEG files in `output/asset-intake`. Folders inside it are fine. Git ignores this folder.
2. Run `node scripts/asset-intake.mjs`. New files get a row, an intake ID and their real size.
3. Open `intake.csv`, fill in the empty columns and save it as CSV. Close it before the next step.
4. Run the script again. `status` says `accepted`, `needs work` or `rejected`, and `problems` says why.

Running it again never changes what you typed, except to put list words in small letters. Don't rename a file after it has a row.

## Columns to fill in

Put `;` between words when more than one fits.

| Column | What to write |
|---|---|
| `kind` | `background` or `element` |
| `occasion` | `fdp`, `convocation`, `sports-day`, `cultural-fest`, `seminar`, `webinar`, `workshop`, `hackathon`, `annual-day`, `placement-training`, `volunteer-drive`, `course-end`, `staff-awards` or `any` |
| `purpose` | `participation`, `completion`, `achievement`, `appreciation`, `service`, `internship`, `training`, `attendance` or `any` |
| `audience` | `coaching`, `it`, `beauty`, `healthcare`, `skills`, `events`, `corporate`, `college`, `school`, `ngo` or `any` |
| `style` | `formal`, `minimalist`, `contemporary`, `botanical`, `geometric`, `celebratory` or `heritage` |
| `colour_family` | `blue`, `green`, `red`, `maroon`, `violet`, `gold`, `orange`, `black`, `white` or `cream`. Main colour first |
| `language_ready` | `any` for blank artwork, or `en`, `hi`, `mr`, `bn`, `bho`, `ta`, `te`, `kn`, `ml` |
| `format` | `a4-landscape`, `a4-portrait`, `letter-landscape`, `letter-portrait` or `element` |
| `access` | `standard` or `premium` |
| `sibling_of` | The intake ID of the matching standard or premium version. Leave it empty if there is none |
| `tool`, `model`, `made_on`, `prompt`, `rights`, `reviewer` | Where the picture came from, the date, the full prompt, why we may use it, and who checked it |

## Checklist

Look at the picture at full size. Write `yes` only if it is true. One `no` rejects the picture.

- `no_lettering`: no words, letters or shapes that look like writing
- `no_qr_pattern`: nothing that looks like a QR code or barcode
- `no_official_seal`: no government emblem, crest, official-looking seal, logo or signature

## Filled in by the script

`pixel_width`, `pixel_height`, `bytes` and `transparent` are read from the file.

| Background size | `print_compatible` | `digital_only` |
|---|---|---|
| 3579 × 2552 or more | `yes` | `no` |
| 3508 × 2481 or more | `no bleed` | `yes` |
| Smaller | `no` | `yes` |

Portrait pictures use the same numbers turned round. Elements show the largest size they print at clearly. An element without transparency needs work.
