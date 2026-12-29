# shift-handover-service

Night-shift handover for hotel morning managers. See [DECISIONS.md](DECISIONS.md).

## Run locally (Node 22.9+)

    npm install
    cp .env.example .env      # then set GEMINI_API_KEY or ANTHROPIC_API_KEY
    npm run dev               # http://localhost:3000

Gemini is used when `GEMINI_API_KEY` is set. On its free tier Google uses the content to improve its
products, so send sample data only, never real guest data.

## Generate a handover

    curl -sS -H 'content-type: application/json' \
      --data-binary @sample/request-2026-05-30.json \
      http://localhost:3000/handover

A request makes up to three model calls and can take a minute.

## Deploy (Vercel)

Add New > Project and import this repository, then set `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` under Environment Variables before deploying.
The result cache and the hourly generation limit are held in memory, so on Vercel they reset with each new instance and are not shared between instances.

## Deploy (Render)

New > Blueprint, pick this repository (`render.yaml`), then set `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` in the dashboard.
