# SkillCheck.ai

**Live:** [https://skillcheck-ai.onrender.com](https://skillcheck-ai.onrender.com)

Evidence-grounded resume analyzer for developers. Upload a PDF resume, pick a role, optionally paste a job description, and get verified gaps, ATS keyword coverage, Google X-Y-Z bullet rewrites, and `v1` vs `v2` progress tracking.

## Why It's Not an LLM Wrapper

Most resume tools dump a PDF into a prompt and print markdown. SkillCheck puts deterministic retrieval, validation, and cost guards around the model:

- **Embedding Shortlist Before Generation:** Segments resumes and job descriptions (`Intl.Segmenter`) and ranks top-2 resume bullets per requirement via `openai/text-embedding-3-small` cosine similarity before calling Gemini (`Backend/src/services/resume-matching.js`).
- **Anti-Hallucination Quote Validation:** Rejects any model output whose quotes (`evidence`, `resumeQuote`, `requirementEvidence`) don't exist verbatim in the source text or aren't grounded in the shortlist, and blocks preferred skills from being flagged as high-priority gaps (`Backend/src/services/analysis.schema.js`).
- **Zero-Token ATS Coverage:** Extracts technical keywords and computes coverage in pure JS with regex boundary checks — zero AI cost (`Backend/src/services/ats.service.js`).
- **Zero-Cost `v1` vs `v2` Delta Tracker:** Diffs saved reports client-side in History to show ATS score changes, closed gaps, and regressions without another API call (`Frontend/src/features/workspace/diff.utils.js`).
- **Single-Pass Google X-Y-Z Rewrites:** Ready-to-copy `"Accomplished [X] as measured by [Y], by doing [Z]"` bullets generated inside the main JSON schema pass.
- **Security & Spend Guards:** Memory-only `%PDF-` parsing (3 MB max, no disk writes), per-user concurrency/cooldown/hourly AI limits, raw-report fallback if DB save fails, HSTS/CSP headers, and JWT cookies + Google OAuth.

## Stack

- **Frontend:** React 19, Vite, Tailwind CSS, React Router
- **Backend:** Node 24, Express 5, MongoDB (Mongoose), `pdf-parse`, `multer`
- **AI (OpenRouter):** `google/gemini-3.8-flash` + `openai/text-embedding-3-small`

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/auth/register`, `/auth/login`, `/auth/google`, `/auth/logout` | Cookie auth & Google OAuth |
| `GET` | `/auth/me` | Current user |
| `POST` | `/resumes` | Memory-only PDF text extraction |
| `POST` | `/resumes/analyze` | Shortlist, AI analysis, ATS coverage & save |
| `GET` | `/reports`, `/reports/:id` | User's report history & detail |
| `GET` | `/health` | MongoDB readiness |

## Run Locally

Requires **Node 24** and **MongoDB**. Copy `Backend/.env.example` to `Backend/.env` and set `MONGO_URI`, `JWT_SECRET`, and `OPENROUTER_API_KEY`.

```powershell
npm --prefix Backend ci
npm --prefix Frontend ci
```

Run `npm run dev` in `Backend` and `Frontend` (or double-click `start server.bat`).

## Tests

```powershell
cd Backend; npm test
cd Frontend; npm run lint; npm run build
```
