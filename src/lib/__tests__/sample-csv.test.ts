import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import Papa from "papaparse";
import {
  buildCompanyKey,
  cleanCompanyName,
  cleanFirstName,
  extractEmailDomain,
  extractWebsiteDomain,
  isEmailDomainMatching,
  isPersonalEmail,
  validateEmail,
} from "../cleaning.ts";

test("sample CSV preprocessing and post-fit data checks match expected counts", () => {
  const csvPath = path.resolve(
    process.cwd(),
    "../roister_market_research_mixed.csv"
  );
  if (!fs.existsSync(csvPath)) return;

  const content = fs.readFileSync(csvPath, "utf-8");
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: "greedy",
  });

  assert.equal(parsed.data.length, 337);

  let blank = 0;
  let malformed = 0;
  let duplicate = 0;
  const seen = new Set<string>();
  const cleanRows: Record<string, string>[] = [];
  const companyKeys = new Set<string>();

  for (const row of parsed.data) {
    const check = validateEmail(row["Email"]);
    if (check.blank) {
      blank++;
    } else if (!check.valid) {
      malformed++;
    } else if (seen.has(check.normalized)) {
      duplicate++;
    } else {
      seen.add(check.normalized);
      cleanRows.push(row);
      companyKeys.add(
        buildCompanyKey({
          companyAiArkId: row["Company AI Ark account ID"],
          companyWebsite: row["Company Website"],
          companyName: row["Company Name"],
        })
      );
    }
  }

  assert.equal(blank, 114);
  assert.equal(malformed, 6);
  assert.equal(duplicate, 7);
  assert.equal(cleanRows.length, 210);
  assert.ok(companyKeys.size < cleanRows.length);

  // Verify synthetic test rows for personal email, domain mismatch, and name cleaning
  const byEmail = new Map(
    cleanRows.map((r) => [validateEmail(r["Email"]).normalized, r])
  );

  const janeGmail = byEmail.get("jane@gmail.com");
  assert.ok(janeGmail);
  assert.equal(
    isPersonalEmail(
      extractEmailDomain("jane@gmail.com"),
      extractWebsiteDomain(janeGmail["Company Website"])
    ),
    true
  );

  const jamieGmail = byEmail.get("jamie@gmail.com");
  assert.ok(jamieGmail);
  assert.equal(
    isPersonalEmail(
      extractEmailDomain("jamie@gmail.com"),
      extractWebsiteDomain(jamieGmail["Company Website"])
    ),
    false
  );

  const leeOtherCo = byEmail.get("lee@otherco.com");
  assert.ok(leeOtherCo);
  assert.equal(
    isEmailDomainMatching(
      extractEmailDomain("lee@otherco.com"),
      extractWebsiteDomain(leeOtherCo["Company Website"]),
      cleanCompanyName(leeOtherCo["Company Name"]),
      leeOtherCo["Company Name"]
    ).matched,
    false
  );

  const patAcmeIo = byEmail.get("pat@acme.io");
  assert.ok(patAcmeIo);
  assert.equal(
    isEmailDomainMatching(
      extractEmailDomain("pat@acme.io"),
      extractWebsiteDomain(patAcmeIo["Company Website"]),
      cleanCompanyName(patAcmeIo["Company Name"]),
      patAcmeIo["Company Name"]
    ).matched,
    true
  );

  const drJane = byEmail.get("jane@acme.com");
  assert.ok(drJane);
  assert.equal(cleanFirstName(drJane["First Name"]), "Jane");
  assert.equal(cleanCompanyName(drJane["Company Name"]), "Acme");

  const robinNorthwind = byEmail.get("robin@northwind.com");
  assert.ok(robinNorthwind);
  assert.equal(cleanFirstName(robinNorthwind["First Name"]), "Robin");
  assert.equal(cleanCompanyName(robinNorthwind["Company Name"]), "Northwind");
});
