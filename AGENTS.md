# AGENTS.md

Правила работы в этом репозитории.

## Структура

- `app/` — приложение (Tauri 2 + React + TS + Tailwind + shadcn/ui). Весь код здесь.
  - `app/src/` — фронтенд; `app/src-tauri/` — Rust-бэкенд.
  - `app/src/features/` — фичи (library, drive, cleanup, player); `App.tsx` — тонкий композиционный корень.
  - Категории записей (event/parking/capture/…) — единственный источник: `app/src/lib/classification.ts`.
  - Типы, зеркалящие Rust-enum (`kind`/`mode`/`prefix`, SortKey, CameraFilter) — `app/src/lib/types.ts`.
  - Компоненты `app/src/components/ui/` — vendored shadcn/ui (линт Biome для них отключён).
- `plan.md` — план и доказательства исследования (обновлять по ходу работы).
- `TASK.md` — ТЗ; `PRODUCT.md` — продуктовый контекст (impeccable).
- `setup.exe` — исследованный инсталлятор. **Не изменять.**

## Проверки

```
cd app
npm run check      # biome + tsc
npm run test       # vitest
npm run rust:check # cargo fmt --check + clippy -D warnings + cargo test
```

- Rust-команды требуют env: `RUSTUP_HOME`/`CARGO_HOME` (Scoop); это учтено в `scripts/rust-check.mjs`.
- DevDependency `npm` не удалять: shadcn CLI ищет `node_modules/npm/bin/npm-cli.js` относительно cwd (раскладка Scoop Node).
- i18n: только `ru` (словарь `src/lib/i18n.ts`); en/ja fallback **не реализован** — не заявлять о нём в документации.

## Запреты

- Не изменять `setup.exe`, установленное приложение (`C:\Program Files (x86)\TZ Viewer\TZ-D205W\`) и данные на карте регистратора (`H:\`), кроме явной подтверждённой пользователем очистки записей.
- Никаких необратимых операций без явного подтверждения пользователя.

## Команды

```
cd app
npm install
npm run tauri dev      # запуск приложения в разработке
npm run tauri build    # сборка
```

## Стиль

- KISS/DRY: минимум слоёв, никаких абстракций «на вырост».
- Ответы пользователю — на русском. Различать наблюдение / предположение / неизвестное.
- UI: shadcn/ui-компоненты (Radix + Tailwind), lucide-react, tabular numerals для дат/чисел.
- Перед UI-правками читать `~/.config/opencode/skills/impeccable/reference/craft-floor.md`; после — `impeccable.cmd detect --json <файлы>`.
- Документация (`AGENTS.md`, `README.md`) — кратко и по делу.
