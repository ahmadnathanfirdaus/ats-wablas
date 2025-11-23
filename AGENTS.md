# Repository Guidelines

## Project Structure & Module Organization
- `src/` – core services in TypeScript: web server entry (`index.ts`), routers (`routes/`), services (GitLab, Wablas, AI, email), utils, and Prisma client (`db/`).
- `prisma/` – schema and migrations (`0001_init`, `0002_config`, `0003_code_cache`).
- `dist/` – compiled JS after `npm run build`.
- `Dockerfile` / `docker-compose.yml` – containerized app + DB for local runs.

## Build, Test, and Development Commands
- `npm run dev` – start API with live reload (`tsx watch src/index.ts`).
- `npm run build` – type-check and emit to `dist/` via `tsc`.
- `npm start` – run compiled server from `dist/`.
- `npm run prisma:migrate` – apply Prisma migrations to the configured `DATABASE_URL`.
- `npm run prisma:generate` – regenerate Prisma client.

## Coding Style & Naming Conventions
- Language: TypeScript (ESM). Prefer async/await and small, single-purpose functions.
- Indentation: 2 spaces; keep imports sorted logically.
- Configuration: load base `.env` into `config/index.ts`; runtime overrides come from `config` table (saved via dashboard).
- Secrets: never log tokens; use masking helpers where present.

## Testing Guidelines
- No dedicated test suite is bundled; when adding tests, colocate under `__tests__/` or `*.spec.ts` and wire `npm test`.
- For manual validation: use dashboard at `/dashboard` to test GitLab, Wablas, and SMTP connectors; hit `/health` for liveness.
- Before pushing, run `npm run build` to catch type errors.

## Commit & Pull Request Guidelines
- Commit style follows `type(scope): message` (e.g., `feat(dashboard): add icons and color accents to react UI`, `fix(wablas): reload DB config`).
- Keep commits focused and descriptive; include why a change is needed if not obvious.
- For PRs: include a short summary, testing notes (`npm run build`, connector tests via dashboard), and relevant screenshots for UI changes.

## Architecture Overview & Agent Tips
- Entry: `src/index.ts` wires Express, dashboard UI, and `/webhook/whatsapp` (Wablas inbound).
- Core services: `services/whatsappService.ts` (Wablas send/list), `analysisService.ts`, `gitlabService.ts`, `emailService.ts`, `reportService.ts`.
- Runtime config: persisted in DB table `config`; `runtimeConfigService` merges env + DB on each load.
- When adding integrations, prefer configurable base URLs/API keys and avoid hard-coded tokens. Reload config (see `loadRuntimeConfig`) before outbound calls that depend on DB-managed secrets.***
