import { writeFile } from "node:fs/promises";
import { collectAgencyOffers } from "../server/professionResearch";

const destination = process.argv[2];
if (!destination) throw new Error("Indica il file JSON da aggiornare.");

const { offers, checkedAt } = await collectAgencyOffers();
if (!offers.length) throw new Error("Nessuna fonte ufficiale disponibile. Conservato l’ultimo aggiornamento.");
await writeFile(destination, JSON.stringify({ checkedAt, offers }, null, 2) + "\n");
console.log(`Indice delle agenzie aggiornato: ${offers.length} annunci.`);
