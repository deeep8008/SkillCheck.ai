# SkillCheck.ai

**Live App:** [https://skillcheck-ai.onrender.com](https://skillcheck-ai.onrender.com)

An evidence-grounded resume analyzer for software developers built with Node.js, Express, MongoDB, React, and Vite.

Upload a text-based PDF resume, set a target role, and optionally paste a job description. SkillCheck breaks the match down into supported strengths, missing requirements, screening concerns, ATS keyword coverage, and ready-to-use bullet rewrites using the Google X-Y-Z formula — then saves every report privately so you can compare resume versions (`v1` vs `v2`) as you iterate.

---

## Why This Is More Than an LLM Wrapper

Most AI resume tools dump raw PDF text into a chat prompt and render whatever markdown comes back. SkillCheck treats the LLM as one untrusted component inside a deterministic verification and retrieval pipeline:

### 1. Semantic Retrieval & Evidence Shortlisting (`Backend/src/services/resume-matching.js`)
When a job description is provided, SkillCheck does not blindly stuff everything into one prompt:
- Splits the resume (up to 160 unique passages) and job description (up to 48 excerpts) using `Intl.Segmenter`.
- Embeds them via `openai/text-embedding-3-small` (256 dimensions) and computes cosine similarity to pair each job requirement with the top 2 matching resume passages.
- Restricts the LLM to those shortlisted pairs (falling back to raw text only if the embedding request fails).

### 2. Quote-Grounding & Anti-Hallucination Validation (`Backend/src/services/analysis.schema.js`)
Every structured JSON response (strict `json_schema` mode) is validated both before returning to the user and inside the Mongoose `AnalysisReport` model before saving:
- **Verbatim quote verification:** Every `evidence`, `resumeQuote`, and `requirementEvidence` field must match real normalized text from the user's resume and job description — fabricated quotes cause the report to be rejected.
- **Shortlist enforcement (`usesShortlistedEvidence`):** Ensures findings cite only the shortlisted evidence provided for that requirement.
- **Requirement vs. fluff rules:** Prevents `preferred` / `nice-to-have` qualifications from being flagged as `high`-priority mandatory gaps, and blocks generic advice from masquerading as a job requirement.
- **No fake scores:** Prompts and schemas explicitly forbid arbitrary "85/100 hiring probability" numbers.

### 3. Zero-Token ATS Coverage Engine (`Backend/src/services/ats.service.js`)
Keyword extraction and ATS coverage percentages are computed deterministically in pure JavaScript (multi-word tech phrase matching + boundary-checked tokenization) with zero LLM tokens or external API calls.

### 4. Client-Side Resume `v1` vs `v2` Delta Tracker (`Frontend/src/features/workspace/diff.utils.js`)
After editing a resume and running a new scan, users can compare any two saved reports in History with **zero extra AI calls**:
- ATS coverage delta (e.g., `52% -> 78%`) plus newly matched and accidentally removed keywords.
- **Gaps Closed:** Requirements that moved from `no_evidence` or `unclear` to `supported`, showing the exact new resume quote.
- **Regressions & New Strengths:** Flags previously evidenced requirements removed in `v2` alongside new strengths and word-count changes.

### 5. Single-Pass Google X-Y-Z Rewrites & Focus UI (`Frontend/src/features/workspace/AnalysisReport.jsx`)
- Each finding includes an `exampleRewrite` following Google's X-Y-Z formula (*"Accomplished [X] as measured by [Y], by doing [Z]"*) generated inside the main structured output — no extra token-burning "rewrite" API calls per click — with 1-click clipboard copy.
- Includes a full-screen Focus modal (`Expand`) with section tabs and keyboard `ESC` support for reading dense requirement maps without cramped scrolling.

### 6. Security, Cost Guardrails & Failure Recovery
- **Stateless PDF handling (`Backend/src/middlewares/resume.middleware.js`):** PDFs are parsed in memory (`multer.memoryStorage()`, 3 MB max, `%PDF-` magic-byte header verified) and discarded immediately; files are never written to disk.
- **Cost & abuse controls (`Backend/src/middlewares/analysis.middleware.js`):** Per-user concurrency lock (1 active scan), 30s cooldown, 5 analyses/hour cap, global active-request cap (2), and separate per-IP limits on auth/API routes.
- **Never waste paid credits (`Backend/src/controllers/analysis.controller.js`):** If MongoDB fails after OpenRouter returns a valid report, the API still returns the report to the user with a JSON download fallback instead of discarding it or retrying the paid model call.
- **Hardened production server (`Backend/src/middlewares/security.middleware.js`):** Email/password (`bcryptjs`) + Google Identity Services OAuth (`POST /auth/google`), HTTP-only JWT cookies with logout token blacklisting, `Origin` / `Sec-Fetch-Site` mutation checks, `no-store` headers on auth/reports, HSTS, and strict CSP.

---

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS, React Router, Axios
- **Backend:** Node.js 24, Express 5, Mongoose (MongoDB), `pdf-parse`, `multer`, `jsonwebtoken`, `bcryptjs`
- **AI (via OpenRouter):** `google/gemini-3.8-flash` (structured JSON analysis) + `openai/text-embedding-3-small` (evidence shortlisting)

---

## Main API Routes

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/auth/register`, `/auth/login`, `/auth/google`, `/auth/logout` | Cookie-based auth & Google OAuth |
| `GET` | `/auth/me` | Current authenticated user |
| `POST` | `/resumes` | Memory-only PDF text extraction (up to 3 MB) |
| `POST` | `/resumes/analyze` | Semantic shortlisting, AI analysis, ATS check & save |
| `GET` | `/reports?page=1` | Paginated report summaries for the signed-in user |
| `GET` | `/reports/:id` | Single owned report + computed ATS coverage |
| `GET` | `/health` | MongoDB readiness check |

---

## Run Locally

Requires **Node.js 24** and a reachable **MongoDB** instance.

```powershell
npm --prefix Backend ci
npm --prefix Frontend ci
```

Create `Backend/.env` from [`Backend/.env.example`](Backend/.env.example) and set `MONGO_URI`, `JWT_SECRET`, and `OPENROUTER_API_KEY` (and `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` in `Frontend/.env` if testing Google OAuth).

Run backend and frontend in separate terminals (or double-click `start server.bat`):

```powershell
# Terminal 1
cd Backend; npm run dev

# Terminal 2
cd Frontend; npm run dev
```

---

## Tests & Verification

Backend automated test suite (uses synthetic fixtures and mocked OpenRouter responses — no AI credits spent):

```powershell
cd Backend; npm test
```

To include the opt-in live MongoDB integration tests:

```powershell
$env:RUN_LIVE_DB_TESTS = '1'
npm test
Remove-Item Env:RUN_LIVE_DB_TESTS
```

Frontend build, lint, and UI utility tests:

```powershell
cd Frontend
npm run lint
npm run build
node --test tests/analysis-feedback.test.mjs
```

> **Note:** AI feedback is meant to guide human editing and cannot verify whether claims on a resume are true or predict hiring outcomes.
