"use client";

import { useRef, useState } from "react";
import { useTheme } from "next-themes";
import { BookOpen, ChevronRight, Download, Eraser, EyeOff, HardDriveDownload, Monitor, Moon, RefreshCw, RotateCcw, Settings2, Sun, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, SelectField } from "@/components/form";
import { modelLabel, modelsFor, type ModelPurpose } from "@/lib/ai/models";
import { setAiSettings, useAiSettings } from "@/lib/ai-settings";
import { useLife } from "@/lib/store";
import { Switch } from "@/components/ui/switch";
import { AccountSection } from "@/components/auth/account-section";
import { HouseholdSection } from "@/components/auth/household-section";
import { NotificationSection } from "@/components/auth/notification-section";
import { MailSection } from "@/components/mail/mail-section";
import { useShellActions } from "@/components/shell-actions";
import { formatMD } from "@/lib/date";
import { cn } from "@/lib/utils";

const THEMES = [
  { value: "light", label: "라이트", icon: Sun },
  { value: "dark", label: "다크", icon: Moon },
  { value: "system", label: "시스템", icon: Monitor },
] as const;

type Confirm = { type: "sample" } | { type: "empty" } | { type: "local" } | { type: "restore"; json: string; fileName: string };

function timeLabel(iso: string | undefined, today: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return date === today ? `오늘 ${hm}` : `${formatMD(date, false)} ${hm}`;
}

/** 용도별 Gemini 모델 — 이 기기 localStorage에 저장, 서버는 화이트리스트로 다시 검증 */
function ModelSettings() {
  const settings = useAiSettings();
  const rows: { purpose: ModelPurpose; key: "fastModel" | "deepModel"; label: string; hint: string }[] = [
    { purpose: "fast", key: "fastModel", label: "일상 대화 · 자동 인식", hint: "AI 비서 · 빠른 기록 자동 인식" },
    { purpose: "deep", key: "deepModel", label: "브리핑 · 심층 큐레이션", hint: "홈 브리핑 · 탭별 심층 큐레이션" },
  ];
  return (
    <div className="space-y-3 rounded-xl border border-line p-3">
      {rows.map((r) => (
        <Field key={r.key} label={r.label} htmlFor={`model-${r.purpose}`} hint={`${r.hint} · ${modelsFor(r.purpose).find((m) => m.id === settings[r.key])?.hint ?? ""}`}>
          <SelectField
            id={`model-${r.purpose}`}
            value={settings[r.key]}
            onChange={(v) => {
              setAiSettings({ [r.key]: v });
              toast.success(`${r.label} 모델을 ${modelLabel(v)}로 바꿨어요`);
            }}
            options={modelsFor(r.purpose).map((m) => ({ value: m.id, label: m.label }))}
          />
        </Field>
      ))}
      <label htmlFor="ai-auto-apply" className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-line pt-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-ink-2">AI 비서 기록 바로 반영</span>
          <span className="block text-[12px] leading-relaxed text-ink-3">켜면 확인 없이 바로 저장해요. 끄면(기본) ‘이렇게 반영할까요?’ 카드로 먼저 보여드려요. 삭제는 항상 확인해요.</span>
        </span>
        <Switch
          id="ai-auto-apply"
          checked={settings.autoApply}
          onCheckedChange={(v) => {
            setAiSettings({ autoApply: v, autoApplyChosen: true });
            toast.success(v ? "AI 비서 기록을 바로 반영해요" : "AI 비서 기록을 확인한 뒤 반영해요");
          }}
        />
      </label>
      <p className="text-[12px] leading-relaxed text-ink-3">API 키가 없으면 모델과 상관없이 로컬 규칙 기반으로 동작해요. `.env.local`에 GEMINI_API_KEY를 넣으면 바로 이 모델로 전환돼요.</p>
    </div>
  );
}

function AiStatus() {
  const { briefing, refreshBriefing, today } = useLife();
  const res = briefing.response;
  const loading = briefing.status === "loading";
  const serverDown = briefing.status === "error";

  let tone: "good" | "warn" | "bad" | "idle" = "idle";
  let title = "확인 중이에요";
  let desc = "";
  if (serverDown) {
    tone = "bad";
    title = "서버 연결 실패";
    desc = "브리핑 서버에 닿지 못해 이 기기에서 규칙 기반으로 계산하고 있어요. 제안 카드는 정상적으로 보여요.";
  } else if (res?.aiStatus === "gemini") {
    tone = "good";
    title = "Gemini 정상";
    desc = "제안 문구를 Gemini가 다듬고 있어요. 실행 링크·복사 문구는 항상 앱이 직접 만들어요.";
  } else if (res?.aiStatus === "gemini-error") {
    tone = "warn";
    title = "Gemini 호출 실패 · 규칙 기반으로 대체";
    desc = "API 키는 설정돼 있지만 응답을 받지 못했어요. 키 권한이나 사용량 한도를 확인해주세요.";
  } else if (res?.aiStatus === "no-key") {
    tone = "warn";
    title = "API 키 없음 · 규칙 기반";
    desc = "서버 환경변수 GEMINI_API_KEY를 설정하면 Gemini가 문장을 다듬어요. 지금도 모든 제안은 동작해요.";
  }
  const dot = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", idle: "bg-ink-3" }[tone];

  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex items-start gap-3">
        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", dot)} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">{title}</p>
          {desc ? <p className="mt-0.5 text-[13px] leading-relaxed text-ink-3">{desc}</p> : null}
          <p className="mt-1.5 text-[13px] text-ink-2 tabular-nums">
            {res ? `마지막 생성 ${timeLabel(res.generatedAt, today)}` : "아직 생성한 브리핑이 없어요"}
            {serverDown && briefing.failedAt ? ` · 실패 ${timeLabel(briefing.failedAt, today)}` : ""}
          </p>
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="mt-3 w-full"
        disabled={loading}
        onClick={async () => {
          const r = await refreshBriefing();
          if (r) toast.success(r.aiStatus === "gemini" ? "Gemini 연결을 확인했어요" : "규칙 기반으로 브리핑을 새로 만들었어요");
          else toast.error("서버에 연결하지 못했어요");
        }}
      >
        <RefreshCw strokeWidth={1.75} className={cn(loading && "animate-spin")} />
        지금 다시 확인
      </Button>
    </div>
  );
}

function HiddenList() {
  const { hiddenSuggestions, unhideSuggestion, unhideAll, today } = useLife();
  if (hiddenSuggestions.length === 0) {
    return <p className="rounded-xl bg-surface-2 px-3 py-3 text-[13px] text-ink-3">완료 처리하거나 미룬 제안이 없어요.</p>;
  }
  return (
    <div className="rounded-xl border border-line">
      <ul className="max-h-56 divide-y divide-line overflow-y-auto">
        {hiddenSuggestions.map((h) => (
          <li key={h.key} className="flex min-h-12 items-center gap-2 py-1.5 pr-1 pl-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] text-ink">{h.title}</span>
              <span className="block text-[12px] text-ink-3 tabular-nums">
                {h.reason === "dismissed" ? `${h.date === today ? "오늘" : formatMD(h.date, false)} 완료 처리` : `${formatMD(h.date, false)}까지 미룸`}
              </span>
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 text-ink-2"
              onClick={() => {
                unhideSuggestion(h.key);
                toast.success("제안함에 다시 표시했어요");
              }}
            >
              다시 보기
            </Button>
          </li>
        ))}
      </ul>
      <div className="border-t border-line p-2">
        <Button
          variant="ghost"
          size="sm"
          className="w-full text-ink-2"
          onClick={() => {
            unhideAll();
            toast.success(`숨긴 제안 ${hiddenSuggestions.length}개를 모두 다시 표시했어요`);
          }}
        >
          모두 다시 보기
        </Button>
      </div>
    </div>
  );
}

export function SettingsDialog({
  trigger,
  open: openProp,
  onOpenChange,
}: {
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (o: boolean) => void;
}) {
  const { theme, setTheme } = useTheme();
  const { openGuide } = useShellActions();
  const { resetToSample, resetToEmpty, exportBackup, importBackup, importLocalData, storageMode, today, hiddenSuggestions } = useLife();
  const cloud = storageMode === "cloud";
  const [openState, setOpenState] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => {
    if (openProp === undefined) setOpenState(o);
    onOpenChange?.(o);
    if (!o) setConfirm(null);
  };

  const download = () => {
    const blob = new Blob([exportBackup()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `life-os-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success("백업 파일을 내려받았어요", { description: a.download });
  };

  const runConfirm = async () => {
    if (!confirm) return;
    if (confirm.type === "sample") {
      await resetToSample();
      toast.success("샘플 데이터로 다시 채웠어요");
    } else if (confirm.type === "empty") {
      await resetToEmpty();
      toast.success("빈 상태로 시작해요", { description: "각 탭의 추가 버튼이나 + 빠른 기록으로 채워보세요." });
    } else if (confirm.type === "local") {
      const r = importLocalData();
      if (!r.ok) {
        toast.error("가져오지 못했어요", { description: r.error });
        setConfirm(null);
        return;
      }
      toast.success("이 기기의 로컬 데이터를 내 공간으로 옮겼어요");
    } else {
      const r = importBackup(confirm.json);
      if (!r.ok) {
        toast.error("복원하지 못했어요", { description: r.error });
        setConfirm(null);
        return;
      }
      toast.success("백업 파일로 복원했어요", { description: confirm.fileName });
    }
    setOpen(false);
  };

  const confirmText =
    confirm?.type === "sample"
      ? "지금 데이터를 지우고 샘플 데이터로 바꿀까요?"
      : confirm?.type === "empty"
        ? "샘플을 포함한 모든 데이터를 지우고 빈 상태로 시작할까요?"
        : confirm?.type === "local"
          ? "이 기기 브라우저에 남아 있는 로컬 데이터로 내 공간의 내용을 바꿀까요?"
        : confirm?.type === "restore"
          ? `'${confirm.fileName}'의 내용으로 지금 데이터를 바꿀까요?`
          : "";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger !== undefined || openProp === undefined ? (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button variant="ghost" size="icon" aria-label="설정" className="text-ink-3">
              <Settings2 strokeWidth={1.75} className="size-5" />
            </Button>
          )}
        </DialogTrigger>
      ) : null}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>설정</DialogTitle>
          <DialogDescription>화면 모드, AI 연결 상태, 데이터를 관리해요.</DialogDescription>
        </DialogHeader>

        <button
          type="button"
          onClick={openGuide}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-line px-3 text-left transition-transform active:scale-[0.99]"
        >
          <span className="flex size-9 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
            <BookOpen strokeWidth={1.75} className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-ink">사용 설명서</span>
            <span className="block text-[12px] text-ink-3">기능 소개와 덜 손대고 쓰는 방법</span>
          </span>
          <ChevronRight strokeWidth={1.75} className="size-4 text-ink-3" />
        </button>

        <AccountSection />
        <HouseholdSection />
        <NotificationSection />
        <MailSection />

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-ink-2">화면 모드</h3>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
            {THEMES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                className={cn(
                  "flex h-11 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium transition-transform active:scale-[0.98]",
                  theme === value ? "bg-surface text-ink ring-1 ring-line" : "text-ink-3",
                )}
              >
                <Icon strokeWidth={1.75} className="size-4" />
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-ink-2">AI 브리핑</h3>
          <AiStatus />
          <ModelSettings />
        </section>

        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
            <EyeOff strokeWidth={1.75} className="size-4" />
            숨긴 제안 <span className="font-normal text-ink-3 tabular-nums">{hiddenSuggestions.length}</span>
          </h3>
          <HiddenList />
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-ink-2">데이터</h3>
          <p className="text-[13px] text-ink-3">
            {cloud
              ? "데이터는 내 공간에 저장되고, 같은 공간에 합류한 사람끼리만 같은 내용을 봐요. 정기적으로 JSON 백업도 받아두세요."
              : "모든 데이터는 이 기기의 브라우저(localStorage)에만 저장돼요. 기기를 바꾸기 전에 백업해두세요."}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={download}>
              <Download strokeWidth={1.75} />
              JSON 백업
            </Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload strokeWidth={1.75} />
              백업 복원
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              aria-label="백업 파일 선택"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 5_000_000) {
                  toast.error("파일이 너무 커요 (5MB 이하)");
                  return;
                }
                setConfirm({ type: "restore", json: await file.text(), fileName: file.name });
              }}
            />
            {cloud ? (
              <Button variant="outline" onClick={() => setConfirm({ type: "local" })}>
                <HardDriveDownload strokeWidth={1.75} />
                로컬 데이터 가져오기
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setConfirm({ type: "sample" })}>
                <RotateCcw strokeWidth={1.75} />
                샘플로 초기화
              </Button>
            )}
            <Button variant="outline" className="text-bad hover:text-bad" onClick={() => setConfirm({ type: "empty" })}>
              <Eraser strokeWidth={1.75} />
              빈 상태로 시작
            </Button>
          </div>
          {confirm ? (
            <div role="alert" className="space-y-2 rounded-xl bg-bad-soft p-3">
              <p className="text-[13px] font-medium text-ink">{confirmText}</p>
              <p className="text-[13px] text-ink-2">되돌릴 수 없어요. 필요하면 먼저 JSON 백업을 받아두세요.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="bg-surface" onClick={() => setConfirm(null)}>
                  취소
                </Button>
                <Button variant="destructive" onClick={runConfirm}>
                  {confirm.type === "restore" ? "복원할게요" : confirm.type === "local" ? "가져올게요" : confirm.type === "empty" ? "모두 지울게요" : "초기화할게요"}
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      </DialogContent>
    </Dialog>
  );
}
