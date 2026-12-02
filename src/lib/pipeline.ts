import {
  buildCompanyKey,
  buildTitleKey,
  cleanCompanyName,
  cleanFirstName,
  extractEmailDomain,
  extractWebsiteDomain,
  isEmailDomainMatching,
  isPersonalEmail,
  validateEmail,
} from "./cleaning";
import { query, withTransaction } from "./db";
import { evaluateCompanyBatch, evaluateTitleBatch } from "./llm";
import { Campaign, IncomingLeadInput } from "./types";

export async function getCampaign(campaignId: string): Promise<Campaign | null> {
  const res = await query<Campaign>("SELECT * FROM campaigns WHERE id = $1", [
    campaignId,
  ]);
  return res.rows[0] ?? null;
}

export async function syncCampaignCounters(campaignId: string): Promise<Campaign> {
  const res = await query<Campaign>(
    `
    WITH lead_stats AS (
      SELECT
        COUNT(*)::int AS total_imported,
        COUNT(*) FILTER (WHERE status = 'dropped_blank_email')::int AS dropped_blank_email,
        COUNT(*) FILTER (WHERE status = 'dropped_malformed_email')::int AS dropped_malformed_email,
        COUNT(*) FILTER (WHERE status = 'dropped_duplicate_email')::int AS dropped_duplicate_email,
        COUNT(*) FILTER (WHERE status NOT IN ('dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email'))::int AS after_cleaning,
        COUNT(*) FILTER (WHERE company_fit = 'fit')::int AS company_fit_count,
        COUNT(*) FILTER (WHERE company_fit = 'no_fit')::int AS company_no_fit_count,
        COUNT(*) FILTER (WHERE company_fit = 'fit' AND title_fit = 'fit')::int AS title_fit_count,
        COUNT(*) FILTER (WHERE company_fit = 'fit' AND title_fit = 'no_fit')::int AS title_no_fit_count,
        COUNT(*) FILTER (WHERE status = 'dropped_personal_email')::int AS dropped_personal_email,
        COUNT(*) FILTER (WHERE status = 'dropped_domain_mismatch')::int AS dropped_domain_mismatch,
        COUNT(*) FILTER (WHERE status = 'qualified')::int AS final_qualified_count
      FROM campaign_leads
      WHERE campaign_id = $1
    ),
    company_stats AS (
      SELECT
        COUNT(*)::int AS companies_total,
        COUNT(*) FILTER (WHERE fit_status IN ('fit', 'no_fit'))::int AS companies_scored
      FROM campaign_companies
      WHERE campaign_id = $1
    ),
    title_stats AS (
      SELECT
        COUNT(*)::int AS titles_total,
        COUNT(*) FILTER (WHERE fit_status IN ('fit', 'no_fit'))::int AS titles_scored
      FROM campaign_titles
      WHERE campaign_id = $1
    ),
    err_stats AS (
      SELECT COUNT(*)::int AS parse_errors_count
      FROM campaign_parse_errors
      WHERE campaign_id = $1
    )
    UPDATE campaigns c
    SET
      total_imported = ls.total_imported,
      parse_errors_count = es.parse_errors_count,
      dropped_blank_email = ls.dropped_blank_email,
      dropped_malformed_email = ls.dropped_malformed_email,
      dropped_duplicate_email = ls.dropped_duplicate_email,
      after_cleaning = ls.after_cleaning,
      companies_total = cs.companies_total,
      companies_scored = cs.companies_scored,
      company_fit_count = ls.company_fit_count,
      company_no_fit_count = ls.company_no_fit_count,
      titles_total = ts.titles_total,
      titles_scored = ts.titles_scored,
      title_fit_count = ls.title_fit_count,
      title_no_fit_count = ls.title_no_fit_count,
      dropped_personal_email = ls.dropped_personal_email,
      dropped_domain_mismatch = ls.dropped_domain_mismatch,
      final_qualified_count = ls.final_qualified_count,
      updated_at = NOW()
    FROM lead_stats ls, company_stats cs, title_stats ts, err_stats es
    WHERE c.id = $1
    RETURNING c.*
    `,
    [campaignId]
  );

  return res.rows[0];
}

export async function ingestLeadsBatch(
  campaignId: string,
  leads: IncomingLeadInput[],
  parseErrors: Array<{ rowNumber: number; rawSnippet?: string; errorMessage: string }>,
  isFinalBatch: boolean
): Promise<Campaign> {
  await withTransaction(async (client) => {
    if (leads.length > 0) {
      const rowNumbers: number[] = [];
      const rawFirstNames: string[] = [];
      const rawLastNames: string[] = [];
      const rawFullNames: string[] = [];
      const titles: string[] = [];
      const seniorities: string[] = [];
      const departments: string[] = [];
      const rawEmails: string[] = [];
      const normalizedEmails: string[] = [];
      const companyKeys: string[] = [];
      const titleKeys: string[] = [];
      const rawCompanyNames: string[] = [];
      const companyWebsites: string[] = [];
      const companyIndustries: string[] = [];
      const companyIndustryTags: string[] = [];
      const companyEmployeeCounts: string[] = [];
      const companySizes: string[] = [];
      const companyLocations: string[] = [];
      const companyCountries: string[] = [];
      const companyDescriptions: string[] = [];
      const companySeoDescriptions: string[] = [];
      const companyProducts: string[] = [];
      const companyRevenues: string[] = [];
      const linkedins: string[] = [];
      const statuses: string[] = [];
      const dropReasons: (string | null)[] = [];
      const companyFits: string[] = [];
      const titleFits: string[] = [];
      const extraDatas: string[] = [];

      for (const lead of leads) {
        const emailCheck = validateEmail(lead.email);
        const companyName = (lead.companyName ?? lead.organization ?? "").trim();
        const companyLocation =
          (lead.companyLocation ?? "").trim() ||
          [lead.city, lead.state, lead.country].filter(Boolean).join(", ") ||
          (lead.location ?? "").trim();

        const cKey = buildCompanyKey({
          companyAiArkId: lead.companyAiArkId,
          companyWebsite: lead.companyWebsite,
          companyName,
        });
        const tKey = buildTitleKey(lead.title, lead.seniority, lead.department);

        let status = "pending";
        let dropReason: string | null = null;
        let cFit = "pending";
        let tFit = "pending";

        if (emailCheck.blank) {
          status = "dropped_blank_email";
          dropReason = "Blank email address";
          cFit = "skipped";
          tFit = "skipped";
        } else if (!emailCheck.valid) {
          status = "dropped_malformed_email";
          dropReason = emailCheck.reason ?? "Malformed email address";
          cFit = "skipped";
          tFit = "skipped";
        }

        rowNumbers.push(lead.rowNumber);
        rawFirstNames.push((lead.firstName ?? "").trim());
        rawLastNames.push((lead.lastName ?? "").trim());
        rawFullNames.push((lead.fullName ?? "").trim());
        titles.push((lead.title ?? "").trim());
        seniorities.push((lead.seniority ?? "").trim());
        departments.push((lead.department ?? "").trim());
        rawEmails.push((lead.email ?? "").trim());
        normalizedEmails.push(emailCheck.normalized);
        companyKeys.push(cKey);
        titleKeys.push(tKey);
        rawCompanyNames.push(companyName);
        companyWebsites.push((lead.companyWebsite ?? "").trim());
        companyIndustries.push((lead.companyIndustry ?? "").trim());
        companyIndustryTags.push((lead.companyIndustryTags ?? "").trim());
        companyEmployeeCounts.push((lead.companyEmployeeCount ?? "").trim());
        companySizes.push((lead.companySize ?? "").trim());
        companyLocations.push(companyLocation);
        companyCountries.push((lead.companyCountry ?? lead.country ?? "").trim());
        companyDescriptions.push((lead.companyDescription ?? "").trim());
        companySeoDescriptions.push((lead.companySeoDescription ?? "").trim());
        companyProducts.push((lead.companyProducts ?? "").trim());
        companyRevenues.push((lead.companyRevenue ?? "").trim());
        linkedins.push((lead.linkedin ?? "").trim());
        statuses.push(status);
        dropReasons.push(dropReason);
        companyFits.push(cFit);
        titleFits.push(tFit);
        extraDatas.push(JSON.stringify(lead.extraData ?? {}));
      }

      await client.query(
        `
        INSERT INTO campaign_leads (
          campaign_id, row_number, raw_first_name, raw_last_name, raw_full_name,
          title, seniority, department, raw_email, normalized_email,
          company_key, title_key, raw_company_name, company_website,
          company_industry, company_industry_tags, company_employee_count, company_size,
          company_location, company_country, company_description, company_seo_description,
          company_products, company_revenue, linkedin,
          status, drop_reason, company_fit, title_fit, extra_data
        )
        SELECT
          $1::uuid, u.row_number, u.raw_first_name, u.raw_last_name, u.raw_full_name,
          u.title, u.seniority, u.department, u.raw_email, u.normalized_email,
          u.company_key, u.title_key, u.raw_company_name, u.company_website,
          u.company_industry, u.company_industry_tags, u.company_employee_count, u.company_size,
          u.company_location, u.company_country, u.company_description, u.company_seo_description,
          u.company_products, u.company_revenue, u.linkedin,
          u.status, u.drop_reason, u.company_fit, u.title_fit, u.extra_data::jsonb
        FROM UNNEST(
          $2::int[], $3::text[], $4::text[], $5::text[],
          $6::text[], $7::text[], $8::text[], $9::text[], $10::text[],
          $11::text[], $12::text[], $13::text[], $14::text[],
          $15::text[], $16::text[], $17::text[], $18::text[],
          $19::text[], $20::text[], $21::text[], $22::text[],
          $23::text[], $24::text[], $25::text[],
          $26::text[], $27::text[], $28::text[], $29::text[], $30::text[]
        ) AS u(
          row_number, raw_first_name, raw_last_name, raw_full_name,
          title, seniority, department, raw_email, normalized_email,
          company_key, title_key, raw_company_name, company_website,
          company_industry, company_industry_tags, company_employee_count, company_size,
          company_location, company_country, company_description, company_seo_description,
          company_products, company_revenue, linkedin,
          status, drop_reason, company_fit, title_fit, extra_data
        )
        `,
        [
          campaignId,
          rowNumbers,
          rawFirstNames,
          rawLastNames,
          rawFullNames,
          titles,
          seniorities,
          departments,
          rawEmails,
          normalizedEmails,
          companyKeys,
          titleKeys,
          rawCompanyNames,
          companyWebsites,
          companyIndustries,
          companyIndustryTags,
          companyEmployeeCounts,
          companySizes,
          companyLocations,
          companyCountries,
          companyDescriptions,
          companySeoDescriptions,
          companyProducts,
          companyRevenues,
          linkedins,
          statuses,
          dropReasons,
          companyFits,
          titleFits,
          extraDatas,
        ]
      );
    }

    if (parseErrors.length > 0) {
      await client.query(
        `
        INSERT INTO campaign_parse_errors (campaign_id, row_number, raw_snippet, error_message)
        SELECT $1::uuid, u.row_number, u.raw_snippet, u.error_message
        FROM UNNEST($2::int[], $3::text[], $4::text[]) AS u(row_number, raw_snippet, error_message)
        `,
        [
          campaignId,
          parseErrors.map((e) => e.rowNumber),
          parseErrors.map((e) => (e.rawSnippet ?? "").slice(0, 500)),
          parseErrors.map((e) => e.errorMessage),
        ]
      );
    }

    if (isFinalBatch) {
      // 1. Mark duplicate emails (keep earliest row_number)
      await client.query(
        `
        WITH ranked AS (
          SELECT
            id,
            ROW_NUMBER() OVER (PARTITION BY normalized_email ORDER BY row_number ASC, id ASC) AS rn
          FROM campaign_leads
          WHERE campaign_id = $1 AND status = 'pending' AND normalized_email <> ''
        )
        UPDATE campaign_leads l
        SET
          status = 'dropped_duplicate_email',
          drop_reason = 'Duplicate email address',
          company_fit = 'skipped',
          title_fit = 'skipped'
        FROM ranked r
        WHERE l.id = r.id AND r.rn > 1
        `,
        [campaignId]
      );

      // 2. Populate unique companies for remaining clean leads
      await client.query(
        `
        INSERT INTO campaign_companies (
          campaign_id, company_key, company_name, company_website,
          company_industry, company_industry_tags, company_employee_count, company_size,
          company_location, company_country, company_description, company_seo_description,
          company_products, company_revenue
        )
        SELECT DISTINCT ON (company_key)
          campaign_id, company_key, raw_company_name, company_website,
          company_industry, company_industry_tags, company_employee_count, company_size,
          company_location, company_country, company_description, company_seo_description,
          company_products, company_revenue
        FROM campaign_leads
        WHERE campaign_id = $1 AND status = 'pending'
        ORDER BY company_key, LENGTH(COALESCE(company_description, '')) DESC, id ASC
        ON CONFLICT (campaign_id, company_key) DO NOTHING
        `,
        [campaignId]
      );

      await client.query(
        `
        UPDATE campaigns
        SET
          current_stage = 'clean',
          status = CASE WHEN icp_text IS NOT NULL AND icp_text <> '' THEN 'prompts_ready' ELSE 'uploading' END,
          updated_at = NOW()
        WHERE id = $1
        `,
        [campaignId]
      );
    }
  });

  return syncCampaignCounters(campaignId);
}

export async function processNextBatch(campaignId: string): Promise<{
  campaign: Campaign;
  done: boolean;
  paused: boolean;
}> {
  const campaign = await getCampaign(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found");
  }

  if (campaign.status === "completed") {
    return { campaign, done: true, paused: false };
  }

  if (campaign.stop_requested) {
    await query(
      "UPDATE campaigns SET status = 'paused', updated_at = NOW() WHERE id = $1",
      [campaignId]
    );
    const updated = await syncCampaignCounters(campaignId);
    return { campaign: updated, done: false, paused: true };
  }

  // Mark as processing
  await query(
    "UPDATE campaigns SET status = 'processing', error_message = NULL, updated_at = NOW() WHERE id = $1",
    [campaignId]
  );

  try {
    const stage = campaign.current_stage;

    if (stage === "import" || stage === "clean") {
      // Ensure companies table is populated (safe idempotent check)
      await query(
        `
        INSERT INTO campaign_companies (
          campaign_id, company_key, company_name, company_website,
          company_industry, company_industry_tags, company_employee_count, company_size,
          company_location, company_country, company_description, company_seo_description,
          company_products, company_revenue
        )
        SELECT DISTINCT ON (company_key)
          campaign_id, company_key, raw_company_name, company_website,
          company_industry, company_industry_tags, company_employee_count, company_size,
          company_location, company_country, company_description, company_seo_description,
          company_products, company_revenue
        FROM campaign_leads
        WHERE campaign_id = $1 AND status = 'pending'
        ORDER BY company_key, LENGTH(COALESCE(company_description, '')) DESC, id ASC
        ON CONFLICT (campaign_id, company_key) DO NOTHING
        `,
        [campaignId]
      );

      await query(
        "UPDATE campaigns SET current_stage = 'company_fit', updated_at = NOW() WHERE id = $1",
        [campaignId]
      );
      const updated = await syncCampaignCounters(campaignId);
      return { campaign: updated, done: false, paused: false };
    }

    if (stage === "company_fit") {
      const pendingCompanies = await query<{
        company_key: string;
        company_name: string | null;
        company_industry: string | null;
        company_industry_tags: string | null;
        company_employee_count: string | null;
        company_size: string | null;
        company_location: string | null;
        company_country: string | null;
        company_revenue: string | null;
        company_products: string | null;
        company_description: string | null;
        company_seo_description: string | null;
      }>(
        `
        SELECT company_key, company_name, company_industry, company_industry_tags,
               company_employee_count, company_size, company_location, company_country,
               company_revenue, company_products, company_description, company_seo_description
        FROM campaign_companies
        WHERE campaign_id = $1 AND fit_status = 'pending'
        ORDER BY id ASC
        LIMIT 30
        `,
        [campaignId]
      );

      if (pendingCompanies.rows.length === 0) {
        // Populate unique titles only from leads that passed company_fit
        await query(
          `
          INSERT INTO campaign_titles (campaign_id, title_key, title, seniority, department)
          SELECT DISTINCT ON (title_key)
            campaign_id, title_key, title, seniority, department
          FROM campaign_leads
          WHERE campaign_id = $1 AND company_fit = 'fit' AND status = 'pending'
          ORDER BY title_key, id ASC
          ON CONFLICT (campaign_id, title_key) DO NOTHING
          `,
          [campaignId]
        );
        await query(
          "UPDATE campaigns SET current_stage = 'title_fit', updated_at = NOW() WHERE id = $1",
          [campaignId]
        );
        const updated = await syncCampaignCounters(campaignId);
        return { campaign: updated, done: false, paused: false };
      }

      const decisions = await evaluateCompanyBatch(
        campaign.company_fit_prompt ?? "",
        campaign.icp_text ?? "",
        pendingCompanies.rows.map((r) => ({
          companyKey: r.company_key,
          companyName: r.company_name ?? "",
          industry: r.company_industry ?? "",
          industryTags: r.company_industry_tags ?? "",
          employeeCount: r.company_employee_count ?? "",
          size: r.company_size ?? "",
          location: r.company_location ?? "",
          country: r.company_country ?? "",
          revenue: r.company_revenue ?? "",
          products: r.company_products ?? "",
          description: r.company_description ?? "",
          seoDescription: r.company_seo_description ?? "",
        }))
      );

      const keys: string[] = [];
      const fits: string[] = [];
      const reasons: string[] = [];
      for (const row of pendingCompanies.rows) {
        const d = decisions.get(row.company_key) ?? {
          fit: "no_fit",
          reason: "No evaluation returned",
        };
        keys.push(row.company_key);
        fits.push(d.fit);
        reasons.push(d.reason);
      }

      await withTransaction(async (client) => {
        await client.query(
          `
          UPDATE campaign_companies cc
          SET fit_status = u.fit, fit_reason = u.reason
          FROM UNNEST($2::text[], $3::text[], $4::text[]) AS u(company_key, fit, reason)
          WHERE cc.campaign_id = $1 AND cc.company_key = u.company_key
          `,
          [campaignId, keys, fits, reasons]
        );

        await client.query(
          `
          UPDATE campaign_leads cl
          SET
            company_fit = u.fit,
            company_fit_reason = u.reason,
            status = CASE WHEN u.fit = 'no_fit' THEN 'company_no_fit' ELSE cl.status END,
            drop_reason = CASE WHEN u.fit = 'no_fit' THEN u.reason ELSE cl.drop_reason END,
            title_fit = CASE WHEN u.fit = 'no_fit' THEN 'skipped' ELSE cl.title_fit END
          FROM UNNEST($2::text[], $3::text[], $4::text[]) AS u(company_key, fit, reason)
          WHERE cl.campaign_id = $1
            AND cl.company_key = u.company_key
            AND cl.status NOT IN ('dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email')
          `,
          [campaignId, keys, fits, reasons]
        );
      });

      const afterCheck = await getCampaign(campaignId);
      if (afterCheck?.stop_requested) {
        await query(
          "UPDATE campaigns SET status = 'paused', updated_at = NOW() WHERE id = $1",
          [campaignId]
        );
        const updated = await syncCampaignCounters(campaignId);
        return { campaign: updated, done: false, paused: true };
      }

      const updated = await syncCampaignCounters(campaignId);
      return { campaign: updated, done: false, paused: false };
    }

    if (stage === "title_fit") {
      const pendingTitles = await query<{
        title_key: string;
        title: string | null;
        seniority: string | null;
        department: string | null;
      }>(
        `
        SELECT title_key, title, seniority, department
        FROM campaign_titles
        WHERE campaign_id = $1 AND fit_status = 'pending'
        ORDER BY id ASC
        LIMIT 60
        `,
        [campaignId]
      );

      if (pendingTitles.rows.length === 0) {
        await query(
          "UPDATE campaigns SET current_stage = 'post_checks', updated_at = NOW() WHERE id = $1",
          [campaignId]
        );
        const updated = await syncCampaignCounters(campaignId);
        return { campaign: updated, done: false, paused: false };
      }

      const decisions = await evaluateTitleBatch(
        campaign.title_fit_prompt ?? "",
        campaign.icp_text ?? "",
        pendingTitles.rows.map((r) => ({
          titleKey: r.title_key,
          title: r.title ?? "",
          seniority: r.seniority ?? "",
          department: r.department ?? "",
        }))
      );

      const keys: string[] = [];
      const fits: string[] = [];
      const reasons: string[] = [];
      for (const row of pendingTitles.rows) {
        const d = decisions.get(row.title_key) ?? {
          fit: "no_fit",
          reason: "No evaluation returned",
        };
        keys.push(row.title_key);
        fits.push(d.fit);
        reasons.push(d.reason);
      }

      await withTransaction(async (client) => {
        await client.query(
          `
          UPDATE campaign_titles ct
          SET fit_status = u.fit, fit_reason = u.reason
          FROM UNNEST($2::text[], $3::text[], $4::text[]) AS u(title_key, fit, reason)
          WHERE ct.campaign_id = $1 AND ct.title_key = u.title_key
          `,
          [campaignId, keys, fits, reasons]
        );

        await client.query(
          `
          UPDATE campaign_leads cl
          SET
            title_fit = u.fit,
            title_fit_reason = u.reason,
            status = CASE WHEN u.fit = 'no_fit' THEN 'title_no_fit' ELSE cl.status END,
            drop_reason = CASE WHEN u.fit = 'no_fit' THEN u.reason ELSE cl.drop_reason END
          FROM UNNEST($2::text[], $3::text[], $4::text[]) AS u(title_key, fit, reason)
          WHERE cl.campaign_id = $1
            AND cl.title_key = u.title_key
            AND cl.company_fit = 'fit'
            AND cl.status NOT IN ('dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email', 'company_no_fit')
          `,
          [campaignId, keys, fits, reasons]
        );
      });

      const afterCheck = await getCampaign(campaignId);
      if (afterCheck?.stop_requested) {
        await query(
          "UPDATE campaigns SET status = 'paused', updated_at = NOW() WHERE id = $1",
          [campaignId]
        );
        const updated = await syncCampaignCounters(campaignId);
        return { campaign: updated, done: false, paused: true };
      }

      const updated = await syncCampaignCounters(campaignId);
      return { campaign: updated, done: false, paused: false };
    }

    if (stage === "post_checks" || stage === "finalize") {
      const pendingLeads = await query<{
        id: number;
        normalized_email: string | null;
        company_website: string | null;
        raw_first_name: string | null;
        raw_company_name: string | null;
      }>(
        `
        SELECT id, normalized_email, company_website, raw_first_name, raw_company_name
        FROM campaign_leads
        WHERE campaign_id = $1
          AND company_fit = 'fit'
          AND title_fit = 'fit'
          AND status = 'pending'
        ORDER BY id ASC
        LIMIT 2000
        `,
        [campaignId]
      );

      if (pendingLeads.rows.length > 0) {
        const ids: number[] = [];
        const statuses: string[] = [];
        const dropReasons: (string | null)[] = [];
        const cleanFirsts: string[] = [];
        const cleanCompanies: string[] = [];

        for (const lead of pendingLeads.rows) {
          const emailDomain = extractEmailDomain(lead.normalized_email ?? "");
          const websiteDomain = extractWebsiteDomain(lead.company_website);
          const cleanedFirst = cleanFirstName(lead.raw_first_name);
          const cleanedCompany = cleanCompanyName(lead.raw_company_name);

          let status = "qualified";
          let dropReason: string | null = null;

          if (isPersonalEmail(emailDomain, websiteDomain)) {
            status = "dropped_personal_email";
            dropReason = `Personal email domain (${emailDomain})`;
          } else {
            const domainCheck = isEmailDomainMatching(
              emailDomain,
              websiteDomain,
              cleanedCompany,
              lead.raw_company_name ?? ""
            );
            if (!domainCheck.matched) {
              status = "dropped_domain_mismatch";
              dropReason = domainCheck.reason;
            }
          }

          ids.push(lead.id);
          statuses.push(status);
          dropReasons.push(dropReason);
          cleanFirsts.push(cleanedFirst);
          cleanCompanies.push(cleanedCompany);
        }

        await query(
          `
          UPDATE campaign_leads cl
          SET
            status = u.status,
            drop_reason = u.drop_reason,
            clean_first_name = u.clean_first_name,
            clean_company_name = u.clean_company_name
          FROM UNNEST($2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[])
            AS u(id, status, drop_reason, clean_first_name, clean_company_name)
          WHERE cl.campaign_id = $1 AND cl.id = u.id
          `,
          [campaignId, ids, statuses, dropReasons, cleanFirsts, cleanCompanies]
        );

        const updated = await syncCampaignCounters(campaignId);
        return { campaign: updated, done: false, paused: false };
      }

      // Finalize campaign
      await query(
        `
        UPDATE campaigns
        SET
          current_stage = 'done',
          status = 'completed',
          stop_requested = FALSE,
          used_company_fit_prompt = company_fit_prompt,
          used_title_fit_prompt = title_fit_prompt,
          updated_at = NOW()
        WHERE id = $1
        `,
        [campaignId]
      );
      const updated = await syncCampaignCounters(campaignId);
      return { campaign: updated, done: true, paused: false };
    }

    const updated = await syncCampaignCounters(campaignId);
    return { campaign: updated, done: stage === "done", paused: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Processing failed";
    await query(
      `
      UPDATE campaigns
      SET status = 'paused', error_message = $2, updated_at = NOW()
      WHERE id = $1
      `,
      [campaignId, message]
    );
    throw err;
  }
}

export async function resetCampaignForRerun(
  campaignId: string,
  scope: "all" | "title_only"
): Promise<Campaign> {
  await withTransaction(async (client) => {
    if (scope === "all") {
      await client.query("DELETE FROM campaign_titles WHERE campaign_id = $1", [
        campaignId,
      ]);
      await client.query(
        "UPDATE campaign_companies SET fit_status = 'pending', fit_reason = NULL WHERE campaign_id = $1",
        [campaignId]
      );
      await client.query(
        `
        UPDATE campaign_leads
        SET
          company_fit = 'pending',
          company_fit_reason = NULL,
          title_fit = 'pending',
          title_fit_reason = NULL,
          clean_first_name = NULL,
          clean_company_name = NULL,
          status = 'pending',
          drop_reason = NULL
        WHERE campaign_id = $1
          AND status NOT IN ('dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email')
        `,
        [campaignId]
      );
      await client.query(
        `
        UPDATE campaigns
        SET current_stage = 'company_fit', status = 'prompts_ready', stop_requested = FALSE, error_message = NULL, updated_at = NOW()
        WHERE id = $1
        `,
        [campaignId]
      );
    } else {
      await client.query(
        "UPDATE campaign_titles SET fit_status = 'pending', fit_reason = NULL WHERE campaign_id = $1",
        [campaignId]
      );
      await client.query(
        `
        UPDATE campaign_leads
        SET
          title_fit = 'pending',
          title_fit_reason = NULL,
          clean_first_name = NULL,
          clean_company_name = NULL,
          status = 'pending',
          drop_reason = NULL
        WHERE campaign_id = $1
          AND company_fit = 'fit'
          AND status NOT IN ('dropped_blank_email', 'dropped_malformed_email', 'dropped_duplicate_email', 'company_no_fit')
        `,
        [campaignId]
      );
      await client.query(
        `
        UPDATE campaigns
        SET current_stage = 'title_fit', status = 'prompts_ready', stop_requested = FALSE, error_message = NULL, updated_at = NOW()
        WHERE id = $1
        `,
        [campaignId]
      );
    }
  });

  return syncCampaignCounters(campaignId);
}
