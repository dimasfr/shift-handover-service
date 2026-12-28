# shift-handover-service

Night-shift handover for hotel morning managers. See [DECISIONS.md](DECISIONS.md).

## Run locally (Node 22.9+)

    npm install
    cp .env.example .env      # then set ANTHROPIC_API_KEY
    npm run dev               # http://localhost:3000

## Generate a handover

    curl -sS -H 'content-type: application/json' \
      --data-binary @sample/request-2026-05-30.json \
      http://localhost:3000/handover

A request makes up to three model calls and can take a minute.

## Deploy (Render)

New > Blueprint, pick this repository (`render.yaml`), then set `ANTHROPIC_API_KEY` in the dashboard.
