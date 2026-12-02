export type CampaignStatus =
  | "uploading"
  | "prompts_ready"
  | "processing"
  | "paused"
  | "completed"
  | "failed";

export type CampaignStage =
  | "import"
  | "clean"
  | "company_fit"
  | "title_fit"
  | "post_checks"
  | "finalize"
  | "done";

export type LeadStatus =
  | "pending"
  | "dropped_blank_email"
  | "dropped_malformed_email"
  | "dropped_duplicate_email"
  | "company_no_fit"
  | "title_no_fit"
  | "dropped_personal_email"
  | "dropped_domain_mismatch"
  | "qualified";

export interface Campaign {
  id: string;
  name: string;
  status: CampaignStatus;
  current_stage: CampaignStage;
  stop_requested: boolean;
  csv_filename: string | null;
  icp_filename: string | null;
  icp_text: string | null;
  company_fit_prompt: string | null;
  title_fit_prompt: string | null;
  used_company_fit_prompt: string | null;
  used_title_fit_prompt: string | null;
  total_imported: number;
  parse_errors_count: number;
  dropped_blank_email: number;
  dropped_malformed_email: number;
  dropped_duplicate_email: number;
  after_cleaning: number;
  companies_total: number;
  companies_scored: number;
  company_fit_count: number;
  company_no_fit_count: number;
  titles_total: number;
  titles_scored: number;
  title_fit_count: number;
  title_no_fit_count: number;
  dropped_personal_email: number;
  dropped_domain_mismatch: number;
  final_qualified_count: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadRow {
  id: number;
  campaign_id: string;
  row_number: number;
  raw_first_name: string | null;
  raw_last_name: string | null;
  raw_full_name: string | null;
  clean_first_name: string | null;
  clean_company_name: string | null;
  title: string | null;
  seniority: string | null;
  department: string | null;
  raw_email: string | null;
  normalized_email: string | null;
  company_key: string | null;
  title_key: string | null;
  raw_company_name: string | null;
  company_website: string | null;
  company_industry: string | null;
  company_employee_count: string | null;
  company_location: string | null;
  linkedin: string | null;
  company_fit: string | null;
  company_fit_reason: string | null;
  title_fit: string | null;
  title_fit_reason: string | null;
  status: LeadStatus;
  drop_reason: string | null;
}

export interface ParseErrorRow {
  id: number;
  campaign_id: string;
  row_number: number;
  raw_snippet: string | null;
  error_message: string;
}

export interface IncomingLeadInput {
  rowNumber: number;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  title?: string;
  organization?: string;
  email?: string;
  seniority?: string;
  department?: string;
  linkedin?: string;
  location?: string;
  country?: string;
  state?: string;
  city?: string;
  companyName?: string;
  companyEmployeeCount?: string;
  companySize?: string;
  companyIndustry?: string;
  companyIndustryTags?: string;
  companyProducts?: string;
  companyDescription?: string;
  companySeoDescription?: string;
  companyWebsite?: string;
  companyLocation?: string;
  companyCountry?: string;
  companyRevenue?: string;
  companyAiArkId?: string;
  extraData?: Record<string, string>;
}
