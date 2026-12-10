import { spawn } from "node:child_process";
const child = spawn(
  process.env.PYTHON || "python3",
  ["-m", "unittest", "discover", "-s", "bridge", "-v"],
  { stdio: "inherit" },
);
child.once("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
