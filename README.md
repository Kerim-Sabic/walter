# Photonion Live · Walter AEC review (web edition)

A static website for reviewing a scan-to-BIM demonstration: public survey scans of an underground garage, construction
stations and two apartments, compared with reconstructed IFC models. It covers the scan and model comparison, an
overhead clearance study with BCF export, element-by-element model evidence with CSV export, door studies, apartment
comparisons against reference IFCs, and the file handoff (IFC, GLB, BCF, CSV, PDF).

This is the browser edition of the offline presentation of 19 December 2026. It uses existing reconstructions and
measurements. It demonstrates model review, with no upload service, new scan reconstruction or native RVT generation.

## Publish on Netlify

No build step. Connect the repository in Netlify ("Add new site" → "Import an existing project") and keep these settings:

| Setting | Value |
|---|---|
| Base directory | (empty) |
| Production branch | `main` |
| Build command | (empty) |
| Publish directory | `site` (also set in `netlify.toml`) |

Response headers (content security policy, caching) are in `site/_headers`. Dragging the `site` folder onto Netlify's
manual deploy page works too. The site needs HTTPS (Netlify provides it): checksums, the clipboard and the download cache
only work in a secure context. Plain `http://` works on `localhost` only.

## Run it locally

```
node tools/serve.mjs            # http://127.0.0.1:8787/  (Node 18 or later, no dependencies)
```

## Review links

The address bar supports the review links below. Filters, local decisions and unsaved notes stay out of shared links. The **Copy link** button in the viewer bar (and "Copy link" in the element inspector, "Copy view link" on the
apartment page) copies it.

| Link | Opens |
|---|---|
| `/#/a1?part=PIP-011&station=28&view=pipe` | Garage A1 3D viewer on an element, section station and view; the camera is added when a link is copied |
| `/#/a1?part=PIP-003&end=1` | The first unresolved end in the BCF issue schedule |
| `/#/a1?mode=gap&class=hydrant&zone=3` | The third hydrant candidate in the service gap schedule |
| `/#/a1?page=openings&opening=DOR-001` | the A1 viewer's openings, review (`page=review`) or handoff (`page=handover`) page |
| `/#/clearance?bay=BAY-098&limit=2340` | clearance study at a bay and test height; `at=x,y` names a grid sample instead of a bay |
| `/#/evidence` | model evidence |
| `/#/survey/A5?leaf=A5-L01` | sampled points of a survey, optionally with a door study |
| `/#/apartment/ApartmentD/D02` | apartment comparison at an opening |
| `/#/tour/4` | a stop of the guided tour |
| `/#/area/A3`, `/#/area/A1?view=pipe` | the comparison on the start page |

A link that names something this edition does not have (an unknown element, bay, test height, survey or opening) is
refused with a message saying what is missing. Nothing else is opened in its place. When the 3D viewer cannot show the
element or page a link asks for, it says so. The browser's Back button leaves a viewer, or returns from the 3D view to
the clearance or evidence page it was opened from.

## Review pack

Choose **Files → Download A1 review pack** to assemble a ZIP in the browser. Start with `START-HERE.txt` and
`Photonion-A1-detailed.ifc`. The pack also includes the corresponding GLB, the brief, credits, schedules,
links back to the hosted site and SHA-256 checksums of the exported files. It contains no personal review notes.

Keep the earlier `Pipe-end review/Photonion.ifc` separate. The 14 BCF issues explicitly name this base file.
The open-end CSV counts all returns within 300 mm and the BCF and viewer count the reconstruction subset.
The bay schedule uses a fixed example height of 2,400 mm. Export a custom BCF and CSV in **Clearance**.

## How it is built

`tools/build_site.py` reads the offline HTML once and writes:

- `site/a/<hash>.bin`: one file per embedded resource (431), named by the first 24 hex digits of the SHA-256 of the
  decoded content. The compressed files total about 197 MB. The largest is 33 MB.
- `site/manifest.json`: resource name → file, SHA-256 of the decoded content, size.
- `site/fonts/inter.woff2` and `site/NOTICE.txt`, taken from the offline file.

```
python tools/build_site.py --live "<offline Live HTML>" --expect-sha256 b01187af2622e777f3736855fe05a167d88f00677d1b8d48323dd436f2ff4d4d
```

The start page uses `site/index.html`, `site/live.css`, `site/live.js` and `site/handoff.js`. They are derived from the
offline cover. The viewers keep reading every resource through `embedded(path, type)`, as in the offline edition. Behind
it, `live.js` now does the following:

1. Fetches a resource file only when a view first needs it. Two callers share one download.
2. Decompresses the file in the browser and checks size and SHA-256 against the manifest before use.
3. Retries three times after a network error.
4. Shows download progress in the viewer.
5. Keeps verified files in the browser's Cache Storage, so a second visit downloads nothing again.

Measured on a first visit with an empty cache (`tests/weights.cjs`):

| View | Download |
|---|---|
| Start page | about 3 MB |
| Clearance study | about 37 MB more |
| Garage A1 3D viewer | about 68 MB more |

Verified resources can be reused on repeat visits if browser storage is available.

### What changed against the offline edition

- 425 of 431 resources are byte-identical, including all images, PDF, IFC, GLB, BCF and point samples.
- The credits point to the included licences. The end and gap CSVs use portable review links. When downloaded,
  the browser adds the site address to each link after verifying the resource. Measurement fields are unchanged.
- Three viewer pages carry small, documented code patches (`tools/patches.py`). Each is an exact text replacement, and
  the build fails if the source does not match:
  - `app.html` (3D viewer): the viewer hands its own link state to the page. Its element inspector gets back the
    "Copy link" button that the offline file hid.
  - `section.html` (clearance study): reads bay, test height and grid sample from the link and reports them. It refuses
    a link it cannot restore.
  - `pairs.html` (apartments): "Copy view link" copies the site address instead of a `blob:` address.
- The start page loads the comparison images first and the thumbnails next. Card images load when they are scrolled
  near.
- New on the start page: review links, Back button handling, Copy link, the download indicator, and "Try again" when a
  view cannot load.

The original measurements and limitations remain in place. The build reuses the content-addressed asset directory.
When changing a patch, keep any superseded assets outside the publish folder. Verification rejects unlisted files.
Use `PHOTONION_PRIVATE_TERMS` to add local names to the private-data scan, separated by a vertical bar.

## Tests

The tests need Python 3.10+ and Node 18+. The browser tests use headless Chromium through Playwright with software
rendering (no GPU). Screenshots and downloads go to `TEST_OUT`, outside the repository (default: the system temp folder).

```
set PLAYWRIGHT=<path to an installed playwright package>      (bash: export PLAYWRIGHT=...)
node tests/run-all.cjs --live "<offline Live HTML>"          # --live is optional; it adds the byte-by-byte comparison
```

| Test | Checks |
|---|---|
| `verify_site.py` | Every file decodes to the size and SHA-256 in the manifest, with no file missing or extra. With `--live`, 425 resources are identical to the offline edition and 6 equal the documented patches. Checks the 674 IFC identifiers, source point counts at 20 mm, diameter evidence and local path exclusions. With `--exports`, validates the browser ZIP, checksums, BCF issues, cameras, snapshots and CSV schedules. |
| `smoke.cjs` | The start page, the download indicator, the 3D viewer, and an exact PDF download. |
| `full.cjs` | The offline edition's own meeting test over HTTP. It covers 17 survey previews, 10 individual downloads with hashes, the review pack, all 8 tour stops, and the clearance checks: 5 of 7 bays below 2,400 mm, 2 at 2,340 mm, 0 and 7 at the limits, BCF and CSV export, and the return from the 3D view. It also covers evidence filters and exports, both apartments, 5 opening studies and the 16 survey viewers. |
| `schedules.cjs` | Downloads the 14 end and 35 service gap links from the viewer, checks the host and file contents and reopens a sample of each in 3D. |
| `links.cjs` | Review links for an element and its section, the camera, Copy link, reload, Back and Forward. Also clearance bay, test height and grid sample, evidence to 3D and back, tour stop, survey door study, apartment opening and start-page area. 13 bad links are refused, and an unknown apartment opening shows an error page. |
| `fallback.cjs` | Without WebGL, the clearance study and the brief still work. |
| `network.cjs` | Files already decompressed by the server, an HTTP 503 on the first request of every file, a damaged file refused followed by a working "Try again", and a second visit with no downloads. |
| `layout.cjs` | No horizontal overflow at 1920, 1366, 1024, 390 and 320 px, in light and dark, and in the viewers on a phone. Screenshots for review. |
| `weights.cjs` | First-visit download per view. The start page stays under 4 MB and never touches survey data. |

Every browser test fails on any page error, console error, failed request or request to another host.

## Data, credits and limits

- Credits and licences are in `site/NOTICE.txt`, linked from the page footer. The public datasets are under CC BY 4.0:
  the Underground Garage Point Cloud Dataset (Yue et al.), Rohbau3D (Rauch and Braml) and the HoloLens 2 apartment
  dataset (Fernández Copóns et al.). The site shows derivatives of them, as described in the notice.
- The viewer software includes three.js (MIT licence) and the Inter font (SIL Open Font License 1.1). Both licence
  texts are in `site/NOTICE.txt`.
- This repository contains no licence for the Photonion code. By default, that means no permission to reuse it.
- The figures describe agreement with one survey each. As the page says, they do not certify accuracy, completeness,
  LOD or fabrication tolerances. Interoperability of the BCF and IFC files with particular software has not been tested
  here. No Revit file is included.
- Survey data is downloaded to the visitor's browser when a view needs it. The download cache can be cleared in the
  browser's site settings.
