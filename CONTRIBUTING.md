# Разработка YAP Mobile

YAP Mobile использует Tauri 2 (Android), Rust, Preact, TanStack Router и TypeScript. Аудиодвижок и локальная база SQLite перенесены из десктопной версии [yap-desktop](https://github.com/notbad-one/yap-desktop).

При изменении интерфейса следуй [правилам интерфейса YAP](AGENTS.md).

## Зависимости

Понадобятся:

- Node.js 20+
- Rust с таргетом `aarch64-linux-android` (`rustup target add aarch64-linux-android`)
- Android SDK (API 37, `minSdk 26`) и Android NDK `27.2.12479018`
- На Windows для кросс-компиляции под Android — `LLVM-MinGW` (`dlltool.exe` в `PATH`)

## Локальный запуск и проверки

```bash
npm install
npm run dev
```

Проверка типов и сборка фронтенда:

```bash
npm run typecheck
npm run build
```

Проверка Rust-кода:

```bash
cargo check --manifest-path src-tauri/Cargo.toml
```

## Сборка APK

```bash
npx tauri android build --apk --target aarch64
```

Готовый файл появится в `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`.

Релизная конфигурация в `src-tauri/Cargo.toml` использует `opt-level = "z"`, `lto = "thin"`, `panic = "abort"` и `strip = "symbols"`, а Gradle-профиль `release` включает R8 и сжатие ресурсов.
