// Usage: audit:contrast [--set <token>[.light|.dark]=<css color>]...
import { loadKumoCss } from "./css.ts";
import { parseArgs, report } from "./report.ts";

try {
  console.log(report(loadKumoCss(), parseArgs(process.argv.slice(2))));
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
}
