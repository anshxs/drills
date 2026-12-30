"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Images,
  KeyRound,
  ListChecks,
  Loader2,
  LogOut,
  Plus,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  WEEKDAY_SHORT,
  formatInr,
  formatMonthLabel,
  formatScheduleLabel,
  formatShortDate,
  getCurrentMonthIst,
  getTodayIst,
  shiftMonth,
} from "@/lib/dates";
import type {
  DrillTask,
  DrillUpload,
  FinanceTotals,
  MonthlyOverviewRecord,
  MonthlySummaryJson,
  PrivatePlayer,
  TaskScheduleType,
  TeamSettings,
  TeamTransaction,
  TransactionCategory,
  TransactionType,
} from "@/lib/types";
import ExifSheet, { ExifMatchBadge } from "./ExifSheet";
import SetupNotice from "./SetupNotice";

interface AdminOverviewResponse {
  ok: boolean;
  authenticated: boolean;
  month?: string;
  settings?: TeamSettings;
  players?: PrivatePlayer[];
  tasks?: DrillTask[];
  tasksTableReady?: boolean;
  transactions?: TeamTransaction[];
  financeTotals?: FinanceTotals;
  transactionsTableReady?: boolean;
  uploads?: DrillUpload[];
  liveOverview?: MonthlySummaryJson;
  savedOverview?: MonthlyOverviewRecord | null;
  error?: string;
}

interface TransactionDraft {
  id?: string;
  txn_type: TransactionType;
  category: TransactionCategory;
  amount: string;
  title: string;
  txn_date: string;
  notes: string;
  player_id: string;
}

interface TaskDraft {
  id?: string;
  title: string;
  description: string;
  max_images: number;
  schedule_type: TaskScheduleType;
  days_of_week: number[];
  assigned_player_ids: string[];
  is_active: boolean;
  sort_order: number;
}

export default function AdminClient({
  configured,
  setupError,
}: {
  configured: boolean;
  setupError: string | null;
}) {
  const router = useRouter();
  const [checking, setChecking] = useState(configured);
  const [month, setMonth] = useState(getCurrentMonthIst());

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<"approve" | "tasks" | "money" | "roster" | "audit">("approve");
  const [settings, setSettings] = useState<TeamSettings | null>(null);
  const [players, setPlayers] = useState<PrivatePlayer[]>([]);
  const [tasks, setTasks] = useState<DrillTask[]>([]);
  const [tasksTableReady, setTasksTableReady] = useState(true);
  const [transactions, setTransactions] = useState<TeamTransaction[]>([]);
  const [financeTotals, setFinanceTotals] = useState<FinanceTotals>({
    total: 0,
    scrims: 0,
    distributed: 0,
    total_profit: 0,
    total_expense: 0,
    count: 0,
  });
  const [transactionsTableReady, setTransactionsTableReady] = useState(true);
  const [uploads, setUploads] = useState<DrillUpload[]>([]);
  const [liveOverview, setLiveOverview] = useState<MonthlySummaryJson | null>(null);
  const [savedOverview, setSavedOverview] = useState<MonthlyOverviewRecord | null>(null);

  // Task manager state
  const [editingTask, setEditingTask] = useState<TaskDraft | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);

  // Transaction manager state
  const [editingTxn, setEditingTxn] = useState<TransactionDraft | null>(null);
  const [savingTxn, setSavingTxn] = useState(false);
  const [deletingTxnId, setDeletingTxnId] = useState<string | null>(null);

  // Approval builder state
  const [targetDays, setTargetDays] = useState(25);
  const [approvedBy, setApprovedBy] = useState("Glenn Coach");
  const [monthNotes, setMonthNotes] = useState("");
  const [didMap, setDidMap] = useState<Record<string, boolean>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [savingApproval, setSavingApproval] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // Roster editing
  const [editingPlayer, setEditingPlayer] = useState<PrivatePlayer | null>(null);
  const [editPin, setEditPin] = useState("");
  const [savingPlayer, setSavingPlayer] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Audit & 24h+approval retention
  const [nowMs, setNowMs] = useState(0);
  const [selectedUpload, setSelectedUpload] = useState<DrillUpload | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [runningCleanup, setRunningCleanup] = useState(false);

  const loadAdmin = useCallback(async (targetMonth: string) => {
    try {
      const res = await fetch(
        `/api/admin/overview?month=${encodeURIComponent(targetMonth)}`,
        { cache: "no-store" },
      );
      if (res.status === 401) {
        router.replace("/");
        return;
      }
      const json = (await res.json()) as AdminOverviewResponse;
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to load admin overview.");
        return;
      }
      if (json.settings) setSettings(json.settings);
      setPlayers(json.players || []);
      setTasks(json.tasks || []);
      if (typeof json.tasksTableReady === "boolean") {
        setTasksTableReady(json.tasksTableReady);
      }
      setTransactions(json.transactions || []);
      if (json.financeTotals) setFinanceTotals(json.financeTotals);
      if (typeof json.transactionsTableReady === "boolean") {
        setTransactionsTableReady(json.transactionsTableReady);
      }
      setUploads(json.uploads || []);
      setNowMs(Date.now());
      setLiveOverview(json.liveOverview || null);
      setSavedOverview(json.savedOverview || null);

      const base = json.savedOverview?.summary_json ?? json.liveOverview;
      if (base) {
        setTargetDays(base.target_days || json.settings?.monthly_target_days || 25);
        setApprovedBy(base.approved_by || "Glenn Coach");
        setMonthNotes(base.notes || "");
        const dMap: Record<string, boolean> = {};
        const nMap: Record<string, string> = {};
        for (const p of base.players) {
          dMap[p.player_id] = p.did_drills;
          nMap[p.player_id] = p.note || "";
        }
        setDidMap(dMap);
        setNoteMap(nMap);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin data.");
    } finally {
      setChecking(false);
    }
  }, [router]);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    const controller = new AbortController();

    fetch(`/api/admin/overview?month=${encodeURIComponent(month)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          return { unauthorized: true as const, res, json: null };
        }
        const json = (await res.json()) as AdminOverviewResponse;
        return { unauthorized: false as const, res, json };
      })
      .then(({ unauthorized, res, json }) => {
        if (!active) return;
        if (unauthorized) {
          router.replace("/");
          return;
        }
        if (!res.ok || !json || !json.ok) {
          setError(json?.error || "Failed to load admin overview.");
          return;
        }
        if (json.settings) setSettings(json.settings);
        setPlayers(json.players || []);
        setTasks(json.tasks || []);
        if (typeof json.tasksTableReady === "boolean") {
          setTasksTableReady(json.tasksTableReady);
        }
        setTransactions(json.transactions || []);
        if (json.financeTotals) setFinanceTotals(json.financeTotals);
        if (typeof json.transactionsTableReady === "boolean") {
          setTransactionsTableReady(json.transactionsTableReady);
        }
        setUploads(json.uploads || []);
        setNowMs(Date.now());
        setLiveOverview(json.liveOverview || null);
        setSavedOverview(json.savedOverview || null);

        const base = json.savedOverview?.summary_json ?? json.liveOverview;
        if (base) {
          setTargetDays(base.target_days || json.settings?.monthly_target_days || 25);
          setApprovedBy(base.approved_by || "Glenn Coach");
          setMonthNotes(base.notes || "");
          const dMap: Record<string, boolean> = {};
          const nMap: Record<string, string> = {};
          for (const p of base.players) {
            dMap[p.player_id] = p.did_drills;
            nMap[p.player_id] = p.note || "";
          }
          setDidMap(dMap);
          setNoteMap(nMap);
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load admin data.");
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [configured, month, router]);

  const handleLogout = async () => {
    await fetch("/api/admin/login", { method: "DELETE" });
    router.replace("/");
    router.refresh();
  };

  const handleApproveUploads = async (
    payload: { ids?: string[]; drillDate?: string; monthKey?: string; approved: boolean },
  ) => {
    setApprovingId(payload.ids?.[0] || payload.monthKey || payload.drillDate || "all");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/approve-uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, approvedBy }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Approval failed.");
      const purged = Number(json.cleanup?.deletedCount ?? 0);
      setNotice(
        payload.approved
          ? `Approved ${json.updatedCount} image(s)${purged > 0 ? ` · purged ${purged} already ≥24h old` : " (auto-deletes once ≥24h old)"}.`
          : `Approval removed from ${json.updatedCount} image(s).`,
      );
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed.");
    } finally {
      setApprovingId(null);
    }
  };

  const handleRunCleanup = async () => {
    setRunningCleanup(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/cron/cleanup", { method: "POST" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Cleanup failed.");
      setNotice(
        json.deletedCount > 0
          ? `Deleted ${json.deletedCount} approved image(s) older than 24h (stats preserved in archive).`
          : "No images met BOTH rules (approved AND ≥24h old).",
      );
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cleanup failed.");
    } finally {
      setRunningCleanup(false);
    }
  };

  const handleSaveOverview = async (approveFlag: boolean) => {
    if (!liveOverview) return;
    setSavingApproval(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/overview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          month,
          target_days: targetDays,
          approved: approveFlag,
          approved_by: approvedBy.trim() || "Glenn Coach",
          notes: monthNotes.trim(),
          players: liveOverview.players.map((p) => ({
            player_id: p.player_id,
            did_drills: Boolean(didMap[p.player_id]),
            note: noteMap[p.player_id] || "",
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to save overview.");
      }
      setSavedOverview(json.savedOverview);
      const purged = Number(json.cleanup?.deletedCount ?? 0);
      setNotice(
        approveFlag
          ? `Approved & saved monthly JSON for ${formatMonthLabel(month)}!${purged > 0 ? ` Purged ${purged} approved image(s) ≥24h old.` : ""}`
          : `Saved draft JSON for ${formatMonthLabel(month)}.`,
      );
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSavingApproval(false);
    }
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlayer) return;
    setSavingPlayer(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editingPlayer,
          ...(editPin.trim() ? { newPin: editPin.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to update player.");
      }
      setEditingPlayer(null);
      setEditPin("");
      setNotice(`Updated ${json.player.ign}${editPin.trim() ? " & reset PIN" : ""}.`);
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Player update failed.");
    } finally {
      setSavingPlayer(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "settings",
          team_name: settings.team_name,
          tagline: settings.tagline,
          game_title: settings.game_title,
          daily_image_limit: Number(settings.daily_image_limit),
          monthly_target_days: Number(settings.monthly_target_days),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to update settings.");
      }
      setSettings(json.settings);
      setNotice("Team settings saved!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Settings save failed.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteUpload = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/portal/uploads/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Delete failed.");
      setSelectedUpload(null);
      setNotice("Drill image deleted.");
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeletingId(null);
    }
  };

  const openNewTask = () => {
    setEditingTask({
      title: "",
      description: "",
      max_images: 1,
      schedule_type: "daily",
      days_of_week: [],
      assigned_player_ids: [],
      is_active: true,
      sort_order: tasks.length,
    });
  };

  const openEditTask = (t: DrillTask) => {
    setEditingTask({
      id: t.id,
      title: t.title,
      description: t.description || "",
      max_images: t.max_images,
      schedule_type: t.schedule_type,
      days_of_week: Array.isArray(t.days_of_week) ? [...t.days_of_week] : [],
      assigned_player_ids: Array.isArray(t.assigned_player_ids)
        ? [...t.assigned_player_ids]
        : [],
      is_active: t.is_active,
      sort_order: t.sort_order ?? 0,
    });
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    setSavingTask(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingTask),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to save task.");
      }
      setEditingTask(null);
      setNotice(editingTask.id ? "Task updated." : "Task created.");
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save task.");
    } finally {
      setSavingTask(false);
    }
  };

  const handleToggleTaskActive = async (t: DrillTask) => {
    setError(null);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: t.id,
          title: t.title,
          description: t.description || "",
          max_images: t.max_images,
          schedule_type: t.schedule_type,
          days_of_week: t.days_of_week || [],
          assigned_player_ids: t.assigned_player_ids || [],
          is_active: !t.is_active,
          sort_order: t.sort_order ?? 0,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to update task.");
      }
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update task.");
    }
  };

  const handleDeleteTask = async (id: string) => {
    setDeletingTaskId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/tasks?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to delete task.");
      }
      setNotice("Task deleted.");
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task.");
    } finally {
      setDeletingTaskId(null);
    }
  };

  const openNewTxn = () => {
    setEditingTxn({
      txn_type: "profit",
      category: "scrims",
      amount: "",
      title: "",
      txn_date: getTodayIst(),
      notes: "",
      player_id: "",
    });
  };

  const openEditTxn = (t: TeamTransaction) => {
    setEditingTxn({
      id: t.id,
      txn_type: t.txn_type,
      category: t.category,
      amount: String(t.amount),
      title: t.title,
      txn_date: t.txn_date,
      notes: t.notes || "",
      player_id: t.player_id || "",
    });
  };

  const handleSaveTxn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTxn) return;
    const numericAmount = Number(editingTxn.amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Enter a valid amount greater than 0.");
      return;
    }
    setSavingTxn(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingTxn.id,
          txn_type: editingTxn.txn_type,
          category: editingTxn.category,
          amount: numericAmount,
          title: editingTxn.title,
          txn_date: editingTxn.txn_date,
          notes: editingTxn.notes || null,
          player_id: editingTxn.player_id || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to save transaction.");
      }
      setEditingTxn(null);
      setNotice(editingTxn.id ? "Transaction updated." : "Transaction added.");
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save transaction.");
    } finally {
      setSavingTxn(false);
    }
  };

  const handleDeleteTxn = async (id: string) => {
    setDeletingTxnId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/transactions?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to delete transaction.");
      }
      setNotice("Transaction deleted.");
      await loadAdmin(month);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete transaction.");
    } finally {
      setDeletingTxnId(null);
    }
  };

  const hashCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const u of uploads) {
      if (u.sha256_hash) m.set(u.sha256_hash, (m.get(u.sha256_hash) || 0) + 1);
    }
    return m;
  }, [uploads]);

  const jsonPreview = useMemo(
    () => JSON.stringify(savedOverview?.summary_json ?? liveOverview ?? {}, null, 2),
    [savedOverview, liveOverview],
  );

  if (!configured || setupError) {
    return <SetupNotice setupError={setupError} />;
  }

  if (checking) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-2.5">
        <Loader2 className="w-6 h-6 animate-spin text-zinc-400" />
        <p className="text-xs text-zinc-500">Loading console...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-950"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to overview
      </Link>

      <div className="bg-white border border-zinc-200/80 rounded-[28px] p-5 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
        <div>
          <h1 className="text-lg font-black tracking-tight text-zinc-950 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" />
            Coach Admin Console
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Monthly approvals, JSON snapshots, private contact profiles &amp; EXIF audit
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign out
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 sm:grid-cols-5 p-1 rounded-2xl sm:rounded-full bg-zinc-200/70 gap-1">
        {(
          [
            ["approve", "Approve", CheckCircle2],
            ["tasks", `Tasks (${tasks.length})`, ListChecks],
            ["money", "Money", Wallet],
            ["roster", "Roster", Users],
            ["audit", `Audit (${uploads.length})`, Images],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`py-2 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              tab === k ? "bg-white text-zinc-950 shadow-xs" : "text-zinc-600"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-2xl text-xs font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Tab 1: Monthly Overview Approval & JSON */}
      {tab === "approve" && liveOverview && (
        <div className="space-y-4">
          <div className="bg-white border border-zinc-200/80 rounded-[28px] p-5 space-y-4 shadow-[0_1px_2px_rgba(9,9,11,0.025)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-zinc-100">
                <button
                  type="button"
                  onClick={() => setMonth((m) => shiftMonth(m, -1))}
                  className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-zinc-700 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-3 text-xs font-bold text-zinc-900 min-w-[130px] text-center">
                  {formatMonthLabel(month)}
                </span>
                <button
                  type="button"
                  onClick={() => setMonth((m) => shiftMonth(m, 1))}
                  className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-zinc-700 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  savedOverview?.approved
                    ? "bg-emerald-50 border border-emerald-200 text-emerald-700"
                    : "bg-amber-50 border border-amber-200 text-amber-800"
                }`}
              >
                {savedOverview?.approved ? "Approved & Published" : "Draft / Pending"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Target Days This Month
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={targetDays}
                  onChange={(e) => setTargetDays(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                  className="w-full px-4 py-2 rounded-2xl bg-zinc-100 text-sm text-zinc-950 font-semibold"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Approved By
                </label>
                <input
                  type="text"
                  value={approvedBy}
                  onChange={(e) => setApprovedBy(e.target.value)}
                  className="w-full px-4 py-2 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Monthly Summary Note
              </label>
              <textarea
                rows={2}
                value={monthNotes}
                onChange={(e) => setMonthNotes(e.target.value)}
                placeholder="Overall squad drill review for this month..."
                className="w-full px-4 py-2 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
            </div>

            <div className="divide-y divide-zinc-100 border border-zinc-200/80 rounded-2xl overflow-hidden">
              {liveOverview.players.map((p) => {
                const did = Boolean(didMap[p.player_id]);
                return (
                  <div key={p.player_id} className="p-4 space-y-2.5 bg-white">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-950 truncate">
                          {p.ign}{" "}
                          <span className="text-xs font-normal text-zinc-500">
                            ({p.role})
                          </span>
                        </p>
                        <p className="text-[11px] text-zinc-500 tabular-nums mt-0.5">
                          {p.days_uploaded}d · {p.total_images} imgs · {p.exif_matched_images} EXIF ok ·{" "}
                          {p.exif_mismatch_images} mismatch · {p.duplicate_images} dup
                        </p>
                      </div>

                      <div className="flex items-center gap-1 p-1 rounded-full bg-zinc-100 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setDidMap((prev) => ({ ...prev, [p.player_id]: true }))
                          }
                          className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition ${
                            did
                              ? "bg-emerald-600 text-white"
                              : "text-zinc-500 hover:text-zinc-900"
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Did
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDidMap((prev) => ({ ...prev, [p.player_id]: false }))
                          }
                          className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer transition ${
                            !did
                              ? "bg-red-600 text-white"
                              : "text-zinc-500 hover:text-zinc-900"
                          }`}
                        >
                          <XCircle className="w-3 h-3" />
                          No
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={noteMap[p.player_id] || ""}
                      onChange={(e) =>
                        setNoteMap((prev) => ({
                          ...prev,
                          [p.player_id]: e.target.value,
                        }))
                      }
                      placeholder={`Optional note for ${p.ign}...`}
                      className="w-full px-3 py-1.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-900"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={savingApproval}
                onClick={() => void handleSaveOverview(true)}
                className="flex-1 min-w-[200px] py-3 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
              >
                {savingApproval ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                Approve &amp; Save Monthly JSON
              </button>
              <button
                type="button"
                disabled={savingApproval}
                onClick={() => void handleSaveOverview(false)}
                className="px-4 py-3 rounded-full bg-zinc-100 hover:bg-zinc-200 disabled:opacity-50 text-zinc-800 text-xs font-bold cursor-pointer transition"
              >
                Save Draft
              </button>
            </div>
          </div>

          {/* Saved JSON preview */}
          <div className="bg-white border border-zinc-200/80 rounded-[28px] overflow-hidden">
            <div className="px-5 py-3.5 flex items-center justify-between gap-2 border-b border-zinc-100">
              <span className="text-xs font-bold text-zinc-950">
                Saved JSON Snapshot ({month})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(jsonPreview);
                    setCopiedJson(true);
                    setTimeout(() => setCopiedJson(false), 1600);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-zinc-100 text-[11px] font-semibold cursor-pointer"
                >
                  {copiedJson ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copiedJson ? "Copied" : "Copy"}
                </button>
                <a
                  href={`/api/overviews?month=${encodeURIComponent(month)}&download=1`}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-zinc-950 text-white text-[11px] font-semibold"
                >
                  <Download className="w-3 h-3" />
                  Download
                </a>
              </div>
            </div>
            <pre className="p-4 bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto max-h-72">
              {jsonPreview}
            </pre>
          </div>
        </div>
      )}

      {/* Tab 2: Scheduled Tasks */}
      {tab === "tasks" && (
        <div className="space-y-3.5">
          <div className="bg-white border border-zinc-200/80 rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-sm font-bold text-zinc-950">Drill Tasks</h2>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Assign daily or weekday-specific tasks with a max image limit per task.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewTask}
              disabled={!tasksTableReady}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Task
            </button>
          </div>

          {!tasksTableReady ? (
            <div className="bg-white border border-zinc-200/80 rounded-[24px] p-6 text-center text-xs text-zinc-600">
              Run updated <code className="font-mono">drills/supabase/schema.sql</code> in Supabase SQL Editor to create the <code className="font-mono">drill_tasks</code> table.
            </div>
          ) : tasks.length === 0 ? (
            <div className="bg-white border border-zinc-200/80 rounded-[24px] p-8 text-center text-xs text-zinc-500">
              No tasks created yet. Click <strong>New Task</strong> to assign drills to your players.
            </div>
          ) : (
            <div className="space-y-2.5">
              {tasks.map((t) => {
                const assignedIds = Array.isArray(t.assigned_player_ids)
                  ? t.assigned_player_ids
                  : [];
                const assignedLabel =
                  assignedIds.length === 0
                    ? "All players"
                    : assignedIds
                        .map((id) => players.find((p) => p.id === id)?.ign || "Player")
                        .join(", ");

                return (
                  <div
                    key={t.id}
                    className={`bg-white border border-zinc-200/80 rounded-[22px] p-4 space-y-2.5 ${
                      t.is_active ? "" : "opacity-60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-zinc-950 truncate">
                          {t.title}
                        </p>
                        {t.description && (
                          <p className="text-xs text-zinc-500 mt-0.5">{t.description}</p>
                        )}
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 text-[11px] font-bold text-zinc-800 shrink-0 tabular-nums">
                        max {t.max_images}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-600">
                      <span className="px-2 py-0.5 rounded-full bg-zinc-50 border border-zinc-200 font-medium">
                        {formatScheduleLabel(t.schedule_type, t.days_of_week)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-50 border border-zinc-200 truncate max-w-full">
                        {assignedLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-1 border-t border-zinc-100">
                      <button
                        type="button"
                        onClick={() => openEditTask(t)}
                        className="px-3 py-1 rounded-full bg-zinc-950 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleTaskActive(t)}
                        className="px-3 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-[11px] font-semibold cursor-pointer"
                      >
                        {t.is_active ? "Pause" : "Activate"}
                      </button>
                      <button
                        type="button"
                        disabled={deletingTaskId === t.id}
                        onClick={() => void handleDeleteTask(t.id)}
                        className="ml-auto p-1.5 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer"
                        aria-label="Delete task"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Team Transactions / Money */}
      {tab === "money" && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-3">
              <p className="text-[10px] font-medium text-zinc-400">Total</p>
              <p
                className={`text-sm font-bold tabular-nums mt-0.5 truncate ${
                  financeTotals.total > 0
                    ? "text-emerald-700"
                    : financeTotals.total < 0
                      ? "text-red-600"
                      : "text-zinc-950"
                }`}
              >
                {formatInr(financeTotals.total)}
              </p>
            </div>
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-3">
              <p className="text-[10px] font-medium text-zinc-400">Scrims</p>
              <p
                className={`text-sm font-bold tabular-nums mt-0.5 truncate ${
                  financeTotals.scrims > 0
                    ? "text-emerald-700"
                    : financeTotals.scrims < 0
                      ? "text-red-600"
                      : "text-zinc-950"
                }`}
              >
                {formatInr(financeTotals.scrims)}
              </p>
            </div>
            <div className="bg-white border border-zinc-200/80 rounded-2xl p-3">
              <p className="text-[10px] font-medium text-zinc-400">Distributed</p>
              <p className="text-sm font-bold tabular-nums mt-0.5 truncate text-zinc-950">
                {formatInr(financeTotals.distributed)}
              </p>
            </div>
          </div>

          <div className="bg-white border border-zinc-200/80 rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-sm font-bold text-zinc-950">Transactions</h2>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Log profit or expense under Scrims or Distributed to Players.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewTxn}
              disabled={!transactionsTableReady}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Transaction
            </button>
          </div>

          {!transactionsTableReady ? (
            <div className="bg-white border border-zinc-200/80 rounded-[24px] p-6 text-center text-xs text-zinc-600">
              Run updated <code className="font-mono">drills/supabase/schema.sql</code> in Supabase SQL Editor to create the <code className="font-mono">team_transactions</code> table.
            </div>
          ) : transactions.length === 0 ? (
            <div className="bg-white border border-zinc-200/80 rounded-[24px] p-8 text-center text-xs text-zinc-500">
              No transactions yet. Click <strong>Add Transaction</strong> to log scrims or player payouts.
            </div>
          ) : (
            <div className="bg-white border border-zinc-200/80 rounded-[22px] divide-y divide-zinc-100 overflow-hidden">
              {transactions.map((t) => {
                const isProfit = t.txn_type === "profit";
                return (
                  <div
                    key={t.id}
                    className="p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-950 truncate">
                        {t.title}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {formatShortDate(t.txn_date)} ·{" "}
                        {t.category === "scrims"
                          ? "Scrims"
                          : "Distributed to Players"}
                        {t.player?.ign ? ` · ${t.player.ign}` : ""}
                      </p>
                      {t.notes && (
                        <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                          {t.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          isProfit ? "text-emerald-700" : "text-red-600"
                        }`}
                      >
                        {formatInr(isProfit ? t.amount : -t.amount, true)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditTxn(t)}
                        className="px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[10px] font-semibold text-zinc-700 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={deletingTxnId === t.id}
                        onClick={() => void handleDeleteTxn(t.id)}
                        className="p-1.5 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer"
                        aria-label="Delete transaction"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Roster & PINs (Private Data Visible to Coach) */}
      {tab === "roster" && (
        <div className="space-y-4">
          <div className="space-y-3">
            {players.map((p) => (
              <div
                key={p.id}
                className="bg-white border border-zinc-200/80 rounded-[24px] p-4 space-y-2 shadow-[0_1px_2px_rgba(9,9,11,0.025)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-zinc-950 truncate">
                      #{p.slot_number} {p.ign}{" "}
                      <span className="text-xs font-normal text-zinc-500">
                        · {p.role}
                      </span>
                    </p>
                    <p className="text-xs text-zinc-600 mt-0.5">
                      {p.name}
                      {p.uid ? ` · UID ${p.uid}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlayer({ ...p });
                      setEditPin("");
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-zinc-950 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <KeyRound className="w-3 h-3" />
                    Edit / PIN
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-2 border-t border-zinc-100 text-[11px] text-zinc-600">
                  <p className="truncate">Phone: {p.phone || "—"}</p>
                  <p className="truncate">Email: {p.email || "—"}</p>
                  <p className="truncate">Address: {p.address || "—"}</p>
                </div>
              </div>
            ))}
          </div>

          {settings && (
            <form
              onSubmit={handleSaveSettings}
              className="bg-white border border-zinc-200/80 rounded-[28px] p-5 space-y-3.5"
            >
              <h2 className="text-sm font-bold text-zinc-950 flex items-center gap-2">
                <Settings className="w-4 h-4" />
                Team Settings
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={settings.team_name}
                  onChange={(e) => setSettings({ ...settings, team_name: e.target.value })}
                  placeholder="Team Name"
                  className="px-4 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
                />
                <input
                  value={settings.game_title}
                  onChange={(e) => setSettings({ ...settings, game_title: e.target.value })}
                  placeholder="Game"
                  className="px-4 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
                />
              </div>
              <input
                value={settings.tagline}
                onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                placeholder="Tagline"
                className="w-full px-4 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-zinc-500">
                    Daily Limit (1–5)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={settings.daily_image_limit}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        daily_image_limit: Math.max(1, Math.min(5, Number(e.target.value) || 5)),
                      })
                    }
                    className="w-full px-4 py-2 rounded-2xl bg-zinc-100 text-sm font-semibold text-zinc-950"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-zinc-500">
                    Monthly Target Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={settings.monthly_target_days}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        monthly_target_days: Math.max(1, Math.min(31, Number(e.target.value) || 25)),
                      })
                    }
                    className="w-full px-4 py-2 rounded-2xl bg-zinc-100 text-sm font-semibold text-zinc-950"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full py-3 rounded-full bg-zinc-950 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Team Settings
              </button>
            </form>
          )}
        </div>
      )}

      {/* Tab 3: Uploads Audit & 24h+Approval Retention */}
      {tab === "audit" && (
        <div className="space-y-3.5">
          <div className="bg-white border border-zinc-200/80 rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs text-zinc-600">
              <p className="font-bold text-zinc-950">
                Auto-Delete Rule: Approved AND ≥ 24 Hours Old
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Stats are archived to <code className="font-mono">drill_daily_archive</code> before files are purged.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {uploads.some((u) => !u.is_approved) && (
                <button
                  type="button"
                  disabled={approvingId !== null}
                  onClick={() =>
                    void handleApproveUploads({ monthKey: month, approved: true })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approve All ({uploads.filter((u) => !u.is_approved).length})
                </button>
              )}
              <button
                type="button"
                disabled={runningCleanup}
                onClick={() => void handleRunCleanup()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {runningCleanup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Run 24h Cleanup
              </button>
            </div>
          </div>

          {uploads.length === 0 ? (
            <div className="bg-white border border-zinc-200/80 rounded-[28px] p-10 text-center text-xs text-zinc-500">
              No active drill images for {formatMonthLabel(month)} (purged images keep their stats in the overview).
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {uploads.map((u) => {
                const isDup = (hashCounts.get(u.sha256_hash) || 0) > 1;
                const refNow = nowMs || Date.parse(u.created_at);
                const ageHrs = Math.max(0, (refNow - Date.parse(u.created_at)) / (60 * 60 * 1000));
                const readyToDelete = u.is_approved && ageHrs >= 24;
                const waitHrs = Math.max(0, Math.ceil(24 - ageHrs));

                return (
                  <div
                    key={u.id}
                    className="bg-white border border-zinc-200/80 rounded-[22px] overflow-hidden shadow-[0_1px_2px_rgba(9,9,11,0.025)] flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedUpload(u)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="aspect-square bg-zinc-100 relative overflow-hidden">
                        <img
                          src={u.public_url}
                          alt={u.player?.ign || "Drill"}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-2 left-2 flex flex-col gap-1 items-start">
                          <ExifMatchBadge status={u.date_match_status} compact />
                          {readyToDelete ? (
                            <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-bold">
                              Ready to purge
                            </span>
                          ) : u.is_approved ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-bold">
                              <Clock className="w-2.5 h-2.5" />
                              Approved · {waitHrs}h left
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-zinc-950/75 text-white text-[9px] font-semibold">
                              Pending ({Math.floor(ageHrs)}h old)
                            </span>
                          )}
                          {isDup && (
                            <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-bold">
                              Dup
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    <div className="p-2.5 space-y-2 mt-auto">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-zinc-950 truncate">
                            {u.player?.ign || "Player"}
                          </p>
                          <p className="text-[10px] text-zinc-500 truncate">
                            {formatShortDate(u.drill_date)}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={deletingId === u.id}
                          onClick={() => void handleDeleteUpload(u.id)}
                          className="p-1.5 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer"
                          aria-label="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={approvingId === u.id}
                        onClick={() =>
                          void handleApproveUploads({
                            ids: [u.id],
                            approved: !u.is_approved,
                          })
                        }
                        className={`w-full py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition ${
                          u.is_approved
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                            : "bg-zinc-950 text-white hover:bg-zinc-800"
                        }`}
                      >
                        {u.is_approved ? "Approved ✓" : "Approve Image"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Transaction Modal */}
      {editingTxn && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
            onClick={() => setEditingTxn(null)}
          />
          <form
            onSubmit={handleSaveTxn}
            className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-t-[28px] md:rounded-[28px] p-6 space-y-4 shadow-2xl pb-safe"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-zinc-950">
                {editingTxn.id ? "Edit Transaction" : "Add Transaction"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTxn(null)}
                className="p-2 rounded-full bg-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Type: Profit / Expense */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Type
              </label>
              <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100 gap-1">
                <button
                  type="button"
                  onClick={() => setEditingTxn({ ...editingTxn, txn_type: "profit" })}
                  className={`py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                    editingTxn.txn_type === "profit"
                      ? "bg-emerald-600 text-white"
                      : "text-zinc-600"
                  }`}
                >
                  Profit (+)
                </button>
                <button
                  type="button"
                  onClick={() => setEditingTxn({ ...editingTxn, txn_type: "expense" })}
                  className={`py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                    editingTxn.txn_type === "expense"
                      ? "bg-red-600 text-white"
                      : "text-zinc-600"
                  }`}
                >
                  Expense (−)
                </button>
              </div>
            </div>

            {/* Category */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Category
              </label>
              <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100 gap-1">
                <button
                  type="button"
                  onClick={() => setEditingTxn({ ...editingTxn, category: "scrims" })}
                  className={`py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                    editingTxn.category === "scrims"
                      ? "bg-white text-zinc-950 shadow-xs"
                      : "text-zinc-500"
                  }`}
                >
                  Scrims
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditingTxn({ ...editingTxn, category: "distributed" })
                  }
                  className={`py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                    editingTxn.category === "distributed"
                      ? "bg-white text-zinc-950 shadow-xs"
                      : "text-zinc-500"
                  }`}
                >
                  Distributed to Players
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-zinc-500">
                  Amount (₹)
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  value={editingTxn.amount}
                  onChange={(e) =>
                    setEditingTxn({ ...editingTxn, amount: e.target.value })
                  }
                  placeholder="500"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm font-semibold text-zinc-950 tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-zinc-500">
                  Date
                </label>
                <input
                  type="date"
                  value={editingTxn.txn_date}
                  onChange={(e) =>
                    setEditingTxn({ ...editingTxn, txn_date: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Title
              </label>
              <input
                required
                value={editingTxn.title}
                onChange={(e) =>
                  setEditingTxn({ ...editingTxn, title: e.target.value })
                }
                placeholder={
                  editingTxn.category === "scrims"
                    ? "e.g. Evening T3 Scrims Win"
                    : "e.g. Weekly Prize Split"
                }
                maxLength={80}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Player (Optional)
              </label>
              <select
                value={editingTxn.player_id}
                onChange={(e) =>
                  setEditingTxn({ ...editingTxn, player_id: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              >
                <option value="">— Team / All —</option>
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ign} ({p.name})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={editingTxn.notes}
                onChange={(e) =>
                  setEditingTxn({ ...editingTxn, notes: e.target.value })
                }
                placeholder="UPI ref, organizer name, split note..."
                maxLength={240}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
            </div>

            <button
              type="submit"
              disabled={savingTxn}
              className="w-full py-3 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {savingTxn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {editingTxn.id ? "Save Changes" : "Add Transaction"}
            </button>
          </form>
        </div>
      )}

      {/* Create / Edit Task Modal */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
            onClick={() => setEditingTask(null)}
          />
          <form
            onSubmit={handleSaveTask}
            className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-t-[28px] md:rounded-[28px] p-6 space-y-4 shadow-2xl pb-safe"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-zinc-950">
                {editingTask.id ? "Edit Task" : "New Drill Task"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="p-2 rounded-full bg-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Task Title
              </label>
              <input
                required
                value={editingTask.title}
                onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                placeholder="e.g. Training Ground Headshots"
                maxLength={80}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={editingTask.description}
                onChange={(e) =>
                  setEditingTask({ ...editingTask, description: e.target.value })
                }
                placeholder="Short instructions for the player..."
                maxLength={240}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-zinc-500">
                  Max Images (1–10)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={editingTask.max_images}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      max_images: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm font-semibold text-zinc-950"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-zinc-500">
                  Sort Order
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={editingTask.sort_order}
                  onChange={(e) =>
                    setEditingTask({
                      ...editingTask,
                      sort_order: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm font-semibold text-zinc-950"
                />
              </div>
            </div>

            {/* Schedule selector */}
            <div className="space-y-2">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Schedule
              </label>
              <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100 gap-1">
                {(["daily", "days"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      setEditingTask({ ...editingTask, schedule_type: mode })
                    }
                    className={`py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                      editingTask.schedule_type === mode
                        ? "bg-white text-zinc-950 shadow-xs"
                        : "text-zinc-500"
                    }`}
                  >
                    {mode === "daily" ? "Daily" : "Select Days"}
                  </button>
                ))}
              </div>

              {editingTask.schedule_type === "days" && (
                <div className="grid grid-cols-7 gap-1 pt-1">
                  {WEEKDAY_SHORT.map((label, dayIdx) => {
                    const active = editingTask.days_of_week.includes(dayIdx);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          const nextDays = active
                            ? editingTask.days_of_week.filter((d) => d !== dayIdx)
                            : [...editingTask.days_of_week, dayIdx].sort((a, b) => a - b);
                          setEditingTask({ ...editingTask, days_of_week: nextDays });
                        }}
                        className={`py-2 rounded-xl text-[11px] font-bold cursor-pointer transition ${
                          active
                            ? "bg-zinc-950 text-white"
                            : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                        }`}
                      >
                        {label.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Player assignment selector */}
            <div className="space-y-2">
              <label className="text-[10px] font-bold uppercase text-zinc-500">
                Assign To
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setEditingTask({ ...editingTask, assigned_player_ids: [] })
                  }
                  className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer transition ${
                    editingTask.assigned_player_ids.length === 0
                      ? "bg-zinc-950 text-white"
                      : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  All Players
                </button>
                {players.map((p) => {
                  const selected = editingTask.assigned_player_ids.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        const nextIds = selected
                          ? editingTask.assigned_player_ids.filter((id) => id !== p.id)
                          : [...editingTask.assigned_player_ids, p.id];
                        setEditingTask({
                          ...editingTask,
                          assigned_player_ids: nextIds,
                        });
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition ${
                        selected
                          ? "bg-zinc-950 text-white"
                          : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
                      }`}
                    >
                      {p.ign}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={
                savingTask ||
                (editingTask.schedule_type === "days" &&
                  editingTask.days_of_week.length === 0)
              }
              className="w-full py-3 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {savingTask ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {editingTask.id ? "Save Changes" : "Create Task"}
            </button>
          </form>
        </div>
      )}

      {/* Edit Player Modal */}
      {editingPlayer && (
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-xs"
            onClick={() => setEditingPlayer(null)}
          />
          <form
            onSubmit={handleSavePlayer}
            className="relative z-10 w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-white rounded-t-[28px] md:rounded-[28px] p-6 space-y-3.5 shadow-2xl pb-safe"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-zinc-950">
                Edit Slot #{editingPlayer.slot_number}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPlayer(null)}
                className="p-2 rounded-full bg-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                value={editingPlayer.ign}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, ign: e.target.value })}
                placeholder="IGN"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
              <input
                required
                value={editingPlayer.name}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, name: e.target.value })}
                placeholder="Full Name"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
              <input
                required
                value={editingPlayer.role}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, role: e.target.value })}
                placeholder="Role"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
              <input
                value={editingPlayer.uid || ""}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, uid: e.target.value })}
                placeholder="Game UID"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm font-mono text-zinc-950"
              />
              <input
                value={editingPlayer.phone || ""}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, phone: e.target.value })}
                placeholder="Phone"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
              <input
                value={editingPlayer.email || ""}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, email: e.target.value })}
                placeholder="Email"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
              />
            </div>
            <input
              type="url"
              value={editingPlayer.avatar_url || ""}
              onChange={(e) => setEditingPlayer({ ...editingPlayer, avatar_url: e.target.value })}
              placeholder="Avatar URL (https://...)"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
            />
            <textarea
              rows={2}
              value={editingPlayer.address || ""}
              onChange={(e) => setEditingPlayer({ ...editingPlayer, address: e.target.value })}
              placeholder="Address"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
            />
            <textarea
              rows={2}
              value={editingPlayer.bio || ""}
              onChange={(e) => setEditingPlayer({ ...editingPlayer, bio: e.target.value })}
              placeholder="Public bio"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm text-zinc-950"
            />
            <div className="pt-2 border-t border-zinc-100 space-y-1">
              <label className="text-[11px] font-bold uppercase text-zinc-500">
                Reset Player PIN (optional, 4–12 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={editPin}
                onChange={(e) => setEditPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
                placeholder="Leave blank to keep existing PIN"
                className="w-full px-3.5 py-2.5 rounded-2xl bg-zinc-100 text-sm font-mono text-zinc-950"
              />
            </div>
            <button
              type="submit"
              disabled={savingPlayer}
              className="w-full py-3 rounded-full bg-zinc-950 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {savingPlayer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Player
            </button>
          </form>
        </div>
      )}

      {selectedUpload && (
        <ExifSheet
          upload={selectedUpload}
          isDuplicate={(hashCounts.get(selectedUpload.sha256_hash) || 0) > 1}
          canDelete
          deleting={deletingId === selectedUpload.id}
          onDelete={(id) => void handleDeleteUpload(id)}
          onClose={() => setSelectedUpload(null)}
        />
      )}
    </div>
  );
}
