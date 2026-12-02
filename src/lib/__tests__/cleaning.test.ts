import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanCompanyName,
  cleanFirstName,
  extractEmailDomain,
  extractWebsiteDomain,
  isEmailDomainMatching,
  isPersonalEmail,
  validateEmail,
} from "../cleaning.ts";

test("validateEmail catches blank, malformed, and valid addresses", () => {
  assert.equal(validateEmail("").blank, true);
  assert.equal(validateEmail("   ").blank, true);
  assert.equal(validateEmail("not-an-email").valid, false);
  assert.equal(validateEmail("a@b").valid, false);
  assert.equal(validateEmail("john doe@acme.com").valid, false);
  assert.equal(validateEmail("john..doe@acme.com").valid, false);

  const dup = validateEmail("  DUPLICATE@ACME.COM  ");
  assert.equal(dup.valid, true);
  assert.equal(dup.normalized, "duplicate@acme.com");
});

test("isPersonalEmail enforces public mailbox check and same-domain exception", () => {
  assert.equal(isPersonalEmail("gmail.com", "acme.com"), true);
  assert.equal(isPersonalEmail("proton.me", "acme.com"), true);
  assert.equal(isPersonalEmail("outlook.com", "northwind.io"), true);
  // Exception when company domain equals email provider
  assert.equal(isPersonalEmail("gmail.com", "gmail.com"), false);
  assert.equal(isPersonalEmail("acme.com", "acme.com"), false);
});

test("isEmailDomainMatching handles assignment examples and corporate domain variations", () => {
  assert.equal(
    isEmailDomainMatching("acme.io", "acme.com", "Acme", "Acme Inc").matched,
    true
  );
  assert.equal(
    isEmailDomainMatching("acme.com", "acme.com", "Acme", "Acme Inc").matched,
    true
  );
  assert.equal(
    isEmailDomainMatching("otherco.com", "acme.com", "Acme", "Acme Inc").matched,
    false
  );
  assert.equal(
    isEmailDomainMatching("fset.ca", "fset.inc", "FSET", "FSET").matched,
    true
  );
  assert.equal(
    isEmailDomainMatching(
      "adapttechteam.com",
      "go.adapttechnology.com",
      "ADAPT Technology",
      "ADAPT Technology"
    ).matched,
    true
  );
  assert.equal(
    isEmailDomainMatching(
      "oneaffiniti.com",
      "extu.com",
      "OneAffiniti",
      "OneAffiniti"
    ).matched,
    true
  );
  assert.equal(
    isEmailDomainMatching(
      "gstes.com",
      "gstinc.com",
      "Golden Star Technology",
      "Golden Star Technology Inc (GST)"
    ).matched,
    true
  );
});

test("cleanFirstName matches all assignment PDF rules and examples", () => {
  assert.equal(cleanFirstName("Dr. Jane"), "Jane");
  assert.equal(cleanFirstName("Prof. John"), "John");
  assert.equal(cleanFirstName("Dr. Mary Ann"), "Mary");
  assert.equal(cleanFirstName("Jane Smith"), "Jane Smith");
  assert.equal(cleanFirstName("Professor Alice"), "Alice");
  assert.equal(cleanFirstName("Sir Robert"), "Robert");
  assert.equal(cleanFirstName("🚀 Mary Ann"), "Mary");
  assert.equal(cleanFirstName("Mrs. Clara"), "Clara");
});

test("cleanCompanyName matches all assignment PDF rules and examples", () => {
  assert.equal(
    cleanCompanyName("Forceget Supply Chain Logistics - Powered by AI"),
    "Forceget Supply Chain Logistics"
  );
  assert.equal(
    cleanCompanyName("TFWW, Inc (TForce Worldwide)"),
    "TForce Worldwide"
  );
  assert.equal(cleanCompanyName("Acme Inc"), "Acme");
  assert.equal(cleanCompanyName("Northwind LLC"), "Northwind");
  assert.equal(cleanCompanyName("Example Ltd."), "Example");
  assert.equal(cleanCompanyName("Apex Co., Ltd."), "Apex");
  assert.equal(cleanCompanyName("Horizon Pte. Ltd."), "Horizon");
  assert.equal(cleanCompanyName("Quarry (now Marketbridge)"), "Quarry");
  assert.equal(
    cleanCompanyName("Golden Star Technology Inc (GST)"),
    "Golden Star Technology"
  );
});

test("domain extraction normalizes URLs and emails", () => {
  assert.equal(extractWebsiteDomain("https://www.acme.com/about"), "acme.com");
  assert.equal(extractWebsiteDomain("http://automatedlogistics.com"), "automatedlogistics.com");
  assert.equal(extractEmailDomain("Pat@Acme.IO "), "acme.io");
});
