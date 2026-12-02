/**
 * Data cleaning, email validation, domain matching, and name normalization
 * rules for the Roister Lead List Qualification pipeline.
 */

export const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
]);

const SECOND_LEVEL_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "gov.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.nz",
  "co.in",
  "com.br",
  "com.mx",
  "co.jp",
  "co.za",
  "com.sg",
  "com.hk",
  "co.il",
]);

const FIRST_NAME_PREFIXES = [
  "professor",
  "prof",
  "doctor",
  "dr",
  "mrs",
  "miss",
  "mr",
  "ms",
  "sir",
];

// Order longer / multi-word suffixes first so they strip cleanly in a loop.
const COMPANY_SUFFIXES = [
  "private limited",
  "pvt ltd",
  "pte ltd",
  "co ltd",
  "pty ltd",
  "limited",
  "corporation",
  "incorporated",
  "company",
  "gmbh",
  "corp",
  "inc",
  "llc",
  "llp",
  "lp",
  "ltd",
  "plc",
  "sarl",
  "srl",
  "bv",
  "nv",
  "ag",
  "sa",
  "co",
];

const HEADLINE_KEYWORDS = [
  "powered by",
  "global consultancy",
  "consultancy company",
  "leading ",
  "your ",
  "the #1",
  "#1 ",
  "solutions for",
  "platform for",
  "official ",
  "formerly ",
  "now ",
];

export function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase();
}

export function validateEmail(raw: string | null | undefined): {
  valid: boolean;
  blank: boolean;
  normalized: string;
  reason?: string;
} {
  const normalized = normalizeEmail(raw);
  if (!normalized) {
    return { valid: false, blank: true, normalized: "", reason: "Blank email" };
  }

  // Reject whitespace inside address, multiple @, or missing @
  if (/\s/.test(normalized)) {
    return { valid: false, blank: false, normalized, reason: "Contains whitespace" };
  }

  const parts = normalized.split("@");
  if (parts.length !== 2) {
    return { valid: false, blank: false, normalized, reason: "Invalid @ structure" };
  }

  const [local, domain] = parts;
  if (!local || !domain) {
    return { valid: false, blank: false, normalized, reason: "Missing local or domain part" };
  }

  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return { valid: false, blank: false, normalized, reason: "Malformed local part" };
  }

  if (
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    domain.includes("..") ||
    !domain.includes(".")
  ) {
    return { valid: false, blank: false, normalized, reason: "Malformed domain" };
  }

  const domainLabels = domain.split(".");
  const tld = domainLabels[domainLabels.length - 1];
  if (!tld || tld.length < 2 || !/^[a-z0-9-]+$/i.test(tld)) {
    return { valid: false, blank: false, normalized, reason: "Invalid TLD" };
  }

  const emailRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
  if (!emailRegex.test(normalized)) {
    return { valid: false, blank: false, normalized, reason: "Invalid email characters" };
  }

  return { valid: true, blank: false, normalized };
}

export function extractEmailDomain(email: string): string {
  const norm = normalizeEmail(email);
  const idx = norm.lastIndexOf("@");
  if (idx === -1) return "";
  return norm.slice(idx + 1).replace(/\.$/, "");
}

export function extractWebsiteDomain(url: string | null | undefined): string {
  const raw = (url ?? "").trim().toLowerCase();
  if (!raw) return "";

  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(withProto);
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith("www.")) {
      host = host.slice(4);
    }
    return host.replace(/\.$/, "");
  } catch {
    const cleaned = raw
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0]
      .split("?")[0]
      .split("#")[0];
    return cleaned.includes(".") ? cleaned : "";
  }
}

/**
 * Extracts the registrable domain and its root label, e.g.:
 *   go.adapttechnology.com -> { registrable: "adapttechnology.com", root: "adapttechnology" }
 *   acme.co.uk -> { registrable: "acme.co.uk", root: "acme" }
 */
export function getDomainParts(domain: string): { registrable: string; root: string } {
  const clean = domain.toLowerCase().trim();
  if (!clean) return { registrable: "", root: "" };
  const parts = clean.split(".").filter(Boolean);
  if (parts.length < 2) return { registrable: clean, root: clean };

  const lastTwo = parts.slice(-2).join(".");
  if (parts.length >= 3 && SECOND_LEVEL_TLDS.has(lastTwo)) {
    const registrable = parts.slice(-3).join(".");
    return { registrable, root: parts[parts.length - 3] };
  }

  const registrable = parts.slice(-2).join(".");
  return { registrable, root: parts[parts.length - 2] };
}

export function isPersonalEmail(
  emailDomain: string,
  companyWebsiteDomain: string
): boolean {
  const ed = emailDomain.toLowerCase().trim();
  if (!ed) return false;
  if (!PERSONAL_EMAIL_DOMAINS.has(ed)) return false;

  // Exception: company domain is the same as the email provider (e.g. jamie@gmail.com at gmail.com)
  const wdRegistrable = getDomainParts(companyWebsiteDomain).registrable;
  if (wdRegistrable && wdRegistrable === ed) {
    return false;
  }
  return true;
}

function commonPrefixLength(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[i] === b[i]) i++;
  return i;
}

export function isEmailDomainMatching(
  emailDomain: string,
  companyWebsiteDomain: string,
  cleanedCompanyName = "",
  rawCompanyName = ""
): { matched: boolean; reason: string } {
  const ed = emailDomain.toLowerCase().trim();
  const wd = companyWebsiteDomain.toLowerCase().trim();

  if (!ed) {
    return { matched: false, reason: "Missing email domain" };
  }

  const edParts = getDomainParts(ed);
  const wdParts = getDomainParts(wd);

  // Build company name slugs & acronym for secondary verification
  const companyCandidates = [cleanedCompanyName, rawCompanyName].filter(Boolean);
  const companySlugs = companyCandidates.map((n) =>
    n.toLowerCase().replace(/[^a-z0-9]/g, "")
  );
  const companyWords = (cleanedCompanyName || rawCompanyName)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !["the", "and", "of", "for"].includes(w));
  const companyAcronym =
    companyWords.length >= 2 ? companyWords.map((w) => w[0]).join("") : "";

  if (!wd) {
    // If company website is missing, match if email root resembles company name or acronym
    if (
      companySlugs.some(
        (slug) =>
          slug.length >= 3 &&
          (edParts.root.includes(slug) || slug.includes(edParts.root))
      ) ||
      (companyAcronym.length >= 2 && edParts.root.includes(companyAcronym))
    ) {
      return { matched: true, reason: "Matches company name (no website provided)" };
    }
    return { matched: true, reason: "No company website to contradict corporate domain" };
  }

  // 1. Exact domain or subdomain match
  if (ed === wd || ed.endsWith(`.${wd}`) || wd.endsWith(`.${ed}`)) {
    return { matched: true, reason: "Exact or subdomain match" };
  }

  // 2. Registrable domain match or same root across different TLDs (e.g. acme.io vs acme.com)
  if (
    edParts.registrable === wdParts.registrable ||
    (edParts.root && edParts.root === wdParts.root)
  ) {
    return { matched: true, reason: "Same company root across TLD variation" };
  }

  // 3. One root contains the other (e.g. johnsbrothers vs johnsbrotherssecurity, certifiedpower vs certifiedpowersolutions)
  const shorter = edParts.root.length <= wdParts.root.length ? edParts.root : wdParts.root;
  const longer = edParts.root.length <= wdParts.root.length ? wdParts.root : edParts.root;
  if (shorter.length >= 5 && longer.includes(shorter)) {
    return { matched: true, reason: "Domain root variation match" };
  }

  // 4. Shared meaningful prefix >= 5 chars (e.g. santoniworldwide vs santoniservices, unifyes vs unifytexas)
  const prefixLen = commonPrefixLength(edParts.root, wdParts.root);
  if (prefixLen >= 5) {
    return { matched: true, reason: "Shared brand prefix match" };
  }

  // 5. Email root matches cleaned company name slug or acronym (e.g. oneaffiniti.com for OneAffiniti, gstes.com vs gstinc.com for GST)
  const matchesCompanySlug = companySlugs.some(
    (slug) =>
      slug.length >= 4 &&
      (edParts.root === slug ||
        edParts.root.startsWith(slug) ||
        slug.startsWith(edParts.root))
  );
  if (matchesCompanySlug) {
    return { matched: true, reason: "Email domain matches company name" };
  }

  if (
    companyAcronym.length >= 3 &&
    edParts.root.startsWith(companyAcronym) &&
    wdParts.root.startsWith(companyAcronym)
  ) {
    return { matched: true, reason: "Email and website share company acronym" };
  }

  // Check parenthetical acronym in raw company name e.g. "(GST)"
  const parenAcronymMatch = rawCompanyName.match(/\(([A-Z0-9]{2,8})\)/);
  if (parenAcronymMatch) {
    const acr = parenAcronymMatch[1].toLowerCase();
    if (edParts.root.startsWith(acr) && wdParts.root.startsWith(acr)) {
      return { matched: true, reason: "Email and website share company abbreviation" };
    }
  }

  return {
    matched: false,
    reason: `Email domain (${ed}) does not match company domain (${wd})`,
  };
}

/**
 * Cleans a person's first name:
 * - Removes prefixes: Dr, Prof, Professor, Mr, Mrs, Ms, Miss, Sir (with optional period).
 * - Removes emojis and symbols.
 * - If a prefix or symbol was removed and >1 word remains, keeps only the first word.
 *   ("Dr. Mary Ann" -> "Mary", while "Jane Smith" -> "Jane Smith")
 */
export function cleanFirstName(raw: string | null | undefined): string {
  const original = (raw ?? "").trim();
  if (!original) return "";

  let current = original;
  let removedSomething = false;

  // Strip emojis, pictographs, and symbol characters (preserving Unicode letters, spaces, hyphens, apostrophes, periods for prefix detection)
  const withoutSymbols = current
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\p{S}]/gu, " ")
    .replace(/[!"#$%&()*+,/:;<=>?@[\\\]^_`{|}~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (withoutSymbols !== current) {
    removedSomething = true;
    current = withoutSymbols;
  }

  // Strip leading honorific prefixes (possibly repeated, e.g., "Prof. Dr. Jane")
  const prefixPattern = new RegExp(
    `^(?:${FIRST_NAME_PREFIXES.join("|")})\\.?(?:\\s+|$)`,
    "i"
  );
  while (true) {
    const next = current.replace(prefixPattern, "").trim();
    if (next !== current) {
      removedSomething = true;
      current = next;
    } else {
      break;
    }
  }

  // Clean stray periods left over
  const noPeriods = current.replace(/\.+/g, " ").replace(/\s+/g, " ").trim();
  if (noPeriods !== current) {
    current = noPeriods;
  }

  const words = current.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (removedSomething && words.length > 1) {
    return words[0];
  }
  return words.join(" ");
}

function stripTrailingCompanySuffixes(input: string): string {
  let s = input.trim();
  let changed = true;

  while (changed) {
    changed = false;
    // Remove trailing commas, periods, or whitespace before checking suffixes
    s = s.replace(/[\s,]+$/, "").trim();

    for (const suffix of COMPANY_SUFFIXES) {
      // Allow optional periods inside multi-word or single-word suffixes like "Pte. Ltd.", "L.L.C.", "Co., Ltd."
      const tokenPattern = suffix
        .split(" ")
        .map((part) =>
          part
            .split("")
            .map((ch) => `${ch}\\.?`)
            .join("")
        )
        .join("[\\s.,]*");

      const regex = new RegExp(`(?:[\\s,]+)${tokenPattern}\\.?$`, "i");
      if (regex.test(s)) {
        const next = s.replace(regex, "").replace(/[\s,]+$/, "").trim();
        if (next.length > 0) {
          s = next;
          changed = true;
          break;
        }
      }
    }
  }

  return s;
}

/**
 * Cleans a company name:
 * - Removes emojis, trademark/registered symbols (®, ™, ©).
 * - Handles parenthetical full names vs abbreviations:
 *   e.g. "TFWW, Inc (TForce Worldwide)" -> "TForce Worldwide"
 *        "Golden Star Technology Inc (GST)" -> "Golden Star Technology"
 *        "Quarry (now Marketbridge)" -> "Quarry"
 * - Removes extra headlines separated by " - ", " | ", " — ", " – ".
 * - Removes legal suffixes like Ltd, Pte Ltd, Co Ltd, Inc, LLP, LLC, Corp, etc.
 */
export function cleanCompanyName(raw: string | null | undefined): string {
  const original = (raw ?? "").trim();
  if (!original) return "";

  let s = original
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}®™©]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Handle trailing or embedded parentheticals, e.g. "TFWW, Inc (TForce Worldwide)" or "Golden Star Technology Inc (GST)"
  const parenMatch = s.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const outside = stripTrailingCompanySuffixes(parenMatch[1].trim());
    const inside = stripTrailingCompanySuffixes(parenMatch[2].trim());
    const insideLower = inside.toLowerCase();

    const isTransitionNote =
      insideLower.startsWith("now ") ||
      insideLower.startsWith("formerly ") ||
      insideLower.startsWith("part of ") ||
      insideLower.startsWith("a ");

    const outsideIsShortAbbrev =
      outside.length <= 6 && !outside.includes(" ") && outside === outside.toUpperCase();
    const insideIsFullName = inside.includes(" ") && inside.length > outside.length + 2;

    if (!isTransitionNote && outsideIsShortAbbrev && insideIsFullName) {
      s = inside;
    } else if (outside.length > 0) {
      s = outside;
    }
  }

  // Strip extra headlines after separators like " - ", " | ", " — ", " – "
  const dashSplit = s.split(/\s+(?:\||—|–|-)\s+/);
  if (dashSplit.length > 1) {
    const head = dashSplit[0].trim();
    const tail = dashSplit.slice(1).join(" - ").trim();
    const tailLower = tail.toLowerCase();
    const headIsShortAcronym = /^[A-Z0-9]{2,5}$/.test(head);
    const tailLooksLikeHeadline =
      HEADLINE_KEYWORDS.some((kw) => tailLower.includes(kw)) ||
      tail.split(/\s+/).length >= 3;

    // Keep "ITS - Internet Travel Solutions" if head is acronym and tail isn't a tagline,
    // OR strip headline taglines like "Forceget Supply Chain Logistics - Powered by AI"
    if (tailLooksLikeHeadline && !headIsShortAcronym) {
      s = head;
    }
  }

  s = stripTrailingCompanySuffixes(s);
  return s.replace(/\s+/g, " ").trim();
}

export function buildCompanyKey(row: {
  companyAiArkId?: string;
  companyWebsite?: string;
  companyName?: string;
}): string {
  const arkId = (row.companyAiArkId ?? "").trim().toLowerCase();
  if (arkId) return `ark:${arkId}`;

  const domain = getDomainParts(extractWebsiteDomain(row.companyWebsite)).registrable;
  const name = cleanCompanyName(row.companyName).toLowerCase();
  return `dom:${domain}|name:${name}`;
}

export function buildTitleKey(
  title: string | null | undefined,
  seniority?: string | null,
  department?: string | null
): string {
  const t = (title ?? "").trim().toLowerCase();
  const s = (seniority ?? "").trim().toLowerCase();
  const d = (department ?? "").trim().toLowerCase();
  return `${t}|${s}|${d}`;
}
