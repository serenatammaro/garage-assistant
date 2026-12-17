import { resetDemoData } from "../src/lib/demo/seed";

resetDemoData()
  .then((r) => {
    console.log("Dati demo ripristinati:", r);
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
