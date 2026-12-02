# roister — Lead List Qualification Pipeline

A full-stack TypeScript / Next.js application for ICP-driven B2B lead qualification, data cleaning, and campaign export backed by PostgreSQL (Neon).

## Architecture Overview

- **Frontend (`src/app/`)**: Next.js App Router + React + Tailwind CSS with a campaigns dashboard, drag-and-drop CSV & ICP PDF uploader, live 5-stage progress stepper, editable prompt workspace, paginated/filterable results table, processing breakdown summary, and settings view.
- **API & Pipeline Engine (`src/app/api/`, `src/lib/pipeline.ts`)**:
  - **CSV Ingestion & Preprocessing**: Client-side streaming parse via `papaparse` uploads rows in byte-bounded chunks (`<= 500` rows and `<= 1.8 MB` per request via `POST /api/campaigns/[id]/leads/batch`) and bulk-inserts them into PostgreSQL using `UNNEST` array inserts. Blank emails, malformed emails, and case-insensitive duplicate emails are filtered immediately using SQL window functions while recording any CSV parse errors in `campaign_parse_errors`.
  - **ICP Extraction & Prompt Generation (`src/lib/pdf.ts`, `src/lib/llm.ts`)**: Extracts text from the uploaded ICP PDF with `unpdf` and generates editable **Company-Fit** and **Title-Fit** prompts via the configured chat model API (`NVIDIA NIM`, `OpenAI`, `Google Gemini`, `Groq`, `OpenRouter`, or any OpenAI-compatible endpoint).
  - **Batch Qualification & Post-Fit Checks (`src/lib/cleaning.ts`, `src/lib/pipeline.ts`)**:
    1. **Company Fit** scores each unique company (`campaign_companies`) once rather than re-scoring duplicate companies per lead.
    2. **Title Fit** scores each unique job title (`campaign_titles`) only for leads whose company passed Company Fit.
    3. **Post-Fit Data Checks** remove personal email domains (while preserving the same-domain company exception, e.g. `jamie@gmail.com` at `gmail.com`), validate corporate email-to-website domain matching (including TLD/subdomain/brand variations), and normalize person first names (honorific prefixes, emojis/symbols, multi-word truncation rule) and company names (legal suffixes and extra headlines).

## Handling Large Datasets (10,000–30,000+ Leads)

1. **Chunked Upload & `UNNEST` Bulk Writes**: Large CSVs are parsed in the browser and sent in byte-bounded batches (`<= 500` rows / `<= 1.8 MB`) so payloads never exceed serverless body limits. PostgreSQL `UNNEST` inserts and updates thousands of rows per query in milliseconds.
2. **Company & Title Deduplication**: Leads are grouped by unique company key (`campaign_companies`) and unique normalized title key (`campaign_titles`), reducing LLM calls by 5–10x on typical B2B lists.
3. **Batched, Bounded-Concurrency LLM Scoring**: Unique companies (chunks of 15) and titles (chunks of 30) are evaluated with structured JSON outputs and bounded concurrency (3 parallel requests), with automatic split-and-retry resilience.
4. **Resumable Checkpointed Execution**: `POST /api/campaigns/[id]/process-batch` executes one bounded batch per request (well within serverless execution limits) and commits results to PostgreSQL before returning. Campaigns can be **paused/stopped** mid-run and **resumed** or recovered from the last completed batch after any interruption.

## Local Setup

1. **Prerequisites**:
   - Node.js 20+
   - A PostgreSQL database (local PostgreSQL or [Neon](https://neon.tech))
   - An LLM API key (OpenAI, Google Gemini, Groq, or OpenRouter)

2. **Install dependencies**:
   ```bash
   cd roister-app
   npm install
   ```

3. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Set `DATABASE_URL` and `LLM_API_KEY` (or `OPENAI_API_KEY` / `GEMINI_API_KEY`) in `.env`. (LLM settings can also be configured/tested at runtime from the **Settings** page in the UI.)

   Database tables and indexes are created automatically on first API request.

4. **Run tests & development server**:
   ```bash
   npm test
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

5. **Production build**:
   ```bash
   npm run build
   npm start
   ```

## Deployment (Vercel + Neon)

1. Provision a PostgreSQL database on **Neon** and copy the pooled connection string.
2. Deploy `roister-app` to **Vercel** (set Root Directory to `roister-app` if deploying from a monorepo).
3. Add `DATABASE_URL`, `LLM_PROVIDER`, `LLM_API_KEY`, and optionally `LLM_MODEL` in Vercel Environment Variables.
