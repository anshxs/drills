export type DateMatchStatus = "matched" | "mismatch" | "missing";

export interface TeamSettings {
  id: number;
  team_name: string;
  tagline: string;
  game_title: string;
  daily_image_limit: number;
  monthly_target_days: number;
  updated_at?: string | null;
}

export interface PublicPlayer {
  id: string;
  slot_number: number;
  slug: string;
  name: string;
  ign: string;
  role: string;
  uid: string | null;
  avatar_url: string | null;
  bio: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface PrivatePlayer extends PublicPlayer {
  phone: string | null;
  email: string | null;
  address: string | null;
}

export type TaskScheduleType = "daily" | "days";

export interface DrillTask {
  id: string;
  title: string;
  description: string | null;
  max_images: number;
  schedule_type: TaskScheduleType;
  days_of_week: number[]; // 0 = Sun .. 6 = Sat
  assigned_player_ids: string[]; // empty = all active players
  is_active: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface DrillUpload {
  id: string;
  player_id: string;
  task_id?: string | null;
  drill_date: string;
  month_key: string;
  storage_path: string;
  public_url: string;
  mime_type: string;
  original_filename: string | null;
  original_size_bytes: number;
  optimized_size_bytes: number;
  original_width: number | null;
  original_height: number | null;
  optimized_width: number | null;
  optimized_height: number | null;
  exif_created_at: string | null;
  exif_modified_at: string | null;
  exif_device: string | null;
  exif_software: string | null;
  exif_camera_settings: string | null;
  exif_gps_present: boolean;
  exif_details: Record<string, string | number | boolean | null>;
  sha256_hash: string;
  date_match_status: DateMatchStatus;
  caption: string | null;
  is_approved: boolean;
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  player?: Pick<PublicPlayer, "id" | "slot_number" | "slug" | "name" | "ign" | "role" | "uid"> | null;
}

export interface DrillDailyArchive {
  player_id: string;
  drill_date: string;
  month_key: string;
  images_count: number;
  exif_matched_count: number;
  exif_mismatch_count: number;
  exif_missing_count: number;
  duplicate_count: number;
  original_bytes: number;
  optimized_bytes: number;
}

export interface CalendarSlotStatus {
  slot_number: number;
  player_id: string;
  ign: string;
  name: string;
  images_count: number;
  did_drill: boolean;
}

export interface CalendarDayEntry {
  date: string; // YYYY-MM-DD
  done_count: number;
  missed_count: number;
  total_images: number;
  slots: CalendarSlotStatus[];
}

export interface MonthlyPlayerSummary {
  player_id: string;
  slot_number: number;
  slug: string;
  name: string;
  ign: string;
  role: string;
  uid: string | null;
  did_drills: boolean;
  status: "approved" | "missed" | "pending";
  days_uploaded: number;
  total_images: number;
  exif_matched_images: number;
  exif_mismatch_images: number;
  exif_missing_images: number;
  duplicate_images: number;
  completion_pct: number;
  note: string;
}

export interface MonthlySummaryJson {
  month: string;
  month_label: string;
  team: {
    name: string;
    game: string;
    daily_image_limit: number;
  };
  target_days: number;
  approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  notes: string;
  totals: {
    players_count: number;
    players_did_drills: number;
    total_images: number;
    active_days_team: number;
    exif_matched_images: number;
    exif_mismatch_images: number;
    exif_missing_images: number;
    duplicate_images: number;
    avg_completion_pct: number;
    avg_saved_bytes_pct: number;
  };
  players: MonthlyPlayerSummary[];
}

export interface MonthlyOverviewRecord {
  id?: string;
  month_key: string;
  target_days: number;
  approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  notes: string | null;
  summary_json: MonthlySummaryJson;
  updated_at?: string | null;
}

export interface ExtractedExifPayload {
  exif_created_at: string | null;
  exif_modified_at: string | null;
  exif_device: string | null;
  exif_software: string | null;
  exif_camera_settings: string | null;
  exif_gps_present: boolean;
  exif_details: Record<string, string | number | boolean | null>;
  original_width: number | null;
  original_height: number | null;
  original_size_bytes: number;
  original_filename: string;
  sha256_hash: string;
  date_match_status: DateMatchStatus;
}

export type TransactionType = "profit" | "expense";
export type TransactionCategory = "scrims" | "distributed";

export interface TeamTransaction {
  id: string;
  txn_type: TransactionType;
  category: TransactionCategory;
  amount: number;
  title: string;
  txn_date: string;
  notes: string | null;
  player_id: string | null;
  created_at: string;
  player?: Pick<PublicPlayer, "id" | "ign" | "name"> | null;
}

export interface FinanceTotals {
  total: number; // all profit - all expense
  scrims: number; // scrims profit - scrims expense
  distributed: number; // distributed expense - distributed profit (net paid out)
  total_profit: number;
  total_expense: number;
  count: number;
}

export interface ScrimsReportItem {
  id: string;
  txn_type: TransactionType;
  amount: number;
  title: string;
  txn_date: string;
}

export interface ScrimsReportDay {
  date: string;
  total: number;
  profit: number;
  expense: number;
  items: ScrimsReportItem[];
}

export const DEFAULT_TEAM_SETTINGS: TeamSettings = {
  id: 1,
  team_name: "Glenn Esports",
  tagline: "Official Daily Drill Tracker & Verification Hub",
  game_title: "Free Fire",
  daily_image_limit: 5,
  monthly_target_days: 25,
};
