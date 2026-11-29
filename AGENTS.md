# AGENTS.md

Правила работы в этом репозитории. Актуально: 2026-11-29 (v0.2.1).

## Структура

- `app/` — приложение (Tauri 2 + React 19 + TS + Tailwind 4 + shadcn/ui). Весь код здесь.
  - `app/src/` — фронтенд; `app/src-tauri/` — Rust-бэкенд.
  - `app/src/features/` — фичи: `library` (список/свойства/медиа-кэш/удаление), `player` (плеер с PiP), `drive`, `cleanup`; `App.tsx` — композиционный корень.
  - Категории записей (event/parking/capture/…) — единственный источник: `app/src/lib/classification.ts`.
  - Типы, зеркалящие Rust-enum (`kind`/`mode`/`prefix`, SortKey, CameraFilter) — `app/src/lib/types.ts`.
  - Медиа-кэш (миниатюры/спрайты/remux-URL, in-flight + отрицательный кэш) — `app/src/features/library/media.ts`.
  - Rust-медиа: `app/src-tauri/src/media.rs` (ffmpeg, очереди Lane::Media/Lane::Player, атомарный кэш tmp+rename, ключи с size+mtime); сканер/удаление — `scanner.rs`.
  - Компоненты `app/src/components/ui/` — vendored shadcn/ui (линт Biome для них отключён).
- `plan.md` — план и доказательства исследования (обновлять по ходу работы).
- `TASK.md` — ТЗ; `PRODUCT.md` — продуктовый контекст (impeccable).
- `app-shot.png`, `player-shot.png` — скриншоты для README (снимаются CDP-скриптом из установленного приложения).
- `setup.exe` — исследованный инсталлятор. **Не изменять.**
- Репозиторий: `github.com/alexqem/TZViewerCraft` (public, main).

## Проверки

```
cd app
npm run check      # biome + tsc (×2 конфига)
npm run test       # vitest
npm run rust:check # cargo fmt --check + clippy -D warnings + cargo test
```

- Rust-команды требуют env `RUSTUP_HOME`/`CARGO_HOME`; это учтено в `scripts/rust-check.mjs`.
- Тесты на реальной карте (read-only, требуют вставленной карты регистратора): `cargo test --release -- --ignored` в `app/src-tauri`.
- i18n: только `ru` (словарь `src/lib/i18n.ts`); en/ja fallback **не реализован** — не заявлять о нём в документации.
- Выпуск: поднять версию в трёх местах (`tauri.conf.json`, `Cargo.toml`, `package.json`) → `git tag v<X.Y.Z>` + push — CI соберёт и опубликует релиз (`.github/workflows/release.yml`); локальная сборка `npm run tauri build` — для проверки перед тегом.

## Запреты

- Не изменять `setup.exe`, установленное оригинальное приложение регистратора и данные на вставленной карте регистратора вне подтверждённых операций (очистка записей, CAPTURE-буфер).
- Никаких необратимых операций без явного подтверждения пользователя.

## Команды

```
cd app
npm install
npm run tauri dev      # запуск приложения в разработке
npm run tauri build    # сборка (NSIS + MSI в target/release/bundle)
```

## Неудачи и выученные уроки (обязателен к учёту при похожих задачах)

1. **assetProtocol.scope `$LOCALAPPDATA` не существует.** Поддерживаемые Tauri 2 переменные: `$LOCALDATA $HOME $TEMP $AUDIO $CACHE $CONFIG $DATA $DESKTOP $DOCUMENT $DOWNLOAD $PICTURE $PUBLIC $VIDEO` (+ `$APP*`). Неверная переменная молча не матчила ни один путь — превью не показывались при работающем ffmpeg. Правильно: `$LOCALDATA/TZViewerCraft/media/**`.
2. **ffmpeg не угадывает формат по расширению `*.part`.** Атомарная запись кэша (tmp+rename) падала мгновенно. Формат задаётся явно: `-f image2` / `-f mp4` перед `-y`.
3. **Коллизия ключей in-flight кэша.** `stripUrl` и `streamUrl` использовали один ключ `path|stream` в общей Map — плеер получал URL JPEG-спрайта. Ключи неймспейсами `thumb:/strip:/mp4:`.
4. **Radix ScrollArea рендерит контент как `display: table`.** Таблица растягивается по max-content самой широкой строки — right-aligned значения уезжали за вьюпорт (копировались, но не видны). Для вертикальных панелей с коротким контентом — обычный `overflow-y-auto`, не ScrollArea.
5. **0-байтный файл кэша не считается готовым** (`cache_valid`): след прерванной записи пересоздаётся, иначе вечный «Подготовка потока».
6. **React-синтетические события из CDP не доходят** (`dispatchEvent(new MouseEvent('dblclick'))`), а настоящие через `Input.dispatchMouseEvent` (clickCount=2) доходят. Для программных кликов React реагирует на `el.click()`.
7. **Ярлык Пуска должен попасть в индекс поиска.** NSIS-ярлык без иконки не индексировался (`Get-StartApps` пусто). Лечится пересозданием `.lnk` через WScript.Shell с `IconLocation` + запись в `HKCU\...\App Paths\TZViewerCraft.exe`.
8. **Два ffmpeg-процесса максимум** (очереди Lane::Media/Lane::Player) — иначе hover-шторм из ~150 процессов душит I/O карты и remux.
9. **VS-инцидент:** удаление кэша Visual Build Tools владельцем заблокировало линковку Rust (link.exe not found). Не менять/удалять кэши VS Build Tools.
10. **Массовая замена текста по репо ломала пути** (папка установленного оригинала «TZ Viewer» ≠ бренд TZViewerCraft) — точечные правки надёжнее.

## Стиль

- KISS/DRY: минимум слоёв, никаких абстракций «на вырост» (экстракции компонентов/traits — только при реальном повторении).
- Ответы пользователю — на русском. Различать наблюдение / предположение / неизвестное. Отладка UI — по пикселям/CDP, не «должно работать».
- UI: shadcn/ui-компоненты (Radix + Tailwind), lucide-react, tabular numerals для дат/чисел.
- Перед UI-правками читать справочник impeccable (craft-floor); после правок запускать его detector по изменённым файлам.
- Документация (`AGENTS.md`, `README.md`) — кратко и по делу.
