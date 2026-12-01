import { test } from "node:test";
import assert from "node:assert/strict";
import { getIndeedSearchLink, getJobSearchTerms } from "./jobBoardLinks";

test("Indeed prefills known and verbatim custom professions without any recipient data", () => {
  const known = getJobSearchTerms("Autista (conducente/fattorino)")[0];
  const standard = new URL(getIndeedSearchLink(known, "Tutta Roma"));
  assert.equal(standard.origin, "https://it.indeed.com");
  assert.deepEqual([...standard.searchParams.entries()], [["q", "Autista"], ["l", "Roma, Lazio"]]);

  const custom = new URL(getIndeedSearchLink("Tecnico C++ / CAD", "Ostia"));
  assert.deepEqual([...custom.searchParams.entries()], [["q", "Tecnico C++ / CAD"], ["l", "Ostia"]]);
});
