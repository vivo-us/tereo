import { runAdoptBaselineCli } from "../cli/adoptBaseline/index.js";

// Entry point of the migrate image. Deliberately no `preload.js` or env
// import: the job has DATABASE_URL and nothing else core needs.
runAdoptBaselineCli(process.argv.slice(2)).catch((err) => {
  console.error("adopt-baseline failed:", err);
  process.exit(1);
});
