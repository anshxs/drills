"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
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
  PrivatePlayer,
  TaskScheduleType,
  TeamSettings,
  TeamTransaction,
  TransactionCategory,
  TransactionType,
} from "@/lib/types";
import ExifSheet, { ExifMatchBadge } from "./ExifSheet";
import ScrimsReportDrawer from "./ScrimsReportDrawer";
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

  const [tab, setTab] = useState<"audit" | "tasks" | "money" | "roster">("audit");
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

  // Task manager state
  const [editingTask, setEditingTask] = useState<TaskDraft | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);

  // Transaction manager state
  const [editingTxn, setEditingTxn] = useState<TransactionDraft | null>(null);
  const [savingTxn, setSavingTxn] = useState(false);
  const [deletingTxnId, setDeletingTxnId] = useState<string | null>(null);
  const [showScrimsReport, setShowScrimsReport] = useState(false);

  const scrimsReportDays = useMemo(() => {
    const byDate = new Map<
      string,
      {
        date: string;
        total: number;
        profit: number;
        expense: number;
        items: Array<{ id: string; txn_type: TransactionType; amount: number; title: string; txn_date: string }>;
      }
    >();
    for (const t of transactions) {
      if (t.category !== "scrims") continue;
      const amt = Number(t.amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      let day = byDate.get(t.txn_date);
      if (!day) {
        day = { date: t.txn_date, total: 0, profit: 0, expense: 0, items: [] };
        byDate.set(t.txn_date, day);
      }
      if (t.txn_type === "profit") day.profit += amt;
      else day.expense += amt;
      day.items.push({
        id: t.id,
        txn_type: t.txn_type,
        amount: amt,
        title: t.title,
        txn_date: t.txn_date,
      });
    }
    return Array.from(byDate.values())
      .map((d) => ({
        ...d,
        profit: Number(d.profit.toFixed(2)),
        expense: Number(d.expense.toFixed(2)),
        total: Number((d.profit - d.expense).toFixed(2)),
      }))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions]);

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
        body: JSON.stringify({ ...payload, approvedBy: "Glenn Coach" }),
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

  if (!configured || setupError) {
    return <SetupNotice setupError={setupError} />;
  }

  if (checking) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
        <p className="text-[11px] text-zinc-400">Loading…</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-8">
      {/* Top Bar — matches PortalClient */}
      <div className="flex items-center justify-between px-0.5">
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-950 cursor-pointer transition"
        >
          <LogOut className="w-3 h-3" />
          Sign out
        </button>
      </div>

      {/* Compact Admin Bar */}
      <div className="rounded-2xl bg-white p-3 flex items-center justify-between gap-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-zinc-950 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-zinc-950 truncate leading-tight">
              Admin
            </h1>
            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
              Approvals · Tasks · Money · Roster
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-zinc-100 text-[10px] font-semibold text-zinc-700 tabular-nums shrink-0">
          {uploads.length} imgs
        </span>
      </div>

      {/* Sleek 4-Tab Bar */}
      <div className="grid grid-cols-4 p-1 rounded-2xl bg-zinc-200/70 gap-0.5">
        {(
          [
            ["audit", "Audit", Images],
            ["tasks", "Tasks", ListChecks],
            ["money", "Money", Wallet],
            ["roster", "Roster", Users],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`py-1.5 rounded-xl text-[10px] font-semibold flex flex-col items-center justify-center gap-0.5 cursor-pointer transition ${
              tab === k
                ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(9,9,11,0.05)]"
                : "text-zinc-500 hover:text-zinc-800"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-50 text-red-700 px-3 py-2 rounded-xl text-[11px] font-medium">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-3 py-2 rounded-xl text-[11px] font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Tab 2: Scheduled Tasks */}
      {tab === "tasks" && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-medium text-zinc-500">
              Tasks ({tasks.length})
            </h2>
            <button
              type="button"
              onClick={openNewTask}
              disabled={!tasksTableReady}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-[11px] font-semibold cursor-pointer active:scale-95 transition"
            >
              <Plus className="w-3 h-3" />
              New
            </button>
          </div>

          {!tasksTableReady ? (
            <div className="rounded-2xl bg-white p-5 text-center text-xs text-zinc-500 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
              Re-run <code className="font-mono">supabase/schema.sql</code> to enable <code className="font-mono">drill_tasks</code>.
            </div>
          ) : tasks.length === 0 ? (
            <div className="rounded-2xl bg-white p-7 text-center text-xs text-zinc-400 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
              No tasks yet. Tap <strong>New</strong> to add one.
            </div>
          ) : (
            <div className="space-y-2">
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
                    className={`rounded-2xl bg-white p-3.5 space-y-2 shadow-[0_1px_2px_rgba(9,9,11,0.035)] ${
                      t.is_active ? "" : "opacity-55"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-950 truncate">
                          {t.title}
                        </p>
                        {t.description && (
                          <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                            {t.description}
                          </p>
                        )}
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-[10px] font-semibold text-zinc-700 shrink-0 tabular-nums">
                        max {t.max_images}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 font-medium">
                        {formatScheduleLabel(t.schedule_type, t.days_of_week)}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-500 truncate max-w-full">
                        {assignedLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditTask(t)}
                        className="px-3 py-1 rounded-full bg-zinc-950 text-white text-[10px] font-semibold cursor-pointer active:scale-95 transition"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleTaskActive(t)}
                        className="px-3 py-1 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 text-[10px] font-semibold cursor-pointer transition"
                      >
                        {t.is_active ? "Pause" : "Activate"}
                      </button>
                      <button
                        type="button"
                        disabled={deletingTaskId === t.id}
                        onClick={() => void handleDeleteTask(t.id)}
                        className="ml-auto p-1.5 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer transition"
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

      {/* Tab 3: Team Transactions / Money — matching Home cards */}
      {tab === "money" && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-white px-2.5 py-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
              <p className="text-[10px] font-medium text-zinc-400 truncate">Total</p>
              <p
                className={`text-sm font-semibold tabular-nums tracking-tight mt-0.5 truncate ${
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
            <div className="rounded-2xl bg-white px-2.5 py-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[10px] font-medium text-zinc-400 truncate">Scrims</p>
                <button
                  type="button"
                  onClick={() => setShowScrimsReport(true)}
                  className="text-[9px] font-medium text-zinc-400 hover:text-zinc-900 underline underline-offset-2 cursor-pointer leading-none shrink-0"
                >
                  Report
                </button>
              </div>
              <p
                className={`text-sm font-semibold tabular-nums tracking-tight mt-0.5 truncate ${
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
            <div className="rounded-2xl bg-white px-2.5 py-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
              <p className="text-[10px] font-medium text-zinc-400 truncate">
                Distributed
              </p>
              <p className="text-sm font-semibold tabular-nums tracking-tight mt-0.5 truncate text-zinc-950">
                {formatInr(financeTotals.distributed)}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-xs font-medium text-zinc-500">
              Transactions ({transactions.length})
            </h2>
            <button
              type="button"
              onClick={openNewTxn}
              disabled={!transactionsTableReady}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-[11px] font-semibold cursor-pointer active:scale-95 transition"
            >
              <Plus className="w-3 h-3" />
              Add
            </button>
          </div>

          {!transactionsTableReady ? (
            <div className="rounded-2xl bg-white p-5 text-center text-xs text-zinc-500 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
              Re-run <code className="font-mono">supabase/schema.sql</code> to enable <code className="font-mono">team_transactions</code>.
            </div>
          ) : transactions.length === 0 ? (
            <div className="rounded-2xl bg-white p-7 text-center text-xs text-zinc-400 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
              No transactions yet. Tap <strong>Add</strong> to log scrims or payouts.
            </div>
          ) : (
            <div className="rounded-2xl bg-white divide-y divide-zinc-100 overflow-hidden shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
              {transactions.map((t) => {
                const isProfit = t.txn_type === "profit";
                return (
                  <div
                    key={t.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-950 truncate leading-tight">
                        {t.title}
                      </p>
                      <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                        {formatShortDate(t.txn_date)} ·{" "}
                        {t.category === "scrims" ? "Scrims" : "Distributed"}
                        {t.player?.ign ? ` · ${t.player.ign}` : ""}
                      </p>
                      {t.notes && (
                        <p className="text-[10px] text-zinc-400/80 truncate mt-0.5">
                          {t.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          isProfit ? "text-emerald-700" : "text-red-600"
                        }`}
                      >
                        {formatInr(isProfit ? t.amount : -t.amount, true)}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditTxn(t)}
                        className="px-2 py-0.5 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[10px] font-semibold text-zinc-600 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={deletingTxnId === t.id}
                        onClick={() => void handleDeleteTxn(t.id)}
                        className="p-1 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer"
                        aria-label="Delete transaction"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Roster & PINs */}
      {tab === "roster" && (
        <div className="space-y-3">
          <div className="space-y-2">
            {players.map((p) => {
              const safeAvatar =
                p.avatar_url && /^https?:\/\//i.test(p.avatar_url.trim())
                  ? p.avatar_url.trim()
                  : null;
              const initial = (p.ign || p.name || "P").trim()[0]?.toUpperCase() || "P";

              return (
                <div
                  key={p.id}
                  className="rounded-2xl bg-white p-3 space-y-2 shadow-[0_1px_2px_rgba(9,9,11,0.035)]"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {safeAvatar ? (
                        <img
                          src={safeAvatar}
                          alt={p.ign}
                          className="w-9 h-9 rounded-full object-cover object-top bg-zinc-100 shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-zinc-950 text-white flex items-center justify-center text-xs font-bold shrink-0">
                          {initial}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-950 truncate leading-tight">
                          {p.ign}{" "}
                          <span className="text-[10px] font-normal text-zinc-400">
                            · {p.role}
                          </span>
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {p.name}
                          {p.uid ? ` · ${p.uid}` : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlayer({ ...p });
                        setEditPin("");
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-zinc-950 text-white text-[10px] font-semibold cursor-pointer active:scale-95 transition shrink-0"
                    >
                      <KeyRound className="w-2.5 h-2.5" />
                      Edit
                    </button>
                  </div>

                  <div className="rounded-xl bg-zinc-50 px-2.5 py-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-zinc-500">
                    <p className="truncate">Ph: {p.phone || "—"}</p>
                    <p className="truncate">Email: {p.email || "—"}</p>
                    <p className="col-span-2 truncate">Addr: {p.address || "—"}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {settings && (
            <form
              onSubmit={handleSaveSettings}
              className="rounded-2xl bg-white p-3.5 space-y-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]"
            >
              <h2 className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                <Settings className="w-3.5 h-3.5 text-zinc-500" />
                Team Settings
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={settings.team_name}
                  onChange={(e) => setSettings({ ...settings, team_name: e.target.value })}
                  placeholder="Team Name"
                  className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                />
                <input
                  value={settings.game_title}
                  onChange={(e) => setSettings({ ...settings, game_title: e.target.value })}
                  placeholder="Game"
                  className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                />
              </div>
              <input
                value={settings.tagline}
                onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                placeholder="Tagline"
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Daily Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={settings.daily_image_limit}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        daily_image_limit: Math.max(
                          1,
                          Math.min(5, Number(e.target.value) || 5),
                        ),
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-semibold text-zinc-950 tabular-nums focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Target Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={settings.monthly_target_days}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        monthly_target_days: Math.max(
                          1,
                          Math.min(31, Number(e.target.value) || 25),
                        ),
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-semibold text-zinc-950 tabular-nums focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full h-9 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
              >
                {savingSettings ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save Settings
              </button>
            </form>
          )}
        </div>
      )}

      {/* Tab 1: Image Audit & Task Approval */}
      {tab === "audit" && (
        <div className="space-y-2.5">
          <div className="rounded-2xl bg-white p-3 space-y-2.5 shadow-[0_1px_2px_rgba(9,9,11,0.035)]">
            <div className="relative flex items-center justify-center">
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                aria-label="Previous month"
                className="absolute left-0 h-7 w-7 inline-flex items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="text-xs font-semibold tracking-tight text-zinc-950">
                {formatMonthLabel(month)}
              </span>
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
                aria-label="Next month"
                className="absolute right-0 h-7 w-7 inline-flex items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 transition cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="text-[10px] text-zinc-400 text-center">
              Approving an image approves that task for the day · auto-deletes ≥24h after approval
            </p>
            <div className="flex items-center gap-2">
              {uploads.some((u) => !u.is_approved) && (
                <button
                  type="button"
                  disabled={approvingId !== null}
                  onClick={() =>
                    void handleApproveUploads({ monthKey: month, approved: true })
                  }
                  className="flex-1 h-8 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  Approve All ({uploads.filter((u) => !u.is_approved).length})
                </button>
              )}
              <button
                type="button"
                disabled={runningCleanup}
                onClick={() => void handleRunCleanup()}
                className="flex-1 h-8 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition"
              >
                {runningCleanup ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Trash2 className="w-3 h-3" />
                )}
                Cleanup
              </button>
            </div>
          </div>

          {uploads.length === 0 ? (
            <div className="rounded-2xl bg-white p-7 text-center text-xs text-zinc-400 shadow-[0_1px_2px_rgba(9,9,11,0.03)]">
              No active images for {formatMonthLabel(month)}.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {uploads.map((u) => {
                const isDup = (hashCounts.get(u.sha256_hash) || 0) > 1;
                const refNow = nowMs || Date.parse(u.created_at);
                const ageHrs = Math.max(
                  0,
                  (refNow - Date.parse(u.created_at)) / (60 * 60 * 1000),
                );
                const readyToDelete = u.is_approved && ageHrs >= 24;
                const waitHrs = Math.max(0, Math.ceil(24 - ageHrs));

                return (
                  <div
                    key={u.id}
                    className="rounded-2xl bg-white overflow-hidden shadow-[0_1px_2px_rgba(9,9,11,0.035)] flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedUpload(u)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="aspect-square bg-zinc-200 relative overflow-hidden">
                        <img
                          src={u.public_url}
                          alt={u.player?.ign || "Drill"}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-1.5 left-1.5 flex flex-col gap-1 items-start">
                          <ExifMatchBadge status={u.date_match_status} compact />
                          {readyToDelete ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-semibold">
                              Purge ready
                            </span>
                          ) : u.is_approved ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-semibold">
                              <Clock className="w-2.5 h-2.5" />
                              {waitHrs}h left
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[9px] font-medium">
                              {Math.floor(ageHrs)}h old
                            </span>
                          )}
                          {isDup && (
                            <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-semibold">
                              Dup
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    <div className="p-2 space-y-1.5 mt-auto">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-zinc-950 truncate leading-tight">
                            {u.player?.ign || "Player"}
                          </p>
                          <p className="text-[10px] text-zinc-400 truncate">
                            {formatShortDate(u.drill_date)}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={deletingId === u.id}
                          onClick={() => void handleDeleteUpload(u.id)}
                          className="p-1 rounded-full hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer shrink-0"
                          aria-label="Delete"
                        >
                          <Trash2 className="w-3 h-3" />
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
                        className={`w-full h-7 rounded-full text-[10px] font-semibold cursor-pointer transition ${
                          u.is_approved
                            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "bg-zinc-950 text-white hover:bg-zinc-800"
                        }`}
                      >
                        {u.is_approved ? "Approved ✓" : "Approve"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Transaction Bottom Sheet */}
      {editingTxn && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <div
            className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs"
            onClick={() => setEditingTxn(null)}
          />
          <form
            onSubmit={handleSaveTxn}
            className="relative z-10 w-full max-w-md max-h-[88dvh] overflow-y-auto bg-white rounded-t-[24px] px-4 pb-5 pt-2.5 space-y-3 shadow-2xl pb-safe"
          >
            <div className="flex justify-center">
              <span className="w-9 h-1 rounded-full bg-zinc-200" />
            </div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-950">
                {editingTxn.id ? "Edit Transaction" : "Add Transaction"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTxn(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100 gap-0.5">
              <button
                type="button"
                onClick={() => setEditingTxn({ ...editingTxn, txn_type: "profit" })}
                className={`h-8 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                  editingTxn.txn_type === "profit"
                    ? "bg-emerald-600 text-white"
                    : "text-zinc-500"
                }`}
              >
                Profit (+)
              </button>
              <button
                type="button"
                onClick={() => setEditingTxn({ ...editingTxn, txn_type: "expense" })}
                className={`h-8 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                  editingTxn.txn_type === "expense"
                    ? "bg-red-600 text-white"
                    : "text-zinc-500"
                }`}
              >
                Expense (−)
              </button>
            </div>

            <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100 gap-0.5">
              <button
                type="button"
                onClick={() => setEditingTxn({ ...editingTxn, category: "scrims" })}
                className={`h-8 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                  editingTxn.category === "scrims"
                    ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(9,9,11,0.05)]"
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
                className={`h-8 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                  editingTxn.category === "distributed"
                    ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(9,9,11,0.05)]"
                    : "text-zinc-500"
                }`}
              >
                Distributed
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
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
                  className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-semibold text-zinc-950 tabular-nums focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Date
                </label>
                <input
                  type="date"
                  value={editingTxn.txn_date}
                  onChange={(e) =>
                    setEditingTxn({ ...editingTxn, txn_date: e.target.value })
                  }
                  className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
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
                    ? "Evening T3 Scrims Win"
                    : "Weekly Prize Split"
                }
                maxLength={80}
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Player (Optional)
              </label>
              <select
                value={editingTxn.player_id}
                onChange={(e) =>
                  setEditingTxn({ ...editingTxn, player_id: e.target.value })
                }
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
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
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={editingTxn.notes}
                onChange={(e) =>
                  setEditingTxn({ ...editingTxn, notes: e.target.value })
                }
                placeholder="UPI ref, organizer…"
                maxLength={240}
                className="w-full px-3 py-2 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>

            <button
              type="submit"
              disabled={savingTxn}
              className="w-full h-10 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
            >
              {savingTxn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {editingTxn.id ? "Save Changes" : "Add Transaction"}
            </button>
          </form>
        </div>
      )}

      {/* Create / Edit Task Bottom Sheet */}
      {editingTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <div
            className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs"
            onClick={() => setEditingTask(null)}
          />
          <form
            onSubmit={handleSaveTask}
            className="relative z-10 w-full max-w-md max-h-[88dvh] overflow-y-auto bg-white rounded-t-[24px] px-4 pb-5 pt-2.5 space-y-3 shadow-2xl pb-safe"
          >
            <div className="flex justify-center">
              <span className="w-9 h-1 rounded-full bg-zinc-200" />
            </div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-950">
                {editingTask.id ? "Edit Task" : "New Task"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Title
              </label>
              <input
                required
                value={editingTask.title}
                onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                placeholder="Training Ground Headshots"
                maxLength={80}
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={editingTask.description}
                onChange={(e) =>
                  setEditingTask({ ...editingTask, description: e.target.value })
                }
                placeholder="Short instructions…"
                maxLength={240}
                className="w-full px-3 py-2 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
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
                  className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-semibold text-zinc-950 tabular-nums focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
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
                  className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-semibold text-zinc-950 tabular-nums focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Schedule
              </label>
              <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100 gap-0.5">
                {(["daily", "days"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      setEditingTask({ ...editingTask, schedule_type: mode })
                    }
                    className={`h-8 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                      editingTask.schedule_type === mode
                        ? "bg-white text-zinc-950 shadow-[0_1px_2px_rgba(9,9,11,0.05)]"
                        : "text-zinc-500"
                    }`}
                  >
                    {mode === "daily" ? "Daily" : "Select Days"}
                  </button>
                ))}
              </div>

              {editingTask.schedule_type === "days" && (
                <div className="grid grid-cols-7 gap-1 pt-0.5">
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
                        className={`h-8 rounded-lg text-[10px] font-semibold cursor-pointer transition ${
                          active
                            ? "bg-zinc-950 text-white"
                            : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"
                        }`}
                      >
                        {label.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Assign To
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setEditingTask({ ...editingTask, assigned_player_ids: [] })
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                    editingTask.assigned_player_ids.length === 0
                      ? "bg-zinc-950 text-white"
                      : "bg-zinc-100 text-zinc-500"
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
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition ${
                        selected
                          ? "bg-zinc-950 text-white"
                          : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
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
              className="w-full h-10 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-45 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
            >
              {savingTask ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {editingTask.id ? "Save Changes" : "Create Task"}
            </button>
          </form>
        </div>
      )}

      {/* Edit Player Bottom Sheet */}
      {editingPlayer && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <div
            className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs"
            onClick={() => setEditingPlayer(null)}
          />
          <form
            onSubmit={handleSavePlayer}
            className="relative z-10 w-full max-w-md max-h-[88dvh] overflow-y-auto bg-white rounded-t-[24px] px-4 pb-5 pt-2.5 space-y-2.5 shadow-2xl pb-safe"
          >
            <div className="flex justify-center">
              <span className="w-9 h-1 rounded-full bg-zinc-200" />
            </div>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-950">
                Edit Slot #{editingPlayer.slot_number}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPlayer(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={editingPlayer.ign}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, ign: e.target.value })}
                placeholder="IGN"
                className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <input
                required
                value={editingPlayer.name}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, name: e.target.value })}
                placeholder="Full Name"
                className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <input
                required
                value={editingPlayer.role}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, role: e.target.value })}
                placeholder="Role"
                className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <input
                value={editingPlayer.uid || ""}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, uid: e.target.value })}
                placeholder="Game UID"
                className="h-9 px-3 rounded-lg bg-zinc-100 text-xs font-mono text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <input
                value={editingPlayer.phone || ""}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, phone: e.target.value })}
                placeholder="Phone"
                className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
              <input
                value={editingPlayer.email || ""}
                onChange={(e) => setEditingPlayer({ ...editingPlayer, email: e.target.value })}
                placeholder="Email"
                className="h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>
            <input
              type="url"
              value={editingPlayer.avatar_url || ""}
              onChange={(e) =>
                setEditingPlayer({ ...editingPlayer, avatar_url: e.target.value })
              }
              placeholder="Avatar URL (https://…)"
              className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
            />
            <textarea
              rows={2}
              value={editingPlayer.address || ""}
              onChange={(e) =>
                setEditingPlayer({ ...editingPlayer, address: e.target.value })
              }
              placeholder="Address"
              className="w-full px-3 py-2 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
            />
            <textarea
              rows={2}
              value={editingPlayer.bio || ""}
              onChange={(e) => setEditingPlayer({ ...editingPlayer, bio: e.target.value })}
              placeholder="Public bio"
              className="w-full px-3 py-2 rounded-lg bg-zinc-100 text-xs text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
            />
            <div className="pt-2 border-t border-zinc-100 space-y-1">
              <label className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Reset PIN (Optional, 4–12 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                value={editPin}
                onChange={(e) => setEditPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
                placeholder="Keep existing PIN"
                className="w-full h-9 px-3 rounded-lg bg-zinc-100 text-xs font-mono text-zinc-950 focus:outline-none focus:bg-zinc-50 focus:ring-1 focus:ring-zinc-950"
              />
            </div>
            <button
              type="submit"
              disabled={savingPlayer}
              className="w-full h-10 rounded-full bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition"
            >
              {savingPlayer ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Save Player
            </button>
          </form>
        </div>
      )}

      {showScrimsReport && (
        <ScrimsReportDrawer
          days={scrimsReportDays}
          total={financeTotals.scrims}
          onClose={() => setShowScrimsReport(false)}
        />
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
