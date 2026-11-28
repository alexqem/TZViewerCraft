// cargo fmt --check && cargo clippy --all-targets -- -D warnings + cargo test
// Локальные env-пути rustup/cargo (Scoop) вычисляются от домашней папки текущего
// пользователя — без хардкода имён и путей; на CI работает дефолтный rustup.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cargoDir = path.resolve(here, "../src-tauri");

const scoopRoot = path.join(os.homedir(), "scoop", "persist", "rustup-msvc");
const scoopRustup = path.join(scoopRoot, ".rustup");
const scoopCargo = path.join(scoopRoot, ".cargo");

const env = { ...process.env };
if (existsSync(scoopRustup)) env.RUSTUP_HOME = scoopRustup;
if (existsSync(scoopCargo)) {
  env.CARGO_HOME = scoopCargo;
  env.PATH = `${scoopCargo}\\bin;${env.PATH ?? ""}`;
}

function run(label, args) {
  console.log(`> ${label}`);
  // Аргументы фиксированы внутри скрипта, конкатенация безопасна.
  const res = spawnSync(`cargo ${args.join(" ")}`, { cwd: cargoDir, env, stdio: "inherit", shell: true });
  if (res.status !== 0) {
    console.error(`FAIL: ${label}`);
    process.exit(res.status ?? 1);
  }
}

run("cargo fmt --check", ["fmt", "--check"]);
run("cargo clippy --all-targets -- -D warnings", ["clippy", "--all-targets", "--", "-D", "warnings"]);
run("cargo test", ["test"]);
